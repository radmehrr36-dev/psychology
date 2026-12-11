import { useState } from "react";
import { ChevronLeft, ChevronRight, MessageSquareQuote, Quote, UserRound } from "lucide-react";
import { formatDate, useMediaQuery, useTestimonials, type Testimonial } from "../lib/content";
import type { TestimonialsSectionCfg } from "../lib/landing";
import { cn } from "../utils/cn";
import { Avatar, ErrorNote, SectionHead, SmartLink, Stars } from "./ui";

export function TestimonialCard({ t, clamp = true }: { t: Testimonial; clamp?: boolean }) {
  const kind = t.accountKind === "psychologist" ? "روان‌شناس" : t.accountKind === "support_specialist" ? "متخصص پشتیبان" : "کاربر آریاسازه";
  return (
    <article className="lcard relative flex h-full flex-col p-6">
      <Quote aria-hidden className="absolute left-5 top-5 h-8 w-8 text-[var(--c-line-strong)]" />
      <Stars value={t.rating} className="mb-3" />
      <p className={cn("flex-1 text-[14.5px] leading-8 text-ink", clamp && "line-clamp-4")} style={{ display: "-webkit-box" }}>
        {t.body}
      </p>
      <div className="mt-5 flex items-center gap-3 border-t border-[var(--c-line)] pt-4">
        <Avatar src={t.avatarUrl} name={t.displayName} className="h-11 w-11 text-[15px]" />
        <div className="min-w-0">
          <p className="truncate text-[14px] font-extrabold text-ink">{t.displayName}</p>
          <p className="truncate text-[12px] font-semibold text-fog">
            {kind}
            {t.publishedAt && <span> · {formatDate(t.publishedAt)}</span>}
          </p>
        </div>
        <UserRound className="ml-auto h-5 w-5 text-[var(--c-primary)]" />
      </div>
    </article>
  );
}

export function TestimonialsSection({ cfg }: { cfg: TestimonialsSectionCfg }) {
  const { rows, loading, error, refetch } = useTestimonials();
  const lg = useMediaQuery("(min-width: 1024px)");
  const md = useMediaQuery("(min-width: 640px)");
  const perView = lg ? Math.max(1, cfg.perView) : md ? 2 : 1;
  const pages = Math.max(1, Math.ceil(rows.length / perView));
  const [page, setPage] = useState(0);
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * perView, current * perView + perView);

  return (
    <section id="testimonials" className="section scroll-mt-20">
      <div className="container-x">
        <SectionHead align="center" icon={MessageSquareQuote} eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />

        <div className="relative mt-10">
          {rows.length > perView && (
            <>
              <button
                type="button"
                aria-label="نظرات قبلی"
                onClick={() => setPage((p) => (p - 1 + pages) % pages)}
                className="absolute -right-2 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--c-line)] bg-white text-[var(--c-primary-deep)] shadow-[var(--shadow-pop)] transition-transform hover:translate-x-0.5 md:flex"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="نظرات بعدی"
                onClick={() => setPage((p) => (p + 1) % pages)}
                className="absolute -left-2 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--c-line)] bg-white text-[var(--c-primary-deep)] shadow-[var(--shadow-pop)] transition-transform hover:-translate-x-0.5 md:flex"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            </>
          )}
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="adm-skeleton h-56 rounded-[var(--radius-2xl)]" />
              ))}
            </div>
          ) : error ? (
            <ErrorNote message={error} onRetry={refetch} />
          ) : rows.length === 0 ? (
            <div className="lcard relative overflow-hidden px-6 py-14 text-center">
              <div aria-hidden className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[var(--c-soft)]" />
              <div aria-hidden className="absolute -bottom-12 -left-6 h-36 w-36 rounded-full bg-[#f1f7fd]" />
              <span className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-white text-[var(--c-primary)] shadow-[var(--shadow-card)]">
                <MessageSquareQuote className="h-9 w-9" strokeWidth={1.6} />
              </span>
              <p className="relative mt-6 text-[19px] font-extrabold text-ink">هنوز نظری منتشر نشده است</p>
              <p className="relative mx-auto mt-2 max-w-md text-[14px] leading-7 text-body">
                نظرات کاربران پس از بررسی تیم آریاسازه منتشر می‌شوند. اگر از پلتفرم استفاده کرده‌اید، تجربه‌ی خود را با ما در میان بگذارید.
              </p>
              {cfg.submitButton.enabled && (
                <SmartLink href={cfg.submitButton.href} className="btn btn-primary relative mt-7">
                  {cfg.submitButton.label}
                </SmartLink>
              )}
            </div>
          ) : (
            <>
              <div key={current} className="fade-in grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((t) => (
                  <TestimonialCard key={t.id} t={t} />
                ))}
              </div>
              {pages > 1 && (
                <div className="mt-8 flex items-center justify-center gap-2" role="tablist" aria-label="صفحه‌ی نظرات">
                  {Array.from({ length: pages }).map((_, i) => (
                    <button key={i} type="button" role="tab" aria-selected={i === current} aria-label={`صفحه ${i + 1}`} onClick={() => setPage(i)} className={cn("h-2.5 rounded-full transition-all", i === current ? "w-7 bg-[var(--c-primary)]" : "w-2.5 bg-[var(--c-line-strong)] hover:bg-[var(--c-primary)]")} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
          {cfg.submitButton.enabled && rows.length > 0 && (
            <span className="inline-flex items-center gap-3 text-[14px] font-bold text-body">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[var(--c-primary)] shadow-[var(--shadow-card)]">
                <MessageSquareQuote className="h-5 w-5" />
              </span>
              {cfg.submitNote}
              <SmartLink href={cfg.submitButton.href} className="text-[var(--c-primary-deep)] underline underline-offset-4">
                {cfg.submitButton.label}
              </SmartLink>
            </span>
          )}
          {cfg.button.enabled && (
            <SmartLink href={cfg.button.href} className="btn btn-primary">
              {cfg.button.label}
            </SmartLink>
          )}
        </div>
      </div>
    </section>
  );
}
