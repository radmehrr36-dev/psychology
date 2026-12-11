import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Bot, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { invokeAi } from "../lib/ai";
import { proRpc, faNum, type ClientSummary, type CounselorExerciseType } from "./api";
import { ProCard, ProNotice, ProSpinner } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";
import { cn } from "../utils/cn";

interface DraftExercise {
  title: string;
  instructions: string;
  rationale: string;
  exercise_type: CounselorExerciseType;
  duration_minutes: number | null;
  is_required: boolean;
}
interface DraftStep {
  title: string;
  goal: string;
  description: string;
  exercises: DraftExercise[];
}
interface DraftPlan {
  title: string;
  goal: string;
  description: string;
  duration_days: number;
  tracking_indicators: string[];
  steps: DraftStep[];
}

const EX_TYPES: CounselorExerciseType[] = ["reflection", "checklist", "rating", "practice", "reading"];
const EX_LABEL: Record<CounselorExerciseType, string> = { reflection: "نوشتاری", checklist: "چک‌لیست", rating: "خودارزیابی", practice: "عملی", reading: "مطالعه" };

function extractJson(text: string): DraftPlan | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(text.slice(start, end + 1)) as Partial<DraftPlan>;
    if (!o || typeof o.title !== "string" || !Array.isArray(o.steps)) return null;
    return {
      title: String(o.title).slice(0, 120),
      goal: String(o.goal ?? "").slice(0, 500),
      description: String(o.description ?? "").slice(0, 1000),
      duration_days: Math.min(Math.max(Number(o.duration_days) || 10, 3), 60),
      tracking_indicators: (Array.isArray(o.tracking_indicators) ? o.tracking_indicators : []).slice(0, 8).map((x) => String(x).slice(0, 200)),
      steps: o.steps.slice(0, 8).map((s) => ({
        title: String(s.title ?? "مرحله").slice(0, 120),
        goal: String(s.goal ?? "").slice(0, 400),
        description: String(s.description ?? "").slice(0, 600),
        exercises: (Array.isArray(s.exercises) ? s.exercises : []).slice(0, 6).map((e) => ({
          title: String(e.title ?? "تمرین").slice(0, 120),
          instructions: String(e.instructions ?? "").slice(0, 1500),
          rationale: String((e as Partial<DraftExercise>).rationale ?? "").slice(0, 600),
          exercise_type: (EX_TYPES.includes(e.exercise_type) ? e.exercise_type : "practice") as CounselorExerciseType,
          duration_minutes: e.duration_minutes ? Math.min(Math.max(Number(e.duration_minutes), 3), 60) : 15,
          is_required: e.is_required !== false,
        })),
      })),
    };
  } catch {
    return null;
  }
}

