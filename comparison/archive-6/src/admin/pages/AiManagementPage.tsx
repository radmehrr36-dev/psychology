import { useCallback, useEffect, useMemo, useState, type JSX } from "react";
import {
  Activity,
  Bot,
  Brain,
  CircleDot,
  Database,
  KeyRound,
  ListOrdered,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Settings2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { friendlyError, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { describeError, isMissingBackend } from "../backend";
import {
  AccessDenied,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  ErrorState,
  Field,
  LoadingState,
  PageHeader,
  StatusBadge,
  formatDate,
  inputClass,
  toFa,
  useToast,
  type Column,
} from "../ui";

type UseCaseKey = "assistant_live" | "test_interpretation" | "ai_counseling";

interface Credential {
  id: string;
  name: string;
  provider: string;
  secret_name: string | null;
  is_active: boolean;
  notes: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}
interface UseCase {
  key: UseCaseKey;
  title: string;
  kind: string;
  is_enabled: boolean;
  allow_fallback: boolean;
  config: Record<string, unknown>;
  updated_at: string;
}
interface Pool {
  id: string;
  use_case_key: UseCaseKey;
  provider: string;
  model: string;
  title: string;
  is_enabled: boolean;
  cooldown_seconds: number;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}
interface PoolMember {
  id: string;
  pool_id: string;
  credential_id: string;
  order_index: number;
  is_enabled: boolean;
  cooldown_until: string | null;
  disabled_reason: string | null;
  request_count: number;
  success_count: number;
  error_count: number;
  rate_limit_count: number;
  last_used_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  created_at?: string;
}
interface RotationState {
  pool_id: string;
  cursor_index: number;
  updated_at: string;
}
interface AiLog {
  id: number;
  use_case_key: string | null;
  pool_id: string | null;
  member_id: string | null;
  credential_id: string | null;
  provider: string | null;
  model: string | null;
  status: string;
  latency_ms: number | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
}
interface QueueItem {
  id: number;
  use_case_key: string;
  status: string;
  attempts: number;
  not_before: string;
  expires_at: string | null;
  last_error: string | null;
  created_at: string;
}

const USE_CASE_META: Record<UseCaseKey, { label: string; desc: string; icon: typeof Bot; modelsNote: string }> = {
  assistant_live: {
    label: "دستیار هوشمند (Gemini Live)",
    desc: "دستیار اصلی سایت. فقط Gemini 4 Live مجاز است؛ بدون مدل جایگزین. در صورت نبود API سالم، درخواست در صف می‌ماند.",
    icon: Bot,
    modelsNote: "مدل انحصاری: Gemini 4 Live — پاسخ متنی همیشه؛ صوت اختیاری و تحت کنترل کاربر.",
  },
  test_interpretation: {
    label: "تفسیر آزمون‌ها",
    desc: "زیرسیستم مستقل تفسیر نتایج آزمون. مدل‌ها به‌صورت ترتیبی/کنترل‌شده استفاده می‌شوند.",
    icon: Brain,
    modelsNote: "مدل‌های مجاز: Gemini Flash-Lite، GPT-OSS-120B، GPT-OSS-20B.",
  },
  ai_counseling: {
    label: "مشاوره هوش مصنوعی",
    desc: "زیرسیستم مستقل مشاوره و پیشنهاد. تنظیمات، صف، آمار و خطاها مستقل از تفسیر آزمون است.",
    icon: CircleDot,
    modelsNote: "مدل‌های مجاز: Gemini Flash-Lite، GPT-OSS-120B، GPT-OSS-20B.",
  },
};

const PROVIDERS = ["google", "groq", "openai", "anthropic", "custom"];

export function AiManagementPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const canRead = can("settings", "api") || can("settings", "read");
  const canWrite = can("settings", "api");

  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<UseCaseKey>("assistant_live");
  const [view, setView] = useState<"pools" | "credentials" | "logs" | "queue" | "settings">("pools");

  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [useCases, setUseCases] = useState<UseCase[]>([]);
  const [pools, setPools] = useState<Pool[]>([]);
  const [members, setMembers] = useState<PoolMember[]>([]);
  const [rotations, setRotations] = useState<RotationState[]>([]);
  const [logs, setLogs] = useState<AiLog[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);

  const [busy, setBusy] = useState<string | null>(null);
  const [credForm, setCredForm] = useState<{ open: boolean; id?: string; name: string; provider: string; secret_name: string; notes: string; is_active: boolean }>({
    open: false, name: "", provider: "google", secret_name: "", notes: "", is_active: true,
  });
  const [poolForm, setPoolForm] = useState<{ open: boolean; id?: string; provider: string; model: string; title: string; cooldown_seconds: string; is_enabled: boolean }>({
    open: false, provider: "google", model: "", title: "", cooldown_seconds: "43200", is_enabled: true,
  });
  const [memberForm, setMemberForm] = useState<{ open: boolean; pool_id: string; credential_id: string; order_index: string }>({
    open: false, pool_id: "", credential_id: "", order_index: "0",
  });
  const [deleteTarget, setDeleteTarget] = useState<{ kind: "cred" | "pool" | "member"; id: string; label: string } | null>(null);

  const load = useCallback(async () => {
    if (!supabase || !canRead) return;
    setLoading(true);
    setError(null);
    setMissing(false);
    try {
      const [uc, cr, pl, mb, rs, lg, qu] = await Promise.all([
        supabase.from("ai_use_cases").select("*").order("key"),
        supabase.from("ai_credentials").select("*").order("created_at", { ascending: false }),
        supabase.from("ai_pools").select("*").order("use_case_key").order("provider").order("model"),
        supabase.from("ai_pool_members").select("*").order("pool_id").order("order_index").order("created_at"),
        supabase.from("ai_rotation_state").select("*"),
        supabase.from("ai_request_logs").select("*").order("created_at", { ascending: false }).limit(120),
        supabase.from("ai_request_queue").select("id,use_case_key,status,attempts,not_before,expires_at,last_error,created_at").order("created_at", { ascending: false }).limit(80),
      ]);
      const firstErr = uc.error || cr.error || pl.error || mb.error || rs.error || lg.error || qu.error;
      if (firstErr) {
        if (isMissingBackend(firstErr)) setMissing(true);
        throw firstErr;
      }
      setUseCases((uc.data ?? []) as UseCase[]);
      setCredentials((cr.data ?? []) as Credential[]);
      setPools((pl.data ?? []) as Pool[]);
      setMembers((mb.data ?? []) as PoolMember[]);
      setRotations((rs.data ?? []) as RotationState[]);
      setLogs((lg.data ?? []) as AiLog[]);
      setQueue((qu.data ?? []) as QueueItem[]);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [canRead]);

  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  const activeUseCase = useCases.find((u) => u.key === tab) ?? null;
  const tabPools = useMemo(() => pools.filter((p) => p.use_case_key === tab), [pools, tab]);
  const credById = useMemo(() => Object.fromEntries(credentials.map((c) => [c.id, c])), [credentials]);
  const rotationByPool = useMemo(() => Object.fromEntries(rotations.map((r) => [r.pool_id, r])), [rotations]);
  const tabLogs = useMemo(() => logs.filter((l) => l.use_case_key === tab), [logs, tab]);
  const tabQueue = useMemo(() => queue.filter((q) => q.use_case_key === tab), [queue, tab]);

  const saveUseCase = async (patch: Partial<UseCase>) => {
    if (!supabase || !activeUseCase || !canWrite) return;
    setBusy("usecase");
    const { error: err } = await supabase.from("ai_use_cases").update(patch).eq("key", activeUseCase.key);
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    notify("تنظیمات زیرسیستم ذخیره شد.");
    await load();
  };

  const saveCredential = async () => {
    if (!supabase || !canWrite) return;
    if (!credForm.name.trim()) return notify("نام اعتبارنامه الزامی است.", "error");
    if (credForm.secret_name && !/^[A-Z0-9_]{3,64}$/.test(credForm.secret_name)) {
      return notify("نام متغیر محرمانه باید شامل حروف بزرگ، عدد و زیرخط باشد.", "error");
    }
    setBusy("cred");
    const payload = {
      name: credForm.name.trim(),
      provider: credForm.provider,
      secret_name: credForm.secret_name.trim() || null,
      notes: credForm.notes.trim() || null,
      is_active: credForm.is_active,
    };
    const q = credForm.id
      ? supabase.from("ai_credentials").update(payload).eq("id", credForm.id)
      : supabase.from("ai_credentials").insert(payload);
    const { error: err } = await q;
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    notify(credForm.id ? "اعتبارنامه به‌روزرسانی شد." : "اعتبارنامه اضافه شد.");
    setCredForm({ open: false, name: "", provider: "google", secret_name: "", notes: "", is_active: true });
    await load();
  };

  const savePool = async () => {
    if (!supabase || !canWrite) return;
    if (!poolForm.title.trim() || !poolForm.model.trim()) return notify("عنوان و مدل Pool الزامی است.", "error");
    setBusy("pool");
    const payload = {
      use_case_key: tab,
      provider: poolForm.provider,
      model: poolForm.model.trim(),
      title: poolForm.title.trim(),
      cooldown_seconds: Math.max(60, Number(poolForm.cooldown_seconds) || 43200),
      is_enabled: poolForm.is_enabled,
    };
    const q = poolForm.id
      ? supabase.from("ai_pools").update({ ...payload, use_case_key: undefined }).eq("id", poolForm.id)
      : supabase.from("ai_pools").insert(payload);
    const { error: err } = await q;
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    notify(poolForm.id ? "Pool به‌روزرسانی شد." : "Pool جدید ایجاد شد.");
    setPoolForm({ open: false, provider: "google", model: "", title: "", cooldown_seconds: "43200", is_enabled: true });
    await load();
  };

  const addMember = async () => {
    if (!supabase || !canWrite) return;
    if (!memberForm.pool_id || !memberForm.credential_id) return notify("Pool و اعتبارنامه را انتخاب کنید.", "error");
    setBusy("member");
    const { error: err } = await supabase.from("ai_pool_members").insert({
      pool_id: memberForm.pool_id,
      credential_id: memberForm.credential_id,
      order_index: Number(memberForm.order_index) || 0,
      is_enabled: true,
    });
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    notify("API به چرخه Pool اضافه شد.");
    setMemberForm({ open: false, pool_id: "", credential_id: "", order_index: "0" });
    await load();
  };

  const toggleMember = async (m: PoolMember) => {
    if (!supabase || !canWrite) return;
    setBusy(m.id);
    const { error: err } = await supabase.from("ai_pool_members").update({ is_enabled: !m.is_enabled, disabled_reason: !m.is_enabled ? null : "manual" }).eq("id", m.id);
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    await load();
  };

  const reactivateCooldown = async (m: PoolMember) => {
    if (!supabase || !canWrite) return;
    setBusy(m.id);
    const { error: err } = await supabase.from("ai_pool_members").update({ cooldown_until: null, is_enabled: true, disabled_reason: null }).eq("id", m.id);
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    notify("عضو دوباره واجد شرایط چرخه شد.");
    await load();
  };

  const doDelete = async () => {
    if (!supabase || !deleteTarget || !canWrite) return;
    setBusy("delete");
    const table = deleteTarget.kind === "cred" ? "ai_credentials" : deleteTarget.kind === "pool" ? "ai_pools" : "ai_pool_members";
    const { error: err } = await supabase.from(table).delete().eq("id", deleteTarget.id);
    setBusy(null);
    if (err) return notify(friendlyError(err), "error");
    notify("مورد انتخاب‌شده حذف شد.");
    setDeleteTarget(null);
    await load();
  };

  if (!canRead) return <AccessDenied />;

  const credColumns: Column<Credential>[] = [
    { key: "name", header: "اعتبارنامه", render: (c) => <div><p className="font-bold text-ink">{c.name}</p><p dir="ltr" className="text-left text-[11px] text-body">{c.provider}</p></div> },
    { key: "secret", header: "نام Secret در سرور", render: (c) => <span dir="ltr" className="font-mono text-[11px] text-body">{c.secret_name ?? "—"}</span> },
    { key: "state", header: "وضعیت", render: (c) => <StatusBadge status={c.is_active ? "active" : "suspended"} /> },
    { key: "updated", header: "به‌روزرسانی", render: (c) => <span className="text-[11px] text-body">{formatDate(c.updated_at, true)}</span> },
  ];

  const renderMiniTable = (head: string[], rows: (string | JSX.Element)[][], empty: string) => (
    <div className="overflow-x-auto">
      {rows.length === 0 ? <p className="rounded-xl bg-mist/60 px-4 py-6 text-center text-[13px] text-body">{empty}</p> : (
        <table className="w-full min-w-[680px] text-right text-[12.5px]">
          <thead><tr className="border-b border-ink/10 text-body">{head.map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-ink/5 last:border-0">{r.map((c, j) => <td key={j} className="px-3 py-2 align-middle">{c}</td>)}</tr>)}</tbody>
        </table>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title="مدیریت هوش مصنوعی و APIها"
        description="مدیریت پویای اعتبارنامه‌ها، Poolها، چرخش Round-Robin، صف، گزارش‌ها و تنظیمات سه زیرسیستم مستقل (دستیار، تفسیر آزمون، مشاوره). کلیدها فقط با نام Secret در سرور نگهداری می‌شوند."
        breadcrumb={["پنل مدیریت", "مدیریت هوش مصنوعی و APIها"]}
        actions={<Button variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" />به‌روزرسانی</Button>}
      />

      {missing && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#e6d3a8] bg-[#fdf6e8] px-4 py-3 text-[13px] leading-7 text-[#8a5a14]" role="status">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          جداول مدیریت هوش مصنوعی هنوز در پایگاه داده اعمال نشده‌اند. migration «20261202000000_platform_completion_ai_notifications.sql» را اجرا کنید. تا آن زمان داده‌ی واقعی نمایش داده نمی‌شود.
        </div>
      )}
      {error && !missing && <div className="mb-4"><ErrorState message={error} onRetry={load} /></div>}

      {/* انتخاب زیرسیستم */}
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        {(Object.keys(USE_CASE_META) as UseCaseKey[]).map((key) => {
          const meta = USE_CASE_META[key];
          const uc = useCases.find((u) => u.key === key);
          const Icon = meta.icon;
          const active = tab === key;
          return (
            <button key={key} type="button" onClick={() => setTab(key)}
              className={`rounded-2xl border p-4 text-right transition-all ${active ? "border-steel bg-steel/5 shadow-sm" : "border-ink/10 bg-white/70 hover:border-steel/40"}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${active ? "bg-steel text-white" : "bg-mist text-steel"}`}><Icon className="h-5 w-5" /></span>
                <StatusBadge status={uc?.is_enabled === false ? "suspended" : "active"} />
              </div>
              <p className="text-[14px] font-extrabold text-ink">{meta.label}</p>
              <p className="mt-1 text-[12px] leading-6 text-body">{meta.desc}</p>
            </button>
          );
        })}
      </div>

      {/* تب‌های داخلی */}
      <div className="mb-4 flex flex-wrap gap-2">
        {[
          { k: "pools", label: "Poolها و چرخش", icon: RotateCw },
          { k: "credentials", label: "اعتبارنامه‌ها", icon: KeyRound },
          { k: "logs", label: "گزارش درخواست‌ها", icon: Activity },
          { k: "queue", label: "صف", icon: ListOrdered },
          { k: "settings", label: "تنظیمات زیرسیستم", icon: Settings2 },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setView(t.k as typeof view)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 text-[13px] font-bold transition-colors ${view === t.k ? "bg-ink text-white" : "bg-white/80 text-body hover:bg-mist hover:text-ink border border-ink/10"}`}>
            <t.icon className="h-4 w-4" />{t.label}
          </button>
        ))}
      </div>

      {loading ? <LoadingState label="دریافت تنظیمات و وضعیت هوش مصنوعی…" /> : (
        <div className="space-y-5">
          {view === "settings" && activeUseCase && (
            <Card className="p-5">
              <div className="mb-4 flex items-center gap-2">
                <Settings2 className="h-5 w-5 text-steel" />
                <h2 className="text-[15px] font-extrabold text-ink">تنظیمات «{USE_CASE_META[tab].label}»</h2>
              </div>
              <p className="mb-4 rounded-xl bg-sky-50 px-4 py-3 text-[13px] leading-7 text-body">{USE_CASE_META[tab].modelsNote}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xl border border-ink/10 px-4 py-3">
                  <div><p className="font-bold text-ink">فعال بودن زیرسیستم</p><p className="text-[12px] text-body">غیرفعال‌سازی بدون حذف تنظیمات</p></div>
                  <Button size="sm" variant={activeUseCase.is_enabled ? "secondary" : "primary"} disabled={!canWrite || busy === "usecase"}
                    onClick={() => void saveUseCase({ is_enabled: !activeUseCase.is_enabled })}>
                    {activeUseCase.is_enabled ? <><PauseCircle className="h-4 w-4" />غیرفعال</> : <><PlayCircle className="h-4 w-4" />فعال</>}
                  </Button>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-ink/10 px-4 py-3">
                  <div><p className="font-bold text-ink">استفاده‌ی ترتیبی/چندمدلی</p><p className="text-[12px] text-body">درخواست‌ها یکی‌یکی؛ بدون اجرای موازی هم‌زمان</p></div>
                  <StatusBadge status={activeUseCase.allow_fallback ? "ok" : "unconfigured"} />
                </div>
              </div>
              {tab === "assistant_live" && (
                <p className="mt-4 text-[12.5px] leading-7 text-[#8a5a14]">برای دستیار اصلی هیچ مدل جایگزینی مجاز نیست. در صورت اتمام ظرفیت، درخواست در صف می‌ماند و مدیر هشدار می‌گیرد.</p>
              )}
            </Card>
          )}

          {view === "credentials" && (
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div><h2 className="text-[15px] font-extrabold text-ink">اعتبارنامه‌ها (مرجع Secret در سرور)</h2><p className="text-[12.5px] text-body">کلید واقعی هرگز در دیتابیس یا فرانت‌اند ذخیره نمی‌شود؛ فقط نام متغیر Secret (مثلاً GOOGLE_AI_KEY_1).</p></div>
                {canWrite && <Button onClick={() => setCredForm({ open: true, name: "", provider: tab === "assistant_live" ? "google" : "groq", secret_name: "", notes: "", is_active: true })}><Plus className="h-4 w-4" />اعتبارنامه جدید</Button>}
              </div>
              <DataTable columns={credColumns} rows={credentials} emptyTitle="اعتبارنامه‌ای ثبت نشده است" emptyDescription="اعتبارنامه اضافه کنید و سپس آن را به Poolهای هر زیرسیستم اختصاص دهید (یک Secret می‌تواند در چند Pool استفاده شود)."
                rowActions={canWrite ? (c) => (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setCredForm({ open: true, id: c.id, name: c.name, provider: c.provider, secret_name: c.secret_name ?? "", notes: c.notes ?? "", is_active: c.is_active })}>ویرایش</Button>
                    <Button size="sm" variant="ghost" className="text-[#a33a34]" onClick={() => setDeleteTarget({ kind: "cred", id: c.id, label: c.name })}><Trash2 className="h-4 w-4" /></Button>
                  </>
                ) : undefined}
              />
            </Card>
          )}

          {view === "pools" && (
            <>
              <Card className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div><h2 className="text-[15px] font-extrabold text-ink">Poolها و چرخه Round-Robin — {USE_CASE_META[tab].label}</h2><p className="text-[12.5px] text-body">انتخاب API بعدی اتمیک و ذخیره‌شده در دیتابیس است؛ حتی پس از پاسخ موفق، چرخه به عضو بعدی می‌رود. Rate Limit = توقف ۱۲ ساعت.</p></div>
                  {canWrite && <Button onClick={() => setPoolForm({ open: true, provider: tab === "assistant_live" ? "google" : "google", model: tab === "assistant_live" ? "gemini-4-live" : "gemini-flash-lite", title: "", cooldown_seconds: "43200", is_enabled: true })}><Plus className="h-4 w-4" />Pool جدید</Button>}
                </div>
                {tabPools.length === 0 ? (
                  <ErrorState message="برای این زیرسیستم هنوز Pool تعریف نشده است. ابتدا Pool (مدل/ارائه‌دهنده) بسازید، سپس اعتبارنامه‌ها را به ترتیب به آن اضافه کنید." />
                ) : (
                  <div className="space-y-4">
                    {tabPools.map((pool) => {
                      const poolMembers = members.filter((m) => m.pool_id === pool.id).sort((a, b) => a.order_index - b.order_index || (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
                      const rot = rotationByPool[pool.id];
                      const eligible = poolMembers.filter((m) => m.is_enabled && (!m.cooldown_until || new Date(m.cooldown_until) <= new Date())).length;
                      return (
                        <div key={pool.id} className="rounded-2xl border border-ink/10 bg-white/70 p-4">
                          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-[14px] font-extrabold text-ink">{pool.title}</p>
                                <StatusBadge status={pool.is_enabled ? "active" : "suspended"} />
                                <span dir="ltr" className="rounded-md bg-mist px-2 py-0.5 text-[11px] font-bold text-body">{pool.provider} · {pool.model}</span>
                              </div>
                              <p className="mt-1 text-[12px] text-body">
                                ترتیب چرخه: {toFa(rot?.cursor_index ?? -1)} (cursor) · اعضای واجد شرایط: {toFa(eligible)} از {toFa(poolMembers.length)} · توقف Rate Limit: {toFa(Math.round(pool.cooldown_seconds / 3600))} ساعت
                              </p>
                            </div>
                            {canWrite && (
                              <div className="flex flex-wrap gap-2">
                                <Button size="sm" variant="secondary" onClick={() => setMemberForm({ open: true, pool_id: pool.id, credential_id: credentials[0]?.id ?? "", order_index: String(poolMembers.length) })}><Plus className="h-4 w-4" />افزودن API به چرخه</Button>
                                <Button size="sm" variant="ghost" onClick={() => setPoolForm({ open: true, id: pool.id, provider: pool.provider, model: pool.model, title: pool.title, cooldown_seconds: String(pool.cooldown_seconds), is_enabled: pool.is_enabled })}>ویرایش</Button>
                                <Button size="sm" variant="ghost" className="text-[#a33a34]" onClick={() => setDeleteTarget({ kind: "pool", id: pool.id, label: pool.title })}><Trash2 className="h-4 w-4" /></Button>
                              </div>
                            )}
                          </div>

                          {poolMembers.length === 0 ? (
                            <p className="rounded-xl bg-[#fdf6e8] px-3 py-2 text-[12.5px] text-[#8a5a14]">هیچ APIای به این Pool متصل نیست.</p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[760px] text-right text-[12.5px]">
                                <thead><tr className="border-b border-ink/10 text-body">
                                  <th className="px-2 py-2">ترتیب</th><th className="px-2 py-2">اعتبارنامه / Secret</th><th className="px-2 py-2">وضعیت</th>
                                  <th className="px-2 py-2">درخواست</th><th className="px-2 py-2">موفق</th><th className="px-2 py-2">خطا</th><th className="px-2 py-2">Rate Limit</th>
                                  <th className="px-2 py-2">آخرین استفاده / خطا</th><th className="px-2 py-2">بازگشت از محدودیت</th>{canWrite && <th className="px-2 py-2">عملیات</th>}
                                </tr></thead>
                                <tbody>
                                  {poolMembers.map((m) => {
                                    const cred = credById[m.credential_id];
                                    const cooling = m.cooldown_until && new Date(m.cooldown_until) > new Date();
                                    return (
                                      <tr key={m.id} className="border-b border-ink/5 last:border-0">
                                        <td className="px-2 py-2 font-bold">{toFa(m.order_index)}</td>
                                        <td className="px-2 py-2"><p className="font-bold text-ink">{cred?.name ?? "—"}</p><p dir="ltr" className="font-mono text-left text-[10.5px] text-body">{cred?.secret_name ?? "بدون Secret"}</p></td>
                                        <td className="px-2 py-2">
                                          <div className="flex flex-wrap gap-1">
                                            <StatusBadge status={m.is_enabled ? "active" : "suspended"} />
                                            {cooling && <StatusBadge status="pending" />}
                                            {m.disabled_reason === "auth_error" && <StatusBadge status="failed" />}
                                          </div>
                                        </td>
                                        <td className="px-2 py-2">{toFa(m.request_count)}</td>
                                        <td className="px-2 py-2 text-[#2f7d6e]">{toFa(m.success_count)}</td>
                                        <td className="px-2 py-2 text-[#a33a34]">{toFa(m.error_count)}</td>
                                        <td className="px-2 py-2 text-[#9a6a24]">{toFa(m.rate_limit_count)}</td>
                                        <td className="px-2 py-2 text-[11px] text-body"><div>استفاده: {m.last_used_at ? formatDate(m.last_used_at, true) : "—"}</div><div>خطا: {m.last_error_at ? formatDate(m.last_error_at, true) : "—"}</div>{m.last_error && <div className="max-w-[14rem] truncate text-[#a33a34]" title={m.last_error}>{m.last_error}</div>}</td>
                                        <td className="px-2 py-2 text-[11px] text-body">{m.cooldown_until ? formatDate(m.cooldown_until, true) : "—"}</td>
                                        {canWrite && (
                                          <td className="px-2 py-2">
                                            <div className="flex flex-wrap gap-1">
                                              <Button size="sm" variant="ghost" disabled={busy === m.id} onClick={() => void toggleMember(m)}>{m.is_enabled ? "غیرفعال" : "فعال"}</Button>
                                              {(cooling || m.disabled_reason) && <Button size="sm" variant="secondary" disabled={busy === m.id} onClick={() => void reactivateCooldown(m)}>بازگشت به چرخه</Button>}
                                              <Button size="sm" variant="ghost" className="text-[#a33a34]" onClick={() => setDeleteTarget({ kind: "member", id: m.id, label: cred?.name ?? "عضو" })}><Trash2 className="h-4 w-4" /></Button>
                                            </div>
                                          </td>
                                        )}
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="p-5">
                <h3 className="mb-2 flex items-center gap-2 text-[14px] font-extrabold text-ink"><Database className="h-4 w-4 text-steel" />سیاست اجرایی و صف</h3>
                <ul className="space-y-1.5 text-[13px] leading-7 text-body">
                  <li>• چرخش Round-Robin مستقل به ازای هر Pool و ذخیره‌شده در دیتابیس؛ انتخاب بعدی وابسته به موفقیت/شکست نیست.</li>
                  <li>• در خطای Rate Limit، عضو ۱۲ ساعت (قابل تنظیم) از چرخه خارج و درخواست به عضو بعدی منتقل می‌شود.</li>
                  <li>• خطاهای احراز هویت/کلید نامعتبر عضو را غیرفعال و نیازمند بررسی مدیر می‌کنند (بدون تلاش بی‌پایان).</li>
                  <li>• در نبود API سالم، درخواست در صف مناسب قرار می‌گیرد؛ برای دستیار Live هیچ مدل جایگزینی استفاده نمی‌شود.</li>
                  <li>• کلیدهای API در هیچ‌کجا (فرانت‌اند، Local Storage، دیتابیس) ذخیره نمی‌شوند؛ فقط نام Secret سرور ثبت می‌شود.</li>
                </ul>
              </Card>
            </>
          )}

          {view === "logs" && (
            <Card className="p-5">
              <h2 className="mb-3 flex items-center gap-2 text-[15px] font-extrabold text-ink"><Activity className="h-5 w-5 text-steel" />گزارش درخواست‌ها — {USE_CASE_META[tab].label}</h2>
              {renderMiniTable(
                ["زمان", "مدل/ارائه‌دهنده", "نتیجه", "جزئیات"],
                tabLogs.map((r) => [
                  <span key="t" className="text-[11px] text-body">{formatDate(r.created_at, true)}</span>,
                  <div key="m" dir="ltr" className="text-left text-[11px]"><p className="font-bold text-ink">{r.model ?? "—"}</p><p className="text-body">{r.provider ?? "—"}</p></div>,
                  <StatusBadge key="s" status={r.status === "success" ? "ok" : r.status === "rate_limited" ? "pending" : r.status === "queued" ? "in_progress" : "failed"} />,
                  <span key="d" className="text-[11px] text-body [overflow-wrap:anywhere]">{r.error_message || r.error_code || (r.latency_ms != null ? `${toFa(r.latency_ms)} ms` : "—")}</span>,
                ]),
                "گزارشی ثبت نشده است. پس از پردازش درخواست‌ها، رویدادها اینجا نمایش داده می‌شوند."
              )}
            </Card>
          )}

          {view === "queue" && (
            <Card className="p-5">
              <h2 className="mb-3 flex items-center gap-2 text-[15px] font-extrabold text-ink"><ListOrdered className="h-5 w-5 text-steel" />صف درخواست‌ها — {USE_CASE_META[tab].label}</h2>
              {renderMiniTable(
                ["شناسه", "وضعیت", "تلاش", "زمان", "خطا"],
                tabQueue.map((r) => [
                  <span key="i" dir="ltr" className="font-mono text-[11px]">{toFa(r.id)}</span>,
                  <StatusBadge key="s" status={r.status === "queued" ? "pending" : r.status === "done" ? "ok" : r.status === "processing" ? "in_progress" : "failed"} />,
                  <span key="a" className="text-[12px]">{toFa(r.attempts)}</span>,
                  <span key="w" className="text-[11px] text-body">{formatDate(r.created_at, true)}</span>,
                  <span key="e" className="text-[11px] text-[#a33a34] [overflow-wrap:anywhere]">{r.last_error ?? "—"}</span>,
                ]),
                "صف خالی است. در صورت نبود API سالم یا بار بالا، درخواست‌ها در صف قرار می‌گیرند."
              )}
            </Card>
          )}
        </div>
      )}

      {/* مودال اعتبارنامه */}
      {credForm.open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/35 p-4 backdrop-blur-[3px]" onClick={() => setCredForm((s) => ({ ...s, open: false }))}>
          <div className="liquid-surface--modal w-full max-w-lg rounded-3xl p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-4 text-[15px] font-extrabold text-ink">{credForm.id ? "ویرایش اعتبارنامه" : "اعتبارنامه جدید"}</h3>
            <div className="grid gap-3">
              <Field label="نام نمایشی" required><input className={inputClass} value={credForm.name} onChange={(e) => setCredForm({ ...credForm, name: e.target.value })} placeholder="مثال: Google Key 1 (Live)" /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="ارائه‌دهنده"><select className={inputClass} value={credForm.provider} onChange={(e) => setCredForm({ ...credForm, provider: e.target.value })}>{PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label="نام Secret در سرور" hint="مثال: GOOGLE_AI_KEY_1 — کلید واقعی را اینجا وارد نکنید"><input dir="ltr" className={inputClass} value={credForm.secret_name} onChange={(e) => setCredForm({ ...credForm, secret_name: e.target.value.toUpperCase() })} placeholder="GOOGLE_AI_KEY_1" /></Field>
              </div>
              <Field label="یادداشت"><input className={inputClass} value={credForm.notes} onChange={(e) => setCredForm({ ...credForm, notes: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-[13px] font-semibold text-ink"><input type="checkbox" checked={credForm.is_active} onChange={(e) => setCredForm({ ...credForm, is_active: e.target.checked })} />فعال</label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCredForm((s) => ({ ...s, open: false }))}>انصراف</Button>
              <Button loading={busy === "cred"} onClick={() => void saveCredential()}><Save className="h-4 w-4" />ذخیره</Button>
            </div>
          </div>
        </div>
      )}

      {/* مودال Pool */}
      {poolForm.open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/35 p-4 backdrop-blur-[3px]" onClick={() => setPoolForm((s) => ({ ...s, open: false }))}>
          <div className="liquid-surface--modal w-full max-w-lg rounded-3xl p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-4 text-[15px] font-extrabold text-ink">{poolForm.id ? "ویرایش Pool" : "Pool جدید"}</h3>
            <div className="grid gap-3">
              <Field label="عنوان Pool" required><input className={inputClass} value={poolForm.title} onChange={(e) => setPoolForm({ ...poolForm, title: e.target.value })} placeholder="مثال: Gemini Live — چرخه اصلی" /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="ارائه‌دهنده"><select className={inputClass} value={poolForm.provider} onChange={(e) => setPoolForm({ ...poolForm, provider: e.target.value })}>{PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label="مدل" required><input dir="ltr" className={inputClass} value={poolForm.model} onChange={(e) => setPoolForm({ ...poolForm, model: e.target.value })} placeholder="gemini-4-live / gemini-flash-lite / gpt-oss-120b" /></Field>
              </div>
              <Field label="مدت توقف Rate Limit (ثانیه)" hint="پیش‌فرض ۴۳۲۰۰ = ۱۲ ساعت"><input type="number" min={60} className={inputClass} value={poolForm.cooldown_seconds} onChange={(e) => setPoolForm({ ...poolForm, cooldown_seconds: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-[13px] font-semibold text-ink"><input type="checkbox" checked={poolForm.is_enabled} onChange={(e) => setPoolForm({ ...poolForm, is_enabled: e.target.checked })} />Pool فعال است</label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPoolForm((s) => ({ ...s, open: false }))}>انصراف</Button>
              <Button loading={busy === "pool"} onClick={() => void savePool()}><Save className="h-4 w-4" />ذخیره</Button>
            </div>
          </div>
        </div>
      )}

      {/* مودال افزودن عضو */}
      {memberForm.open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/35 p-4 backdrop-blur-[3px]" onClick={() => setMemberForm((s) => ({ ...s, open: false }))}>
          <div className="liquid-surface--modal w-full max-w-md rounded-3xl p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-4 text-[15px] font-extrabold text-ink">افزودن API به چرخه Pool</h3>
            <div className="grid gap-3">
              <Field label="اعتبارنامه"><select className={inputClass} value={memberForm.credential_id} onChange={(e) => setMemberForm({ ...memberForm, credential_id: e.target.value })}>
                <option value="">انتخاب کنید…</option>
                {credentials.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.provider}) {c.secret_name ? `— ${c.secret_name}` : ""}</option>)}
              </select></Field>
              <Field label="ترتیب در چرخه"><input type="number" className={inputClass} value={memberForm.order_index} onChange={(e) => setMemberForm({ ...memberForm, order_index: e.target.value })} /></Field>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setMemberForm((s) => ({ ...s, open: false }))}>انصراف</Button>
              <Button loading={busy === "member"} onClick={() => void addMember()}><Plus className="h-4 w-4" />افزودن</Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="حذف مورد انتخاب‌شده"
        description={deleteTarget ? `«${deleteTarget.label}» حذف شود؟ این عملیات ممکن است بر تنظیمات وابسته اثر بگذارد.` : ""}
        dangerous
        busy={busy === "delete"}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void doDelete()}
      />
    </>
  );
}
