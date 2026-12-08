import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock3,
  FlaskConical,
  KeyRound,
  Loader2,
  MessagesSquare,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { testCredentialConnection, type AiSubsystem } from "../../lib/ai";
import { Card, PageHeader, useToast } from "../ui";
import { cn } from "../../utils/cn";

const SUBS: Array<{ key: AiSubsystem; title: string; icon: typeof Bot; hint: string }> = [
  { key: "assistant", title: "دستیار هوشمند کاربران", icon: Bot, hint: "منحصراً مدل Gemini 4 Live — بدون هیچ مدل جایگزین" },
  { key: "test_interpret", title: "تفسیر آزمون‌ها", icon: FlaskConical, hint: "مدل‌های Flash-Lite و Groq (120B / 20B) با اجرای متوالی" },
  { key: "ai_counsel", title: "مشاوره هوش مصنوعی", icon: MessagesSquare, hint: "Poolها و سهمیه‌های کاملاً مستقل از تفسیر آزمون" },
];

interface Subsystem {
  key: string;
  display_name: string;
  is_enabled: boolean;
  execution_order: string[];
  execution_strategy?: "sequential_all" | "first_success";
  cooldown_hours: number;
  max_retries: number;
  system_prompt: string | null;
  prompt_version: number;
  updated_at: string;
}

interface Pool {
  id: string;
  subsystem_key: string;
  provider: "google" | "groq";
  model: string;
  display_name: string;
  is_active: boolean;
}

interface Credential {
  id: string;
  name: string;
  provider: "google" | "groq";
  masked_preview: string;
  is_active: boolean;
  health: "ok" | "error" | "cooldown" | "disabled" | "unknown";
  consec_errors: number;
  rate_limited_until: string | null;
  last_used_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  total_requests: number;
  total_ok: number;
  total_errors: number;
  total_rate_limits: number;
  created_at: string;
  updated_at: string;
}

interface Member {
  id: string;
  pool_id: string;
  credential_id: string;
  sort_order: number;
  is_active: boolean;
}

interface Rotation {
  pool_id: string;
  last_position: number;
  updated_at: string;
}

interface LogRow {
  id: string;
  subsystem_key: string;
  pool_id: string | null;
  credential_id: string | null;
  model: string | null;
  status: string;
  latency_ms: number | null;
  error_code: string | null;
  created_at: string;
}

interface QueueRow {
  id: string;
  subsystem_key: string;
  status: string;
  attempts: number;
  last_error: string | null;
  next_run_at: string | null;
  created_at: string;
}

const MODEL_FA: Record<string, string> = {
  "gemini-4-live": "Gemini 4 Live",
  "gemini-live": "Gemini 4 Live",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "flash-lite": "Gemini 3.5 Flash-Lite",
  "openai/gpt-oss-120b": "Groq GPT-OSS-120B",
  "gpt-oss-120b": "Groq GPT-OSS-120B",
  "openai/gpt-oss-20b": "Groq GPT-OSS-20B",
  "gpt-oss-20b": "Groq GPT-OSS-20B",
};

const faDT = (v: string | null) =>
  v ? new Date(v).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const faN = (n: number | null | undefined) => (n ?? 0).toLocaleString("fa-IR");

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-ink/8 bg-white/80 p-4 shadow-sm">
      <p className="text-[12.5px] font-semibold text-body">{label}</p>
      <p className="mt-1 text-2xl font-black text-ink">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-fog">{sub}</p>}
    </div>
  );
}