export function ProAssistantPage() {
  const { row, loading: gateLoading } = usePsychologistProfile();
  const verified = row?.verification_status === "verified";
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [relId, setRelId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [raw, setRaw] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftPlan | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedPathId, setSavedPathId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState<{ status: string; scopes: Record<string, boolean> | null } | null>(null);
  const [consentLoading, setConsentLoading] = useState(false);
  const [publish, setPublish] = useState(true);

  const load = useCallback(async () => {
    if (!verified) {
      setLoading(false);
      return;
    }
    const res = await proRpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "active" });
    if (!res.error) {
      setClients(res.data ?? []);
      setRelId((cur) => cur || res.data?.[0]?.id || "");
    }
    setLoading(false);
  }, [verified]);

  useEffect(() => {
    if (!gateLoading) void load();
  }, [gateLoading, load]);

  // بررسی ارتباط فعال و رضایت‌های ثبت‌شده‌ی مراجع انتخاب‌شده (RPC سمت سرور؛ دسترسی متخصص کنترل می‌شود)
  useEffect(() => {
    if (!relId) return;
    let cancelled = false;
    setConsentLoading(true);
    void proRpc<{ relationship: { status: string }; consent: { scopes: Record<string, boolean> } | null }>("pro_client_dossier", { p_relationship_id: relId }).then((r) => {
      if (cancelled) return;
      setConsentLoading(false);
      if (r.error || !r.data) return setConsent(null);
      setConsent({ status: r.data.relationship.status, scopes: r.data.consent?.scopes ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [relId]);

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  const client = clients.find((c) => c.id === relId) ?? null;

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    if (!relId) return setMsg({ kind: "err", text: "ابتدا مراجع را انتخاب کنید." });
    if (prompt.trim().length < 10) return setMsg({ kind: "err", text: "درخواست را کامل‌تر بنویسید (حداقل ۱۰ حرف)." });
    setAiBusy(true);
    setMsg(null);
    setRaw(null);
    setSavedPathId(null);
    const r = await invokeAi("pro_plan", prompt.trim(), { relationshipId: relId });
    setAiBusy(false);
    if (!r.ok) return setMsg({ kind: "err", text: r.queued ? `${r.message ?? "درخواست در صف قرار گرفت."} پس از پردازش، اعلان دریافت می‌کنید.` : r.message ?? "تولید پیش‌نویس ناموفق بود." });
    setRaw(r.text ?? "");
    const parsed = extractJson(r.text ?? "");
    if (!parsed) return setMsg({ kind: "err", text: "ساختار پاسخ AI معتبر نبود؛ لطفاً دوباره تلاش کنید یا درخواست را شفاف‌تر بنویسید." });
    setDraft(parsed);
    setMsg({ kind: "ok", text: "پیش‌نویس آماده‌ی بررسی شد. پس از ویرایش، تأیید و ثبت کنید — هیچ برنامه‌ای بدون تأیید شما منتشر نمی‌شود." });
  };

  const save = async () => {
    if (!draft || !relId) return;
    if (draft.title.trim().length < 2) return setMsg({ kind: "err", text: "عنوان برنامه حداقل ۲ کاراکتر است." });
    if (draft.steps.length === 0) return setMsg({ kind: "err", text: "حداقل یک مرحله لازم است." });
    setSaving(true);
    setMsg(null);
    try {
      const pathRes = await proRpc<string>("pro_save_counselor_path", {
        p_relationship_id: relId,
        p_path_id: null,
        p_payload: {
          title: draft.title.trim(),
          goal: draft.goal.trim(),
          description: [draft.description.trim(), draft.tracking_indicators.length ? `شاخص‌های پیگیری: ${draft.tracking_indicators.join("؛ ")}` : "", `مدت پیشنهادی: ${draft.duration_days} روز`].filter(Boolean).join("\n"),
          planned_steps_count: draft.steps.length,
          status: "draft",
        },
      });
      if (pathRes.error || !pathRes.data) throw new Error(pathRes.error ?? "ساخت مسیر ناموفق بود.");
      const pathId = pathRes.data;
      for (const [si, st] of draft.steps.entries()) {
        const stepRes = await proRpc<string>("pro_save_path_step", {
          p_path_id: pathId,
          p_step_id: null,
          p_payload: { title: st.title.trim() || `مرحله‌ی ${faNum(si + 1)}`, goal: st.goal.trim(), description: st.description.trim(), entry_condition_type: si === 0 ? "none" : "previous_step_completed", entry_condition_note: "", unlock_date: null },
        });
        if (stepRes.error || !stepRes.data) throw new Error(stepRes.error ?? `ثبت مرحله‌ی ${si + 1} ناموفق بود.`);
        for (const ex of st.exercises) {
          const exRes = await proRpc("pro_save_path_exercise", {
            p_step_id: stepRes.data,
            p_exercise_id: null,
            p_payload: {
              template_exercise_id: null, title: ex.title.trim() || "تمرین", description: ex.rationale.trim() ? `هدف علمی: ${ex.rationale.trim()}` : "", instructions: ex.instructions.trim() || ex.title.trim(),
              exercise_type: ex.exercise_type, content: {}, duration_minutes: ex.duration_minutes, start_date: null, due_date: null,
              recurrence: "daily", attachment_title: "", attachment_url: "", library_item_type: null, library_item_slug: null,
              counselor_note: "", is_required: ex.is_required, status: "pending",
            },
          });
          if (exRes.error) throw new Error(exRes.error);
        }
      }
      setSavedPathId(pathId);
      if (publish) {
        const act = await proRpc("pro_set_counselor_path_status", { p_path_id: pathId, p_status: "active", p_active_step_id: null });
        if (act.error) throw new Error(`برنامه ذخیره شد اما انتشار ناموفق بود: ${act.error}`);
        setMsg({ kind: "ok", text: `برنامه با تأیید شما ذخیره و برای «${client?.client_name}» منتشر شد و در پنل مراجع نمایش داده می‌شود.` });
      } else {
        setMsg({ kind: "ok", text: `برنامه به‌صورت پیش‌نویس ذخیره شد (برای مراجع منتشر نشده است). از سازنده‌ی مسیر می‌توانید بازبینی و منتشر کنید.` });
      }
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "ثبت برنامه ناموفق بود." });
    } finally {
      setSaving(false);
    }
  };

  const updStep = (i: number, patch: Partial<DraftStep>) =>
    setDraft((d) => (d ? { ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : d));
  const updEx = (si: number, ei: number, patch: Partial<DraftExercise>) =>
    setDraft((d) => (d ? { ...d, steps: d.steps.map((s, j) => (j === si ? { ...s, exercises: s.exercises.map((e, k) => (k === ei ? { ...e, ...patch } : e)) } : s)) } : d));

  return (
    <div className="space-y-5">
      <header>
        <p className="section-label mb-1">دستیار هوشمند متخصص</p>
        <h1 className="section-title">طراحی برنامه با زبان طبیعی + تأیید شما</h1>
        <p className="mt-1 max-w-3xl text-[14px] leading-7 text-body">درخواست را بنویسید؛ دستیار پیش‌نویس می‌سازد، شما ویرایش می‌کنید و فقط پس از تأیید شما در سایت ثبت می‌شود. سپس در پنل مراجع نمایش داده می‌شود.</p>
      </header>

      {msg && <ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice>}
      {loading ? (
        <ProSpinner label="دریافت مراجعان…" />
      ) : clients.length === 0 ? (
        <ProCard className="py-10 text-center"><p className="font-bold text-ink">مراجع فعالی ندارید</p><Link to="/pro/clients" className="btn-secondary mt-3 min-h-10 px-5 text-[13.5px]">مدیریت مراجعان</Link></ProCard>
      ) : (
        <ProCard>
          <form onSubmit={generate} className="space-y-3">
            <label className="block max-w-md">
              <span className="mb-1 block text-[13px] font-bold text-ink">مراجع *</span>
              <select value={relId} onChange={(e) => setRelId(e.target.value)} className="input-field w-full">
                {clients.map((c) => <option key={c.id} value={c.id}>{c.client_name}</option>)}
              </select>
            </label>
            <div className="rounded-2xl bg-cream px-4 py-3 text-[13px] leading-7 text-body" aria-live="polite">
              {consentLoading ? "بررسی ارتباط و رضایت مراجع…" : !consent ? (
                <span className="font-bold text-[#a33a34]">دسترسی به پرونده‌ی این مراجع ممکن نیست؛ ارتباط یا رضایت معتبر وجود ندارد.</span>
              ) : (
                <>
                  <span className="font-bold text-ink">وضعیت ارتباط: </span>{consent.status === "active" ? "فعال" : consent.status}
                  {" · "}<span className="font-bold text-ink">طراحی مسیر: </span>{consent.scopes?.manage_paths ? "مجاز" : "غیرمجاز"}
                  {" · "}<span className="font-bold text-ink">استفاده‌ی AI از نتایج آزمون: </span>
                  {consent.scopes?.ai_summary && consent.scopes?.view_tests ? "مجاز (فقط نتایج مجاز و بدون نام)" : "غیرمجاز — فقط متن درخواست شما برای AI ارسال می‌شود"}
                </>
              )}
            </div>
            <label className="block">
              <span className="mb-1 block text-[13px] font-bold text-ink">درخواست شما به زبان طبیعی *</span>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} maxLength={2000} placeholder="مثلاً: برای این مراجع یک برنامه ده‌روزه طراحی کن که روی مدیریت استرس و بهبود کیفیت خواب تمرکز داشته باشد؛ تمرین‌ها کوتاه باشند و هر روز بیشتر از پانزده دقیقه زمان نگیرند." className="input-field w-full py-3 leading-7" />
            </label>
            <button type="submit" disabled={aiBusy || !consent || consent.status !== "active" || !consent.scopes?.manage_paths} className="btn-primary min-h-11 bg-steel-deep px-6 text-[14px] hover:bg-steel disabled:opacity-60">
              {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}تولید پیش‌نویس برنامه
            </button>
          </form>
        </ProCard>
      )}

      {draft && (
        <ProCard>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink"><Bot className="h-5 w-5 text-steel-deep" />پیش‌نویس قابل ویرایش (منتشر نشده)</h2>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">عنوان برنامه *</span><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="input-field w-full" maxLength={120} /></label>
            <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">مدت (روز)</span><input type="number" min={3} max={60} value={draft.duration_days} onChange={(e) => setDraft({ ...draft, duration_days: Number(e.target.value) || 10 })} className="input-field w-full" /></label>
            <label className="block md:col-span-2"><span className="mb-1 block text-[12.5px] font-bold text-ink">هدف</span><textarea value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: e.target.value })} rows={2} className="input-field w-full py-2" maxLength={500} /></label>
            <label className="block md:col-span-2"><span className="mb-1 block text-[12.5px] font-bold text-ink">توضیح</span><textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} rows={2} className="input-field w-full py-2" maxLength={1000} /></label>
            <label className="block md:col-span-2"><span className="mb-1 block text-[12.5px] font-bold text-ink">شاخص‌های پیگیری (هر خط یک شاخص)</span><textarea value={draft.tracking_indicators.join("\n")} onChange={(e) => setDraft({ ...draft, tracking_indicators: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 8) })} rows={3} className="input-field w-full py-2" /></label>
          </div>

          <div className="mt-4 space-y-3">
            {draft.steps.map((st, si) => (
              <div key={si} className="rounded-2xl border border-ink/8 bg-white/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-extrabold text-ink">مرحله‌ی {(si + 1).toLocaleString("fa-IR")}</p>
                  <button type="button" onClick={() => setDraft((d) => (d ? { ...d, steps: d.steps.filter((_, j) => j !== si) } : d))} className="flex h-8 w-8 items-center justify-center rounded-full text-[#a33a34] hover:bg-[#fbeceb]" aria-label="حذف مرحله"><Trash2 className="h-4 w-4" /></button>
                </div>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  <input value={st.title} onChange={(e) => updStep(si, { title: e.target.value })} placeholder="عنوان مرحله" className="input-field w-full" maxLength={120} />
                  <input value={st.goal} onChange={(e) => updStep(si, { goal: e.target.value })} placeholder="هدف مرحله + معیار ارزیابی" className="input-field w-full" maxLength={400} />
                </div>
                <div className="mt-2 space-y-2">
                  {st.exercises.map((ex, ei) => (
                    <div key={ei} className="rounded-xl bg-cream p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[13px] font-bold text-ink">تمرین {(ei + 1).toLocaleString("fa-IR")}</p>
                        <button type="button" onClick={() => updStep(si, { exercises: st.exercises.filter((_, k) => k !== ei) })} className="text-[12px] font-bold text-[#a33a34]" aria-label="حذف تمرین">حذف</button>
                      </div>
                      <div className="mt-2 grid gap-2 md:grid-cols-4">
                        <input value={ex.title} onChange={(e) => updEx(si, ei, { title: e.target.value })} placeholder="عنوان تمرین" className="input-field w-full md:col-span-2" maxLength={120} />
                        <select value={ex.exercise_type} onChange={(e) => updEx(si, ei, { exercise_type: e.target.value as CounselorExerciseType })} className="input-field w-full">
                          {EX_TYPES.map((t) => <option key={t} value={t}>{EX_LABEL[t]}</option>)}
                        </select>
                        <input type="number" min={3} max={60} value={ex.duration_minutes ?? 15} onChange={(e) => updEx(si, ei, { duration_minutes: Number(e.target.value) || 15 })} title="مدت (دقیقه)" className="input-field w-full" />
                      </div>
                      <textarea value={ex.instructions} onChange={(e) => updEx(si, ei, { instructions: e.target.value })} rows={2} placeholder="دستورالعمل اجرای تمرین" className="input-field mt-2 w-full py-2" maxLength={1500} />
                      <textarea value={ex.rationale} onChange={(e) => updEx(si, ei, { rationale: e.target.value })} rows={2} placeholder="هدف و توضیح علمی تمرین" className="input-field mt-2 w-full py-2" maxLength={600} />
                      <label className="mt-1.5 flex items-center gap-2 text-[12.5px] text-body"><input type="checkbox" checked={ex.is_required} onChange={(e) => updEx(si, ei, { is_required: e.target.checked })} className="h-4 w-4 accent-steel-deep" />تمرین الزامی</label>
                    </div>
                  ))}
                  <button type="button" onClick={() => updStep(si, { exercises: [...st.exercises, { title: "", instructions: "", rationale: "", exercise_type: "practice", duration_minutes: 15, is_required: true }] })} className="btn-secondary min-h-9 px-4 text-[12.5px]"><Plus className="h-3.5 w-3.5" />افزودن تمرین</button>
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setDraft((d) => (d ? { ...d, steps: [...d.steps, { title: "", goal: "", description: "", exercises: [] }] } : d))} className="btn-secondary min-h-10 px-5 text-[13px]"><Plus className="h-4 w-4" />افزودن مرحله</button>
          </div>

          <label className="mt-4 flex items-center gap-2 border-t border-ink/8 pt-4 text-[13px] font-bold text-ink">
            <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} className="h-4 w-4 accent-steel-deep" />
            پس از تأیید، برنامه بلافاصله برای مراجع منتشر شود (در غیر این صورت پیش‌نویس می‌ماند)
          </label>
          <p className="mt-1 text-[12px] text-fog">این دستیار تصمیم درمانی یا تشخیصی نمی‌گیرد؛ مسئولیت محتوای نهایی با متخصص است.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void save()} disabled={saving} className="btn-primary min-h-11 bg-steel-deep px-6 text-[14px] hover:bg-steel disabled:opacity-60">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}تأیید و ثبت برنامه در سایت
            </button>
            {savedPathId && <Link to={`/pro/clients/${relId}/paths/${savedPathId}`} className={cn("btn-secondary min-h-11 px-5 text-[14px]")}>بازبینی در سازنده‌ی مسیر <ArrowLeft className="h-4 w-4" /></Link>}
          </div>
        </ProCard>
      )}

      {raw && !draft && (
        <ProCard><h2 className="mb-2 text-[15px] font-extrabold text-ink">پاسخ خام دستیار</h2><p className="whitespace-pre-wrap text-[13.5px] leading-7 text-body">{raw.slice(0, 3000)}</p></ProCard>
      )}
    </div>
  );
}
