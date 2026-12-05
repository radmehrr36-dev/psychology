import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Bot, CheckCircle2, Clock3, FlaskConical, Loader2, MessagesSquare, Plus, Power, RefreshCw, Trash2, XCircle } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { invokeFunction } from "../../lib/gateway";
import { Card, PageHeader, useToast } from "../ui";

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-ink/8 bg-white/80 p-4">
      <p className="text-[12.5px] font-semibold text-body">{label}</p>
      <p className="mt-1 text-2xl font-black text-ink">{value}</p>
    </div>
  );
}
import { cn } from "../../utils/cn";

type SubKey = "assistant" | "test_interpret" | "ai_counsel";
const SUBS: Array<{ key: SubKey; title: string; icon: typeof Bot; hint: string }> = [
  { key: "assistant", title: "دستیار هوشمند", icon: Bot, hint: "انحصاراً Gemini Live — بدون مدل جایگزین" },
  { key: "test_interpret", title: "تفسیر آزمون‌ها", icon: FlaskConical, hint: "Flash-Lite · GPT-OSS-120B · GPT-OSS-20B" },
  { key: "ai_counsel", title: "مشاوره هوش مصنوعی", icon: MessagesSquare, hint: "Poolها و آمار کاملاً مستقل از تفسیر" },
];

interface Subsystem { key: string; display_name: string; is_enabled: boolean; execution_order: string[]; cooldown_hours: number; max_retries: number; system_prompt: string | null; prompt_version: number; updated_at: string }
interface Pool { id: string; subsystem_key: string; provider: string; model: string; display_name: string; is_active: boolean }
interface Credential {
  id: string; name: string; provider: string; model: string; masked_preview: string; is_active: boolean; health: string;
  consec_errors: number; rate_limited_until: string | null; last_used_at: string | null; last_error_at: string | null;
  last_error: string | null; total_requests: number; total_ok: number; total_errors: number; total_rate_limits: number;
}
interface Member { id: string; pool_id: string; credential_id: string; sort_order: number; is_active: boolean }
interface Rotation { pool_id: string; last_position: number; updated_at: string }
interface LogRow { id: string; subsystem_key: string; pool_id: string | null; credential_id: string | null; model: string | null; status: string; latency_ms: number | null; error_code: string | null; created_at: string }
interface QueueRow { id: string; subsystem_key: string; status: string; attempts: number; last_error: string | null; created_at: string }

const MODELS: Record<string, string[]> = {
  assistant: ["gemini-live"],
  test_interpret: ["flash-lite", "gpt-oss-120b", "gpt-oss-20b"],
  ai_counsel: ["flash-lite", "gpt-oss-120b", "gpt-oss-20b"],
};
const PROVIDER_OF: Record<string, string> = { "gemini-live": "google", "flash-lite": "google", "gpt-oss-120b": "groq", "gpt-oss-20b": "groq" };
const MODEL_FA: Record<string, string> = { "gemini-live": "Gemini Live", "flash-lite": "Flash-Lite", "gpt-oss-120b": "GPT-OSS-120B", "gpt-oss-20b": "GPT-OSS-20B" };

