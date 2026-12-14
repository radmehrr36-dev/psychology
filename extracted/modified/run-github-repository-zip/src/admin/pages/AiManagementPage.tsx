import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertTriangle, ArrowDown, ArrowUp, Bot, CheckCircle2, Clock3, FlaskConical, KeyRound, LifeBuoy, Link2, Loader2, MessagesSquare,
  Play, Plus, Power, RefreshCw, Search, ShieldCheck, Unlink, X, XCircle,
} from "lucide-react";
import { backend } from "../../lib/backend";
import { adminProcessQueue, adminQueueAction, adminQueueStatus, adminTestCredential, type CredentialTestResult, type QueueRow } from "../../lib/ai";
import { Card, PageHeader, useToast } from "../ui";
import { cn } from "../../utils/cn";

/* ───────── قرارداد واقعی دیتابیس ───────── */
type SubKey = "assistant" | "test_interpret" | "ai_counsel" | "support";
const SUBS: Array<{ key: SubKey; title: string; icon: typeof Bot; hint: string }> = [
  { key: "assistant", title: "دستیار هوشمند", icon: Bot, hint: "انحصاراً Gemini 4 Live (gemini-4-live) — بدون هیچ مدل جایگزین؛ در نبود کلید سالم، درخواست صف می‌شود." },
  { key: "test_interpret", title: "تفسیر آزمون‌ها", icon: FlaskConical, hint: "gemini-3.5-flash-lite · openai/gpt-oss-120b · openai/gpt-oss-20b — اجرای ترتیبی، هرگز موازی." },
  { key: "ai_counsel", title: "مشاوره هوش مصنوعی", icon: MessagesSquare, hint: "همان خانواده‌ی مدل‌ها با Poolها، چرخش، سهمیه و صف کاملاً مستقل." },
  { key: "support", title: "پشتیبانی هوشمند", icon: LifeBuoy, hint: "gemini-3.5-flash-lite · openai/gpt-oss-120b — پاسخ‌گویی خودکار پشتیبانی با Pool، چرخش و سهمیه‌ی مستقل." },
];
const SUB_FA: Record<string, string> = { assistant: "دستیار", test_interpret: "تفسیر", ai_counsel: "مشاوره", support: "پشتیبانی" };
/** ستون‌های مجاز نمایش؛ secret_id هرگز از مرورگر خوانده نمی‌شود */
const CRED_COLUMNS = "id,name,provider,masked_preview,is_active,health,consec_errors,rate_limited_until,last_used_at,last_error_at,last_error,total_requests,total_ok,total_errors,total_rate_limits,created_at,updated_at";

interface Subsystem extends Record<string, unknown> {
  key: string;
  display_name?: string;
  is_enabled: boolean;
  execution_order: unknown;
  execution_strategy?: string;
  cooldown_hours?: number;
}
interface Pool { id: string; subsystem_key: string; provider: string; model: string; display_name?: string | null; is_active: boolean }
interface Credential {
  id: string; name: string; provider: string; masked_preview: string | null; is_active: boolean; health: string | null;
  consec_errors: number; rate_limited_until: string | null; last_used_at: string | null; last_error_at: string | null; last_error: string | null;
  total_requests: number; total_ok: number; total_errors: number; total_rate_limits: number; created_at: string; updated_at: string;
}
interface Member { id: string; pool_id: string; credential_id: string; sort_order: number; is_active?: boolean }
interface Rotation extends Record<string, unknown> { pool_id: string; updated_at?: string }
interface LogRow { id: string; subsystem_key: string; pool_id: string | null; credential_id: string | null; model: string | null; status: string; latency_ms: number | null; error_code: string | null; created_at: string }
interface PromptRow extends Record<string, unknown> { id: string; subsystem_key: string; version: number; is_active: boolean }

const PROVIDER_FA: Record<string, string> = { google: "Google AI Studio", groq: "Groq" };
const LIMIT_LABELS: Record<string, string> = {
  user_hourly_limit: "سقف درخواست هر کاربر در ساعت", user_daily_limit: "سقف درخواست هر کاربر در روز",
  hourly_limit: "سقف ساعتی هر کاربر", daily_limit: "سقف روزانه‌ی هر کاربر",
  per_user_hourly_limit: "سقف ساعتی هر کاربر", per_user_daily_limit: "سقف روزانه‌ی هر کاربر",
  user_limit_per_hour: "سقف ساعتی هر کاربر", user_limit_per_day: "سقف روزانه‌ی هر کاربر",
  max_retries: "حداکثر تلاش مجدد خطای شبکه", cooldown_hours: "مدت Cooldown پس از RateLimit (ساعت)",
};
const faN = (n: number | null | undefined) => (n ?? 0).toLocaleString("fa-IR");
const faDT = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const poolLabel = (p: Pool | undefined) => (p ? p.display_name || `${p.subsystem_key} · ${p.model}` : "—");
const isPlaceholder = (c: Credential) => !c.masked_preview || /تنظیم|placeholder|not.?set|^•+$/i.test(c.masked_preview);
const PAGE_SIZE = 20;

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-ink/40" onClick={onClose} aria-hidden="true" />
      <div className="liquid-surface liquid-surface--modal relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-extrabold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-mist" aria-label="بستن"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "err" }) {
  return (
    <div className="rounded-2xl border border-ink/8 bg-white/80 p-4">
      <p className="text-[12.5px] font-semibold text-body">{label}</p>
      <p className={cn("mt-1 text-2xl font-black", tone === "ok" ? "text-[#256b5e]" : tone === "warn" ? "text-[#8a5a14]" : tone === "err" ? "text-[#a33a34]" : "text-ink")}>{value}</p>
    </div>
  );
}

