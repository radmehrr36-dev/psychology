import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock3,
  Lock,
  MessageCircle,
  Send,
  Target,
} from "lucide-react";
import { cn } from "../utils/cn";
import {
  ENTRY_CONDITION_LABEL,
  EX_TYPE_LABEL,
  RECURRENCE_LABEL,
  dateFa,
  dateTimeFa,
  faNum,
  proRpc,
  type CounselorPathExercise,
  type CounselorPathStep,
  type CounselorPathSummary,
} from "../pro/api";
import { ExerciseChip, PathChip, ProBar, ProCard, ProNotice, ProSpinner, StepChip, proInput } from "../pro/ui";

interface ClientPathPayload {
  path: CounselorPathSummary & { counselor_name: string };
  steps: CounselorPathStep[];
}

function ExerciseCard({
  ex,
  lockedStep,
  pathActive,
  onSubmitted,
}: {
  ex: CounselorPathExercise;
  lockedStep: boolean;
  pathActive: boolean;
  onSubmitted: () => Promise<void>;
}) {
  const latest = ex.submissions?.[0] ?? null;
  const [open, setOpen] = useState(ex.status === "pending" || ex.status === "in_progress" || ex.status === "needs_revision");
  const [text, setText] = useState(latest?.response?.text ?? "");
  const [checked, setChecked] = useState<number[]>(latest?.response?.checked ?? []);
  const [rating, setRating] = useState<number | null>(typeof latest?.response?.rating === "number" ? latest.response.rating : null);
  const [feedback, setFeedback] = useState(latest?.client_feedback ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const items = ex.content?.items ?? [];
  const min = ex.content?.min ?? 1;
  const max = ex.content?.max ?? 5;
  const disabled = lockedStep || !pathActive;

  const canComplete =
    ex.exercise_type === "checklist"
      ? items.length === 0 || checked.length === items.length
      : ex.exercise_type === "rating"
        ? rating !== null
        : ex.exercise_type === "reflection"
          ? !ex.content?.response_required || text.trim().length > 0
          : true;

  const submit = async (nextStatus: "completed" | "in_progress" | "skipped") => {
    if (busy || disabled) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    const response =
      ex.exercise_type === "reflection"
        ? { text: text.trim() }
        : ex.exercise_type === "checklist"
          ? { checked }
          : ex.exercise_type === "rating"
            ? { rating }
            : { done: nextStatus === "completed", text: text.trim() || undefined };

    const res = await proRpc("client_submit_exercise", {
      p_exercise_id: ex.id,
      p_status: nextStatus,
      p_response: response,
      p_feedback: feedback.trim() || null,
    });
    setBusy(false);
    if (res.error) return setErr(res.error);
    setOk(nextStatus === "completed" ? "تمرین و بازخورد شما ثبت شد." : nextStatus === "in_progress" ? "وضعیت به «در حال انجام» تغییر کرد." : "تمرین رد شد.");
    await onSubmitted();
  };

  return (
    <div className="rounded-2xl border border-ink/8 bg-white/85 p-4 shadow-chip">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-start gap-2.5 text-right">
          {ex.status === "completed" ? (
            <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-[#2f8d7c]" />
          ) : (
            <Circle className="mt-1 h-5 w-5 shrink-0 text-fog" />
          )}
          <span className="min-w-0">
            <span className="block font-bold text-ink">{ex.title}{!ex.is_required && <span className="ms-1.5 text-[12px] font-normal text-body">(اختیاری)</span>}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-body">
              <span>{EX_TYPE_LABEL[ex.exercise_type]}</span>
              {ex.duration_minutes && <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{faNum(ex.duration_minutes)} دقیقه</span>}
              {ex.recurrence !== "none" && <span className="rounded-full bg-[#e9f4f2] px-2 py-0.5 text-[11.5px] font-bold text-[#256b5e]">تکرار {RECURRENCE_LABEL[ex.recurrence]}</span>}
              {ex.due_date && <span>مهلت: {dateFa(ex.due_date)}</span>}
            </span>
          </span>
        </button>
        <ExerciseChip status={ex.status} />
      </div>

      {ex.counselor_feedback && (
        <div className="mt-3 rounded-xl border border-[#2f7d77]/20 bg-[#e7f5f0] px-3.5 py-2.5 text-[13.5px] text-[#256b5e]">
          <p className="flex items-center gap-1.5 font-bold"><MessageCircle className="h-4 w-4" />بازخورد مشاور:</p>
          <p className="mt-1 whitespace-pre-line">{ex.counselor_feedback}</p>
        </div>
      )}

      {open && (
        <div className="mt-4 space-y-3 border-t border-ink/6 pt-4">
          {ex.description && <p className="text-[14px] leading-7 text-body">{ex.description}</p>}
          <div className="rounded-2xl bg-cream p-3.5">
            <p className="mb-1 text-[13px] font-bold text-ink">دستورالعمل انجام:</p>
            <p className="whitespace-pre-line text-[14px] leading-7 text-body">{ex.instructions}</p>
          </div>
          {ex.counselor_note && (
            <div className="rounded-2xl bg-[#eef0fb] p-3.5 text-[13.5px] text-ink">
              <strong>توضیح مشاور برای شما:</strong> {ex.counselor_note}
            </div>
          )}
          {ex.attachment_url && (
            <div>
              {ex.attachment_url.startsWith("/") ? (
                <Link to={ex.attachment_url} className="inline-flex items-center gap-1.5 rounded-full bg-steel/10 px-4 py-2 text-[13px] font-bold text-steel hover:bg-steel/15">
                  <BookOpen className="h-4 w-4" />
                  {ex.attachment_title || "مشاهده‌ی محتوای آموزشی مرتبط"}
                </Link>
              ) : (
                <a href={ex.attachment_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-steel/10 px-4 py-2 text-[13px] font-bold text-steel hover:bg-steel/15">
                  <BookOpen className="h-4 w-4" />
                  {ex.attachment_title || "باز کردن منبع آموزشی"}
                </a>
              )}
            </div>
          )}

          {!disabled && (
            <div className="space-y-3 pt-1">
              {ex.exercise_type === "checklist" && items.length > 0 && (
                <fieldset>
                  <legend className="mb-2 text-[13.5px] font-bold text-ink">موارد زیر را انجام دهید و علامت بزنید:</legend>
                  <ul className="space-y-1.5">
                    {items.map((item, idx) => (
                      <li key={idx}>
                        <label className="flex items-center gap-2.5 rounded-xl bg-cream px-3.5 py-2.5 text-[14px] text-ink">
                          <input
                            type="checkbox"
                            checked={checked.includes(idx)}
                            onChange={(e) => setChecked(e.target.checked ? [...checked, idx] : checked.filter((x) => x !== idx))}
                            className="h-4.5 w-4.5 accent-[#4a58a6]"
                          />
                          {item}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}

              {ex.exercise_type === "rating" && (
                <fieldset>
                  <legend className="mb-2 text-[13.5px] font-bold text-ink">{ex.content?.prompt || "امتیاز خود را انتخاب کنید:"}</legend>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((val) => (
                      <label
                        key={val}
                        className={cn(
                          "flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border text-[15px] font-bold transition-colors",
                          rating === val ? "border-steel bg-steel text-white" : "border-ink/12 bg-white text-ink hover:border-steel/50"
                        )}
                      >
                        <input type="radio" name={`rate-${ex.id}`} value={val} checked={rating === val} onChange={() => setRating(val)} className="sr-only" />
                        {faNum(val)}
                      </label>
                    ))}
                  </div>
                  {(ex.content?.low_label || ex.content?.high_label) && (
                    <p className="mt-1.5 flex justify-between text-[12px] text-fog"><span>{ex.content.low_label}</span><span>{ex.content.high_label}</span></p>
                  )}
                </fieldset>
              )}

              {(ex.exercise_type === "reflection" || ex.exercise_type === "practice" || ex.exercise_type === "reading") && (
                <label className="block">
                  <span className="mb-1 block text-[13.5px] font-bold text-ink">
                    {ex.content?.prompt || (ex.exercise_type === "reflection" ? "پاسخ یا نوشته‌ی شما" : "گزارش کوتاه از انجام تمرین (اختیاری)")}
                  </span>
                  <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className={`${proInput} py-2.5 leading-7`} placeholder="تجربه یا پاسخ خود را اینجا بنویسید…" />
                </label>
              )}

              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">بازخورد یا نکته‌ای برای مشاور (اختیاری)</span>
                <textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} className={`${proInput} py-2`} placeholder="مثلاً این بخش برایم چالش‌برانگیز یا مفید بود…" />
              </label>

              {err && <ProNotice tone="error">{err}</ProNotice>}
              {ok && <ProNotice tone="ok">{ok}</ProNotice>}

              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || !canComplete} onClick={() => void submit("completed")} className="btn-primary min-h-11 px-5 text-[14px]">
                  <Send className="h-4 w-4" />
                  {ex.recurrence !== "none" && ex.status === "completed" ? "ثبت تمرین امروز" : "ثبت انجام و ارسال به مشاور"}
                </button>
                {ex.status === "pending" && (
                  <button type="button" disabled={busy} onClick={() => void submit("in_progress")} className="btn-secondary min-h-11 px-4 text-[13.5px]">در حال انجام است</button>
                )}
                {!ex.is_required && ex.status !== "skipped" && (
                  <button type="button" disabled={busy} onClick={() => void submit("skipped")} className="btn-secondary min-h-11 px-4 text-[13.5px]">رد کردن تمرین اختیاری</button>
                )}
              </div>
            </div>
          )}

          {ex.submissions?.length > 0 && (
            <div className="rounded-2xl bg-cream p-3 text-[12.5px]">
              <p className="mb-1.5 font-bold text-ink">ثبت‌های قبلی شما ({faNum(ex.submissions.length)}):</p>
              <ul className="space-y-1.5">
                {ex.submissions.slice(0, 5).map((s) => (
                  <li key={s.id} className="rounded-xl bg-white/80 px-3 py-2">
                    <span className="text-fog">{dateTimeFa(s.created_at)}</span>
                    {s.response?.text && <p className="mt-0.5 text-ink">{s.response.text}</p>}
                    {s.client_feedback && <p className="mt-0.5 text-body">بازخورد شما: {s.client_feedback}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ClientPathPage() {
  const { pathId = "" } = useParams();
  const [data, setData] = useState<ClientPathPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await proRpc<ClientPathPayload>("client_counselor_path_detail", { p_path_id: pathId });
    if (res.error || !res.data) setError(res.error ?? "مسیر یافت نشد.");
    else {
      setError(null);
      setData(res.data);
    }
    setLoading(false);
  }, [pathId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <ProSpinner label="دریافت مسیر اختصاصی شما…" />;
  if (error || !data) {
    return (
      <ProCard className="mx-auto max-w-2xl space-y-3 text-center">
        <ProNotice tone="error">{error ?? "مسیر در دسترس نیست."}</ProNotice>
        <Link to="/account/counselor" className="btn-secondary inline-flex">بازگشت به بخش مشاور من</Link>
      </ProCard>
    );
  }

  const p = data.path;
  const m = p.metrics;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/account/counselor" className="inline-flex items-center gap-1.5 text-[14px] font-bold text-steel">
        <ArrowRight className="h-4 w-4" />
        بازگشت به مشاور و مسیرهای من
      </Link>

      <ProCard>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-steel/10 px-3 py-1 text-[12.5px] font-bold text-steel">
            <Target className="h-3.5 w-3.5" />
            مسیر اختصاصی از {p.counselor_name}
          </span>
          <PathChip status={p.status} />
        </div>
        <h1 className="section-title">{p.title}</h1>
        {p.goal && <p className="mt-2 text-[15px] leading-7 text-body"><strong className="text-ink">هدف مسیر:</strong> {p.goal}</p>}
        {p.description && <p className="mt-1 whitespace-pre-line text-[14.5px] leading-7 text-body">{p.description}</p>}

        <div className="mt-5">
          <div className="mb-1.5 flex flex-wrap justify-between text-[13.5px] font-bold">
            <span className="text-ink">{faNum(m.percent)}٪ تکمیل‌شده</span>
            <span className="text-body">{faNum(m.steps_completed)} از {faNum(m.steps_total)} مرحله · {faNum(m.exercises_completed)} از {faNum(m.exercises_total - m.exercises_skipped)} تمرین</span>
          </div>
          <ProBar value={m.percent} label="پیشرفت مسیر اختصاصی" />
        </div>

        {/* نمایش بصری خط مسیر پیشرفت */}
        {data.steps.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-ink/8 pt-4" aria-label="نمای مراحل مسیر">
            {data.steps.map((st, idx) => {
              const done = st.status === "completed";
              const active = st.status === "active" || p.active_step_id === st.id;
              const locked = st.status === "locked";
              return (
                <div
                  key={st.id}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] font-bold",
                    done ? "border-[#2f7d77]/30 bg-[#e7f5f0] text-[#256b5e]" : active ? "border-steel bg-steel text-white" : locked ? "border-ink/10 bg-cream text-fog" : "border-ink/15 bg-white text-ink"
                  )}
                >
                  {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : locked ? <Lock className="h-3.5 w-3.5" /> : <span className="text-[11px]">{faNum(idx + 1)}</span>}
                  <span>{st.title}</span>
                </div>
              );
            })}
          </div>
        )}
      </ProCard>

      {p.status !== "active" && (
        <ProNotice tone="info">
          {p.status === "paused" ? "این مسیر موقتاً توسط مشاور متوقف شده است؛ تمرین‌های ثبت‌شده‌ی قبلی محفوظ هستند." : p.status === "completed" ? "این مسیر تکمیل شده است." : "این مسیر در حال حاضر قابل ثبت پاسخ جدید نیست."}
        </ProNotice>
      )}

      {/* فهرست مراحل و تمرین‌ها */}
      <div className="space-y-4">
        {data.steps.map((st, idx) => {
          const locked = st.status === "locked";
          const current = st.status === "active" || p.active_step_id === st.id;
          return (
            <ProCard key={st.id} className={cn(current && "ring-2 ring-steel/40", locked && "opacity-80")}>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[12.5px] font-bold text-fog">مرحله‌ی {faNum(idx + 1)}</p>
                  <h2 className="text-lg font-semibold text-ink">{st.title}</h2>
                  {st.goal && <p className="mt-1 text-[13.5px] text-body"><strong className="text-ink">هدف این مرحله:</strong> {st.goal}</p>}
                  {st.description && <p className="mt-1 text-[13.5px] leading-7 text-body">{st.description}</p>}
                </div>
                <StepChip status={st.status} />
              </div>

              {locked ? (
                <div className="flex items-start gap-2 rounded-2xl bg-cream px-4 py-3 text-[13.5px] text-body">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-fog" />
                  <span>
                    این مرحله هنوز باز نشده است ({ENTRY_CONDITION_LABEL[st.entry_condition_type]}
                    {st.unlock_date ? ` · تاریخ: ${dateFa(st.unlock_date)}` : ""}).
                    {st.entry_condition_note ? ` ${st.entry_condition_note}` : ""}
                  </span>
                </div>
              ) : st.exercises.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-3 text-[13.5px] text-body">هنوز تمرینی در این مرحله ثبت نشده است.</p>
              ) : (
                <div className="space-y-3">
                  {st.exercises.map((ex) => (
                    <ExerciseCard key={ex.id} ex={ex} lockedStep={locked} pathActive={p.status === "active"} onSubmitted={load} />
                  ))}
                </div>
              )}
            </ProCard>
          );
        })}
      </div>
    </div>
  );
}