const faDT = (v: string | null) => (v ? new Date(v).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const faN = (n: number | null | undefined) => (n ?? 0).toLocaleString("fa-IR");

function maskOf(secretRef: string) {
  const s = secretRef.trim();
  if (s.length <= 8) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-3)}`;
}

export function AiManagementPage() {
  const toast = useToast();
  const [tab, setTab] = useState<SubKey>("assistant");
  const [subs, setSubs] = useState<Subsystem[]>([]);
  const [pools, setPools] = useState<Pool[]>([]);
  const [creds, setCreds] = useState<Credential[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [rotations, setRotations] = useState<Rotation[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  // فرم افزودن API
  const [form, setForm] = useState({ name: "", provider: "google", model: "gemini-live", secret_ref: "", pool_ids: [] as string[] });
  const [showForm, setShowForm] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [s, p, c, m, r, l, q] = await Promise.all([
        supabase.from("ai_subsystems").select("*").order("key"),
        supabase.from("ai_pools").select("*").order("display_name"),
        supabase.from("ai_credentials").select("id,name,provider,model,masked_preview,is_active,health,consec_errors,rate_limited_until,last_used_at,last_error_at,last_error,total_requests,total_ok,total_errors,total_rate_limits").order("provider").order("model").order("name"),
        supabase.from("ai_pool_members").select("*").order("sort_order"),
        supabase.from("ai_rotation_state").select("*"),
        supabase.from("ai_request_logs").select("id,subsystem_key,pool_id,credential_id,model,status,latency_ms,error_code,created_at").order("created_at", { ascending: false }).limit(80),
        supabase.from("ai_request_queue").select("id,subsystem_key,status,attempts,last_error,created_at").order("created_at", { ascending: false }).limit(30),
      ]);
      if (s.error || p.error || c.error) {
        const msg = (s.error ?? p.error ?? c.error)?.message ?? "";
        if (/relation|does not exist|schema cache/i.test(msg)) setMissing(true);
        else toast.notify(`خطا در دریافت اطلاعات: ${msg}`, "error");
      } else {
        setMissing(false);
        setSubs((s.data ?? []) as Subsystem[]);
        setPools((p.data ?? []) as Pool[]);
        setCreds((c.data ?? []) as Credential[]);
        setMembers((m.data ?? []) as Member[]);
        setRotations((r.data ?? []) as Rotation[]);
        setLogs((l.data ?? []) as LogRow[]);
        setQueue((q.data ?? []) as QueueRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const sub = subs.find((x) => x.key === tab) ?? null;
  const tabPools = useMemo(() => pools.filter((p) => p.subsystem_key === tab), [pools, tab]);
  const tabLogs = useMemo(() => logs.filter((l) => l.subsystem_key === tab).slice(0, 30), [logs, tab]);
  const tabQueue = useMemo(() => queue.filter((x) => x.subsystem_key === tab), [queue, tab]);
  const credName = (id: string | null) => creds.find((c) => c.id === id)?.name ?? "—";
  const poolName = (id: string | null) => pools.find((p) => p.id === id)?.display_name ?? "—";

  const okCount = tabLogs.filter((l) => l.status === "ok").length;
  const rlCount = tabLogs.filter((l) => l.status === "rate_limited").length;
  const queuedCount = tabQueue.filter((x) => x.status === "queued").length;

  const saveSubsystem = async (patch: Partial<Subsystem>) => {
    if (!supabase || !sub) return;
    setSaving(true);
    const { error } = await supabase.from("ai_subsystems").update({ ...patch, updated_at: new Date().toISOString() }).eq("key", tab);
    setSaving(false);
    if (error) return toast.notify("ذخیره‌ی تنظیمات ناموفق بود.", "error");
    toast.notify("تنظیمات زیرسیستم ذخیره شد.", "success");
    await load();
  };

  const toggleOrder = (model: string) => {
    if (!sub) return;
    const cur = sub.execution_order ?? [];
    const next = cur.includes(model) ? cur.filter((x) => x !== model) : [...cur, model];
    void saveSubsystem({ execution_order: next });
  };

  const addCredential = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (form.name.trim().length < 2) return toast.notify("نام اختصاصی API حداقل ۲ حرف است.", "error");
    if (form.secret_ref.trim().length < 3) return toast.notify("نام مرجع Secret (نام متغیر محیطی Edge Function) الزامی است.", "error");
    if (PROVIDER_OF[form.model] !== form.provider) return toast.notify("Provider با مدل انتخاب‌شده سازگار نیست.", "error");
    setSaving(true);
    const { data, error } = await supabase.from("ai_credentials").insert({
      name: form.name.trim(), provider: form.provider, model: form.model,
      secret_ref: form.secret_ref.trim(), masked_preview: maskOf(form.secret_ref),
      is_active: true, health: "unknown",
    }).select("id").single();
    if (error || !data) {
      setSaving(false);
      return toast.notify("افزودن API ناموفق بود.", "error");
    }
    const cid = (data as { id: string }).id;
    if (form.pool_ids.length > 0) {
      const rows = form.pool_ids.map((pid, i) => ({ pool_id: pid, credential_id: cid, sort_order: 100 + i, is_active: true }));
      const { error: mErr } = await supabase.from("ai_pool_members").insert(rows);
      if (mErr) toast.notify("API ساخته شد اما اتصال به Pool ناموفق بود؛ از جدول اعضا اضافه کنید.", "error");
    }
    setSaving(false);
    setShowForm(false);
    setForm({ name: "", provider: "google", model: "gemini-live", secret_ref: "", pool_ids: [] });
    toast.notify("API جدید اضافه شد. کلید واقعی را فقط در Secrets ایج‌فانکشن تنظیم کنید (هرگز در دیتابیس).", "success");
    await load();
  };

  const setCredActive = async (id: string, active: boolean) => {
    if (!supabase) return;
    const { error } = await supabase.from("ai_credentials").update({ is_active: active, health: active ? "unknown" : "disabled", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.notify("تغییر وضعیت ناموفق بود.", "error");
    toast.notify(active ? "API فعال شد." : "API غیرفعال شد.", "success");
    await load();
  };

  const deleteCred = async (id: string, name: string) => {
    if (!supabase || !window.confirm(`API «${name}» حذف شود؟ اتصال آن به Poolها هم حذف می‌شود. کلید واقعی در Secrets سرور جداگانه مدیریت می‌شود.`)) return;
    await supabase.from("ai_pool_members").delete().eq("credential_id", id);
    const { error } = await supabase.from("ai_credentials").delete().eq("id", id);
    if (error) return toast.notify("حذف ناموفق بود.", "error");
    toast.notify("API حذف شد.", "success");
    await load();
  };

  const toggleMember = async (m: Member) => {
    if (!supabase) return;
    const { error } = await supabase.from("ai_pool_members").update({ is_active: !m.is_active }).eq("id", m.id);
    if (error) return toast.notify("تغییر وضعیت عضویت ناموفق بود.", "error");
    await load();
  };

  const removeMember = async (id: string) => {
    if (!supabase || !window.confirm("این API از این Pool جدا شود؟")) return;
    const { error } = await supabase.from("ai_pool_members").delete().eq("id", id);
    if (error) return toast.notify("جداسازی ناموفق بود.", "error");
    await load();
  };

  const retryQueued = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.from("ai_request_queue").update({ status: "queued", attempts: 0, next_run_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.notify("ناموفق بود.", "error");
    toast.notify("درخواست به صف بازگشت.", "success");
    await load();
  };

  const expireQueued = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.from("ai_request_queue").update({ status: "expired" }).eq("id", id);
    if (error) return toast.notify("ناموفق بود.", "error");
    await load();
  };

  const testSubsystem = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await invokeFunction<{ ok: boolean; text?: string }>("ai-gateway", { action: "invoke", subsystem: tab, prompt: "تست سلامت: فقط بنویس «سالم»", max_tokens: 64 });
    setTesting(false);
    setTestResult(res.ok ? `پاسخ موفق: ${(res.data.text ?? "").slice(0, 200)}` : `ناموفق: ${res.message}`);
    await load();
  };

  if (loading) {
    return <div className="flex items-center gap-2 py-10 text-body"><Loader2 className="h-5 w-5 animate-spin" />دریافت وضعیت هوش مصنوعی…</div>;
  }

  if (missing) {
    return (
      <Card className="border-amber-200 bg-[#fdf6e8] p-6">
        <p className="flex items-center gap-2 font-extrabold text-[#8a5a14]"><AlertTriangle className="h-5 w-5" />ساختار مدیریت AI در دیتابیس نصب نشده است</p>
        <p className="mt-2 text-[13.5px] leading-7 text-[#8a5a14]">فایل <code dir="ltr">supabase/migrations/20261210000000_platform_completion.sql</code> را در Supabase اعمال کنید (SQL Editor یا <code dir="ltr">supabase db push</code>)، سپس این صفحه را بازخوانی کنید.</p>
        <button type="button" onClick={() => void load()} className="btn-secondary mt-4 min-h-10 px-5 text-[13.5px]"><RefreshCw className="h-4 w-4" />تلاش مجدد</button>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="مدیریت هوش مصنوعی و APIها" description="سه زیرسیستم کاملاً مستقل با Pool، چرخش Round-Robin پایدار در دیتابیس، توقف ۱۲ ساعته در RateLimit و صف درخواست‌ها. تعداد APIها نامحدود است — کلید کامل هرگز نمایش داده نمی‌شود." />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="زیرسیستم‌ها">
        {SUBS.map((s) => {
          const en = subs.find((x) => x.key === s.key)?.is_enabled ?? true;
          return (
            <button key={s.key} type="button" role="tab" aria-selected={tab === s.key} onClick={() => setTab(s.key)} className={cn("chip !min-h-11 text-[13.5px]", tab === s.key && "is-active")}>
              <s.icon className="h-4 w-4" />{s.title}
              <span className={cn("h-2 w-2 rounded-full", en ? "bg-emerald-500" : "bg-ink/25")} title={en ? "فعال" : "غیرفعال"} />
            </button>
          );
        })}
        <button type="button" onClick={() => void load()} className="btn-secondary min-h-11 px-4 text-[13px]" title="به‌روزرسانی"><RefreshCw className="h-4 w-4" />به‌روزرسانی</button>
      </div>

      {/* آمار زیرسیستم فعال */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MiniStat label="درخواست‌های اخیر (۸۰ مورد آخر)" value={faN(tabLogs.length)} />
        <MiniStat label="پاسخ موفق" value={faN(okCount)} />
        <MiniStat label="RateLimit" value={faN(rlCount)} />
        <MiniStat label="در صف انتظار" value={faN(queuedCount)} />
      </div>

      {/* تنظیمات زیرسیستم */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-ink">تنظیمات {SUBS.find((s) => s.key === tab)?.title}</h2>
          <div className="flex gap-2">
            <button type="button" onClick={() => sub && void saveSubsystem({ is_enabled: !sub.is_enabled })} disabled={saving || !sub} className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold", sub?.is_enabled ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-ink/8 text-body")}>
              <Power className="h-4 w-4" />{sub?.is_enabled ? "فعال — غیرفعال کن" : "غیرفعال — فعال کن"}
            </button>
            <button type="button" onClick={() => void testSubsystem()} disabled={testing} className="btn-secondary min-h-10 px-4 text-[13px] disabled:opacity-60">
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}تست سلامت ترتیبی
            </button>
          </div>
        </div>
        <p className="mb-3 text-[12.5px] text-body">{SUBS.find((s) => s.key === tab)?.hint} · ترتیب اجرا قابل تنظیم است؛ درخواست‌ها همیشه یکی‌یکی و ترتیبی اجرا می‌شوند (هرگز موازی).</p>
        {testResult && <p role="status" className="mb-3 rounded-xl bg-cream px-4 py-2.5 text-[13px] font-semibold text-ink">{testResult}</p>}
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="mb-1.5 text-[13px] font-bold text-ink">ترتیب اجرای مدل‌ها (کلیک = فعال/غیرفعال در چرخه)</p>
            <div className="flex flex-wrap gap-1.5">
              {MODELS[tab].map((m, i) => {
                const on = sub?.execution_order?.includes(m);
                return (
                  <button key={m} type="button" onClick={() => toggleOrder(m)} aria-pressed={Boolean(on)} className={cn("chip !min-h-9 text-[12.5px]", on && "is-active")} title={`اولویت ${i + 1}`}>
                    {on ? `${(sub?.execution_order?.indexOf(m) ?? 0) + 1}. ` : ""}{MODEL_FA[m]}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-[13px] font-bold text-ink">مدت توقف پس از RateLimit (ساعت)</span>
            <input type="number" min={1} max={72} defaultValue={sub?.cooldown_hours ?? 12} key={`${tab}-${sub?.cooldown_hours}`} id={`cd-${tab}`} className="input" />
            <button type="button" onClick={() => { const el = document.getElementById(`cd-${tab}`) as HTMLInputElement | null; if (el) void saveSubsystem({ cooldown_hours: Math.min(Math.max(Number(el.value) || 12, 1), 72) }); }} className="btn-secondary mt-2 min-h-9 px-4 text-[12.5px]">ذخیره</button>
          </label>
          <label className="block">
            <span className="mb-1 block text-[13px] font-bold text-ink">حداکثر تلاش مجدد خطای شبکه</span>
            <input type="number" min={0} max={5} defaultValue={sub?.max_retries ?? 2} key={`${tab}-rt-${sub?.max_retries}`} id={`rt-${tab}`} className="input" />
            <button type="button" onClick={() => { const el = document.getElementById(`rt-${tab}`) as HTMLInputElement | null; if (el) void saveSubsystem({ max_retries: Math.min(Math.max(Number(el.value) || 0, 0), 5) }); }} className="btn-secondary mt-2 min-h-9 px-4 text-[12.5px]">ذخیره</button>
          </label>
        </div>
      </Card>

      {/* Poolها + چرخش */}
      <Card>
        <h2 className="mb-3 text-[15px] font-extrabold text-ink">Poolها و موقعیت چرخش Round-Robin</h2>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tabPools.map((p) => {
            const rot = rotations.find((r) => r.pool_id === p.id);
            const ms = members.filter((m) => m.pool_id === p.id).sort((a, b) => a.sort_order - b.sort_order);
            return (
              <div key={p.id} className="rounded-2xl border border-ink/8 bg-white/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-extrabold text-ink">{p.display_name}</p>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-bold", p.is_active ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-ink/8 text-body")}>{p.is_active ? "فعال" : "غیرفعال"}</span>
                </div>
                <p className="mt-1 text-[12px] text-body">موقعیت فعلی چرخش: <strong className="text-ink">{rot ? faN(rot.last_position + 1) : "—"}</strong> از {faN(ms.filter((m) => m.is_active).length)} جایگاه فعال · به‌روزرسانی: {faDT(rot?.updated_at ?? null)}</p>
                <ul className="mt-2 space-y-1.5">
                  {ms.map((m, idx) => {
                    const c = creds.find((x) => x.id === m.credential_id);
                    if (!c) return null;
                    const cooling = c.rate_limited_until && new Date(c.rate_limited_until).getTime() > Date.now();
                    return (
                      <li key={m.id} className={cn("flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[12.5px]", idx === (rot?.last_position ?? -2) ? "bg-steel/10 font-bold" : "bg-cream")}>
                        <span className="min-w-0 truncate"><strong>{idx + 1}. {c.name}</strong> <span className="text-fog">· {c.masked_preview}</span>{cooling && <span className="mr-1 rounded-full bg-[#fdf3e0] px-2 py-0.5 text-[11px] font-bold text-[#8a5a14]">توقف تا {faDT(c.rate_limited_until)}</span>}</span>
                        <span className="flex shrink-0 gap-1">
                          <button type="button" onClick={() => void toggleMember(m)} className="text-[11.5px] font-bold text-steel" title="فعال/غیرفعال در این Pool">{m.is_active ? "فعال" : "خاموش"}</button>
                          <button type="button" onClick={() => void removeMember(m.id)} className="text-[11.5px] font-bold text-[#a33a34]" title="جدا از Pool">جدا</button>
                        </span>
                      </li>
                    );
                  })}
                  {ms.length === 0 && <li className="text-[12.5px] text-body">عضوی ندارد.</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>

      {/* اعتبارنامه‌ها */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-ink">اعتبارنامه‌ها ({faN(creds.filter((c) => tabPools.some((p) => members.some((m) => m.pool_id === p.id && m.credential_id === c.id))).length)} مرتبط با این زیرسیستم · {faN(creds.length)} کل)</h2>
          <button type="button" onClick={() => setShowForm((v) => !v)} className="btn-primary min-h-10 px-4 text-[13px]"><Plus className="h-4 w-4" />افزودن API جدید</button>
        </div>

        {showForm && (
          <form onSubmit={addCredential} className="mb-4 grid gap-2 rounded-2xl bg-cream p-4 md:grid-cols-2" noValidate>
            <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">نام اختصاصی *</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} className="input" placeholder="مثلاً Gemini Live ۸" /></label>
            <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">مرجع Secret (نام متغیر محیطی Edge Function) *</span><input dir="ltr" value={form.secret_ref} onChange={(e) => setForm({ ...form, secret_ref: e.target.value })} className="input text-left" placeholder="GOOGLE__GEMINI_LIVE__8" /></label>
            <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">Provider</span>
              <select value={form.provider} onChange={(e) => { const pv = e.target.value; setForm({ ...form, provider: pv, model: pv === "groq" ? "gpt-oss-120b" : tab === "assistant" ? "gemini-live" : "flash-lite" }); }} className="input">
                <option value="google">Google AI Studio</option>
                <option value="groq">Groq</option>
              </select>
            </label>
            <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">مدل</span>
              <select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className="input">
                {(form.provider === "google" ? (tab === "assistant" ? ["gemini-live"] : ["flash-lite"]) : ["gpt-oss-120b", "gpt-oss-20b"]).map((m) => <option key={m} value={m}>{MODEL_FA[m]}</option>)}
              </select>
            </label>
            <fieldset className="md:col-span-2">
              <legend className="mb-1 text-[12.5px] font-bold text-ink">اتصال به Poolهای این زیرسیستم</legend>
              <div className="flex flex-wrap gap-1.5">
                {tabPools.filter((p) => p.provider === form.provider && p.model === form.model).map((p) => (
                  <label key={p.id} className={cn("chip !min-h-9 cursor-pointer text-[12px]", form.pool_ids.includes(p.id) && "is-active")}>
                    <input type="checkbox" className="sr-only" checked={form.pool_ids.includes(p.id)} onChange={(e) => setForm({ ...form, pool_ids: e.target.checked ? [...form.pool_ids, p.id] : form.pool_ids.filter((x) => x !== p.id) })} />{p.display_name}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-[12px] leading-6 text-body md:col-span-2">امنیت: کلید واقعی هرگز در این فرم ذخیره نمی‌شود؛ فقط نام مرجع ذخیره می‌شود و مقدار واقعی باید با <code dir="ltr">supabase secrets set {form.secret_ref.trim() || "NAME"}=KEY</code> در سرور تنظیم شود. در UI فقط نسخه‌ی ماسک‌شده نمایش داده می‌شود.</p>
            <div className="flex gap-2 md:col-span-2">
              <button type="submit" disabled={saving} className="btn-primary min-h-10 px-5 text-[13px] disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}ثبت API</button>
              <button type="button" onClick={() => setShowForm(false)} className="btn-secondary min-h-10 px-4 text-[13px]">انصراف</button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-right text-[12.5px]">
            <thead><tr className="border-b border-ink/10 text-body">
              <th className="px-2 py-2 font-bold">نام</th><th className="px-2 py-2 font-bold">مدل</th><th className="px-2 py-2 font-bold">ماسک</th>
              <th className="px-2 py-2 font-bold">وضعیت / سلامت</th><th className="px-2 py-2 font-bold">درخواست / موفق / خطا / محدودیت</th>
              <th className="px-2 py-2 font-bold">آخرین استفاده / خطا</th><th className="px-2 py-2 font-bold">بازگشت از محدودیت</th><th className="px-2 py-2 font-bold">عملیات</th>
            </tr></thead>
            <tbody>
              {creds.map((c) => {
                const cooling = c.rate_limited_until && new Date(c.rate_limited_until).getTime() > Date.now();
                return (
                  <tr key={c.id} className="border-b border-ink/5">
                    <td className="px-2 py-2 font-bold text-ink">{c.name}</td>
                    <td className="px-2 py-2">{MODEL_FA[c.model] ?? c.model} <span className="text-fog">({c.provider})</span></td>
                    <td dir="ltr" className="px-2 py-2 text-left font-mono">{c.masked_preview}</td>
                    <td className="px-2 py-2">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-bold", !c.is_active ? "bg-ink/8 text-body" : cooling ? "bg-[#fdf3e0] text-[#8a5a14]" : c.health === "error" ? "bg-[#fbeceb] text-[#a33a34]" : "bg-[#e7f5f0] text-[#256b5e]")}>
                        {!c.is_active ? <XCircle className="h-3 w-3" /> : cooling ? <Clock3 className="h-3 w-3" /> : c.health === "error" ? <XCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                        {!c.is_active ? "غیرفعال" : cooling ? "در توقف" : c.health === "error" ? "خطادار" : c.health === "ok" ? "سالم" : "نامشخص"}
                      </span>
                      {c.last_error && <span className="block max-w-52 truncate text-[11px] text-[#a33a34]" title={c.last_error}>{c.last_error}</span>}
                    </td>
                    <td className="px-2 py-2">{faN(c.total_requests)} / {faN(c.total_ok)} / {faN(c.total_errors)} / {faN(c.total_rate_limits)}</td>
                    <td className="px-2 py-2">{faDT(c.last_used_at)}<span className="block text-fog">{c.last_error_at ? `خطا: ${faDT(c.last_error_at)}` : ""}</span></td>
                    <td className="px-2 py-2">{cooling ? faDT(c.rate_limited_until) : "—"}</td>
                    <td className="px-2 py-2">
                      <span className="flex gap-2">
                        <button type="button" onClick={() => void setCredActive(c.id, !c.is_active)} className="font-bold text-steel">{c.is_active ? "غیرفعال" : "فعال"}</button>
                        <button type="button" onClick={() => void deleteCred(c.id, c.name)} className="font-bold text-[#a33a34]" aria-label={`حذف ${c.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                      </span>
                    </td>
                  </tr>
                );
              })}
              {creds.length === 0 && <tr><td colSpan={8} className="px-2 py-6 text-center text-body">اعتبارنامه‌ای ثبت نشده است.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      {/* صف + لاگ */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-[15px] font-extrabold text-ink">صف درخواست‌ها ({faN(tabQueue.length)})</h2>
          {tabQueue.length === 0 ? (
            <p className="rounded-xl bg-cream px-4 py-4 text-center text-[13px] text-body">صفی در این زیرسیستم نیست.</p>
          ) : (
            <ul className="space-y-2">
              {tabQueue.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3.5 py-2.5 text-[12.5px]">
                  <span><strong className="text-ink">{x.status === "queued" ? "در انتظار" : x.status}</strong> · تلاش {faN(x.attempts)} · {faDT(x.created_at)}{x.last_error ? ` · ${x.last_error}` : ""}</span>
                  <span className="flex gap-2">
                    <button type="button" onClick={() => void retryQueued(x.id)} className="font-bold text-steel">تلاش مجدد</button>
                    <button type="button" onClick={() => void expireQueued(x.id)} className="font-bold text-[#a33a34]">منقضی</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 text-[15px] font-extrabold text-ink">گزارش درخواست‌های اخیر</h2>
          {tabLogs.length === 0 ? (
            <p className="rounded-xl bg-cream px-4 py-4 text-center text-[13px] text-body">هنوز درخواستی ثبت نشده است.</p>
          ) : (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto">
              {tabLogs.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3.5 py-2 text-[12px]">
                  <span><strong className={cn(l.status === "ok" ? "text-[#256b5e]" : l.status === "queued" ? "text-[#8a5a14]" : "text-[#a33a34]")}>{l.status === "ok" ? "موفق" : l.status === "rate_limited" ? "محدودیت" : l.status === "queued" ? "در صف" : l.status === "auth_error" ? "خطای احراز هویت" : "خطا"}</strong> · {MODEL_FA[l.model ?? ""] ?? l.model ?? "—"} · {credName(l.credential_id)} · Pool: {poolName(l.pool_id)}</span>
                  <span className="text-fog">{faDT(l.created_at)}{l.latency_ms ? ` · ${(l.latency_ms / 1000).toLocaleString("fa-IR")} ثانیه` : ""}{l.error_code ? ` · ${l.error_code}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* پرامپت سیستمی نسخه‌بندی‌شده */}
      <Card>
        <h2 className="mb-2 text-[15px] font-extrabold text-ink">پرامپت سیستمی (نسخه‌ی {faN(sub?.prompt_version ?? 1)})</h2>
        <p className="mb-2 text-[12.5px] text-body">تغییر پرامپت، نسخه را یکی زیاد می‌کند و در تاریخچه‌ی تغییرات قابل پیگیری است.</p>
        <textarea id={`pr-${tab}`} defaultValue={sub?.system_prompt ?? ""} key={`${tab}-pr-${sub?.prompt_version}`} rows={4} className="input" placeholder="دستورالعمل سیستمی این زیرسیستم…" maxLength={4000} />
        <button
          type="button"
          onClick={() => {
            const el = document.getElementById(`pr-${tab}`) as HTMLTextAreaElement | null;
            if (el && sub) void saveSubsystem({ system_prompt: el.value.slice(0, 4000), prompt_version: (sub.prompt_version ?? 1) + 1 });
          }}
          disabled={saving}
          className="btn-secondary mt-2 min-h-10 px-5 text-[13px] disabled:opacity-60"
        >
          ذخیره‌ی پرامپت جدید
        </button>
      </Card>
    </div>
  );
}
