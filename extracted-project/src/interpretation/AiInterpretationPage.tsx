import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Bot, CheckCircle2, Compass, Layers, Lightbulb, Loader2, MessagesSquare, Route, ShieldCheck, Sparkles, Stethoscope } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { fetchQueuedResult, invokeAi, type AiInvokeResult } from "../lib/ai";
import * as store from "../assistant/store";
import { AppLoader, Reveal } from "../design/ui";
import { Composer, JumpToLatest, useStickToBottom } from "../design/Composer";
import { cn } from "../utils/cn";
import {
  buildFollowupPrompt, buildInterpretationPrompt, hasCustomGuidance, parseInterpretation,
  type AiInterpretation, type OtherResult, type RangeRow, type ResultInfo, type TestMeta,
} from "./guidance";
import { parseLayout } from "./layout";
import { LayoutRenderer } from "./LayoutRenderer";

interface Turn {
  id: string;
  role: "user" | "assistant";
  text: string;
}

/** زیرسیستم «تفسیر آزمون‌ها» در درگاه موجود؛ اگر نسخه‌ی مستقر purpose جدید را نشناسد، از purpose قدیمی همان زیرسیستم استفاده می‌شود */
async function callInterpret(input: string): Promise<AiInvokeResult> {
  const r = await invokeAi("result_interpretation", input);
  if (!r.ok && r.error === "bad_purpose") return invokeAi("dossier_summary", input);
  return r;
}

function Block({ icon, title, children, tone = "default" }: { icon: ReactNode; title: string; children: ReactNode; tone?: "default" | "warn" }) {
  return (
    <Reveal>
      <section className={cn("ds-card p-5", tone === "warn" && "!bg-[#fffaf0]")}>
        <h2 className="mb-2.5 flex items-center gap-2 text-[16px] font-extrabold text-ink">
          {icon}
          {title}
        </h2>
        {children}
      </section>
    </Reveal>
  );
}

/**
 * تفسیر اختصاصی نتیجه‌ی یک آزمون با هوش مصنوعی + گفت‌وگوی وابسته به همان نتیجه.
 * مسیر جدا از «نتیجه‌ی استاندارد» است؛ نتیجه‌ی استاندارد بدون AI همیشه در دسترس می‌ماند.
 * تفسیر و گفت‌وگو با شناسه‌ی همان نوبت آزمون (attempt) در حساب کاربر ذخیره می‌شود.
 */