export function AiManagementPage() {
  const { notify } = useToast();
  const [tab, setTab] = useState<SubKey>("assistant");
  const [subs, setSubs] = useState<Subsystem[]>([]);
  const [pools, setPools] = useState<Pool[]>([]);
  const [creds, setCreds] = useState<Credential[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [rotations, setRotations] = useState<Rotation[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [prompts, setPrompts] = useState<PromptRow[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [queueNote, setQueueNote] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ total: number | null; ok: number | null; rl: number | null; err: number | null }>({ total: null, ok: null, rl: null, err: null });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // تنظیمات قابل ویرایش زیرسیستم
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [orderDraft, setOrderDraft] = useState<string[]>([]);
  const [promptDraft, setPromptDraft] = useState("");

  // فهرست اعتبارنامه‌ها
  const [query, setQuery] = useState("");
  const [onlyLinked, setOnlyLinked] = useState(true);
  const [page, setPage] = useState(0);

  // مودال‌ها
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", provider: "google", apiKey: "", poolIds: [] as string[] });
  const [keyTarget, setKeyTarget] = useState<Credential | null>(null);
  const [keyValue, setKeyValue] = useState("");
  const [poolsTarget, setPoolsTarget] = useState<Credential | null>(null);
  const [testTarget, setTestTarget] = useState<Credential | null>(null);
  const [testPool, setTestPool] = useState("");
  const [testResult, setTestResult] = useState<CredentialTestResult | null>(null);
  const [poolForm, setPoolForm] = useState({ open: false, provider: "google", model: "", name: "" });

  const loadQueue = useCallback(async () => {
    const r = await adminQueueStatus();
    if (r.ok) {
      setQueue(r.queue);
      setQueueNote(null);
    } else {
      setQueue([]);
      setQueueNote(r.status === 403 ? "مجوز مشاهده‌ی صف را ندارید." : `وضعیت صف از درگاه دریافت نشد: ${r.message}`);
    }
  }, []);

  const load = useCallback(async () => {
    if (!backend) return;
    setLoading(true);
    const [s, p, c, m, r, l, pr] = await Promise.all([
      backend.from("ai_subsystems").select("*").order("key"),
      backend.from("ai_pools").select("*"),
      backend.from("ai_credentials").select(CRED_COLUMNS).order("provider").order("name"),
      backend.from("ai_pool_members").select("*").order("sort_order"),
      backend.from("ai_rotation_state").select("*"),
      backend.from("ai_request_logs").select("id,subsystem_key,pool_id,credential_id,model,status,latency_ms,error_code,created_at").order("created_at", { ascending: false }).limit(200),
      backend.from("ai_prompts").select("*").order("version", { ascending: false }),
    ]);
    const firstErr = s.error ?? p.error ?? c.error ?? m.error;
    if (firstErr) {
      setLoadError(/permission|row-level|42501/i.test(firstErr.message) ? "مجوز مشاهده‌ی تنظیمات هوش مصنوعی را ندارید." : "دریافت اطلاعات مدیریت AI ناموفق بود. اتصال و ساختار دیتابیس را بررسی کنید.");
    } else {
      setLoadError(null);
      setSubs((s.data ?? []) as Subsystem[]);
      setPools((p.data ?? []) as Pool[]);
      setCreds((c.data ?? []) as unknown as Credential[]);
      setMembers((m.data ?? []) as Member[]);
      setRotations((r.data ?? []) as Rotation[]);
      setLogs((l.data ?? []) as LogRow[]);
      setPrompts((pr.data ?? []) as PromptRow[]);
    }
    setLoading(false);
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    void load();
  }, [load]);

  const sub = subs.find((x) => x.key === tab) ?? null;
  const tabPools = useMemo(() => pools.filter((p) => p.subsystem_key === tab), [pools, tab]);
  const tabPoolIds = useMemo(() => new Set(tabPools.map((p) => p.id)), [tabPools]);

  // آمار واقعی ۲۴ ساعت اخیر (شمارش دقیق از دیتابیس)
  useEffect(() => {
    if (!backend) return;
    const db = backend;
    const since = new Date(Date.now() - 86400_000).toISOString();
    const head = (status?: string) => {
      let q = db.from("ai_request_logs").select("id", { count: "exact", head: true }).eq("subsystem_key", tab).gte("created_at", since);
      if (status) q = q.eq("status", status);
      return q.then((r) => (r.error ? null : r.count ?? 0));
    };
    void Promise.all([head(), head("ok"), head("rate_limited"), head("error")]).then(([total, ok, rl, err]) => setCounts({ total, ok, rl, err }));
  }, [tab, logs]);

  // همگام‌سازی پیش‌نویس تنظیمات با تب
  useEffect(() => {
    if (!sub) return;
    const d: Record<string, unknown> = { is_enabled: sub.is_enabled };
    if ("execution_strategy" in sub) d.execution_strategy = sub.execution_strategy;
    for (const [k, v] of Object.entries(sub)) if (typeof v === "number" && (k in LIMIT_LABELS || /limit|quota/i.test(k))) d[k] = v;
    setDraft(d);
    setOrderDraft(Array.isArray(sub.execution_order) ? (sub.execution_order as unknown[]).map(String) : []);
    const active = prompts.find((x) => x.subsystem_key === tab && x.is_active);
    setPromptDraft(String(active?.content ?? active?.prompt ?? active?.body ?? ""));
    setPage(0);
  }, [sub, prompts, tab]);

  const linkedCredIds = useMemo(() => new Set(members.filter((m) => tabPoolIds.has(m.pool_id)).map((m) => m.credential_id)), [members, tabPoolIds]);
  const filteredCreds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return creds.filter((c) => (!onlyLinked || linkedCredIds.has(c.id)) && (!q || `${c.name} ${c.provider} ${c.masked_preview ?? ""}`.toLowerCase().includes(q)));
  }, [creds, onlyLinked, linkedCredIds, query]);
  const pageCreds = filteredCreds.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(filteredCreds.length / PAGE_SIZE));

  const tabQueue = queue.filter((x) => x.subsystem_key === tab);
  const tabLogs = logs.filter((l) => l.subsystem_key === tab).slice(0, 30);
  const credName = (id: string | null) => creds.find((c) => c.id === id)?.name ?? "—";
  const orderKeyLabel = (k: string) => {
    const p = tabPools.find((x) => x.id === k || x.model === k);
    return p ? `${poolLabel(p)} (${p.model})` : k;
  };

  /* ───────── عملیات ───────── */
  const saveSettings = async () => {
    if (!backend || !sub) return;
    for (const [k, v] of Object.entries(draft)) {
      if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) return notify(`مقدار «${LIMIT_LABELS[k] ?? k}» نامعتبر است.`, "error");
    }
    if (tab === "assistant" && orderDraft.length > 0 && orderDraft.some((k) => !tabPools.find((p) => (p.id === k || p.model === k) && /live/i.test(p.model)))) {
      return notify("ترتیب دستیار فقط می‌تواند شامل Pool مدل Gemini Live باشد.", "error");
    }
    setBusy("settings");
    const { error } = await backend.from("ai_subsystems").update({ ...draft, execution_order: orderDraft }).eq("key", tab);
    setBusy(null);
    if (error) return notify("ذخیره‌ی تنظیمات ناموفق بود.", "error");
    notify("تنظیمات زیرسیستم ذخیره شد.");
    await load();
  };

  const moveOrder = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= orderDraft.length) return;
    const next = [...orderDraft];
    [next[i], next[j]] = [next[j], next[i]];
    setOrderDraft(next);
  };

  const createCredential = async (e: FormEvent) => {
    e.preventDefault();
    if (!backend) return;
    if (createForm.name.trim().length < 2) return notify("نام اعتبارنامه حداقل ۲ حرف است.", "error");
    if (createForm.apiKey.trim().length < 10) return notify("کلید API واردشده معتبر به نظر نمی‌رسد.", "error");
    setBusy("create");
    const { error } = await backend.rpc("ai_admin_create_credential", {
      p_name: createForm.name.trim(), p_provider: createForm.provider, p_api_key: createForm.apiKey.trim(), p_pool_ids: createForm.poolIds,
    });
    // پاک‌کردن فوری کلید از حافظه‌ی فرم — چه موفق چه ناموفق
    setCreateForm((f) => ({ ...f, apiKey: "" }));
    setBusy(null);
    if (error) return notify("ثبت اعتبارنامه ناموفق بود؛ نام تکراری، سرویس‌دهنده یا Poolهای انتخاب‌شده را بررسی کنید.", "error");
    setCreateOpen(false);
    setCreateForm({ name: "", provider: "google", apiKey: "", poolIds: [] });
    notify("اعتبارنامه ثبت و کلید در Vault ذخیره شد.");
    await load();
  };

  const createPool = async (e: FormEvent) => {
    e.preventDefault();
    if (!backend) return;
    const model = poolForm.model.trim();
    if (model.length < 3) return notify("شناسه‌ی مدل را وارد کنید (مثلاً gemini-3.5-flash-lite).", "error");
    setBusy("pool");
    const { error } = await backend.rpc("ai_admin_create_pool", {
      p_subsystem: tab, p_provider: poolForm.provider, p_model: model,
      p_name: poolForm.name.trim() || `${poolForm.provider} / ${model}`,
    });
    setBusy(null);
    if (error) return notify("ثبت Pool ناموفق بود؛ ممکن است همین ترکیب سرویس‌دهنده و مدل از قبل برای این زیرسیستم ثبت شده باشد.", "error");
    setPoolForm({ open: false, provider: "google", model: "", name: "" });
    notify("Pool ثبت شد؛ اکنون اعتبارنامه‌ی سازگار را به آن متصل کنید.");
    await load();
  };

  const rotateSecret = async (e: FormEvent) => {
    e.preventDefault();
    if (!backend || !keyTarget) return;
    if (keyValue.trim().length < 10) return notify("کلید API واردشده معتبر به نظر نمی‌رسد.", "error");
    setBusy("rotate");
    const { error } = await backend.rpc("ai_admin_rotate_credential_secret", { p_credential_id: keyTarget.id, p_api_key: keyValue.trim() });
    setKeyValue("");
    setBusy(null);
    if (error) return notify("ثبت کلید ناموفق بود.", "error");
    notify(isPlaceholder(keyTarget) ? "کلید اولیه ثبت شد." : "کلید جایگزین شد؛ کلید قبلی دیگر استفاده نمی‌شود.");
    setKeyTarget(null);
    await load();
  };

  const toggleActive = async (c: Credential) => {
    if (!backend) return;
    setBusy(c.id);
    const { error } = await backend.from("ai_credentials").update({ is_active: !c.is_active }).eq("id", c.id);
    setBusy(null);
    if (error) return notify("تغییر وضعیت ناموفق بود.", "error");
    notify(c.is_active ? "اعتبارنامه از چرخه‌ی استفاده خارج شد." : "اعتبارنامه فعال شد.");
    await load();
  };

  const attach = async (credentialId: string, poolId: string) => {
    if (!backend) return;
    const max = Math.max(0, ...members.filter((m) => m.pool_id === poolId).map((m) => m.sort_order ?? 0));
    const { error } = await backend.from("ai_pool_members").insert({ pool_id: poolId, credential_id: credentialId, sort_order: max + 1 });
    if (error) return notify("اتصال به Pool ناموفق بود.", "error");
    await load();
  };

  const detach = async (memberId: string) => {
    if (!backend || !window.confirm("این اعتبارنامه از این Pool جدا شود؟ سابقه‌ی گزارش‌ها حفظ می‌شود.")) return;
    const { error } = await backend.from("ai_pool_members").delete().eq("id", memberId);
    if (error) return notify("جداسازی ناموفق بود.", "error");
    await load();
  };

  const reorderMember = async (poolId: string, index: number, dir: -1 | 1) => {
    if (!backend) return;
    const list = members.filter((m) => m.pool_id === poolId).sort((a, b) => a.sort_order - b.sort_order);
    const j = index + dir;
    if (j < 0 || j >= list.length) return;
    [list[index], list[j]] = [list[j], list[index]];
    setBusy(`ord-${poolId}`);
    // بازشماره‌گذاری ۱..n تا ترتیب یکتا و پایدار بماند
    for (let i = 0; i < list.length; i++) {
      if (list[i].sort_order !== i + 1) {
        const { error } = await backend.from("ai_pool_members").update({ sort_order: i + 1 }).eq("id", list[i].id);
        if (error) {
          setBusy(null);
          return notify("تغییر ترتیب ناموفق بود.", "error");
        }
      }
    }
    setBusy(null);
    await load();
  };

  const runTest = async () => {
    if (!testTarget || !testPool) return;
    setBusy("test");
    setTestResult(null);
    const r = await adminTestCredential(testTarget.id, testPool);
    setBusy(null);
    setTestResult(r);
  };

  const queueAct = async (action: "queue_retry" | "queue_expire", id: string) => {
    setBusy(id);
    const r = await adminQueueAction(action, id);
    setBusy(null);
    if (!r.ok) return notify(r.message ?? "عملیات صف ناموفق بود.", "error");
    notify(action === "queue_retry" ? "درخواست برای تلاش مجدد زمان‌بندی شد." : "درخواست منقضی شد.");
    await loadQueue();
  };

  const processQueue = async () => {
    setBusy("process");
    const r = await adminProcessQueue(10);
    setBusy(null);
    if (!r.ok) return notify(r.message ?? "پردازش صف ناموفق بود.", "error");
    const s = r.summary;
    notify(`پردازش ترتیبی: ${faN(s.processed)} مورد · موفق ${faN(s.done)} · بازگشت به صف ${faN(s.requeued)} · منقضی ${faN(s.expired)} · ناموفق ${faN(s.failed)}`);
    await load();
  };

  const savePrompt = async () => {
    if (!backend) return;
    const content = promptDraft.trim();
    if (content.length < 10) return notify("پرامپت سیستمی حداقل ۱۰ حرف است.", "error");
    setBusy("prompt");
    const current = prompts.filter((x) => x.subsystem_key === tab);
    const nextVersion = Math.max(0, ...current.map((x) => Number(x.version) || 0)) + 1;
    const { error } = await backend.from("ai_prompts").insert({ subsystem_key: tab, name: "system", content, version: nextVersion, is_active: true });
    if (error) {
      setBusy(null);
      return notify("ثبت نسخه‌ی جدید پرامپت ناموفق بود (ساختار جدول ai_prompts را بررسی کنید).", "error");
    }
    const olds = current.filter((x) => x.is_active).map((x) => x.id);
    if (olds.length > 0) await backend.from("ai_prompts").update({ is_active: false }).in("id", olds);
    setBusy(null);
    notify(`نسخه‌ی ${faN(nextVersion)} پرامپت فعال شد.`);
    await load();
  };

  /* ───────── نمایش ───────── */
  if (loading) return <div className="flex items-center gap-2 py-10 text-body"><Loader2 className="h-5 w-5 animate-spin" />دریافت وضعیت هوش مصنوعی…</div>;
  if (loadError) {
    return (
      <Card className="p-6">
        <p className="flex items-center gap-2 font-extrabold text-[#8a5a14]"><AlertTriangle className="h-5 w-5" />{loadError}</p>
        <button type="button" onClick={() => void load()} className="btn-secondary mt-4 min-h-10 px-5 text-[13.5px]"><RefreshCw className="h-4 w-4" />تلاش مجدد</button>
      </Card>
    );
  }

  const tabSub = SUBS.find((s) => s.key === tab)!;
  const limitKeys = Object.keys(draft).filter((k) => typeof draft[k] === "number");
  const compatiblePools = (provider: string) => pools.filter((p) => p.provider === provider);

  return (
    <div className="space-y-5">
      <PageHeader title="مدیریت هوش مصنوعی و APIها" description="سه زیرسیستم مستقل؛ هر کلید فقط در Vault ذخیره می‌شود و می‌تواند در چند Pool با مدل‌های متفاوت استفاده شود. چرخش هر Pool مستقل و در دیتابیس است. کلید کامل هرگز نمایش داده نمی‌شود." />

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="زیرسیستم‌ها">
        {SUBS.map((s) => {
          const en = subs.find((x) => x.key === s.key)?.is_enabled;
          return (
            <button key={s.key} type="button" role="tab" aria-selected={tab === s.key} onClick={() => setTab(s.key)} className={cn("chip !min-h-11 text-[13.5px]", tab === s.key && "is-active")}>
              <s.icon className="h-4 w-4" />{s.title}
              <span className={cn("h-2 w-2 rounded-full", en ? "bg-emerald-500" : "bg-ink/25")} title={en ? "فعال" : "غیرفعال"} />
            </button>
          );
        })}
        <button type="button" onClick={() => void load()} className="btn-secondary min-h-11 px-4 text-[13px]"><RefreshCw className="h-4 w-4" />به‌روزرسانی</button>
      </div>
      <p className="text-[12.5px] text-body">{tabSub.hint}</p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Mini label="درخواست‌های ۲۴ ساعت" value={counts.total === null ? "ناموجود" : faN(counts.total)} />
        <Mini label="موفق" value={counts.ok === null ? "ناموجود" : faN(counts.ok)} tone="ok" />
        <Mini label="RateLimit" value={counts.rl === null ? "ناموجود" : faN(counts.rl)} tone="warn" />
        <Mini label="خطا" value={counts.err === null ? "ناموجود" : faN(counts.err)} tone="err" />
        <Mini label="در صف" value={queueNote ? "ناموجود" : faN(tabQueue.filter((x) => x.status === "queued").length)} />
      </div>

      {/* ───── تنظیمات زیرسیستم ───── */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-ink">تنظیمات {tabSub.title}</h2>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white/80 px-3 py-2 text-[13px] font-bold text-ink">
            <Power className={cn("h-4 w-4", draft.is_enabled ? "text-[#256b5e]" : "text-body")} />زیرسیستم فعال
            <input type="checkbox" checked={Boolean(draft.is_enabled)} onChange={(e) => setDraft({ ...draft, is_enabled: e.target.checked })} className="h-4 w-4 accent-steel" />
          </label>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-[13px] font-bold text-ink">ترتیب اجرای مدل‌ها (execution_order)</p>
            <ol className="space-y-1.5">
              {orderDraft.map((k, i) => (
                <li key={`${k}-${i}`} className="flex items-center justify-between gap-2 rounded-xl bg-cream px-3 py-2 text-[12.5px]">
                  <span className="font-bold text-ink">{(i + 1).toLocaleString("fa-IR")}. {orderKeyLabel(k)}</span>
                  <span className="flex gap-1">
                    <button type="button" onClick={() => moveOrder(i, -1)} aria-label="بالا" className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => moveOrder(i, 1)} aria-label="پایین" className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => setOrderDraft(orderDraft.filter((_, j) => j !== i))} aria-label="حذف از ترتیب" className="flex h-7 w-7 items-center justify-center rounded-lg text-[#a33a34] hover:bg-white"><X className="h-3.5 w-3.5" /></button>
                  </span>
                </li>
              ))}
              {orderDraft.length === 0 && <li className="rounded-xl bg-cream px-3 py-2 text-[12.5px] text-body">ترتیبی تعریف نشده؛ هیچ مدلی اجرا نخواهد شد.</li>}
            </ol>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {tabPools.filter((p) => !orderDraft.includes(p.model) && !orderDraft.includes(p.id)).map((p) => (
                <button key={p.id} type="button" onClick={() => setOrderDraft([...orderDraft, p.model])} className="chip !min-h-8 text-[12px]"><Plus className="h-3 w-3" />{p.model}</button>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            {"execution_strategy" in draft && tab !== "assistant" && (
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">استراتژی اجرا (همیشه ترتیبی)</span>
                <select value={String(draft.execution_strategy ?? "sequential_all")} onChange={(e) => setDraft({ ...draft, execution_strategy: e.target.value })} className="input">
                  <option value="sequential_all">sequential_all — همه‌ی مدل‌ها به‌ترتیب؛ مدل آخر جمع‌بندی نهایی می‌دهد</option>
                  <option value="first_success">first_success — توقف پس از اولین پاسخ معتبر</option>
                </select>
              </label>
            )}
            {tab === "assistant" && <p className="rounded-xl bg-cream px-3 py-2 text-[12.5px] text-body">دستیار فقط از Gemini Live استفاده می‌کند؛ استراتژی چندمدلی برای آن اعمال نمی‌شود.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {limitKeys.map((k) => (
                <label key={k} className="block">
                  <span className="mb-1 block text-[12.5px] font-bold text-ink">{LIMIT_LABELS[k] ?? k}</span>
                  <input type="number" min={0} value={Number(draft[k])} onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })} className="input" />
                </label>
              ))}
            </div>
            {!limitKeys.some((k) => /hour|day|daily/i.test(k)) && (
              <p className="rounded-xl bg-[#fdf6e8] px-3 py-2 text-[12px] leading-6 text-[#8a5a14]">ستون سقف مصرف کاربر (ساعتی/روزانه) در ai_subsystems یافت نشد؛ محدودیت فعلاً از تنظیمات ai_consume_user_quota در دیتابیس اعمال می‌شود.</p>
            )}
          </div>
        </div>
        <button type="button" onClick={() => void saveSettings()} disabled={busy === "settings"} className="btn-primary mt-4 min-h-10 px-6 text-[13.5px] disabled:opacity-60">
          {busy === "settings" && <Loader2 className="h-4 w-4 animate-spin" />}ذخیره‌ی تنظیمات
        </button>
      </Card>

      {/* ───── Poolها و چرخش ───── */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-ink">Poolهای این زیرسیستم و ترتیب چرخش</h2>
          <button type="button" onClick={() => setPoolForm({ ...poolForm, open: !poolForm.open })} className="btn-secondary min-h-9 px-3 text-[12.5px]">
            <Plus className="h-3.5 w-3.5" />افزودن Pool
          </button>
        </div>
        {poolForm.open && (
          <form onSubmit={(e) => void createPool(e)} className="mb-3 grid gap-2 rounded-2xl border border-ink/8 bg-cream p-3 sm:grid-cols-[8rem_1fr_1fr_auto]">
            <select value={poolForm.provider} onChange={(e) => setPoolForm({ ...poolForm, provider: e.target.value })} className="input" aria-label="سرویس‌دهنده‌ی Pool">
              <option value="google">Google AI Studio</option>
              <option value="groq">Groq</option>
            </select>
            <input value={poolForm.model} onChange={(e) => setPoolForm({ ...poolForm, model: e.target.value })} placeholder="شناسه‌ی مدل، مثلاً gemini-3.5-flash-lite" className="input" dir="ltr" aria-label="مدل" />
            <input value={poolForm.name} onChange={(e) => setPoolForm({ ...poolForm, name: e.target.value })} placeholder="نام نمایشی (اختیاری)" className="input" aria-label="نام نمایشی" />
            <button type="submit" disabled={busy === "pool"} className="btn-primary min-h-10 px-4 text-[13px] disabled:opacity-60">
              {busy === "pool" && <Loader2 className="h-4 w-4 animate-spin" />}ثبت
            </button>
          </form>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tabPools.map((p) => {
            const list = members.filter((m) => m.pool_id === p.id).sort((a, b) => a.sort_order - b.sort_order);
            const rot = rotations.find((r) => r.pool_id === p.id);
            const cursorCred = (rot?.last_credential_id ?? rot?.current_credential_id ?? null) as string | null;
            const cursorPos = typeof rot?.last_position === "number" ? (rot.last_position as number) : null;
            return (
              <div key={p.id} className="rounded-2xl border border-ink/8 bg-white/75 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-extrabold text-ink">{poolLabel(p)}</p>
                    <p dir="ltr" className="text-right text-[12px] text-body">{PROVIDER_FA[p.provider] ?? p.provider} · {p.model}</p>
                  </div>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-bold", p.is_active ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-ink/8 text-body")}>{p.is_active ? "فعال" : "غیرفعال"}</span>
                </div>
                <p className="mt-1 text-[11.5px] text-fog">آخرین چرخش: {faDT(rot?.updated_at ?? null)} · {faN(list.length)} اعتبارنامه‌ی متصل</p>
                <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
                  {list.map((m, idx) => {
                    const c = creds.find((x) => x.id === m.credential_id);
                    if (!c) return null;
                    const cooling = c.rate_limited_until && new Date(c.rate_limited_until).getTime() > Date.now();
                    const isCursor = cursorCred ? cursorCred === c.id : cursorPos === idx;
                    return (
                      <li key={m.id} className={cn("flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px]", isCursor ? "bg-steel/12 ring-1 ring-steel/30" : "bg-cream")}>
                        <span className="min-w-0 truncate">
                          <strong className="text-ink">{idx + 1}. {c.name}</strong>
                          {!c.is_active && <span className="mr-1 text-body">· غیرفعال</span>}
                          {cooling && <span className="mr-1 font-bold text-[#8a5a14]">· Cooldown</span>}
                          {isCursor && <span className="mr-1 font-bold text-steel-deep">· آخرین استفاده</span>}
                        </span>
                        <span className="flex shrink-0 items-center gap-0.5">
                          <button type="button" disabled={busy === `ord-${p.id}`} onClick={() => void reorderMember(p.id, idx, -1)} aria-label="انتقال به بالا" className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-white"><ArrowUp className="h-3 w-3" /></button>
                          <button type="button" disabled={busy === `ord-${p.id}`} onClick={() => void reorderMember(p.id, idx, 1)} aria-label="انتقال به پایین" className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-white"><ArrowDown className="h-3 w-3" /></button>
                          <button type="button" onClick={() => void detach(m.id)} aria-label="جداکردن از Pool" className="flex h-6 w-6 items-center justify-center rounded-md text-[#a33a34] hover:bg-white"><Unlink className="h-3 w-3" /></button>
                        </span>
                      </li>
                    );
                  })}
                  {list.length === 0 && <li className="text-[12px] text-body">اعتبارنامه‌ای متصل نیست.</li>}
                </ul>
              </div>
            );
          })}
          {tabPools.length === 0 && <p className="text-[13px] text-body">Poolی برای این زیرسیستم ثبت نشده است.</p>}
        </div>
      </Card>

      {/* ───── اعتبارنامه‌ها ───── */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-ink">اعتبارنامه‌ها <span className="text-[12.5px] font-semibold text-body">({faN(filteredCreds.length)} از {faN(creds.length)})</span></h2>
          <button type="button" onClick={() => { setCreateForm({ name: "", provider: tab === "assistant" ? "google" : "google", apiKey: "", poolIds: [] }); setCreateOpen(true); }} className="btn-primary min-h-10 px-4 text-[13px]"><Plus className="h-4 w-4" />افزودن اعتبارنامه</button>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="search min-w-56 flex-1 !min-h-11">
            <Search className="h-4 w-4 shrink-0 text-fog" />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="جست‌وجوی نام یا سرویس‌دهنده…" aria-label="جست‌وجوی اعتبارنامه" />
          </div>
          <label className="flex items-center gap-2 text-[13px] font-bold text-ink">
            <input type="checkbox" checked={onlyLinked} onChange={(e) => { setOnlyLinked(e.target.checked); setPage(0); }} className="h-4 w-4 accent-steel" />فقط متصل به این زیرسیستم
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[62rem] text-right text-[12.5px]">
            <thead>
              <tr className="border-b border-ink/10 text-body">
                {["نام / سرویس‌دهنده", "کلید (ماسک)", "وضعیت", "درخواست / موفق / خطا / RateLimit", "آخرین استفاده / خطا", "پایان Cooldown", "Poolهای متصل", "عملیات"].map((h) => <th key={h} className="px-2 py-2 font-bold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {pageCreds.map((c) => {
                const cooling = c.rate_limited_until && new Date(c.rate_limited_until).getTime() > Date.now();
                const linked = members.filter((m) => m.credential_id === c.id);
                const placeholder = isPlaceholder(c);
                return (
                  <tr key={c.id} className="border-b border-ink/5 align-top">
                    <td className="px-2 py-2.5"><p className="font-bold text-ink">{c.name}</p><p className="text-fog">{PROVIDER_FA[c.provider] ?? c.provider}</p></td>
                    <td dir="ltr" className="px-2 py-2.5 text-left font-mono">{placeholder ? <span className="font-sans text-[#8a5a14]">ثبت نشده</span> : c.masked_preview}</td>
                    <td className="px-2 py-2.5">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-bold", !c.is_active ? "bg-ink/8 text-body" : cooling ? "bg-[#fdf3e0] text-[#8a5a14]" : c.health === "error" ? "bg-[#fbeceb] text-[#a33a34]" : c.health === "ok" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-mist text-body")}>
                        {!c.is_active ? <XCircle className="h-3 w-3" /> : cooling ? <Clock3 className="h-3 w-3" /> : c.health === "ok" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {!c.is_active ? "غیرفعال" : cooling ? "Cooldown" : c.health === "ok" ? "سالم" : c.health === "error" ? "خطادار" : c.health ?? "نامشخص"}
                      </span>
                      {c.consec_errors > 0 && <p className="mt-0.5 text-[11px] text-[#a33a34]">{faN(c.consec_errors)} خطای پیاپی</p>}
                    </td>
                    <td className="px-2 py-2.5">{faN(c.total_requests)} / {faN(c.total_ok)} / {faN(c.total_errors)} / {faN(c.total_rate_limits)}</td>
                    <td className="px-2 py-2.5">{faDT(c.last_used_at)}{c.last_error_at && <p className="text-[11px] text-[#a33a34]" title={c.last_error ?? ""}>خطا: {faDT(c.last_error_at)}{c.last_error ? ` · ${c.last_error.slice(0, 40)}` : ""}</p>}</td>
                    <td className="px-2 py-2.5">{cooling ? faDT(c.rate_limited_until) : "—"}</td>
                    <td className="px-2 py-2.5">
                      <div className="flex max-w-56 flex-wrap gap-1">
                        {linked.map((m) => {
                          const p = pools.find((x) => x.id === m.pool_id);
                          return <span key={m.id} className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", tabPoolIds.has(m.pool_id) ? "bg-steel/12 text-steel-deep" : "bg-ink/6 text-body")}>{p?.model ?? "?"} · {SUB_FA[p?.subsystem_key ?? ""] ?? "?"}</span>;
                        })}
                        {linked.length === 0 && <span className="text-body">—</span>}
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => { setKeyValue(""); setKeyTarget(c); }} className="inline-flex items-center gap-1 font-bold text-steel"><KeyRound className="h-3.5 w-3.5" />{placeholder ? "ثبت کلید" : "تعویض کلید"}</button>
                        <button type="button" disabled={busy === c.id} onClick={() => void toggleActive(c)} className="font-bold text-body">{c.is_active ? "غیرفعال" : "فعال"}</button>
                        <button type="button" onClick={() => { setTestTarget(c); setTestResult(null); setTestPool(linked.find((m) => tabPoolIds.has(m.pool_id))?.pool_id ?? linked[0]?.pool_id ?? ""); }} className="inline-flex items-center gap-1 font-bold text-[#256b5e]"><Play className="h-3.5 w-3.5" />تست</button>
                        <button type="button" onClick={() => setPoolsTarget(c)} className="inline-flex items-center gap-1 font-bold text-steel-deep"><Link2 className="h-3.5 w-3.5" />Poolها</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pageCreds.length === 0 && <tr><td colSpan={8} className="px-2 py-8 text-center text-body">اعتبارنامه‌ای یافت نشد.</td></tr>}
            </tbody>
          </table>
        </div>
        {pageCount > 1 && (
          <div className="mt-3 flex items-center justify-center gap-2 text-[13px]">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="btn-secondary min-h-9 px-3 text-[12.5px] disabled:opacity-50">قبلی</button>
            <span>صفحه‌ی {faN(page + 1)} از {faN(pageCount)}</span>
            <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)} className="btn-secondary min-h-9 px-3 text-[12.5px] disabled:opacity-50">بعدی</button>
          </div>
        )}
        <p className="mt-3 text-[12px] leading-6 text-fog">برای خارج‌کردن یک کلید از چرخه، آن را غیرفعال یا از Poolها جدا کنید؛ حذف فیزیکی انجام نمی‌شود تا سابقه‌ی گزارش‌ها و Vault حفظ شود. وضعیت سلامت، آمار و Cooldown فقط توسط سرور به‌روز می‌شوند.</p>
      </Card>

      {/* ───── صف و گزارش ───── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-extrabold text-ink">صف درخواست‌ها</h2>
            <button type="button" onClick={() => void processQueue()} disabled={busy === "process"} className="btn-secondary min-h-9 px-3.5 text-[12.5px] disabled:opacity-60">
              {busy === "process" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}پردازش ترتیبی صف
            </button>
          </div>
          {queueNote ? <p className="rounded-xl bg-[#fdf6e8] px-4 py-3 text-[12.5px] text-[#8a5a14]">{queueNote}</p> : tabQueue.length === 0 ? (
            <p className="rounded-xl bg-cream px-4 py-4 text-center text-[13px] text-body">صفی در این زیرسیستم نیست.</p>
          ) : (
            <ul className="max-h-96 space-y-2 overflow-y-auto">
              {tabQueue.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3.5 py-2.5 text-[12.5px]">
                  <span>
                    <strong className="text-ink">{x.status}</strong> · تلاش {faN(x.attempts)} · ثبت {faDT(x.created_at)}
                    {x.next_run_at && x.status === "queued" ? ` · اجرای بعدی ${faDT(x.next_run_at)}` : ""}
                    {x.last_error && <span className="block text-[11.5px] text-[#a33a34]">{x.last_error}</span>}
                  </span>
                  {(x.status === "queued" || x.status === "failed" || x.status === "processing") && (
                    <span className="flex gap-2">
                      <button type="button" disabled={busy === x.id} onClick={() => void queueAct("queue_retry", x.id)} className="font-bold text-steel">تلاش مجدد</button>
                      <button type="button" disabled={busy === x.id} onClick={() => void queueAct("queue_expire", x.id)} className="font-bold text-[#a33a34]">پایان/منقضی</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11.5px] text-fog">محتوای درخواست‌ها (payload) محرمانه است و در این پنل نمایش داده نمی‌شود.</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 text-[15px] font-extrabold text-ink">گزارش‌های اخیر</h2>
          {tabLogs.length === 0 ? <p className="rounded-xl bg-cream px-4 py-4 text-center text-[13px] text-body">هنوز گزارشی ثبت نشده است.</p> : (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto">
              {tabLogs.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3.5 py-2 text-[12px]">
                  <span><strong className={cn(l.status === "ok" ? "text-[#256b5e]" : l.status === "rate_limited" || l.status === "queued" ? "text-[#8a5a14]" : "text-[#a33a34]")}>{l.status}</strong> · {l.model ?? "—"} · {credName(l.credential_id)} · {poolLabel(pools.find((p) => p.id === l.pool_id))}</span>
                  <span className="text-fog">{faDT(l.created_at)}{l.latency_ms ? ` · ${(l.latency_ms / 1000).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} ث` : ""}{l.error_code ? ` · ${l.error_code}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ───── پرامپت نسخه‌بندی‌شده ───── */}
      <Card className="p-5">
        <h2 className="mb-1 text-[15px] font-extrabold text-ink">پرامپت سیستمی (ai_prompts)</h2>
        <p className="mb-2 text-[12.5px] text-body">
          نسخه‌ی فعال: {faN(prompts.find((x) => x.subsystem_key === tab && x.is_active)?.version ?? 0)} · ذخیره، نسخه‌ی جدید می‌سازد و نسخه‌های قبلی برای پیگیری باقی می‌مانند.
          {tab === "assistant" && " (پرامپت دستیار Live در توکن موقت سمت سرور قفل می‌شود.)"}
        </p>
        <textarea value={promptDraft} onChange={(e) => setPromptDraft(e.target.value)} rows={5} maxLength={6000} className="input" placeholder="دستورالعمل سیستمی این زیرسیستم…" />
        <button type="button" onClick={() => void savePrompt()} disabled={busy === "prompt"} className="btn-secondary mt-2 min-h-10 px-5 text-[13px] disabled:opacity-60">ثبت نسخه‌ی جدید</button>
      </Card>

      {/* ───── مودال: افزودن اعتبارنامه ───── */}
      {createOpen && (
        <Modal title="افزودن اعتبارنامه‌ی جدید" onClose={() => { setCreateOpen(false); setCreateForm((f) => ({ ...f, apiKey: "" })); }}>
          <form onSubmit={createCredential} className="space-y-3" noValidate autoComplete="off">
            <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">نام اعتبارنامه *</span><input value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} maxLength={120} className="input" placeholder="مثلاً Google ۸" /></label>
            <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">سرویس‌دهنده *</span>
              <select value={createForm.provider} onChange={(e) => setCreateForm({ ...createForm, provider: e.target.value, poolIds: [] })} className="input">
                <option value="google">Google AI Studio</option>
                <option value="groq">Groq</option>
              </select>
            </label>
            <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">API Key *</span>
              <input type="password" value={createForm.apiKey} onChange={(e) => setCreateForm({ ...createForm, apiKey: e.target.value })} className="input" autoComplete="new-password" spellCheck={false} dir="ltr" />
            </label>
            <fieldset>
              <legend className="mb-1 text-[13px] font-bold text-ink">Poolهای سازگار</legend>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl bg-cream p-2">
                {compatiblePools(createForm.provider).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-[12.5px] hover:bg-white">
                    <input type="checkbox" checked={createForm.poolIds.includes(p.id)} onChange={(e) => setCreateForm({ ...createForm, poolIds: e.target.checked ? [...createForm.poolIds, p.id] : createForm.poolIds.filter((x) => x !== p.id) })} className="h-4 w-4 accent-steel" />
                    {poolLabel(p)} <span dir="ltr" className="text-fog">({p.model})</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="flex items-start gap-1.5 text-[12px] leading-6 text-body"><ShieldCheck className="mt-1 h-3.5 w-3.5 shrink-0 text-[#256b5e]" />کلید با AES-256-GCM رمزنگاری و فقط در سرور نگهداری می‌شود؛ کلید اصلی خارج از دیتابیس است و پس از ثبت فقط نسخه‌ی ماسک‌شده نمایش داده می‌شود.</p>
            <button type="submit" disabled={busy === "create"} className="btn-primary min-h-10 px-5 text-[13.5px] disabled:opacity-60">{busy === "create" && <Loader2 className="h-4 w-4 animate-spin" />}ثبت و فعال‌سازی</button>
          </form>
        </Modal>
      )}

      {/* ───── مودال: ثبت/تعویض کلید ───── */}
      {keyTarget && (
        <Modal title={`${isPlaceholder(keyTarget) ? "ثبت کلید اولیه" : "تعویض کلید"} — ${keyTarget.name}`} onClose={() => { setKeyTarget(null); setKeyValue(""); }}>
          <form onSubmit={rotateSecret} className="space-y-3" autoComplete="off">
            <p className="text-[12.5px] text-body">سرویس‌دهنده: {PROVIDER_FA[keyTarget.provider] ?? keyTarget.provider} · کلید فعلی: <span dir="ltr" className="font-mono">{isPlaceholder(keyTarget) ? "ثبت نشده" : keyTarget.masked_preview}</span></p>
            <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">API Key جدید *</span>
              <input type="password" value={keyValue} onChange={(e) => setKeyValue(e.target.value)} className="input" autoComplete="new-password" spellCheck={false} dir="ltr" autoFocus />
            </label>
            <p className="text-[12px] text-fog">پس از ثبت، مقدار کلید از سمت مرورگر قابل بازیابی نیست.</p>
            <button type="submit" disabled={busy === "rotate"} className="btn-primary min-h-10 px-5 text-[13.5px] disabled:opacity-60">{busy === "rotate" && <Loader2 className="h-4 w-4 animate-spin" />}ذخیره در Vault</button>
          </form>
        </Modal>
      )}

      {/* ───── مودال: اتصال به Poolها ───── */}
      {poolsTarget && (
        <Modal title={`Poolهای متصل — ${poolsTarget.name}`} onClose={() => setPoolsTarget(null)}>
          <p className="mb-2 text-[12.5px] text-body">یک کلید می‌تواند در چند Pool با مدل‌های متفاوت استفاده شود؛ چرخش هر Pool مستقل است.</p>
          <ul className="space-y-1.5">
            {compatiblePools(poolsTarget.provider).map((p) => {
              const m = members.find((x) => x.pool_id === p.id && x.credential_id === poolsTarget.id);
              return (
                <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-cream px-3 py-2 text-[12.5px]">
                  <span>{poolLabel(p)} <span dir="ltr" className="text-fog">({p.model})</span></span>
                  {m ? (
                    <button type="button" onClick={() => void detach(m.id)} className="inline-flex items-center gap-1 font-bold text-[#a33a34]"><Unlink className="h-3.5 w-3.5" />جداکردن</button>
                  ) : (
                    <button type="button" onClick={() => void attach(poolsTarget.id, p.id)} className="inline-flex items-center gap-1 font-bold text-steel"><Link2 className="h-3.5 w-3.5" />اتصال</button>
                  )}
                </li>
              );
            })}
          </ul>
        </Modal>
      )}

      {/* ───── مودال: تست اتصال ───── */}
      {testTarget && (
        <Modal title={`تست اتصال — ${testTarget.name}`} onClose={() => setTestTarget(null)}>
          {(() => {
            const linked = members.filter((m) => m.credential_id === testTarget.id);
            if (linked.length === 0) return <p className="text-[13px] text-body">این اعتبارنامه به هیچ Pool متصل نیست؛ ابتدا آن را به یک Pool وصل کنید.</p>;
            return (
              <div className="space-y-3">
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">Pool (تعیین‌کننده‌ی مدل تست)</span>
                  <select value={testPool} onChange={(e) => setTestPool(e.target.value)} className="input">
                    {linked.map((m) => { const p = pools.find((x) => x.id === m.pool_id); return <option key={m.id} value={m.pool_id}>{poolLabel(p)} ({p?.model})</option>; })}
                  </select>
                </label>
                <p className="rounded-xl bg-[#fdf6e8] px-3 py-2 text-[12px] leading-6 text-[#8a5a14]">تست از سرور انجام می‌شود، ترتیب چرخش و سهمیه‌ی کاربران را تغییر نمی‌دهد، اما ممکن است مقدار کمی از سهمیه‌ی سرویس‌دهنده را مصرف کند. برای Gemini Live اعتبار کلید و امکان ساخت توکن موقت بررسی می‌شود.</p>
                <button type="button" onClick={() => void runTest()} disabled={busy === "test" || !testPool} className="btn-primary min-h-10 px-5 text-[13.5px] disabled:opacity-60">{busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}اجرای تست</button>
                {testResult && (
                  <div className={cn("rounded-xl px-4 py-3 text-[13px]", testResult.ok ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fbeceb] text-[#8f322d]")} role="status">
                    <p className="font-extrabold">{testResult.ok ? "اتصال موفق" : "اتصال ناموفق"}</p>
                    <p>{testResult.message}</p>
                    <p className="mt-1 text-[12px]">
                      {testResult.model ? `مدل: ${testResult.model} · ` : ""}
                      {typeof testResult.latency_ms === "number" ? `زمان پاسخ: ${(testResult.latency_ms / 1000).toLocaleString("fa-IR", { maximumFractionDigits: 2 })} ثانیه` : ""}
                      {testResult.error_kind ? ` · نوع خطا: ${testResult.error_kind}` : ""}
                      {testResult.http_status ? ` · HTTP ${testResult.http_status}` : ""}
                    </p>
                  </div>
                )}
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
}
