import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Bot, Loader2, Plus, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import { invokeAi } from "../lib/ai";
import { proRpc, faNum, type ClientSummary, type CounselorExerciseType } from "./api";
import { ProCard, ProNotice, ProSpinner } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";

interface DraftExercise {
  title: string;
  instructions: string;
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
  steps: DraftStep[];
}

const EX_TYPES: CounselorExerciseType[] = ["reflection", "checklist", "rating", "practice", "reading"];
const EX_LABEL: Record<CounselorExerciseType, string> = {
  reflection: "نوشتاری",
  checklist: "چک‌لیست",
  rating: "خودارزیابی",
  practice: "عملی",
  reading: "مطالعه",
};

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
      steps: o.steps.slice(0, 8).map((s) => ({
        title: String(s.title ?? "مرحله").slice(0, 120),
        goal: String(s.goal ?? "").slice(0, 400),
        description: String(s.description ?? "").slice(0, 600),
        exercises: (Array.isArray(s.exercises) ? s.exercises : []).slice(0, 6).map((e) => ({
          title: String(e.title ?? "تمرین").slice(0, 120),
          instructions: String(e.instructions ?? "").slice(0, 1500),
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

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  const client = clients.find((c) => c.id === relId) ?? null;
  const canManagePaths = Boolean(client?.scopes?.manage_paths);
  const aiSummaryAllowed = Boolean(client?.scopes?.ai_summary);

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    if (!relId) return setMsg({ kind: "err", text: "ابتدا مراجع را انتخاب کنید." });
    if (!canManagePaths) {
      return setMsg({ kind: "err", text: "مراجع مجوز طراحی مسیر را برای شما فعال نکرده است." });
    }
    if (prompt.trim().length < 10) return setMsg({ kind: "err", text: "درخواست را کامل‌تر بنویسید (حداقل ۱۰ حرف)." });

    setAiBusy(true);
    setMsg(null);
    setRaw(null);
    setSavedPathId(null);

    // استفاده اختصاصی از زیرسیستم ai_counsel با رعایت رضایت مراجع
    const consentContext = aiSummaryAllowed
      ? `(رضایت مراجع برای همفکری هوشمند فعال است)`
      : `(نکته محرمانه: مراجع رضایت خلاصه پرونده هوشمند را فعال نکرده است؛ لطفاً صرفاً بر اساس ساختار کلی رفتار و بدون استناد به داده‌های حساس پاسخ دهید.)`;

    const r = await invokeAi(
      "ai_counsel",
      `درخواست متخصص برای مراجع «${client?.client_name ?? ""}» ${consentContext}:\n${prompt.trim()}\n\nفقط و فقط یک بلوک JSON معتبر با این ساختار دقیق بازگردان (بدون متن اضافه قبل از { و بعد از }): {"title": string, "goal": string, "description": string, "duration_days": number, "steps": [{"title": string, "goal": string, "description": string, "exercises": [{"title": string, "instructions": string, "exercise_type": "reflection|checklist|rating|practice|reading", "duration_minutes": number, "is_required": boolean}]}]} — در ادامه توضیح علمی و هدف هر تمرین را کوتاه ذکر کن.`
    );

    setAiBusy(false);
    if (!r.ok) return setMsg({ kind: "err", text: r.message ?? "تولید پیش‌نویس ناموفق بود." });

    setRaw(r.text ?? "");
    const parsed = extractJson(r.text ?? "");
    if (!parsed) {
      return setMsg({
        kind: "err",
        text: "ساختار پاسخ مدل معتبر نبود؛ لطفاً درخواست را واضح‌تر بازنویسی و مجدداً تلاش کنید.",
      });
    }

    setDraft(parsed);
    setMsg({
      kind: "ok",
      text: "پیش‌نویس برنامه آماده بررسی است. پس از ویرایش، آن را تأیید کنید. هیچ برنامه‌ای تا قبل از تأیید شما برای مراجع منتشر نخواهد شد.",
    });
  };

  const save = async () => {
    if (!draft || !relId) return;
    if (draft.title.trim().length < 2) return setMsg({ kind: "err", text: "عنوان برنامه حداقل ۲ کاراکتر است." });
    if (draft.steps.length === 0) return setMsg({ kind: "err", text: "حداقل یک مرحله لازم است." });

    setSaving(true);
    setMsg(null);

    try {
      // ثبت مسیر جدید در پایگاه‌داده
      const pathRes = await proRpc<string>("pro_save_counselor_path", {
        p_relationship_id: relId,
        p_path_id: null,
        p_payload: {
          title: draft.title.trim(),
          goal: draft.goal.trim(),
          description: draft.description.trim(),
          planned_steps_count: draft.steps.length,
          status: "draft",
        },
      });

      if (pathRes.error || !pathRes.data) throw new Error(pathRes.error ?? "ساخت مسیر ناموفق بود.");
      const pathId = pathRes.data;

      // ثبت تک‌تک مراحل و تمرین‌ها
      for (const [si, st] of draft.steps.entries()) {
        const stepRes = await proRpc<string>("pro_save_path_step", {
          p_path_id: pathId,
          p_step_id: null,
          p_payload: {
            title: st.title.trim() || `مرحله‌ی ${faNum(si + 1)}`,
            goal: st.goal.trim(),
            description: st.description.trim(),
            entry_condition_type: si === 0 ? "none" : "previous_step_completed",
            entry_condition_note: "",
            unlock_date: null,
          },
        });

        if (stepRes.error || !stepRes.data) throw new Error(stepRes.error ?? `ثبت مرحله‌ی ${si + 1} ناموفق بود.`);

        for (const ex of st.exercises) {
          const exRes = await proRpc("pro_save_path_exercise", {
            p_step_id: stepRes.data,
            p_exercise_id: null,
            p_payload: {
              template_exercise_id: null,
              title: ex.title.trim() || "تمرین",
              description: "",
              instructions: ex.instructions.trim() || ex.title.trim(),
              exercise_type: ex.exercise_type,
              content: {},
              duration_minutes: ex.duration_minutes,
              start_date: null,
              due_date: null,
              recurrence: "daily",
              attachment_title: "",
              attachment_url: "",
              library_item_type: null,
              library_item_slug: null,
              counselor_note: "",
              is_required: ex.is_required,
              status: "pending",
            },
          });
          if (exRes.error) throw new Error(exRes.error);
        }
      }

      setSavedPathId(pathId);
      setMsg({
        kind: "ok",
        text: `برنامه با موفقیت در دیتابیس ذخیره شد و در پرونده «${client?.client_name}» قرار گرفت. از طریق سازنده مسیر می‌توانید آن را فعال کنید تا در پنل مراجع نمایش داده شود.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "ثبت برنامه ناموفق بود." });
    } finally {
      setSaving(false);
    }
  };

  const updStep = (i: number, patch: Partial<DraftStep>) =>
    setDraft((d) => (d ? { ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : d));

  const updEx = (si: number, ei: number, patch: Partial<DraftExercise>) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            steps: d.steps.map((s, j) =>
              j === si ? { ...s, exercises: s.exercises.map((e, k) => (k === ei ? { ...e, ...patch } : e)) } : s
            ),
          }
        : d
    );

  return (
    <div className="space-y-5">
      <header>
        <p className="section-label mb-1">دستیار تخصصی روان‌شناس (ai_counsel)</p>
        <h1 className="section-title">طراحی هوشمند برنامه تمرینی مراجعان</h1>
        <p className="mt-1 max-w-3xl text-[14px] leading-7 text-body">
          دستیار اختصاصی متخصص با در نظر گرفتن مجوزها و ارتباط مراجع، برنامه متناسب را پیشنهاد می‌دهد. متخصص می‌تواند آن را ویرایش کرده و پس از تأیید، مستقیماً در پرونده مراجع ثبت کند.
        </p>
      </header>

      {msg && <ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice>}

      {loading ? (
        <ProSpinner label="دریافت مراجعان…" />
      ) : clients.length === 0 ? (
        <ProCard className="py-12 text-center">
          <p className="font-bold text-ink">شما در حال حاضر مراجع فعالی ندارید.</p>
          <Link to="/pro/clients" className="btn-secondary mt-3 min-h-10 px-5 text-[13.5px]">
            مدیریت مراجعان
          </Link>
        </ProCard>
      ) : (
        <ProCard>
          <form onSubmit={generate} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">انتخاب مراجع *</span>
                <select
                  value={relId}
                  onChange={(e) => setRelId(e.target.value)}
                  className="input-field w-full text-[13px]"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.client_name}
                    </option>
                  ))}
                </select>
              </label>

              {client && (
                <div className="flex flex-col justify-end text-[12px] text-body">
                  <p>
                    مجوز طراحی مسیر:{" "}
                    <strong className={canManagePaths ? "text-emerald-700" : "text-rose-600"}>
                      {canManagePaths ? "مجاز" : "غیرفعال"}
                    </strong>
                  </p>
                  <p className="mt-0.5">
                    رضایت هوش مصنوعی:{" "}
                    <strong>{aiSummaryAllowed ? "فعال" : "محرمانه (بدون خواندن داده حساس)"}</strong>
                  </p>
                </div>
              )}
            </div>

            {!canManagePaths && (
              <div className="flex items-center gap-2 rounded-2xl bg-amber-50 p-3 text-[12.5px] font-semibold text-amber-900 border border-amber-200">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                این مراجع دسترسی طراحی مسیر اختصاصی را برای شما فعال نکرده است.
              </div>
            )}

            <label className="block">
              <span className="mb-1 block text-[13px] font-bold text-ink">درخواست شما به زبان طبیعی *</span>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="مثلاً: برای این مراجع یک برنامه ده‌روزه کاهش استرس با تمرین‌های روزانه حداکثر پانزده دقیقه‌ای طراحی کن که روی خودآگاهی و تنفس تمرکز داشته باشد."
                className="input-field w-full py-3 text-[13.5px] leading-7"
              />
            </label>

            <button
              type="submit"
              disabled={aiBusy || !canManagePaths}
              className="btn-primary min-h-11 bg-steel-deep px-6 text-[14px] hover:bg-steel disabled:opacity-50"
            >
              {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              تولید پیش‌نویس برنامه با ai_counsel
            </button>
          </form>
        </ProCard>
      )}

      {/* پیش‌نویس برنامه قبل از انتشار */}
      {draft && (
        <ProCard>
          <div className="mb-4 flex items-center justify-between border-b border-ink/8 pb-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <Bot className="h-5 w-5 text-steel-deep" />
              پیش‌نویس برنامه (قابل ویرایش — نیازمند تأیید متخصص)
            </h2>
            <span className="rounded-full bg-mist px-3 py-0.5 text-xs font-bold text-steel">
              پیش‌نویس منتشرنشده
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-bold text-ink">عنوان کلی برنامه *</span>
              <input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="input-field w-full text-[13px]"
                maxLength={120}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-bold text-ink">مدت زمان برنامه (روز)</span>
              <input
                type="number"
                min={3}
                max={60}
                value={draft.duration_days}
                onChange={(e) => setDraft({ ...draft, duration_days: Number(e.target.value) || 10 })}
                className="input-field w-full text-[13px]"
              />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-1 block text-[12.5px] font-bold text-ink">هدف اصلی برنامه</span>
              <textarea
                value={draft.goal}
                onChange={(e) => setDraft({ ...draft, goal: e.target.value })}
                rows={2}
                className="input-field w-full py-2 text-[13px]"
                maxLength={500}
              />
            </label>
          </div>

          {/* لیست مراحل و تمرین‌ها */}
          <div className="mt-5 space-y-4">
            {draft.steps.map((st, si) => (
              <div key={si} className="rounded-2xl border border-ink/8 bg-white/70 p-4">
                <div className="flex items-center justify-between gap-2 border-b border-ink/6 pb-2">
                  <p className="text-[14px] font-extrabold text-ink">مرحله‌ی {(si + 1).toLocaleString("fa-IR")}</p>
                  <button
                    type="button"
                    onClick={() => setDraft((d) => (d ? { ...d, steps: d.steps.filter((_, j) => j !== si) } : d))}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-rose-600 hover:bg-rose-50"
                    aria-label="حذف این مرحله"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  <input
                    value={st.title}
                    onChange={(e) => updStep(si, { title: e.target.value })}
                    placeholder="عنوان مرحله"
                    className="input-field w-full text-[13px]"
                    maxLength={120}
                  />
                  <input
                    value={st.goal}
                    onChange={(e) => updStep(si, { goal: e.target.value })}
                    placeholder="هدف و شاخص این مرحله"
                    className="input-field w-full text-[13px]"
                    maxLength={400}
                  />
                </div>

                <div className="mt-3 space-y-2">
                  {st.exercises.map((ex, ei) => (
                    <div key={ei} className="rounded-xl bg-cream p-3 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink">تمرین {(ei + 1).toLocaleString("fa-IR")}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updStep(si, { exercises: st.exercises.filter((_, k) => k !== ei) })
                          }
                          className="text-[12px] font-bold text-rose-600 hover:underline"
                        >
                          حذف
                        </button>
                      </div>

                      <div className="mt-2 grid gap-2 md:grid-cols-4">
                        <input
                          value={ex.title}
                          onChange={(e) => updEx(si, ei, { title: e.target.value })}
                          placeholder="عنوان تمرین"
                          className="input-field w-full text-[12.5px] md:col-span-2"
                        />
                        <select
                          value={ex.exercise_type}
                          onChange={(e) => updEx(si, ei, { exercise_type: e.target.value as CounselorExerciseType })}
                          className="input-field w-full text-[12px]"
                        >
                          {EX_TYPES.map((t) => (
                            <option key={t} value={t}>{EX_LABEL[t]}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={3}
                          max={60}
                          value={ex.duration_minutes ?? 15}
                          onChange={(e) => updEx(si, ei, { duration_minutes: Number(e.target.value) || 15 })}
                          title="مدت زمان (دقیقه)"
                          className="input-field w-full text-[12.5px]"
                        />
                      </div>

                      <textarea
                        value={ex.instructions}
                        onChange={(e) => updEx(si, ei, { instructions: e.target.value })}
                        rows={2}
                        placeholder="دستورالعمل و هدف علمی تمرین…"
                        className="input-field mt-2 w-full py-2 text-[12.5px]"
                        maxLength={1500}
                      />
                      <label className="mt-2 flex items-center gap-2 text-[12px] text-body">
                        <input
                          type="checkbox"
                          checked={ex.is_required}
                          onChange={(e) => updEx(si, ei, { is_required: e.target.checked })}
                          className="h-4 w-4 accent-steel-deep"
                        />
                        <span>تمرین الزامی است</span>
                      </label>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      updStep(si, {
                        exercises: [
                          ...st.exercises,
                          { title: "", instructions: "", exercise_type: "practice", duration_minutes: 15, is_required: true },
                        ],
                      })
                    }
                    className="btn-secondary !min-h-8 px-3 text-[12px]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن تمرین
                  </button>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                setDraft((d) =>
                  d ? { ...d, steps: [...d.steps, { title: "", goal: "", description: "", exercises: [] }] } : d
                )
              }
              className="btn-secondary min-h-10 px-4 text-[13px]"
            >
              <Plus className="h-4 w-4" />
              افزودن مرحله جدید
            </button>
          </div>

          {/* دکمه‌های تأیید نهایی متخصص */}
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-ink/8 pt-4">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="btn-primary min-h-11 bg-steel-deep px-6 text-[14px] hover:bg-steel disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              تأیید و ثبت نهایی در پرونده مراجع
            </button>
            {savedPathId && (
              <Link
                to={`/pro/clients/${relId}/paths/${savedPathId}`}
                className="btn-secondary min-h-11 px-5 text-[14px]"
              >
                بازبینی و فعال‌سازی در سازنده‌ی مسیر <ArrowLeft className="h-4 w-4" />
              </Link>
            )}
          </div>
        </ProCard>
      )}

      {raw && !draft && (
        <ProCard>
          <h2 className="mb-2 text-[14px] font-extrabold text-ink">پاسخ متنی دستیار</h2>
          <p className="whitespace-pre-wrap text-[13px] leading-7 text-body">{raw.slice(0, 3000)}</p>
        </ProCard>
      )}
    </div>
  );
}
