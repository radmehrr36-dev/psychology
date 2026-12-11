import { ResultRecommendations } from "../improvement/UserImprovement";
import { GrowthCta, ResultPaths } from "../interpretation/ResultPaths";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, Clock3, FileText, Info, Loader2, ShieldCheck, UserRound, Sparkles, Stethoscope } from "lucide-react";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import type { PublicTest } from "../lib/types";
import { cn } from "../utils/cn";
import {
  abandonAttempt,
  completeAttempt,
  flowError,
  loadExistingAnswers,
  loadPublishedVersion,
  saveAnswer,
  scoreLabel,
  startAttempt,
  type PublishedVersion,
  type TestResult,
} from "./testFlow";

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
    if (siteLoading || !supabase) return;
    let cancelled = false;
    supabase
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
  const [versionError, setVersionError] = useState<string | null>(null);

  useEffect(() => {
    if (!test) return;
    let cancelled = false;
    loadPublishedVersion(test.id)
      .then((v) => {
        if (cancelled) return;
        setVersion(v);
        setVersionError(null);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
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
              {!version && supabaseConfigured && <p role="status" className="text-center text-[13px] leading-6 text-body">{versionError ?? "نسخه‌ی قابل اجرا برای این آزمون یافت نشد."}</p>}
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
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"init" | "save" | "finish" | null>("init");
  const saveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!test) return;
    let cancelled = false;
    (async () => {
      // مرحله ۱: دریافت نسخه‌ی منتشرشده (RPC public_test_version با شناسه‌ی tests.id)
      let v: PublishedVersion;
      try {
        v = await loadPublishedVersion(test.id);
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
        const firstUnanswered = v.questions.findIndex((q) => !existing[q.id]?.length);
        setIndex(firstUnanswered === -1 ? Math.max(v.questions.length - 1, 0) : firstUnanswered);
      } finally {
        if (!cancelled) setBusy(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [test]);

  const q = version?.questions[index];
  const total = version?.questions.length ?? 0;
  const answeredCount = useMemo(() => (version ? version.questions.filter((x) => answers[x.id]?.length).length : 0), [version, answers]);
  const canFinish = useMemo(() => Boolean(version && version.questions.every((x) => x.is_required === false || answers[x.id]?.length)), [version, answers]);

  const choose = useCallback(
    (optionId: string) => {
      if (!q || !attemptId) return;
      const next = q.type === "multi_choice" ? (answers[q.id]?.includes(optionId) ? answers[q.id].filter((o) => o !== optionId) : [...(answers[q.id] ?? []), optionId]) : [optionId];
      setAnswers((prev) => ({ ...prev, [q.id]: next }));
      setError(null);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(async () => {
        if (next.length === 0) return;
        setBusy("save");
        try {
          await saveAnswer(attemptId, q.id, next);
        } catch (e) {
          setError(flowError(e));
        } finally {
          setBusy(null);
        }
      }, q.type === "multi_choice" ? 500 : 0);
    },
    [q, attemptId, answers]
  );

  const finish = async () => {
    if (!attemptId) return;
    setBusy("finish");
    setError(null);
    try {
      window.clearTimeout(saveTimer.current);
      const r = await completeAttempt(attemptId);
      // حالت AI مستقیم به تفسیر اختصاصی می‌رود؛ حالت استاندارد به نتیجه‌ی استاندارد
      navigate(mode === "ai" ? `/tests/${slug}/result/${r.attempt_id}/ai` : `/tests/${slug}/result/${r.attempt_id}?mode=standard`, { replace: true });
    } catch (e) {
      setError(flowError(e));
      setBusy(null);
    }
  };

  const leave = async () => {
    if (attemptId && answeredCount === 0) await abandonAttempt(attemptId);
    navigate(`/tests/${slug}`);
  };

  if (loading || busy === "init") return <div className="flex items-center justify-center gap-2 py-24 text-body"><Loader2 className="h-4 w-4 animate-spin" />آماده‌سازی آزمون…</div>;
  if (!test) return <Panel><p className="font-bold text-ink">آزمون یافت نشد.</p></Panel>;
  if (!version || !q) {
    return (
      <Panel>
        <p className="text-base font-bold text-ink">امکان شروع آزمون وجود ندارد</p>
        <p className="mt-2 text-[14px] leading-7 text-body">{error ?? "نسخه‌ی قابل اجرا یافت نشد."}</p>
        <Link to={`/tests/${slug}`} className="mt-4 inline-flex items-center gap-1.5 font-bold text-steel"><ArrowRight className="h-4 w-4" />بازگشت به معرفی آزمون</Link>
      </Panel>
    );
  }

  const selected = answers[q.id] ?? [];
  const progress = Math.round((answeredCount / total) * 100);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between text-[14px] text-body">
        <button type="button" onClick={() => void leave()} className="inline-flex items-center gap-1.5 font-bold text-steel hover:text-ink"><ArrowRight className="h-4 w-4" />خروج</button>
        <span>سؤال {fa(index + 1)} از {fa(total)} · {fa(answeredCount)} پاسخ داده‌شده</span>
      </div>
      <div className="mb-6 h-2.5 overflow-hidden rounded-full bg-sky-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="پیشرفت آزمون">
        <div className="h-full rounded-full bg-gradient-to-l from-[#0284c7] to-[#38bdf8] transition-[width] duration-300" style={{ width: `${progress}%` }} />
      </div>

      <Panel>
        <p className="mb-1 text-[14px] font-semibold text-body">{test.title}{q.dimension ? ` · ${q.dimension}` : ""}</p>
        <h1 className="text-xl font-semibold leading-relaxed text-ink">{q.prompt}</h1>
        {q.help_text && <p className="mt-2 text-[14px] leading-7 text-body">{q.help_text}</p>}
        {q.type === "multi_choice" && <p className="mt-2 text-[13px] text-body">می‌توانید چند گزینه انتخاب کنید.</p>}

        <div role={q.type === "multi_choice" ? "group" : "radiogroup"} aria-label="گزینه‌ها" className="mt-6 space-y-2.5">
          {q.options.map((o) => {
            const on = selected.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role={q.type === "multi_choice" ? "checkbox" : "radio"}
                aria-checked={on}
                onClick={() => choose(o.id)}
                className={cn(
                  "flex min-h-12 w-full items-center gap-3.5 rounded-2xl border px-4 py-3 text-right text-base transition-all duration-200",
                  on
                    ? "border-[#0284c7] bg-sky-50 font-bold text-ink shadow-xs"
                    : "border-sky-100 bg-white/90 text-ink hover:border-sky-300 hover:bg-sky-50/50"
                )}
              >
                <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors", on ? "border-[#0284c7] bg-[#0284c7] text-white" : "border-sky-200 bg-white")} aria-hidden="true">
                  {on && <CheckCircle2 className="h-4 w-4" />}
                </span>
                {o.label}
              </button>
            );
          })}
        </div>

        {error && <p role="alert" className="mt-4 rounded-xl bg-[#fbeceb] px-4 py-2.5 text-[14px] font-semibold leading-6 text-[#8f322d]">{error}</p>}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 pt-4">
          <button type="button" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-ink/15 px-5 text-[15px] font-bold text-ink disabled:opacity-40">
            <ArrowRight className="h-4 w-4" />قبلی
          </button>
          <span className="text-[13px] text-body">{busy === "save" ? "در حال ذخیره…" : "پاسخ‌ها به‌صورت خودکار ذخیره می‌شوند"}</span>
          {index < total - 1 ? (
            <button type="button" onClick={() => setIndex((i) => Math.min(total - 1, i + 1))} disabled={q.is_required !== false && selected.length === 0} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-[15px] font-bold text-white disabled:opacity-40">
              بعدی<ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={() => void finish()} disabled={!canFinish || busy === "finish"} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-coral px-5 text-[15px] font-bold text-ink shadow-soft disabled:opacity-50">
              {busy === "finish" && <Loader2 className="h-4 w-4 animate-spin" />}
              پایان و مشاهده‌ی نتیجه
            </button>
          )}
        </div>
      </Panel>
    </div>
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !attemptId) return;
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase!.from("test_results").select("*").eq("attempt_id", attemptId).maybeSingle();
      if (cancelled) return;
      if (err) return setError(flowError(err));
      if (!data) return setError("نتیجه‌ای برای این آزمون در حساب شما یافت نشد.");
      setResult(data as TestResult);
      if (test) {
        // نسخه فقط برای نمایش بهتر گزارش لازم است؛ خطای آن نتیجه را پنهان نمی‌کند
        try {
          setVersion(await loadPublishedVersion(test.id));
        } catch (e) {
          console.warn("[test-flow] result page could not load version", e);
          setVersion(null);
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

  const dims = Object.entries(result.dimension_scores ?? {}).filter(([k]) => k !== "total");
  const interp = result.interpretation ?? {};
  const pct = result.min_score !== null && result.max_score !== null && result.max_score > result.min_score ? Math.round(((result.total_score - result.min_score) / (result.max_score - result.min_score)) * 100) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Panel>
        <p className="section-label mb-2">گزارش آزمون</p>
        <h1 className="text-2xl font-semibold text-ink">{test?.title ?? "نتیجه‌ی آزمون"}</h1>
        <p className="mt-1 text-[14px] text-body">{new Date(result.computed_at).toLocaleString("fa-IR", { dateStyle: "long", timeStyle: "short" })}{version ? ` · نسخه‌ی ${version.version_label}` : ""}</p>

        <div className="mt-6 rounded-2xl bg-cream p-5">
          <p className="text-[14px] font-semibold text-body">امتیاز کل</p>
          <p className="mt-1 text-3xl font-semibold text-ink">{scoreLabel(result.total_score, result.min_score, result.max_score)}</p>
          {pct !== null && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white" role="img" aria-label={`${fa(pct)} درصد از بازه‌ی ممکن`}>
              <div className="h-full rounded-full bg-steel" style={{ width: `${pct}%` }} />
            </div>
          )}
          {version?.scoring_rules.description && <p className="mt-2 text-[13px] text-body">{String(version.scoring_rules.description)}</p>}
        </div>

        {interp.label ? (
          <div className="mt-5 rounded-2xl border border-steel/15 bg-steel/5 p-5">
            <p className="text-[14px] font-semibold text-steel">تفسیر</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">{interp.label}</h2>
            <p className="mt-2 whitespace-pre-line text-base leading-8 text-body">{interp.description}</p>
          </div>
        ) : (
          <p className="mt-5 rounded-2xl bg-cream px-4 py-3 text-[14px] leading-7 text-body">برای این بازه‌ی امتیاز، متن تفسیری در نسخه‌ی منتشرشده تعریف نشده است؛ امتیاز شما ذخیره شده و قابل مرور است.</p>
        )}

        {dims.length > 0 && (
          <div className="mt-5">
            <h2 className="mb-2 text-[15px] font-bold text-ink">امتیاز ابعاد</h2>
            <ul className="divide-y divide-ink/5 rounded-2xl border border-ink/8">
              {dims.map(([k, v]) => (
                <li key={k} className="flex items-center justify-between px-4 py-2.5 text-[14px]"><span className="text-body">{k}</span><span className="font-bold text-ink">{Number(v).toLocaleString("fa-IR", { maximumFractionDigits: 2 })}</span></li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6"><Disclaimer /></div>
      </Panel>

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
          <ResultPaths slug={slug} attemptId={attemptId} />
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
