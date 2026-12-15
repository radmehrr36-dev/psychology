import { ResultRecommendations } from "../improvement/UserImprovement";
import { GrowthCta, ResultPaths } from "../interpretation/ResultPaths";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Clock3, FileText, Info, Loader2, ShieldCheck, UserRound, Sparkles, Stethoscope } from "lucide-react";
import { backend, backendConfigured } from "../lib/backend";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import type { PublicTest } from "../lib/types";
import { cn } from "../utils/cn";
import {
  TestFlowError,
  abandonAttempt,
  completeAttempt,
  flowError,
  loadExistingAnswers,
  loadPublishedVersion,
  saveAnswer,
  startAttempt,
  type PublishedVersion,
  type TestResult,
} from "./testFlow";
import { loadTestRuntime, type LoadedTestRuntime } from "../tests-engine/runtime";
import { TestRunner } from "../tests-engine/TestRunner";
import { ReadyInterpretationRenderer } from "../tests-engine/ReadyInterpretationRenderer";
import type { InterpretationRange } from "../tests-engine/types";

const fa = (n: number) => n.toLocaleString("fa-IR");

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("card-glass p-6 sm:p-8", className)}>{children}</div>;
}

function Disclaimer() {
  return (
    <p className="flex items-start gap-2.5 rounded-2xl border border-sky-100 bg-sky-50/80 px-4 py-3 text-[13.5px] leading-7 text-body">
      <Info className="mt-1 h-4 w-4 shrink-0 text-steel" />
      این آزمون برای خودشناسی طراحی شده است؛ ابزار تشخیص پزشکی یا روان‌پزشکی نیست و جایگزین مشاوره‌ی تخصصی نمی‌شود. در صورت نیاز با متخصص سلامت روان مشورت کنید.
    </p>
  );
}