export function AiManagementPage() {
  const toast = useToast();
  const [tab, setTab] = useState<AiSubsystem>("assistant");
  const [subs, setSubs] = useState<Subsystem[]>([]);
  const [pools, setPools] = useState<Pool[]>([]);
  const [creds, setCreds] = useState<Credential[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [rotations, setRotations] = useState<Rotation[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");

  // مدال چرخش/ثبت کلید
  const [keyModal, setKeyModal] = useState<{ cred: Credential | null; isOpen: boolean }>({ cred: null, isOpen: false });
  const [inputKey, setInputKey] = useState("");
  const [keySaving, setKeySaving] = useState(false);

  // فرم ایجاد Credential جدید
  const [createModal, setCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState<{
    name: string;
    provider: "google" | "groq";
    api_key: string;
    pool_ids: string[];
  }>({
    name: "",
    provider: "google",
    api_key: "",
    pool_ids: [],
  });

  // تست اتصال
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; message: string; latency?: number }>>({});

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [s, p, c, m, r, l, q] = await Promise.all([
        supabase.from("ai_subsystems").select("*").order("key"),
        supabase.from("ai_pools").select("*").order("display_name"),
        supabase
          .from("ai_credentials")
          .select(
            "id,name,provider,masked_preview,is_active,health,consec_errors,rate_limited_until,last_used_at,last_error_at,last_error,total_requests,total_ok,total_errors,total_rate_limits,created_at,updated_at"
          )
          .order("provider")
          .order("name"),
        supabase.from("ai_pool_members").select("*").order("sort_order"),
        supabase.from("ai_rotation_state").select("*"),
        supabase
          .from("ai_request_logs")
          .select("id,subsystem_key,pool_id,credential_id,model,status,latency_ms,error_code,created_at")
          .order("created_at", { ascending: false })
          .limit(80),
        // توجه: ستون محرمانه payload خوانده نمی‌شود
        supabase
          .from("ai_request_queue")
          .select("id,subsystem_key,status,attempts,last_error,next_run_at,created_at")
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      if (s.data) setSubs(s.data as Subsystem[]);
      if (p.data) setPools(p.data as Pool[]);
      if (c.data) setCreds(c.data as Credential[]);
      if (m.data) setMembers(m.data as Member[]);
      if (r.data) setRotations(r.data as Rotation[]);
      if (l.data) setLogs(l.data as LogRow[]);
      if (q.data) setQueue(q.data as QueueRow[]);
    } catch (e: unknown) {
      toast.notify("خطا در بارگذاری اطلاعات: " + (e instanceof Error ? e.message : String(e)), "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeSub = subs.find((x) => x.key === tab) ?? null;
  const tabPools = useMemo(() => pools.filter((p) => p.subsystem_key === tab), [pools, tab]);

  // اعتبارنامه‌های مرتبط با زیرسیستم فعلی
  const tabCreds = useMemo(() => {
    const poolIds = new Set(tabPools.map((p) => p.id));
    const credIdsInTab = new Set(
      members.filter((m) => poolIds.has(m.pool_id)).map((m) => m.credential_id)
    );
    let list = creds.filter((c) => credIdsInTab.has(c.id));
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q) || c.masked_preview.includes(q));
    }
    return list;
  }, [tabPools, members, creds, query]);

  const tabLogs = useMemo(() => logs.filter((l) => l.subsystem_key === tab), [logs, tab]);
  const tabQueue = useMemo(() => queue.filter((x) => x.subsystem_key === tab), [queue, tab]);

  // ثبت یا تعویض کلید روی Credential
  const handleRotateKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !keyModal.cred || !inputKey.trim()) return;
    setKeySaving(true);
    try {
      const { error } = await supabase.rpc("ai_admin_rotate_credential_secret", {
        p_credential_id: keyModal.cred.id,
        p_api_key: inputKey.trim(),
      });
      if (error) throw error;
      setInputKey("");
      setKeyModal({ cred: null, isOpen: false });
      toast.notify("کلید جدید با موفقیت در Supabase Vault ذخیره و فعال شد.", "success");
      await load();
    } catch (err: unknown) {
      toast.notify("خطا در ذخیره کلید: " + (err instanceof Error ? err.message : "ناموفق"), "error");
    } finally {
      setKeySaving(false);
    }
  };

  // ایجاد Credential جدید با RPC
  const handleCreateCredential = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !createForm.name.trim() || !createForm.api_key.trim()) {
      toast.notify("نام و مقدار کلید الزامی است.", "error");
      return;
    }
    setKeySaving(true);
    try {
      const { error } = await supabase.rpc("ai_admin_create_credential", {
        p_name: createForm.name.trim(),
        p_provider: createForm.provider,
        p_api_key: createForm.api_key.trim(),
        p_pool_ids: createForm.pool_ids,
      });
      if (error) throw error;
      setCreateForm({ name: "", provider: "google", api_key: "", pool_ids: [] });
      setCreateModal(false);
      toast.notify("اعتبارنامه با موفقیت ثبت شد و کلید در Vault نگهداری می‌شود.", "success");
      await load();
    } catch (err: unknown) {
      toast.notify("خطا در ثبت: " + (err instanceof Error ? err.message : "ناموفق"), "error");
    } finally {
      setKeySaving(false);
    }
  };

  // فعال/غیرفعال‌سازی Credential (بدون حذف فیزیکی دیتابیس)
  const toggleCredActive = async (cred: Credential) => {
    if (!supabase) return;
    const nextActive = !cred.is_active;
    const { error } = await supabase
      .from("ai_credentials")
      .update({ is_active: nextActive, health: nextActive ? "unknown" : "disabled", updated_at: new Date().toISOString() })
      .eq("id", cred.id);
    if (error) {
      toast.notify("تغییر وضعیت ناموفق بود.", "error");
    } else {
      toast.notify(nextActive ? "اعتبارنامه فعال شد." : "اعتبارنامه غیرفعال شد.", "success");
      await load();
    }
  };

  // ذخیره تنظیمات زیرسیستم
  const saveSubsystem = async (patch: Partial<Subsystem>) => {
    if (!supabase || !activeSub) return;
    setSaving(true);
    const { error } = await supabase
      .from("ai_subsystems")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("key", tab);
    setSaving(false);
    if (error) {
      toast.notify("ذخیره‌ی تنظیمات ناموفق بود.", "error");
    } else {
      toast.notify("تنظیمات زیرسیستم ذخیره شد.", "success");
      await load();
    }
  };

  // تست اتصال سروری یک کلید
  const runTest = async (cred: Credential) => {
    setTestingId(cred.id);
    setTestResult((prev) => ({ ...prev, [cred.id]: { ok: false, message: "در حال بررسی اتصال به سرور..." } }));
    try {
      const res = await testCredentialConnection(cred.id);
      const latency = "latency_ms" in res ? res.latency_ms : undefined;
      const model = "model" in res ? res.model : undefined;
      const errMsg = "error_message" in res ? res.error_message : "message" in res ? res.message : undefined;
      if (res.ok) {
        setTestResult((prev) => ({
          ...prev,
          [cred.id]: {
            ok: true,
            latency,
            message: `اتصال موفق (${latency ?? 0}ms) — مدل: ${MODEL_FA[model ?? ""] ?? model ?? "پیش‌فرض"}`,
          },
        }));
      } else {
        setTestResult((prev) => ({
          ...prev,
          [cred.id]: {
            ok: false,
            message: `خطای اتصال: ${errMsg || "نامشخص"}`,
          },
        }));
      }
    } catch {
      setTestResult((prev) => ({
        ...prev,
        [cred.id]: { ok: false, message: "عدم پاسخ از سرویس" },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const okCount = tabLogs.filter((l) => l.status === "ok").length;
  const rateLimitCount = tabLogs.filter((l) => l.status === "rate_limited").length;
  const queuedCount = tabQueue.filter((q) => q.status === "queued").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="مدیریت پیشرفته هوش مصنوعی و APIها"
        description="تفکیک کامل اعتبارنامه‌ها از مدل‌ها، ذخیره‌سازی رمزنگاری‌شده در Vault، چرخش Round-Robin اتمیک، صف درخواست‌ها و پشتیبانی از مقیاس بیش از ۱۰۰ کلید."
      />

      {/* تب‌های سه زیرسیستم مستقل */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {SUBS.map((s) => {
            const isSelected = tab === s.key;
            return (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setTab(s.key)}
                className={cn(
                  "chip !min-h-11 px-4 text-[13.5px] transition-all",
                  isSelected && "is-active font-extrabold shadow-sm"
                )}
              >
                <s.icon className="h-4.5 w-4.5" />
                <span>{s.title}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateModal(true)}
            className="btn-primary min-h-10 gap-1.5 px-4 text-[13px]"
          >
            <Plus className="h-4 w-4" />
            افزودن API جدید
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="btn-secondary min-h-10 px-3 text-[13px]"
            title="به‌روزرسانی اطلاعات"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {/* آمار خلاصه زیرسیستم */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MiniStat label="کلیدهای متصل به این زیرسیستم" value={faN(tabCreds.length)} sub="از مجموع کلیدهای فعال پلتفرم" />
        <MiniStat label="درخواست‌های اخیر" value={faN(tabLogs.length)} sub="نمایش ۸۰ لاگ آخر" />
        <MiniStat label="پاسخ‌های موفق" value={faN(okCount)} sub={tabLogs.length ? `${Math.round((okCount / tabLogs.length) * 100)}٪ موفق` : "—"} />
        <MiniStat label="در صف پردازش" value={faN(queuedCount)} sub={rateLimitCount > 0 ? `${faN(rateLimitCount)} مورد Cooldown` : "وضعیت عادی"} />
      </div>

      {/* کارت تنظیمات اختصاصی زیرسیستم */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-3">
          <div>
            <h2 className="text-[16px] font-extrabold text-ink">
              پیکربندی زیرسیستم {SUBS.find((s) => s.key === tab)?.title}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-body">{SUBS.find((s) => s.key === tab)?.hint}</p>
          </div>
          {activeSub && (
            <button
              type="button"
              onClick={() => void saveSubsystem({ is_enabled: !activeSub.is_enabled })}
              disabled={saving}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition-colors",
                activeSub.is_enabled ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-ink/10 text-body"
              )}
            >
              <Power className="h-3.5 w-3.5" />
              {activeSub.is_enabled ? "زیرسیستم فعال است (کلیک برای غیرفعال)" : "زیرسیستم غیرفعال است (کلیک برای فعال)"}
            </button>
          )}
        </div>

        {tab === "assistant" ? (
          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/50 p-4">
            <p className="flex items-center gap-2 text-[13.5px] font-bold text-steel-deep">
              <Sparkles className="h-4.5 w-4.5 text-steel" />
              سیاست انحصاری دستیار هوشمند
            </p>
            <p className="mt-1 text-[13px] leading-7 text-body">
              دستیار هوشمند کاربران منحصراً از مدل <strong className="text-ink">Gemini 4 Live</strong> با پروتکل ارتباط زنده (Live API) استفاده می‌کند. در صورت اتمام ظرفیت یا RateLimit همه‌ی کلیدهای Live، درخواست‌ها در صف قرار می‌گیرند و به هیچ مدل ثانویه‌ای منتقل نمی‌شوند.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <p className="mb-1 text-[13px] font-bold text-ink">استراتژی اجرای مدل‌ها (متوالی، بدون موازی‌کاری)</p>
              <select
                value={activeSub?.execution_strategy ?? "sequential_all"}
                onChange={(e) => void saveSubsystem({ execution_strategy: e.target.value as "sequential_all" | "first_success" })}
                className="input text-[13px]"
              >
                <option value="sequential_all">اجرای متوالی هر ۳ مدل و جمع‌بندی یکپارچه (sequential_all)</option>
                <option value="first_success">توقف پس از اولین پاسخ معتبر (first_success)</option>
              </select>
              <p className="mt-1 text-[12px] text-fog">
                در حالت sequential_all هر مدل خروجی مدل قبلی را دریافت کرده و دیدگاه‌های تکمیلی را ترکیب می‌کند.
              </p>
            </div>
            <div>
              <p className="mb-1 text-[13px] font-bold text-ink">مدت زمان Cooldown پس از RateLimit</p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={activeSub?.cooldown_hours ?? 12}
                  onChange={(e) => void saveSubsystem({ cooldown_hours: Number(e.target.value) || 12 })}
                  className="input max-w-36 text-center text-[13px]"
                />
                <span className="text-[13px] text-body">ساعت (پیش‌فرض: ۱۲ ساعت)</span>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* وضعیت Poolها و موقعیت چرخش Round-Robin */}
      <Card className="p-5">
        <h2 className="mb-3 text-[15.5px] font-extrabold text-ink">Poolهای فعال این زیرسیستم و وضعیت چرخش اتمیک</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tabPools.map((pool) => {
            const rot = rotations.find((r) => r.pool_id === pool.id);
            const poolMembers = members.filter((m) => m.pool_id === pool.id && m.is_active);
            return (
              <div key={pool.id} className="rounded-2xl border border-ink/8 bg-white/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-extrabold text-ink">{pool.display_name}</p>
                  <span className="rounded-full bg-mist px-2.5 py-0.5 text-[11px] font-bold text-steel">
                    {MODEL_FA[pool.model] ?? pool.model}
                  </span>
                </div>
                <div className="mt-3 space-y-1 text-[12.5px] text-body">
                  <p>تعداد کلیدهای متصل: <strong className="text-ink">{faN(poolMembers.length)}</strong></p>
                  <p>موقعیت کنونی کرسر در چرخه: <strong className="text-steel-deep">{rot ? faN(rot.last_position + 1) : "۱"}</strong></p>
                  <p className="text-[11px] text-fog">آخرین چرخش: {faDT(rot?.updated_at ?? null)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* جدول اعتبارنامه‌ها (تفکیک‌شده از مدل) */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-extrabold text-ink">
              فهرست کلیدهای متصل به {SUBS.find((s) => s.key === tab)?.title}
            </h2>
            <p className="mt-0.5 text-[12px] text-fog">
              کلیدها در Supabase Vault ذخیره می‌شوند و هرگز در فرانت‌اند افشا نمی‌شوند.
            </p>
          </div>
          <div className="search max-w-xs">
            <Search className="h-4 w-4 text-fog" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجوی کلید…"
              className="text-[13px]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-right text-[13px]">
            <thead>
              <tr className="border-b border-ink/10 text-body">
                <th className="px-3 py-2 font-bold">نام اعتبارنامه</th>
                <th className="px-3 py-2 font-bold">سرویس‌دهنده</th>
                <th className="px-3 py-2 font-bold">پیش‌نمایش ماسک</th>
                <th className="px-3 py-2 font-bold">سلامت و وضعیت</th>
                <th className="px-3 py-2 font-bold">موفق / خطا / محدودیت</th>
                <th className="px-3 py-2 font-bold">آخرین استفاده</th>
                <th className="px-3 py-2 font-bold">عملیات امن</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/5">
              {tabCreds.map((cred) => {
                const cooling = cred.rate_limited_until && new Date(cred.rate_limited_until).getTime() > Date.now();
                const testInfo = testResult[cred.id];
                return (
                  <tr key={cred.id} className="hover:bg-cream/40">
                    <td className="px-3 py-2.5 font-bold text-ink">
                      {cred.name}
                      {testInfo && (
                        <p
                          className={cn(
                            "mt-1 text-[11px] font-normal leading-5",
                            testInfo.ok ? "text-[#256b5e]" : "text-[#8f322d]"
                          )}
                        >
                          {testInfo.message}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-mist px-2.5 py-0.5 text-[11.5px] font-bold text-ink">
                        {cred.provider === "google" ? "Google AI" : "Groq Org"}
                      </span>
                    </td>
                    <td dir="ltr" className="px-3 py-2.5 font-mono text-xs text-body">
                      {cred.masked_preview || "••••"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                          !cred.is_active
                            ? "bg-ink/10 text-body"
                            : cooling
                            ? "bg-[#fdf3e0] text-[#8a5a14]"
                            : cred.health === "error"
                            ? "bg-[#fbeceb] text-[#8f322d]"
                            : "bg-[#e7f5f0] text-[#256b5e]"
                        )}
                      >
                        {!cred.is_active ? (
                          <XCircle className="h-3 w-3" />
                        ) : cooling ? (
                          <Clock3 className="h-3 w-3" />
                        ) : cred.health === "error" ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {!cred.is_active
                          ? "غیرفعال"
                          : cooling
                          ? `Cooldown تا ${faDT(cred.rate_limited_until)}`
                          : cred.health === "error"
                          ? "خطادار"
                          : "آماده"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-body">
                      <span className="font-semibold text-emerald-600">{faN(cred.total_ok)}</span> /{" "}
                      <span className="font-semibold text-amber-600">{faN(cred.total_errors)}</span> /{" "}
                      <span className="font-semibold text-rose-600">{faN(cred.total_rate_limits)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-fog text-xs">{faDT(cred.last_used_at)}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setKeyModal({ cred, isOpen: true })}
                          className="btn-secondary !min-h-8 gap-1 px-2.5 text-[12px]"
                          title="ثبت کلید اولیه یا چرخش کلید در Vault"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          کلید
                        </button>
                        <button
                          type="button"
                          onClick={() => void runTest(cred)}
                          disabled={testingId === cred.id}
                          className="btn-secondary !min-h-8 gap-1 px-2.5 text-[12px]"
                          title="تست اتصال سروری (مصرف اندک سهمیه)"
                        >
                          {testingId === cred.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          )}
                          تست
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleCredActive(cred)}
                          className={cn(
                            "rounded-full px-2.5 py-1 text-[11.5px] font-bold transition-colors",
                            cred.is_active
                              ? "text-body hover:bg-mist"
                              : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          )}
                        >
                          {cred.is_active ? "خاموش" : "روشن"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {tabCreds.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-body">
                    هیچ کلیدی برای این زیرسیستم یافت نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* وضعیت صف درخواست‌های AI (بدون نمایش فیلد محرمانه payload) */}
      <Card className="p-5">
        <h2 className="mb-2 text-[15.5px] font-extrabold text-ink">
          صف درخواست‌های در انتظار ({faN(tabQueue.length)})
        </h2>
        <p className="mb-3 text-[12px] text-fog">
          محتوای درخواست کاربران (payload) به دلایل امنیتی در پنل ادمین نمایش داده نمی‌شود. فقط وضعیت، تعداد تلاش و زمان پردازش در دسترس است.
        </p>
        {tabQueue.length === 0 ? (
          <p className="rounded-2xl bg-cream p-4 text-center text-[13px] text-body">
            در حال حاضر هیچ درخواستی در صف این زیرسیستم نیست.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-[12.5px]">
              <thead>
                <tr className="border-b border-ink/8 text-body">
                  <th className="py-2">شناسه</th>
                  <th className="py-2">وضعیت</th>
                  <th className="py-2">تعداد تلاش</th>
                  <th className="py-2">آخرین خطا</th>
                  <th className="py-2">زمان ثبت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/5">
                {tabQueue.map((q) => (
                  <tr key={q.id}>
                    <td dir="ltr" className="py-2 font-mono text-xs">{q.id.slice(0, 8)}…</td>
                    <td className="py-2">
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-700">
                        {q.status}
                      </span>
                    </td>
                    <td className="py-2">{faN(q.attempts)}</td>
                    <td className="py-2 text-rose-600">{q.last_error || "—"}</td>
                    <td className="py-2 text-fog">{faDT(q.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* مدال ثبت/تعویض کلید در Vault */}
      {keyModal.isOpen && keyModal.cred && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-3xl border border-white/90 bg-white p-6 shadow-pop">
            <h3 className="text-lg font-extrabold text-ink">
              ثبت یا چرخش کلید API: {keyModal.cred.name}
            </h3>
            <p className="mt-1 text-[13px] leading-6 text-body">
              کلید مستقیماً توسط RPC سمت سرور در <strong className="text-ink">Supabase Vault</strong> ذخیره خواهد شد و دیگر از طریق مرورگر قابل بازیابی نخواهد بود.
            </p>
            <form onSubmit={handleRotateKey} className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">مقدار API Key *</span>
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={inputKey}
                  onChange={(e) => setInputKey(e.target.value)}
                  placeholder="AIzaSy... یا gsk_..."
                  className="input font-mono text-[13px]"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setInputKey("");
                    setKeyModal({ cred: null, isOpen: false });
                  }}
                  className="btn-secondary min-h-10 px-4 text-[13px]"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={keySaving || !inputKey.trim()}
                  className="btn-primary min-h-10 px-5 text-[13px] disabled:opacity-50"
                >
                  {keySaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "ذخیره در Vault"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* مدال افزودن Credential جدید */}
      {createModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-3xl border border-white/90 bg-white p-6 shadow-pop">
            <h3 className="text-lg font-extrabold text-ink">افزودن اعتبارنامه جدید</h3>
            <p className="mt-1 text-[13px] leading-6 text-body">
              یک کلید جدید به سامانه اضافه کنید. این کلید می‌تواند به یک یا چند Pool از زیرسیستم‌های مختلف متصل شود.
            </p>
            <form onSubmit={handleCreateCredential} className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">نام شناسایی API *</span>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  placeholder="مثلاً: Google AI Studio #9"
                  className="input text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">سرویس‌دهنده *</span>
                <select
                  value={createForm.provider}
                  onChange={(e) =>
                    setCreateForm({
                      ...createForm,
                      provider: e.target.value as "google" | "groq",
                      pool_ids: [],
                    })
                  }
                  className="input text-[13px]"
                >
                  <option value="google">Google AI Studio</option>
                  <option value="groq">Groq Organization</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">مقدار API Key *</span>
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={createForm.api_key}
                  onChange={(e) => setCreateForm({ ...createForm, api_key: e.target.value })}
                  placeholder="کلید را اینجا وارد کنید…"
                  className="input font-mono text-[13px]"
                />
              </label>
              <div>
                <span className="mb-1 block text-[13px] font-bold text-ink">اتصال اولیه به Poolها (اختیاری)</span>
                <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto rounded-xl border border-ink/8 p-2">
                  {pools
                    .filter((p) => p.provider === createForm.provider)
                    .map((p) => {
                      const checked = createForm.pool_ids.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-[12.5px] hover:bg-mist"
                        >
                          <span>{p.display_name} <span className="text-fog">({p.subsystem_key})</span></span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...createForm.pool_ids, p.id]
                                : createForm.pool_ids.filter((id) => id !== p.id);
                              setCreateForm({ ...createForm, pool_ids: next });
                            }}
                            className="h-4 w-4 accent-steel"
                          />
                        </label>
                      );
                    })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModal(false)}
                  className="btn-secondary min-h-10 px-4 text-[13px]"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={keySaving || !createForm.name.trim() || !createForm.api_key.trim()}
                  className="btn-primary min-h-10 px-5 text-[13px] disabled:opacity-50"
                >
                  {keySaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "ثبت و ذخیره در Vault"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
