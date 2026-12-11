import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { LogIn, MessageSquareQuote, Star } from "lucide-react";
import { useAuth } from "../lib/auth";
import { faNum, submitTestimonial, useTestimonials } from "../lib/content";
import { useLanding } from "../lib/landing";
import { useSeo } from "../lib/seo";
import { cn } from "../utils/cn";
import { ErrorNote, LoadMore, PageHero, Spinner } from "../components/ui";
import { TestimonialCard } from "../components/TestimonialsSection";

const PAGE = 9;

function SubmitForm() {
  const { profile } = useAuth();
  const [name, setName] = useState(profile?.full_name ?? "");
  const [body, setBody] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (profile?.full_name) setName(profile.full_name);
  }, [profile?.full_name]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (body.trim().length < 20) {
      setResult({ ok: false, text: "لطفاً متن نظر را کامل‌تر بنویسید (حداقل ۲۰ کاراکتر)." });
      return;
    }
    setBusy(true);
    const r = await submitTestimonial({ displayName: name.trim() || profile?.full_name || "کاربر آریاسازه", body, rating });
    setBusy(false);
    setResult(r.ok ? { ok: true, text: "نظر شما ثبت شد و پس از بررسی تیم منتشر می‌شود. سپاس!" } : { ok: false, text: r.error ?? "ثبت نظر ناموفق بود." });
    if (r.ok) {
      setBody("");
      setRating(null);
    }
  };

  return (
    <form onSubmit={submit} className="lcard space-y-4 p-6" aria-label="فرم ثبت نظر">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-bold text-ink">نام نمایشی</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="نام یا نام مستعار" />
        </label>
        <div>
          <span className="mb-1.5 block text-[13px] font-bold text-ink">امتیاز (اختیاری)</span>
          <div className="flex h-11 items-center gap-1" role="radiogroup" aria-label="امتیاز">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${faNum(i)} ستاره`} onClick={() => setRating((r) => (r === i ? null : i))} className="p-1">
                <Star className={cn("h-6 w-6 transition-colors", rating && i <= rating ? "fill-[#f5b301] text-[#f5b301]" : "text-[#cfdbe8] hover:text-[#f5b301]")} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-[13px] font-bold text-ink">متن نظر</span>
        <textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1200} rows={5} placeholder="تجربه‌ی خود از استفاده از آریاسازه را بنویسید…" />
        <span className="mt-1 block text-left text-[11.5px] text-fog">{faNum(body.length)} / {faNum(1200)}</span>
      </label>
      {result && (
        <p role="status" className={cn("rounded-[var(--radius-lg)] px-4 py-3 text-[13.5px] font-bold", result.ok ? "bg-[#e5f4ef] text-success" : "bg-[#fbeceb] text-danger")}>
          {result.text}
        </p>
      )}
      <button type="submit" disabled={busy} className="btn btn-primary">
        {busy ? "در حال ثبت…" : "ثبت نظر برای بررسی"}
      </button>
    </form>
  );
}

export function TestimonialsPage() {
  const cfg = useLanding().sections.testimonials;
  const { session, loading: authLoading } = useAuth();
  const { rows, loading, error, refetch } = useTestimonials();
  const [count, setCount] = useState(PAGE);
  const location = useLocation();
  useSeo("نظرات کاربران | آریاسازه", cfg.description);

  const list = useMemo(() => rows, [rows]);
  useEffect(() => {
    if (location.hash === "#submit") {
      const el = document.getElementById("submit");
      if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  }, [location.hash, authLoading]);

  return (
    <>
      <PageHero eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />

      <section id="submit" className="scroll-mt-24">
        <h2 className="section-title">{cfg.submitNote}</h2>
        <div className="mt-5">
          {authLoading ? (
            <Spinner />
          ) : session ? (
            <SubmitForm />
          ) : (
            <div className="lcard flex flex-wrap items-center justify-between gap-4 p-6">
              <p className="text-[14.5px] font-semibold text-body">برای ثبت نظر، وارد حساب کاربری خود شوید. نام نمایشی و نوع حساب شما از پروفایل خوانده می‌شود.</p>
              <Link to={`/login?next=${encodeURIComponent("/testimonials#submit")}`} className="btn btn-primary">
                <LogIn className="h-4 w-4" />
                ورود / ثبت‌نام
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="mt-14">
        <div className="flex items-center gap-2">
          <MessageSquareQuote className="h-6 w-6 text-[var(--c-primary)]" />
          <h2 className="section-title !text-[22px]">نظرات منتشرشده</h2>
          {rows.length > 0 && <span className="rounded-full bg-[var(--c-soft)] px-3 py-0.5 text-[12.5px] font-bold text-[var(--c-primary-deep)]">{faNum(rows.length)}</span>}
        </div>
        <div className="mt-6">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="adm-skeleton h-52 rounded-[var(--radius-2xl)]" />
              ))}
            </div>
          ) : error ? (
            <ErrorNote message={error} onRetry={refetch} />
          ) : list.length === 0 ? (
            <div className="lcard p-10 text-center text-[14.5px] text-body">هنوز نظری منتشر نشده است. اولین نفری باشید که تجربه‌ی خود را می‌نویسد.</div>
          ) : (
            <>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {list.slice(0, count).map((t) => (
                  <TestimonialCard key={t.id} t={t} clamp={false} />
                ))}
              </div>
              <LoadMore shown={Math.min(count, list.length)} total={list.length} loading={loading} onLoadMore={() => setCount((c) => c + PAGE)} />
            </>
          )}
        </div>
      </section>
    </>
  );
}