/** قالب فهرست: همان کارت‌های صفحه‌ی اصلی، به‌صورت صفحه‌ی مستقل */
export function TestsIndexPage() {
  const { tests, testsSource, loading } = useSiteData();
  return (
    <>
      <header className="mb-8">
        <p className="section-label mb-3">آزمون‌های ما</p>
        <h1 className="section-title">کتابخانه‌ی آزمون‌ها</h1>
        <p className="section-lead mt-3">فقط آزمون‌هایی که بازبینی علمی شده و منتشر شده‌اند در این فهرست دیده می‌شوند.</p>
      </header>
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت آزمون‌ها…</div>
      ) : testsSource !== "db" || tests.length === 0 ? (
        <Panel>
          <ShieldCheck className="mb-3 h-6 w-6 text-steel" />
          <p className="text-base font-bold text-ink">هنوز آزمونی منتشر نشده است</p>
          <p className="mt-1 text-[14px] leading-7 text-body">آزمون‌ها در پنل مدیریت ساخته و پس از بازبینی علمی منتشر می‌شوند.</p>
        </Panel>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {tests.map((t) => (
            <Link key={t.id} to={`/tests/${t.slug}`} className="card-glass group flex flex-col p-6 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card">
              <div className="mb-4 flex items-start justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-steel transition-colors group-hover:bg-[#0284c7] group-hover:text-white">
                  <FileText className="h-6 w-6" strokeWidth={1.7} />
                </span>
                {t.categoryName && <span className="rounded-full border border-sky-200/80 bg-white/90 px-3 py-1 text-[12.5px] font-bold text-[#0369a1]">{t.categoryName}</span>}
              </div>
              <h2 className="mb-2 text-lg font-bold text-ink transition-colors group-hover:text-steel">{t.title}</h2>
              <p className="mb-5 line-clamp-3 text-[14px] leading-7 text-body">{t.description ?? "توضیح کوتاه این آزمون ثبت نشده است."}</p>
              <p className="mt-auto flex items-center gap-4 text-[13.5px] text-body">
                <span className="flex items-center gap-1.5 text-fog"><Clock3 className="h-4 w-4 text-steel" />{t.duration_minutes ? `${fa(t.duration_minutes)} دقیقه` : "زمان نامشخص"}</span>
                <span className="ms-auto font-bold text-steel group-hover:underline">مشاهده آزمون <ArrowLeft className="inline h-3.5 w-3.5" /></span>
              </p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

function useTestBySlug(slug: string) {
  const { tests, loading: siteLoading } = useSiteData();
  const fromSite = tests.find((t) => t.slug === slug) ?? null;
  const [test, setTest] = useState<PublicTest | null>(fromSite);
  const [loading, setLoading] = useState(!fromSite);
  useEffect(() => {
    if (fromSite) {
      setTest(fromSite);
      setLoading(false);
      return;
    }
    if (siteLoading || !backend) return;
    let cancelled = false;
    backend
      .from("tests")
      .select("id,slug,title_fa,short_description,description,duration_minutes,report_type,cover_url,scientific_lead,published_at")
      .eq("slug", slug)
      .eq("status", "published")
      .eq("review_status", "approved")
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setTest(
          data
            ? { id: data.id, slug: data.slug, title: data.title_fa, description: data.description || data.short_description, duration_minutes: data.duration_minutes, report_type: data.report_type, categoryName: null, cover_url: data.cover_url, scientific_lead: data.scientific_lead, published_at: data.published_at }
            : null
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, fromSite, siteLoading]);
  return { test, loading };
}

/** قالب جزئیات: اطلاعات آزمون + شروع */
export function TestDetailPage() {
  const { slug = "" } = useParams();
  const { test, loading } = useTestBySlug(slug);
  const [mode, setMode] = useState<"standard" | "ai">("standard");
  const { session } = useAuth();
  const [version, setVersion] = useState<PublishedVersion | null>(null);
  const [runtime, setRuntime] = useState<LoadedTestRuntime | null>(null);
  const [versionError, setVersionError] = useState<string | null>(null);

  useEffect(() => {
    if (!test) return;
    let cancelled = false;
    loadTestRuntime(test.id)
      .then((rt) => {
        if (cancelled) return;
        setRuntime(rt);
        setVersion(rt.version);
        if (!rt.readyEnabled && rt.aiEnabled) setMode("ai");
        setVersionError(null);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setRuntime(null);
        setVersion(null);
        setVersionError(flowError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [test]);

  if (loading) return <div className="flex items-center justify-center gap-2 py-24 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت آزمون…</div>;
  if (!test) {
    return (
      <Panel>
        <p className="text-base font-bold text-ink">آزمون یافت نشد</p>
        <p className="mt-1 text-[14px] text-body">این آزمون وجود ندارد یا هنوز منتشر نشده است.</p>
        <Link to="/tests" className="mt-4 inline-flex items-center gap-1.5 font-bold text-steel"><ArrowRight className="h-4 w-4" />همه‌ی آزمون‌ها</Link>
      </Panel>
    );
  }

  const readyEnabled = runtime?.readyEnabled ?? true;
  const aiEnabled = runtime?.aiEnabled ?? true;
  const startHref = `/tests/${test.slug}/take?mode=${mode}`;
  return (
    <>
      <Link to="/tests" className="mb-4 inline-flex items-center gap-1.5 text-[14px] font-bold text-steel"><ArrowRight className="h-4 w-4" />همه‌ی آزمون‌ها</Link>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <Panel>
            {test.cover_url && <img src={test.cover_url} alt="" className="mb-6 h-56 w-full rounded-2xl object-cover" />}
            {test.categoryName && <span className="mb-3 inline-block rounded-full bg-mist px-3 py-1 text-[14px] font-bold text-steel">{test.categoryName}</span>}
            <h1 className="text-2xl font-semibold leading-relaxed text-ink md:text-3xl">{test.title}</h1>
            <p className="mt-4 whitespace-pre-line text-base leading-8 text-body">{test.description ?? "توضیحی ثبت نشده است."}</p>
            <div className="mt-6"><Disclaimer /></div>
          </Panel>
        </div>
        <aside className="lg:col-span-4">
          <Panel className="lg:sticky lg:top-28">
            <dl className="space-y-3 text-[14px]">
              <div className="flex items-center justify-between gap-2"><dt className="flex items-center gap-1.5 text-body"><Clock3 className="h-4 w-4" />زمان تقریبی</dt><dd className="font-bold text-ink">{test.duration_minutes ? `${fa(test.duration_minutes)} دقیقه` : "نامشخص"}</dd></div>
              <div className="flex items-center justify-between gap-2"><dt className="flex items-center gap-1.5 text-body"><FileText className="h-4 w-4" />تعداد سؤال</dt><dd className="font-bold text-ink">{version ? fa(version.questions.length) : "—"}</dd></div>
              <div className="flex items-center justify-between gap-2"><dt className="text-body">نوع گزارش</dt><dd className="font-bold text-ink">{test.report_type ?? "گزارش شخصی"}</dd></div>
              {test.scientific_lead && <div className="flex items-center justify-between gap-2"><dt className="text-body">مسئول علمی</dt><dd className="font-bold text-ink">{test.scientific_lead}</dd></div>}
              {version && <div className="flex items-center justify-between gap-2"><dt className="text-body">نسخه</dt><dd className="font-bold text-ink">{version.version_label}</dd></div>}
            </dl>
            <div className="mt-6 space-y-3" role="radiogroup" aria-label="نوع تفسیر نتیجه">
              <p className="text-[13.5px] font-extrabold text-ink">نوع تفسیر را انتخاب کنید:</p>
              {readyEnabled && (
                <button
                  type="button" role="radio" aria-checked={mode === "standard"} onClick={() => setMode("standard")}
                  className={cn("flex w-full items-start gap-3 rounded-2xl border-2 p-3.5 text-right transition-all", mode === "standard" ? "border-steel bg-steel/5 shadow-chip" : "border-ink/8 bg-white/60 hover:border-steel/30")}
                >
                  <FileText className="mt-0.5 h-5 w-5 shrink-0 text-steel" />
                  <span>
                    <span className="block text-[14.5px] font-extrabold text-ink">آزمون با تفسیر آماده</span>
                    <span className="mt-0.5 block text-[12.5px] leading-6 text-body">نتیجه و تفسیر استاندارد و از پیش تعریف‌شده، بدون هوش مصنوعی.</span>
                  </span>
                </button>
              )}
              {aiEnabled && (
                <button
                  type="button" role="radio" aria-checked={mode === "ai"} onClick={() => setMode("ai")}
                  className={cn("flex w-full items-start gap-3 rounded-2xl border-2 p-3.5 text-right transition-all", mode === "ai" ? "border-steel bg-steel/5 shadow-chip" : "border-ink/8 bg-white/60 hover:border-steel/30")}
                >
                  <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-steel" />
                  <span>
                    <span className="block text-[14.5px] font-extrabold text-ink">آزمون با تفسیر اختصاصی هوش مصنوعی</span>
                    <span className="mt-0.5 block text-[12.5px] leading-6 text-body">تحلیل اختصاصی همین نتیجه، گفت‌وگوی تکمیلی و ساخت مسیر بهبود.</span>
                  </span>
                </button>
              )}
              {session ? (
                <Link to={startHref} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-coral text-base font-bold text-ink shadow-soft transition-all hover:bg-coral-deep">
                  شروع آزمون <ArrowLeft className="h-4 w-4" />
                </Link>
              ) : (
                <>
                  <Link to={`/login?next=${encodeURIComponent(startHref)}`} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-coral text-base font-bold text-ink shadow-soft transition-all hover:bg-coral-deep">
                    <UserRound className="h-4 w-4" /> ورود و شروع آزمون
                  </Link>
                  <p className="text-center text-[13px] leading-6 text-body">برای ذخیره‌ی نتیجه در حساب شما، ورود لازم است.</p>
                </>
              )}
              {!version && backendConfigured && <p role="status" className="text-center text-[13px] leading-6 text-body">{versionError ?? "نسخه‌ی قابل اجرا برای این آزمون یافت نشد."}</p>}
            </div>
          </Panel>
        </aside>
      </div>
    </>
  );
}

/** قالب اجرای آزمون: یک سؤال در هر صفحه، ذخیره‌ی پاسخ سمت سرور، اعتبارسنجی الزامی‌ها */
export function TestTakePage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode = params.get("mode") === "ai" ? "ai" : "standard";
  const { test, loading } = useTestBySlug(slug);
  const [version, setVersion] = useState<PublishedVersion | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [initialIndex, setInitialIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"init" | "save" | "finish" | null>("init");
  const saveTimers = useRef<Map<string, number>>(new Map());
  const pendingSaves = useRef<Map<string, Promise<void>>>(new Map());
  const unsavedAnswers = useRef<Map<string, string[]>>(new Map());

  useEffect(() => {
    if (!test) return;
    let cancelled = false;
    (async () => {
      // مرحله ۱: دریافت نسخه‌ی منتشرشده از لایه‌ی یکپارچه‌ی runtime
      let v: PublishedVersion;
      try {
        const rt = await loadTestRuntime(test.id);
        v = rt.version;
      } catch (e) {
        if (!cancelled) {
          setError(flowError(e));
          setBusy(null);
        }
        return;
      }
      // مرحله ۲: ساخت یا ادامه‌ی تلاش آزمون (RPC start_test_attempt)
      let id: string;
      try {
        id = await startAttempt(test.id);
      } catch (e) {
        if (!cancelled) {
          setError(flowError(e));
          setBusy(null);
        }
        return;
      }
      try {
        const existing = await loadExistingAnswers(id);
        if (cancelled) return;
        setVersion(v);
        setAttemptId(id);
        setAnswers(existing);
        unsavedAnswers.current.clear();
        const firstUnanswered = v.questions.findIndex((q) => !existing[q.id]?.length);
        setInitialIndex(firstUnanswered === -1 ? Math.max(v.questions.length - 1, 0) : firstUnanswered);
      } catch (e) {
        if (!cancelled) setError(flowError(e));
      } finally {
        if (!cancelled) setBusy(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [test]);

  const answeredCount = useMemo(() => (version ? version.questions.filter((x) => answers[x.id]?.length).length : 0), [version, answers]);

  /** ذخیره‌ی یک پاسخ؛ promise در pendingSaves نگه داشته می‌شود تا قبل از تکمیل قابل انتظار باشد */
  const persist = useCallback(async (questionId: string, next: string[]): Promise<void> => {
    if (!attemptId) return;
    const task = (async () => {
      await saveAnswer(attemptId, questionId, next);
      const latest = unsavedAnswers.current.get(questionId);
      if (latest && latest.join(",") === next.join(",")) unsavedAnswers.current.delete(questionId);
    })();
    pendingSaves.current.set(questionId, task);
    setBusy("save");
    try {
      await task;
    } catch (e) {
      setError(flowError(e));
      throw e;
    } finally {
      if (pendingSaves.current.get(questionId) === task) pendingSaves.current.delete(questionId);
      if (pendingSaves.current.size === 0) setBusy((cur) => (cur === "finish" ? cur : null));
    }
  }, [attemptId]);

  /** همه‌ی ذخیره‌های معوق (از جمله پاسخ آخر) پیش از تکمیل آزمون تمام می‌شوند */
  const flushSaves = useCallback(async (): Promise<void> => {
    for (const timer of saveTimers.current.values()) window.clearTimeout(timer);
    saveTimers.current.clear();
    setBusy("save");
    for (let round = 0; round < 3; round += 1) {
      const waits = [...pendingSaves.current.values()];
      if (waits.length) await Promise.allSettled(waits);
      const dirty = [...unsavedAnswers.current.entries()];
      if (dirty.length === 0) return;
      await Promise.all(dirty.map(([qid, ids]) => persist(qid, ids)));
    }
    if (unsavedAnswers.current.size > 0) {
      throw new TestFlowError("save", "ذخیره‌ی تعدادی از پاسخ‌ها کامل نشد. اتصال خود را بررسی و دوباره تلاش کنید.");
    }
  }, [persist]);

  const choose = useCallback(
    (questionId: string, next: string[]) => {
      if (!version || !attemptId) return;
      const q = version.questions.find((x) => x.id === questionId);
      setAnswers((prev) => ({ ...prev, [questionId]: next }));
      // حتی پاسخ خالی‌شده باید روی سرور ثبت شود تا پاسخ قبلی حذف گردد
      unsavedAnswers.current.set(questionId, next);
      setError(null);
      const previous = saveTimers.current.get(questionId);
      if (previous) window.clearTimeout(previous);
      const timer = window.setTimeout(() => {
        saveTimers.current.delete(questionId);
        void persist(questionId, next).catch(() => undefined);
      }, q?.type === "multi_choice" ? 450 : 0);
      saveTimers.current.set(questionId, timer);
    },
    [version, attemptId, persist]
  );

  const finish = async () => {
    if (!attemptId || busy === "finish") return;
    setBusy("finish");
    setError(null);
    try {
      await flushSaves();
      const r = await completeAttempt(attemptId);
      navigate(mode === "ai" ? `/tests/${slug}/result/${r.attempt_id}/ai` : `/tests/${slug}/result/${r.attempt_id}?mode=standard`, { replace: true });
    } catch (e) {
      setError(flowError(e));
      setBusy(null);
    }
  };

  const leave = async () => {
    if (!attemptId) return navigate(`/tests/${slug}`);
    if (answeredCount === 0) {
      try {
        await abandonAttempt(attemptId);
      } catch (e) {
        setError(flowError(e));
        return;
      }
      return navigate(`/tests/${slug}`);
    }
    // خروج با پاسخ‌های معوق: ابتدا ذخیره، سپس خروج؛ در صورت شکست، کاربر می‌ماند تا داده از دست نرود
    try {
      await flushSaves();
      navigate(`/tests/${slug}`);
    } catch (e) {
      setError(flowError(e));
    }
  };

  if (loading || busy === "init") return <div className="flex items-center justify-center gap-2 py-24 text-body"><Loader2 className="h-4 w-4 animate-spin" />آماده‌سازی آزمون…</div>;
  if (!test) return <Panel><p className="font-bold text-ink">آزمون یافت نشد.</p></Panel>;
  if (!version || version.questions.length === 0) {
    return (
      <Panel>
        <p className="text-base font-bold text-ink">امکان شروع آزمون وجود ندارد</p>
        <p className="mt-2 text-[14px] leading-7 text-body">{error ?? "نسخه‌ی قابل اجرا یافت نشد."}</p>
        <Link to={`/tests/${slug}`} className="mt-4 inline-flex items-center gap-1.5 font-bold text-steel"><ArrowRight className="h-4 w-4" />بازگشت به معرفی آزمون</Link>
      </Panel>
    );
  }

  return (
    <TestRunner
      testTitle={test.title}
      version={version}
      answers={answers}
      initialIndex={initialIndex}
      busy={busy === "save" || busy === "finish" ? busy : null}
      error={error}
      onChoose={choose}
      onFinish={() => void finish()}
      onLeave={() => void leave()}
    />
  );
}

/** قالب نتیجه: امتیاز، تفسیر از snapshot نسخه، ابعاد */
/** کارت ارجاع به مشاور برای نتیجه‌ی استاندارد (جایگزین تمرین و مسیر بهبود) */
function ReferralCard() {
  return (
    <section className="card-glass p-5" aria-label="بررسی تخصصی">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
            <Stethoscope className="h-5 w-5 text-steel" aria-hidden="true" />
            ارجاع به مشاور و بررسی تخصصی
          </p>
          <p className="mt-1 text-[13.5px] leading-7 text-body">
            این نتیجه جنبه‌ی آموزشی دارد. اگر می‌خواهید نتیجه‌تان را عمیق‌تر بررسی کنید، یک متخصص تأییدشده انتخاب کنید و درخواست بررسی تخصصی بدهید.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link to="/psychologists" className="btn-primary min-h-11 px-5 text-[14px]">مشاهده‌ی متخصصان</Link>
          <Link to="/account/counselor" className="btn-secondary min-h-11 px-5 text-[14px]">درخواست بررسی تخصصی</Link>
        </div>
      </div>
    </section>
  );
}

export function TestResultPage() {
  const { slug = "", attemptId = "" } = useParams();
  const [params] = useSearchParams();
  const mode = params.get("mode") === "ai" ? "ai" : params.get("mode") === "standard" ? "standard" : null;
  const { test, loading } = useTestBySlug(slug);
  const [result, setResult] = useState<TestResult | null>(null);
  const [version, setVersion] = useState<PublishedVersion | null>(null);
  const [runtime, setRuntime] = useState<LoadedTestRuntime | null>(null);
  const [ranges, setRanges] = useState<InterpretationRange[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!backend || !attemptId) return;
    let cancelled = false;
    (async () => {
      const { data, error: err } = await backend!.from("test_results").select("*").eq("attempt_id", attemptId).maybeSingle();
      if (cancelled) return;
      if (err) return setError(flowError(err));
      if (!data) return setError("نتیجه‌ای برای این آزمون در حساب شما یافت نشد.");
      const res = data as TestResult;
      setResult(res);
      if (typeof res.version_id === "string") {
        const { data: rg } = await backend!.from("test_interpretations").select("id,dimension,min_score,max_score,label,description,sort_order").eq("version_id", res.version_id).order("sort_order");
        if (!cancelled && rg) setRanges(rg as InterpretationRange[]);
      }
      if (test) {
        // نسخه فقط برای نمایش بهتر گزارش لازم است؛ خطای آن نتیجه را پنهان نمی‌کند
        try {
          const rt = await loadTestRuntime(test.id);
          if (cancelled) return;
          setRuntime(rt);
          setVersion(rt.version);
        } catch (e) {
          console.warn("[test-flow] result page could not load version", e);
          try {
            const v = await loadPublishedVersion(test.id);
            if (!cancelled) setVersion(v);
          } catch {
            if (!cancelled) setVersion(null);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId, test]);

  if (loading || (!result && !error)) return <div className="flex items-center justify-center gap-2 py-24 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت نتیجه…</div>;
  if (error || !result) {
    return (
      <Panel>
        <p className="text-base font-bold text-ink">نتیجه در دسترس نیست</p>
        <p className="mt-2 text-[14px] leading-7 text-body">{error}</p>
        <Link to="/dashboard" className="mt-4 inline-flex items-center gap-1.5 font-bold text-steel"><ArrowRight className="h-4 w-4" />داشبورد من</Link>
      </Panel>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <ReadyInterpretationRenderer
        testTitle={test?.title ?? "نتیجه‌ی آزمون"}
        versionLabel={version?.version_label}
        scoringDescription={version?.scoring_rules?.description ? String(version.scoring_rules.description) : null}
        result={result}
        ranges={ranges}
        blocks={
          mode === "standard"
            ? (runtime?.readyBlocks ?? null)?.filter((b) => b.type !== "specialist_referral")
            : runtime?.readyBlocks ?? null
        }
      />

      {mode === "standard" ? (
        <ReferralCard />
      ) : mode === "ai" ? (
        <section className="card-glass p-5" aria-label="تفسیر هوش مصنوعی">
          <p className="text-[14.5px] font-extrabold text-ink">شما مسیر «تفسیر اختصاصی هوش مصنوعی» را انتخاب کرده‌اید</p>
          <p className="mt-1 text-[13.5px] leading-7 text-body">تحلیل اختصاصی همین نتیجه، گفت‌وگوی تکمیلی و ساخت مسیر بهبود در صفحه‌ی تفسیر در دسترس است.</p>
          <Link to={`/tests/${slug}/result/${attemptId}/ai`} className="btn-primary mt-3 min-h-11 px-5 text-[14px]">مشاهده‌ی تفسیر اختصاصی</Link>
        </section>
      ) : (
        <>
          {(runtime?.aiEnabled ?? true) && <ResultPaths slug={slug} attemptId={attemptId} />}
          <ResultRecommendations attemptId={attemptId} />
          <GrowthCta />
        </>
      )}

      <div className="flex flex-wrap gap-2">
        <Link to="/dashboard" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 text-base font-bold text-white">داشبورد من</Link>
        <Link to="/tests" className="inline-flex min-h-12 items-center gap-2 rounded-full border border-ink/15 px-6 text-base font-bold text-ink">آزمون‌های دیگر</Link>
      </div>
    </div>
  );
}
