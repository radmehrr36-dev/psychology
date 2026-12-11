import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Bot, CheckCircle2, Loader2, Plus, Save, Sparkles, Trash2, Wand2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { invokeAi } from "../lib/ai";
import { proRpc, faNum, type ClientCareOverview } from "../pro/api";
import { newId } from "../assistant/store";
import { InlineLoader } from "../design/ui";
import { Composer, JumpToLatest, useStickToBottom } from "../design/Composer";
import { cn } from "../utils/cn";
import { aiPathsMode, getAiPath, saveAiPath, type AiPathRow } from "./aiPaths";
import {
  FREQUENCY_LABEL, activateFirstStep, addExercise, addStep, draftDays, emptyDraft, moveStep, parsePathDraft, patchExercise, patchStep,
  removeExercise, removeStep, validateDraft, type Frequency, type PathDraft,
} from "./logic";

/**
 * ساخت مسیر شخصی با گفت‌وگو:
 * ۱) مصاحبه‌ی کوتاه (پرسش‌های قطعی سایت، متناسب با سوابق مجاز خود کاربر — بدون تماس با مدل)
 * ۲) تولید پیش‌نویس توسط زیرسیستم مشاوره‌ی AI بر اساس پاسخ‌ها
 * ۳) ویرایش دستی مراحل/تمرین‌ها/ترتیب/زمان یا درخواست اصلاح از AI
 * ۴) تأیید کاربر ← ذخیره به‌عنوان «نسخه‌ی تأییدشده». تا پیش از تأیید، مسیر فعال نمی‌شود.
 * مسیر رسمی مشاور هرگز توسط این صفحه تغییر نمی‌کند.
 */
interface Answers {
  focus: string;
  goal: string;
  minutes: string;
  weeks: string;
  constraints: string;
  style: string;
}
type QKey = keyof Answers;
interface Question {
  key: QKey;
  text: string;
  chips: string[];
  placeholder: string;
}
interface Bubble {
  role: "ai" | "user";
  text: string;
}

const JSON_FORMAT = `خروجی را فقط به‌صورت یک شیء JSON معتبر برگردان (بدون هیچ متن قبل یا بعد):
{"title": string, "goal": string, "reason": string, "minutes_per_day": number, "review_after_days": number,
 "steps": [{"title": string, "goal": string, "duration_days": number,
   "exercises": [{"title": string, "instructions": string, "minutes": number, "frequency": "daily"|"every_other_day"|"weekly"}]}]}`;

const RULES = `قواعد الزامی:
- تشخیص پزشکی یا روان‌شناختی نده و درباره‌ی دارو چیزی نگو.
- فقط تمرین‌های خودیاری رایج و کم‌خطر پیشنهاد بده (مثل تنفس آرام، ثبت افکار، برنامه‌ریزی فعالیت‌های خوشایند، بهداشت خواب، ذهن‌آگاهی کوتاه، نوشتن قدردانی).
- مجموع زمان تمرین‌های هر روز از زمان اعلام‌شده‌ی کاربر بیشتر نشود و محدودیت‌های او رعایت شود.
- ۲ تا ۴ مرحله‌ی کوچک و پشت‌سرهم بساز؛ هر مرحله هدف روشن و ۱ تا ۳ تمرین داشته باشد.
- در «reason» کوتاه توضیح بده چرا این مسیر با پاسخ‌های کاربر و سوابقش هماهنگ است.
- اگر در پاسخ‌ها نشانه‌ی بحران یا آسیب به خود دیده می‌شود، در «reason» صریح بنویس که مراجعه به متخصص و تماس با ۱۱۵ یا ۱۲۳ در اولویت است.
- این مسیر جایگزین مسیر مشاور نیست و نباید با آن تعارض داشته باشد.`;