export function AiInterpretationPage() {
  const { slug = "", attemptId = "" } = useParams();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const [test, setTest] = useState<TestMeta | null>(null);
  const [result, setResult] = useState<ResultInfo | null>(null);
  const [ranges, setRanges] = useState<RangeRow[]>([]);
  const [others, setOthers] = useState<OtherResult[]>([]);
  const [conv, setConv] = useState<store.Conversation | null>(null);
  const [interp, setInterp] = useState<AiInterpretation | null>(null);
  const [rawText, setRawText] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [mode, setMode] = useState<store.PersistenceMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [includeOthers, setIncludeOthers] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [queueId, setQueueId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const { ref: logRef, showJump, jump } = useStickToBottom([turns.length, asking]);
  // چیدمان طراحی‌شده توسط تیم علمی (در صورت وجود و معتبر بودن)؛ در غیر این صورت رندر استاندارد
  const layout = useMemo(() => parseLayout(test?.ai_guidance ? (test.ai_guidance as Record<string, unknown>).layout : null), [test]);

  useEffect(() => {
    const db = supabase;
    if (!db || !userId || !attemptId) return;
    let cancelled = false;
    void (async () => {
      const [{ data: r, error: rErr }, { data: t }] = await Promise.all([
        db.from("test_results").select("*").eq("attempt_id", attemptId).maybeSingle(),
        db.from("tests").select("*").eq("slug", slug).maybeSingle(),
      ]);
      if (cancelled) return;
      const res = r as Record<string, unknown> | null;
      const tr = t as Record<string, unknown> | null;
      if (rErr || !res) {
        setError("نتیجه‌ای برای این آزمون در حساب شما یافت نشد.");
        setLoading(false);
        return;
      }
      if (!tr || tr.id !== res.test_id) {
        setError("این نتیجه به این آزمون تعلق ندارد.");
        setLoading(false);
        return;
      }
      const interpretation = (res.interpretation ?? {}) as { label?: string; description?: string };
      setResult({
        total_score: Number(res.total_score ?? 0),
        min_score: (res.min_score as number | null) ?? null,
        max_score: (res.max_score as number | null) ?? null,
        dimension_scores: (res.dimension_scores as Record<string, number>) ?? {},
        label: interpretation.label ?? null,
        description: interpretation.description ?? null,
        computed_at: String(res.computed_at),
      });
      setTest({
        id: String(tr.id),
        title: String(tr.title_fa ?? "آزمون"),
        description: (tr.description as string | null) ?? null,
        short_description: (tr.short_description as string | null) ?? null,
        scientific_lead: (tr.scientific_lead as string | null) ?? null,
        source_reference: (tr.source_reference as string | null) ?? null,
        ai_guidance: tr.ai_guidance && typeof tr.ai_guidance === "object" ? (tr.ai_guidance as Record<string, unknown>) : null,
      });

      // بازه‌های استاندارد همان نسخه (اگر با RLS قابل خواندن باشد)
      if (typeof res.version_id === "string") {
        const { data: rg } = await db.from("test_interpretations").select("dimension,min_score,max_score,label,description").eq("version_id", res.version_id).order("sort_order");
        if (!cancelled) setRanges((rg ?? []) as RangeRow[]);
      }
      // سایر نتایج خود کاربر — فقط با اجازه‌ی صریح او در پرامپت قرار می‌گیرد
      const { data: o } = await db.from("test_results").select("test_id,interpretation,computed_at").neq("attempt_id", attemptId).order("computed_at", { ascending: false }).limit(6);
      const rows = (o ?? []) as Array<{ test_id: string; interpretation: { label?: string } | null; computed_at: string }>;
      const ids = [...new Set(rows.map((x) => x.test_id))];
      const { data: tt } = ids.length ? await db.from("tests").select("id,title_fa").in("id", ids) : { data: [] };
      const titles = new Map(((tt ?? []) as Array<{ id: string; title_fa: string }>).map((x) => [x.id, x.title_fa]));
      if (cancelled) return;
      setOthers(rows.map((x) => ({ title: titles.get(x.test_id) ?? "آزمون", label: x.interpretation?.label ?? null, date: x.computed_at.slice(0, 10) })));

      const m = await store.detectPersistence(userId);
      const existing = await store.findByContext("test_result", attemptId);
      if (cancelled) return;
      setMode(m);
      if (existing) {
        setConv(existing);
        const p = existing.payload ?? {};
        setInterp((p.interpretation as AiInterpretation | undefined) ?? null);
        setRawText(typeof p.raw === "string" ? p.raw : null);
        setGeneratedAt(typeof p.generated_at === "string" ? p.generated_at : null);
        setIncludeOthers(p.include_others === true);
        const msgs = await store.listMessages(existing.id);
        if (!cancelled) setTurns(msgs.filter((x) => x.role !== "system").map((x) => ({ id: x.id, role: x.role as "user" | "assistant", text: x.body })));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, attemptId, slug]);

  useEffect(() => {
    document.title = test ? `تفسیر هوش مصنوعی ${test.title} | آریاسازه` : "تفسیر هوش مصنوعی | آریاسازه";
  }, [test]);


  const applyText = useCallback(
    async (text: string) => {
      if (!userId || !test) return;
      const parsed = parseInterpretation(text);
      const now = new Date().toISOString();
      const payload = { interpretation: parsed, raw: parsed ? null : text.slice(0, 12000), include_others: includeOthers, generated_at: now, test_id: test.id };
      setInterp(parsed);
      setRawText(parsed ? null : text);
      setGeneratedAt(now);
      setQueueId(null);
      if (conv) {
        await store.patchConversation(conv.id, { payload });
        setConv({ ...conv, payload });
      } else {
        const c: store.Conversation = { id: store.newId(), kind: "test_result", context_id: attemptId, title: `تفسیر ${test.title}`.slice(0, 150), payload, archived_at: null, last_message_at: now, created_at: now };
        await store.createConversation(userId, c);
        setConv(c);
      }
    },
    [userId, test, includeOthers, conv, attemptId]
  );

  const generate = async () => {
    if (!test || !result || generating) return;
    if (interp && !window.confirm("تفسیر فعلی با تفسیر جدید جایگزین می‌شود. گفت‌وگوی شما حفظ می‌شود. ادامه می‌دهید؟")) return;
    setGenerating(true);
    setNotice(null);
    const r = await callInterpret(buildInterpretationPrompt(test, ranges, result, others, includeOthers));
    setGenerating(false);
    if (r.queued) {
      setQueueId(r.queueId ?? null);
      return setNotice(`${r.message ?? "درخواست در صف قرار گرفت."} نتیجه‌ی استاندارد شما همچنان در دسترس است.`);
    }
    if (!r.ok || !r.text) return setNotice(r.message ?? "تولید تفسیر ناموفق بود. کمی بعد دوباره تلاش کنید.");
    await applyText(r.text);
  };

  const checkQueue = async () => {
    if (!queueId) return;
    const r = await fetchQueuedResult(queueId);
    if (r.ok && r.text) await applyText(r.text);
    else setNotice(r.ok ? "درخواست هنوز در صف است؛ کمی بعد دوباره بررسی کنید." : r.message ?? "بررسی صف ناموفق بود.");
  };

  const ask = async () => {
    const q = question.trim();
    if (!q || asking || !test || !result || !userId || !conv) return;
    setQuestion("");
    const userTurn: Turn = { id: store.newId(), role: "user", text: q };
    const prior = turns;
    setTurns((t) => [...t, userTurn]);
    void store.addMessage(userId, { id: userTurn.id, conversation_id: conv.id, role: "user", body: q, meta: {}, created_at: new Date().toISOString() });
    setAsking(true);
    const r = await callInterpret(buildFollowupPrompt(test, ranges, result, interp, prior, q));
    setAsking(false);
    const answer = r.ok && r.text ? r.text : r.queued ? `${r.message ?? "درخواست در صف قرار گرفت."}` : r.message ?? "پاسخ‌گویی ناموفق بود. کمی بعد دوباره بپرسید.";
    const aiTurn: Turn = { id: store.newId(), role: "assistant", text: answer };
    setTurns((t) => [...t, aiTurn]);
    if (r.ok && r.text) void store.addMessage(userId, { id: aiTurn.id, conversation_id: conv.id, role: "assistant", body: answer, meta: {}, created_at: new Date().toISOString() });
  };

  if (loading) return <AppLoader inline label="آماده‌سازی تفسیر…" />;
  if (error || !test || !result) {
    return (
      <div className="ds-card mx-auto max-w-xl p-6">
        <p className="text-[16px] font-extrabold text-ink">تفسیر در دسترس نیست</p>
        <p className="mt-2 text-[14px] leading-7 text-body">{error}</p>
        <Link to="/dashboard" className="ds-btn ds-btn--secondary mt-4">داشبورد من</Link>
      </div>
    );
  }

  const hasOutput = Boolean(interp || rawText);
  const li = (items: string[]) => (
    <ul className="space-y-1.5 text-[14px] leading-7 text-ink">
      {items.map((x, i) => (
        <li key={i} className="flex gap-2"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--c-primary)]" aria-hidden="true" />{x}</li>
      ))}
    </ul>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header>
        <Link to={`/tests/${slug}/result/${attemptId}`} className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-steel">
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          بازگشت به نتیجه‌ی استاندارد
        </Link>
        <p className="section-label mb-1">تفسیر تخصصی با هوش مصنوعی</p>
        <h1 className="text-[1.7rem] font-extrabold leading-tight text-ink">{test.title}</h1>
        <p className="mt-1.5 text-[13.5px] leading-7 text-body">این تفسیر آموزشی است و در چارچوب همین آزمون نوشته می‌شود؛ تشخیص یا جایگزین نظر متخصص نیست.</p>
      </header>

      <section className="ds-card flex flex-wrap items-center justify-between gap-3 p-5" aria-label="خلاصه‌ی نتیجه‌ی استاندارد">
        <div>
          <p className="text-[12.5px] font-bold text-body">نتیجه‌ی استاندارد ({new Date(result.computed_at).toLocaleDateString("fa-IR")})</p>
          <p className="mt-0.5 text-[20px] font-black text-ink">
            {result.total_score.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}
            {result.max_score !== null ? <span className="text-[14px] font-bold text-body"> از {result.max_score.toLocaleString("fa-IR")}</span> : null}
          </p>
        </div>
        {result.label && <span className="rounded-full bg-steel/10 px-4 py-1.5 text-[14px] font-extrabold text-steel-deep">{result.label}</span>}
      </section>

      {mode === "memory" && <p role="status" className="rounded-2xl bg-[#fdf6e8] px-4 py-3 text-[13px] leading-7 text-[#8a5a14]">ذخیره‌ی دائمی تفسیر و گفت‌وگو هنوز در پایگاه داده فعال نشده است؛ تا پایان همین نشست در دسترس است.</p>}
      {notice && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold leading-7 text-[#8f322d]">
          <span>{notice}</span>
          {queueId && <button type="button" onClick={() => void checkQueue()} className="ds-btn ds-btn--secondary ds-btn--sm">بررسی نتیجه‌ی صف</button>}
        </div>
      )}

      {!hasOutput ? (
        <section className="ds-card p-6">
          <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-ink"><Sparkles className="h-5 w-5 text-steel" aria-hidden="true" />تفسیر کامل این نتیجه</h2>
          <ul className="mt-3 grid gap-2 text-[13.5px] leading-7 text-body sm:grid-cols-2">
            {["خلاصه و تفسیر تفصیلی نتیجه", "توضیح ابعاد و مؤلفه‌های آزمون", "نقاط قوت و حوزه‌های نیازمند توجه", "محدودیت‌های علمی آزمون", "پیشنهادهای عملی و تمرین‌های معتبر", "گفت‌وگوی اختصاصی درباره‌ی همین نتیجه"].map((x) => (
              <li key={x} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-[#2f8d7c]" aria-hidden="true" />{x}</li>
            ))}
          </ul>
          <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[var(--c-soft)] px-4 py-3 text-[12.5px] leading-6 text-body">
            <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-steel" aria-hidden="true" />
            {hasCustomGuidance(test) ? "برای این آزمون دستورالعمل تفسیری اختصاصی توسط تیم علمی تنظیم شده است." : "تفسیر بر اساس مشخصات، بازه‌های استاندارد و محدودیت‌های همین آزمون انجام می‌شود."}
          </p>
          {others.length > 0 && (
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[var(--c-line)] bg-white/80 px-4 py-3 text-[13px] leading-6 text-ink">
              <input type="checkbox" checked={includeOthers} onChange={(e) => setIncludeOthers(e.target.checked)} className="mt-1 h-4 w-4" />
              <span><strong>اجازه می‌دهم</strong> از {others.length.toLocaleString("fa-IR")} نتیجه‌ی دیگر آزمون‌های من هم برای توضیح ارتباط‌های احتمالی استفاده شود. (اختیاری؛ بدون این اجازه فقط همین آزمون تفسیر می‌شود.)</span>
            </label>
          )}
          <button type="button" onClick={() => void generate()} disabled={generating} className="ds-btn ds-btn--primary ds-btn--lg mt-4">
            {generating ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-5 w-5" aria-hidden="true" />}
            {generating ? "در حال تولید تفسیر…" : "تولید تفسیر تخصصی"}
          </button>
        </section>
      ) : layout && interp ? (
        <LayoutRenderer
          layout={layout}
          interp={interp}
          result={result}
          resultLabel={result.label}
          ranges={ranges}
          testTitle={test.title}
          turns={turns}
          asking={asking}
          question={question}
          onQuestion={setQuestion}
          onAsk={() => void ask()}
          canChat={Boolean(conv)}
        />
      ) : (
        <>
          {interp ? (
            <>
              <Block icon={<Sparkles className="h-5 w-5 text-steel" aria-hidden="true" />} title="خلاصه‌ی نتیجه"><p className="text-[14.5px] leading-8 text-ink">{interp.summary}</p></Block>
              {interp.detailed && <Block icon={<Layers className="h-5 w-5 text-steel" aria-hidden="true" />} title="تفسیر تفصیلی"><p className="whitespace-pre-line text-[14.5px] leading-8 text-ink">{interp.detailed}</p></Block>}
              {interp.dimensions.length > 0 && (
                <Block icon={<Compass className="h-5 w-5 text-steel" aria-hidden="true" />} title="ابعاد و مؤلفه‌های آزمون">
                  <dl className="space-y-2.5">
                    {interp.dimensions.map((d, i) => (
                      <div key={i} className="rounded-2xl bg-[var(--c-soft)] px-4 py-3">
                        <dt className="text-[14px] font-extrabold text-ink">{d.name}</dt>
                        <dd className="mt-0.5 text-[13.5px] leading-7 text-body">{d.note}</dd>
                      </div>
                    ))}
                  </dl>
                </Block>
              )}
              {(interp.strengths.length > 0 || interp.attention.length > 0) && (
                <div className="grid gap-4 md:grid-cols-2">
                  {interp.strengths.length > 0 && <Block icon={<CheckCircle2 className="h-5 w-5 text-[#2f8d7c]" aria-hidden="true" />} title="نقاط قوت">{li(interp.strengths)}</Block>}
                  {interp.attention.length > 0 && <Block icon={<Lightbulb className="h-5 w-5 text-[#b7791f]" aria-hidden="true" />} title="حوزه‌های نیازمند توجه">{li(interp.attention)}</Block>}
                </div>
              )}
              {interp.connections && <Block icon={<Layers className="h-5 w-5 text-steel" aria-hidden="true" />} title="ارتباط احتمالی با سایر نتایج شما"><p className="whitespace-pre-line text-[14px] leading-8 text-ink">{interp.connections}</p></Block>}
              {interp.suggestions.length > 0 && (
                <Block icon={<Lightbulb className="h-5 w-5 text-steel" aria-hidden="true" />} title="پیشنهادهای عملی و تمرین‌ها">
                  <ul className="space-y-2">
                    {interp.suggestions.map((x, i) => (
                      <li key={i} className="rounded-2xl bg-[var(--c-soft)] px-4 py-3">
                        <p className="text-[14px] font-extrabold text-ink">{x.title}</p>
                        {x.how && <p className="mt-0.5 text-[13.5px] leading-7 text-body">{x.how}</p>}
                      </li>
                    ))}
                  </ul>
                </Block>
              )}
              {interp.limitations.length > 0 && <Block icon={<AlertTriangle className="h-5 w-5 text-body" aria-hidden="true" />} title="محدودیت‌های علمی این آزمون و تفسیر">{li(interp.limitations)}</Block>}
              {interp.referral && (
                <Block tone="warn" icon={<Stethoscope className="h-5 w-5 text-[#b7791f]" aria-hidden="true" />} title="مشورت با متخصص">
                  <p className="text-[14px] leading-8 text-ink">{interp.referral}</p>
                  <Link to="/psychologists" className="ds-btn ds-btn--secondary ds-btn--sm mt-3">مشاهده‌ی متخصصان تأییدشده</Link>
                </Block>
              )}
            </>
          ) : (
            <Block icon={<Sparkles className="h-5 w-5 text-steel" aria-hidden="true" />} title="تفسیر"><p className="whitespace-pre-line text-[14.5px] leading-8 text-ink">{rawText}</p></Block>
          )}

          <p className="text-[12.5px] text-fog">{generatedAt ? `تولید: ${new Date(generatedAt).toLocaleString("fa-IR", { dateStyle: "medium", timeStyle: "short" })}` : ""}{includeOthers ? " · با استفاده از سایر نتایج (با اجازه‌ی شما)" : ""}</p>

          {/* ───── گفت‌وگوی اختصاصی همین نتیجه ───── */}
          <section className="ds-card flex flex-col overflow-hidden" aria-label="گفت‌وگو درباره‌ی این نتیجه">
            <h2 className="flex items-center gap-2 px-5 pt-5 text-[16px] font-extrabold text-ink"><MessagesSquare className="h-5 w-5 text-steel" aria-hidden="true" />پرسش‌های تکمیلی درباره‌ی همین نتیجه</h2>
            <p className="px-5 pt-1 text-[12.5px] text-body">لازم نیست آزمون را دوباره توضیح دهید؛ این گفت‌وگو به همین نتیجه متصل است و در حساب شما می‌ماند.</p>
            <div ref={logRef} className="ds-chat__log max-h-[24rem] min-h-[6rem]" role="log" aria-live="polite">
              {turns.length === 0 && <p className="py-4 text-center text-[13px] text-body">هنوز پرسشی نپرسیده‌اید.</p>}
              {turns.map((t) => (
                <div key={t.id} className={cn("ds-bubble", t.role === "user" ? "ds-bubble--user" : "ds-bubble--assistant")}>
                  {t.role === "assistant" && <Bot className="mb-0.5 inline h-3.5 w-3.5 text-steel" aria-hidden="true" />} {t.text}
                </div>
              ))}
              {asking && <div className="ds-bubble ds-bubble--assistant" role="status"><span className="ds-typing"><i /><i /><i /></span></div>}
              <JumpToLatest visible={showJump} onJump={jump} />
            </div>
            <div className="ds-chat__composer">
              <Composer value={question} onChange={(v) => setQuestion(v.slice(0, 1500))} onSubmit={ask} placeholder="مثلاً: این نمره در بُعد دوم یعنی چه؟" busy={asking} disabled={!conv} ariaLabel="پرسش درباره‌ی نتیجه" />
            </div>
          </section>

          {interp && (
            <Block icon={<Route className="h-5 w-5 text-steel" aria-hidden="true" />} title="ساخت مسیر بهبود من با گفت‌وگو">
              {interp.path_hint && <p className="mb-3 text-[14px] leading-8 text-ink">{interp.path_hint}</p>}
              {!interp.path_hint && <p className="mb-3 text-[14px] leading-8 text-body">بر اساس همین نتیجه، با چند پرسش کوتاه مسیری متناسب با زمان و شرایط خودتان بسازید؛ پیش‌نویس را ویرایش و سپس تأیید کنید.</p>}
              <div className="flex flex-wrap gap-2">
                <Link to="/account/growth/builder" className="ds-btn ds-btn--primary"><MessagesSquare className="h-4 w-4" aria-hidden="true" />شروع گفت‌وگو برای ساخت مسیر</Link>
                <Link to="/account/growth" className="ds-btn ds-btn--secondary ds-btn--sm">مسیر بهبود من</Link>
              </div>
            </Block>
          )}
        </>
      )}
    </div>
  );
}