export function PathBuilderPage() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get("id");

  const [ready, setReady] = useState(false);
  const [recent, setRecent] = useState<Array<{ title: string; label: string | null; date: string }>>([]);
  const [counselorPaths, setCounselorPaths] = useState<string[]>([]);
  const [mode, setMode] = useState<"remote" | "memory">("remote");
  const [row, setRow] = useState<AiPathRow | null>(null);

  const [answers, setAnswers] = useState<Partial<Answers>>({});
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [qi, setQi] = useState(0);
  const [text, setText] = useState("");

  const [draft, setDraft] = useState<PathDraft | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [refine, setRefine] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const { ref: logRef, showJump, jump } = useStickToBottom([bubbles.length, aiBusy]);

  // سوابق مجاز خود کاربر (RLS) + مسیرهای رسمی مشاور (فقط عنوان، برای جلوگیری از تعارض)
  useEffect(() => {
    document.title = "ساخت مسیر شخصی | آریاسازه";
    let cancelled = false;
    void (async () => {
      const m = await aiPathsMode();
      const existing = editId ? await getAiPath(editId) : null;
      let rec: Array<{ title: string; label: string | null; date: string }> = [];
      if (supabase) {
        const { data } = await supabase.from("test_results").select("test_id,interpretation,computed_at").order("computed_at", { ascending: false }).limit(6);
        const rows = (data ?? []) as Array<{ test_id: string; interpretation: { label?: string } | null; computed_at: string }>;
        const ids = [...new Set(rows.map((r) => r.test_id))];
        const { data: t } = ids.length ? await supabase.from("tests").select("id,title_fa").in("id", ids) : { data: [] };
        const map = new Map(((t ?? []) as Array<{ id: string; title_fa: string }>).map((x) => [x.id, x.title_fa]));
        rec = rows.map((r) => ({ title: map.get(r.test_id) ?? "آزمون", label: r.interpretation?.label ?? null, date: r.computed_at.slice(0, 10) }));
      }
      const care = await proRpc<ClientCareOverview>("client_care_overview");
      if (cancelled) return;
      setMode(m);
      setRecent(rec);
      setCounselorPaths((care.data?.paths ?? []).filter((p) => p.status === "active").map((p) => p.title));
      if (existing) {
        setRow(existing);
        setDraft({
          title: existing.title, goal: existing.goal ?? "", reason: existing.reason ?? "", minutes_per_day: existing.minutes_per_day ?? 10,
          review_after_days: 14, steps: existing.steps,
        });
        setAnswers((existing.interview ?? {}) as Partial<Answers>);
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [editId]);

  const questions = useMemo<Question[]>(() => {
    // یکتا: دو نوبت از یک آزمون با برچسب یکسان نباید گزینه‌ی تکراری (و کلید تکراری) بسازد
    const fromResults = [...new Set(recent.filter((r) => r.label).map((r) => `${r.title} (${r.label})`))].slice(0, 3);
    return [
      {
        key: "focus",
        text: fromResults.length > 0 ? `در نتایج اخیر شما این موارد ثبت شده است: ${fromResults.join("، ")}. می‌خواهید روی کدام موضوع کار کنید؟ می‌توانید موضوع دیگری هم بنویسید.` : "می‌خواهید روی چه موضوعی کار کنید؟",
        chips: [...new Set([...fromResults, "مدیریت استرس", "کیفیت خواب", "تمرکز و نظم", "حال‌وهوای روزانه"])].slice(0, 6),
        placeholder: "موضوع موردنظر…",
      },
      { key: "goal", text: "در چند هفته‌ی آینده، مهم‌ترین تغییری که دوست دارید ببینید چیست؟", chips: ["آرامش بیشتر در طول روز", "خواب منظم‌تر", "کنترل بهتر نگرانی‌ها", "انرژی و انگیزه‌ی بیشتر"], placeholder: "هدف شما…" },
      { key: "minutes", text: "هر روز واقع‌بینانه چند دقیقه می‌توانید برای تمرین کنار بگذارید؟", chips: ["۵ دقیقه", "۱۰ دقیقه", "۱۵ دقیقه", "۲۰ دقیقه", "۳۰ دقیقه"], placeholder: "مثلاً ۱۰ دقیقه" },
      { key: "weeks", text: "مسیر چند هفته طول بکشد؟", chips: ["۱ هفته", "۲ هفته", "۳ هفته", "۴ هفته"], placeholder: "مثلاً ۲ هفته" },
      { key: "constraints", text: "محدودیت یا شرایط خاصی هست که باید در نظر بگیرم؟ (مثل شیفت کاری، مراقبت از فرزند، محدودیت جسمی)", chips: ["محدودیت خاصی ندارم", "صبح‌ها وقت ندارم", "فقط شب‌ها وقت دارم"], placeholder: "محدودیت‌ها…" },
      { key: "style", text: "چه نوع تمرینی را بیشتر می‌پسندید؟", chips: ["تنفس و آرام‌سازی", "نوشتن و ثبت افکار", "تمرین رفتاری و عملی", "مطالعه‌ی کوتاه", "ترکیبی"], placeholder: "ترجیح شما…" },
    ];
  }, [recent]);

  useEffect(() => {
    if (ready && !editId && bubbles.length === 0 && questions.length > 0) {
      setBubbles([
        { role: "ai", text: "سلام! با چند پرسش کوتاه، مسیری می‌سازیم که با شرایط خودتان جور باشد. پیش‌نویس را می‌توانید کامل ویرایش کنید و فقط با تأیید شما فعال می‌شود." },
        { role: "ai", text: questions[0].text },
      ]);
    }
  }, [ready, editId, bubbles.length, questions]);


  const interviewDone = qi >= questions.length;

  const answer = (value: string) => {
    const v = value.trim();
    if (!v || interviewDone) return;
    const q = questions[qi];
    setAnswers((a) => ({ ...a, [q.key]: v }));
    const next = qi + 1;
    setBubbles((b) => [
      ...b,
      { role: "user", text: v },
      { role: "ai", text: next < questions.length ? questions[next].text : "ممنون. همه‌ی اطلاعات لازم را دارم. با دکمه‌ی زیر پیش‌نویس مسیر ساخته می‌شود؛ بعد می‌توانید هر بخش را تغییر دهید." },
    ]);
    setQi(next);
    setText("");
  };

  const contextBlock = () => {
    const a = answers;
    return [
      "[طراحی مسیر شخصی بر اساس گفت‌وگو با خود کاربر]",
      "پاسخ‌های کاربر:",
      `- موضوع: ${a.focus ?? "—"}`,
      `- هدف: ${a.goal ?? "—"}`,
      `- زمان روزانه: ${a.minutes ?? "—"}`,
      `- مدت مسیر: ${a.weeks ?? "—"}`,
      `- محدودیت‌ها: ${a.constraints ?? "—"}`,
      `- نوع تمرین دلخواه: ${a.style ?? "—"}`,
      recent.length > 0 ? `نتایج اخیر آزمون‌های کاربر (آموزشی، نه تشخیصی):\n${recent.map((r) => `- ${r.title}: ${r.label ?? "بدون برچسب"} (${r.date})`).join("\n")}` : "کاربر هنوز نتیجه‌ی آزمونی ندارد.",
      counselorPaths.length > 0 ? `مسیرهای رسمی فعال مشاور (تغییر نده و با آن‌ها تعارض نساز): ${counselorPaths.join("، ")}` : "",
    ].filter(Boolean).join("\n");
  };

  const runAi = async (instruction: string) => {
    setAiBusy(true);
    setMsg(null);
    const r = await invokeAi("growth_suggestion", `${contextBlock()}\n\n${instruction}\n\n${RULES}\n\n${JSON_FORMAT}`);
    setAiBusy(false);
    if (!r.ok || !r.text) {
      setMsg({ kind: "err", text: r.queued ? `${r.message ?? "درخواست در صف قرار گرفت."} می‌توانید فعلاً مسیر را دستی بسازید.` : r.message ?? "تولید پیش‌نویس ناموفق بود. می‌توانید مسیر را دستی بسازید." });
      return;
    }
    const parsed = parsePathDraft(r.text);
    if (!parsed) return setMsg({ kind: "err", text: "پاسخ هوش مصنوعی ساختار معتبر نداشت. دوباره تلاش کنید یا مسیر را دستی بسازید." });
    // وضعیت مشارکت ثبت‌شده‌ی قبلی هنگام اصلاح حفظ نمی‌شود چون مراحل عوض می‌شوند؛ مسیر تا تأیید دوباره «پیشنهادی» است
    setDraft(parsed);
    setMsg({ kind: "ok", text: "پیش‌نویس آماده است. هر بخش را می‌توانید ویرایش کنید؛ تا تأیید نکنید فعال نمی‌شود." });
  };

  const generate = () => void runAi("یک پیش‌نویس مسیر بهبود شخصی طراحی کن.");
  const refineWithAi = (e: FormEvent) => {
    e.preventDefault();
    if (!draft || refine.trim().length < 3) return;
    const compact = JSON.stringify({ ...draft, steps: draft.steps.map((s) => ({ title: s.title, goal: s.goal, duration_days: s.duration_days, exercises: s.exercises.map((x) => ({ title: x.title, instructions: x.instructions, minutes: x.minutes, frequency: x.frequency })) })) });
    void runAi(`پیش‌نویس فعلی مسیر:\n${compact}\n\nدرخواست اصلاح کاربر: ${refine.trim()}\nپیش‌نویس را مطابق این درخواست اصلاح کن و بقیه‌ی بخش‌ها را تا حد امکان حفظ کن.`);
    setRefine("");
  };

  const persist = async (status: "draft" | "approved") => {
    if (!draft || !userId) return;
    const err = validateDraft(draft);
    if (err) return setMsg({ kind: "err", text: err });
    setSaving(true);
    const now = new Date().toISOString();
    const review = new Date(Date.now() + Math.max(draftDays(draft.steps), draft.review_after_days) * 86400000).toISOString().slice(0, 10);
    const next: AiPathRow = {
      id: row?.id ?? newId(),
      title: draft.title.trim(),
      goal: draft.goal.trim() || null,
      reason: draft.reason.trim() || null,
      status,
      minutes_per_day: draft.minutes_per_day,
      review_at: status === "approved" ? row?.review_at ?? review : row?.review_at ?? null,
      steps: status === "approved" ? activateFirstStep(draft.steps) : draft.steps,
      interview: answers as Record<string, unknown>,
      approved_at: status === "approved" ? row?.approved_at ?? now : null,
      created_at: row?.created_at ?? now,
      updated_at: now,
    };
    const res = await saveAiPath(userId, next);
    setSaving(false);
    if (!res.ok) return setMsg({ kind: "err", text: res.message ?? "ذخیره ناموفق بود." });
    setRow(next);
    if (status === "approved") navigate("/account/growth");
    else setMsg({ kind: "ok", text: mode === "memory" ? "پیش‌نویس تا پایان این نشست نگه‌داری می‌شود (ذخیره‌ی دائمی هنوز فعال نیست)." : "پیش‌نویس ذخیره شد؛ هنوز فعال نشده است." });
  };

  if (!ready) return <InlineLoader label="آماده‌سازی گفت‌وگو…" />;

  const q = !interviewDone ? questions[qi] : null;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1.5">مسیر بهبود · ساخت با گفت‌وگو</p>
          <h1 className="text-[1.6rem] font-extrabold leading-tight text-ink">{row?.status === "approved" ? "ویرایش مسیر تأییدشده" : "مسیر شخصی خودتان را بسازید"}</h1>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-7 text-body">این مسیر پیشنهاد هوش مصنوعی است، نه تشخیص یا درمان. شما آن را ویرایش و تأیید می‌کنید. مسیر رسمی مشاور از این‌جا تغییر نمی‌کند.</p>
        </div>
        <Link to="/account/growth" className="ds-btn ds-btn--secondary ds-btn--sm">
          بازگشت به مسیر بهبود
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      {msg && <p role={msg.kind === "ok" ? "status" : "alert"} className={cn("rounded-2xl px-4 py-3 text-[14px] font-semibold leading-7", msg.kind === "ok" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fbeceb] text-[#8f322d]")}>{msg.text}</p>}
      {mode === "memory" && <p role="status" className="rounded-2xl bg-[#fdf6e8] px-4 py-3 text-[13px] leading-7 text-[#8a5a14]">ذخیره‌ی دائمی مسیرهای شخصی هنوز در پایگاه داده فعال نشده است؛ مسیر تا پایان همین نشست نگه‌داری می‌شود.</p>}

      {/* ───── مرحله‌ی ۱: گفت‌وگو ───── */}
      {!draft && (
        <section className="ds-card flex flex-col overflow-hidden" aria-label="گفت‌وگوی طراحی مسیر">
          <div ref={logRef} className="ds-chat__log max-h-[26rem] min-h-[14rem]" role="log" aria-live="polite">
            {bubbles.map((b, i) => (
              <div key={i} className={cn("ds-bubble", b.role === "user" ? "ds-bubble--user" : "ds-bubble--assistant")}>
                {b.role === "ai" && <Bot className="mb-0.5 inline h-3.5 w-3.5 text-steel" aria-hidden="true" />} {b.text}
              </div>
            ))}
            {aiBusy && (
              <div className="ds-bubble ds-bubble--assistant" role="status">
                <span className="ds-typing"><i /><i /><i /></span> در حال طراحی پیش‌نویس…
              </div>
            )}
            <JumpToLatest visible={showJump} onJump={jump} />
          </div>
          <div className="ds-chat__composer">
            {q ? (
              <>
                <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                  {q.chips.map((c, ci) => (
                    <button key={`${q.key}-${ci}`} type="button" onClick={() => answer(c)} className="chip !min-h-9 shrink-0 text-[12.5px]">{c}</button>
                  ))}
                </div>
                <Composer value={text} onChange={(v) => { setText(v.slice(0, 300)); }} onSubmit={() => { answer(text); setText(""); }} placeholder={q.placeholder} ariaLabel={q.text} />
                <p className="mt-1.5 text-[11.5px] text-fog">پرسش {faNum(qi + 1)} از {faNum(questions.length)}</p>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={generate} disabled={aiBusy} className="ds-btn ds-btn--primary">
                  {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                  ساخت پیش‌نویس مسیر با هوش مصنوعی
                </button>
                <button type="button" onClick={() => setDraft(emptyDraft(10))} disabled={aiBusy} className="ds-btn ds-btn--secondary">ساخت دستی مسیر</button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ───── مرحله‌ی ۲ و ۳: پیش‌نویس قابل ویرایش ───── */}
      {draft && (
        <>
          <section className="ds-card p-5 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className={cn("rounded-full px-2.5 py-1 text-[11.5px] font-extrabold", row?.status === "approved" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fdf6e8] text-[#8a5a14]")}>
                {row?.status === "approved" ? "نسخه‌ی تأییدشده (در حال ویرایش)" : "نسخه‌ی پیشنهادی — هنوز فعال نشده"}
              </span>
              <span className="text-[12.5px] font-bold text-body">حدود {faNum(draftDays(draft.steps))} روز · {faNum(draft.steps.length)} مرحله</span>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block md:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان مسیر *</span><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={120} className="input" /></label>
              <label className="block md:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">هدف</span><textarea value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: e.target.value })} rows={2} maxLength={500} className="input" /></label>
              {draft.reason && <p className="rounded-2xl bg-[var(--c-soft)] px-4 py-3 text-[13px] leading-7 text-body md:col-span-2"><strong className="text-ink">دلیل پیشنهاد این مسیر:</strong> {draft.reason}</p>}
              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">زمان روزانه (دقیقه)</span><input type="number" min={3} max={60} value={draft.minutes_per_day} onChange={(e) => setDraft({ ...draft, minutes_per_day: Math.min(60, Math.max(3, Number(e.target.value) || 10)) })} className="input" /></label>
              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">بازبینی و ارزیابی مجدد پس از (روز)</span><input type="number" min={7} max={90} value={draft.review_after_days} onChange={(e) => setDraft({ ...draft, review_after_days: Math.min(90, Math.max(7, Number(e.target.value) || 14)) })} className="input" /></label>
            </div>
          </section>

          <ol className="ds-timeline" aria-label="مراحل مسیر (قابل ویرایش)">
            {draft.steps.map((s, si) => (
              <li key={s.id} className="ds-timeline__item" data-state={s.status}>
                <span className="ds-timeline__node" aria-hidden="true">{s.status === "done" ? <CheckCircle2 className="h-4 w-4" /> : faNum(si + 1)}</span>
                <div className="ds-card p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13.5px] font-extrabold text-ink">مرحله‌ی {faNum(si + 1)}</p>
                    <div className="flex items-center">
                      <button type="button" className="ds-icon-btn !h-9 !w-9" disabled={si === 0} onClick={() => setDraft(moveStep(draft, si, -1))} aria-label="انتقال مرحله به بالا"><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" className="ds-icon-btn !h-9 !w-9" disabled={si === draft.steps.length - 1} onClick={() => setDraft(moveStep(draft, si, 1))} aria-label="انتقال مرحله به پایین"><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" className="ds-icon-btn !h-9 !w-9 text-[#a33a34]" onClick={() => setDraft(removeStep(draft, si))} aria-label="حذف مرحله"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="grid gap-2 md:grid-cols-4">
                    <input value={s.title} onChange={(e) => setDraft(patchStep(draft, si, { title: e.target.value }))} placeholder="عنوان مرحله *" maxLength={120} className="input md:col-span-3" aria-label="عنوان مرحله" />
                    <label className="flex items-center gap-2 text-[12.5px] font-bold text-body">
                      <input type="number" min={1} max={60} value={s.duration_days} onChange={(e) => setDraft(patchStep(draft, si, { duration_days: Math.min(60, Math.max(1, Number(e.target.value) || 7)) }))} className="input" aria-label="مدت مرحله به روز" />
                      روز
                    </label>
                    <input value={s.goal} onChange={(e) => setDraft(patchStep(draft, si, { goal: e.target.value }))} placeholder="هدف این مرحله" maxLength={400} className="input md:col-span-4" aria-label="هدف مرحله" />
                  </div>
                  <ul className="mt-3 space-y-2">
                    {s.exercises.map((x, ei) => (
                      <li key={x.id} className="rounded-2xl bg-[var(--c-soft)] p-3">
                        <div className="grid gap-2 md:grid-cols-12">
                          <input value={x.title} onChange={(e) => setDraft(patchExercise(draft, si, ei, { title: e.target.value }))} placeholder="عنوان تمرین *" maxLength={120} className="input md:col-span-6" aria-label="عنوان تمرین" />
                          <label className="flex items-center gap-1.5 text-[12px] font-bold text-body md:col-span-2">
                            <input type="number" min={2} max={60} value={x.minutes} onChange={(e) => setDraft(patchExercise(draft, si, ei, { minutes: Math.min(60, Math.max(2, Number(e.target.value) || 10)) }))} className="input" aria-label="مدت تمرین به دقیقه" />
                            دقیقه
                          </label>
                          <select value={x.frequency} onChange={(e) => setDraft(patchExercise(draft, si, ei, { frequency: e.target.value as Frequency }))} className="input md:col-span-3" aria-label="تکرار تمرین">
                            {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}
                          </select>
                          <button type="button" className="ds-icon-btn text-[#a33a34] md:col-span-1" onClick={() => setDraft(removeExercise(draft, si, ei))} aria-label="حذف تمرین"><Trash2 className="h-4 w-4" /></button>
                          <textarea value={x.instructions} onChange={(e) => setDraft(patchExercise(draft, si, ei, { instructions: e.target.value }))} rows={2} placeholder="دستورالعمل انجام تمرین" maxLength={1200} className="input md:col-span-12" aria-label="دستورالعمل تمرین" />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => setDraft(addExercise(draft, si))} className="ds-btn ds-btn--ghost ds-btn--sm mt-2"><Plus className="h-4 w-4" aria-hidden="true" />افزودن تمرین</button>
                </div>
              </li>
            ))}
          </ol>
          <button type="button" onClick={() => setDraft(addStep(draft))} className="ds-btn ds-btn--secondary"><Plus className="h-4 w-4" aria-hidden="true" />افزودن مرحله</button>

          <section className="ds-card p-5">
            <h2 className="mb-2 flex items-center gap-2 text-[15.5px] font-extrabold text-ink"><Wand2 className="h-4.5 w-4.5 text-steel" aria-hidden="true" />اصلاح مسیر با کمک هوش مصنوعی</h2>
            <form onSubmit={refineWithAi} className="flex flex-wrap items-end gap-2">
              <textarea value={refine} onChange={(e) => setRefine(e.target.value)} rows={2} maxLength={600} placeholder="مثلاً: تمرین‌ها را کوتاه‌تر کن و یک مرحله برای خواب اضافه کن" className="input min-w-56 flex-1" aria-label="درخواست اصلاح از هوش مصنوعی" />
              <button type="submit" disabled={aiBusy || refine.trim().length < 3} className="ds-btn ds-btn--secondary">
                {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                اصلاح کن
              </button>
            </form>
            <p className="mt-1.5 text-[12px] text-fog">پس از اصلاح، مسیر دوباره «پیشنهادی» است و تا تأیید شما تغییری در نسخه‌ی فعال ایجاد نمی‌شود.</p>
          </section>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void persist("approved")} disabled={saving} className="ds-btn ds-btn--primary ds-btn--lg">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              تأیید و فعال‌سازی مسیر
            </button>
            {row?.status !== "approved" && (
              <button type="button" onClick={() => void persist("draft")} disabled={saving} className="ds-btn ds-btn--secondary ds-btn--lg"><Save className="h-4.5 w-4.5" aria-hidden="true" />ذخیره‌ی پیش‌نویس</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
