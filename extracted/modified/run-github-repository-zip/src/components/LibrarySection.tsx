import { useMemo, useState } from "react";
import { BookOpen, ChevronLeft, Library as LibraryIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { faNum, usedCategories, useBooks, type BookItem } from "../lib/content";
import type { LibrarySectionCfg } from "../lib/landing";
import { cn } from "../utils/cn";
import { Cover, EmptyState, ErrorNote, SectionHead, toneClass } from "./ui";
import { ConceptImage, FilterBar, MoreButton } from "./TestsSection";

function toneFromSlug(slug: string) {
  const tones = ["sky", "peach", "mint", "lav"] as const;
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return tones[h % tones.length];
}

/** جلد کتاب: جلد واقعی در صورت وجود؛ وگرنه جلد تایپوگرافیک (HTML واقعی، نه تصویر جعلی) */
export function BookCover({ b, className }: { b: BookItem; className?: string }) {
  if (b.coverUrl) return <Cover src={b.coverUrl} alt={b.title} className={cn("aspect-[3/4] w-full rounded-[var(--radius-lg)] shadow-[var(--shadow-card)]", className)} />;
  return (
    <div className={cn("relative flex aspect-[3/4] w-full flex-col justify-between overflow-hidden rounded-[var(--radius-lg)] border border-white p-4 shadow-[var(--shadow-card)]", toneClass(toneFromSlug(b.slug)), className)}>
      <span aria-hidden className="absolute -left-8 -top-8 h-28 w-28 rounded-full bg-white/70" />
      <span aria-hidden className="absolute inset-y-0 right-0 w-2 bg-black/5" />
      <span className="relative line-clamp-3x text-[14px] font-extrabold leading-6 text-ink">{b.title}</span>
      <span className="relative text-[12px] font-semibold text-body">{b.author ?? "\u00a0"}</span>
    </div>
  );
}

export function BookCard({ b }: { b: BookItem }) {
  const publicResource = b.resourceIsPublic;
  return (
    <Link to={`/books/${b.slug}`} className="lcard lcard-hover group flex h-full flex-col p-4">
      <div className={cn("rounded-[var(--radius-2xl)] p-4", toneClass(toneFromSlug(b.slug)))}>
        <div className="mx-auto w-full max-w-[11rem]">
          <BookCover b={b} />
        </div>
      </div>
      <div className="flex flex-1 flex-col px-2 pb-1 pt-4">
        <h3 className="line-clamp-2x text-[16px] font-extrabold leading-7 text-ink">{b.title}</h3>
        {b.author && <p className="mt-0.5 text-[13px] font-semibold text-fog">{b.author}</p>}
        {b.description && <p className="line-clamp-2x mt-2 text-[13px] leading-6 text-body">{b.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-[12px] font-semibold text-body">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {b.format && (
              <span className="rounded-full bg-[var(--c-soft)] px-2 py-0.5 text-[var(--c-primary-deep)]">{b.format}</span>
            )}
            {b.year && <span>{faNum(b.year)}</span>}
            {b.categoryName && <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5">{b.categoryName}</span>}
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--c-primary-deep)]">
            {publicResource ? "دریافت" : "جزئیات"}
            <ChevronLeft className="h-4 w-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function LibrarySection({ cfg }: { cfg: LibrarySectionCfg }) {
  const { rows, loading, error, refetch } = useBooks();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const cats = useMemo(() => usedCategories(rows), [rows]);
  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((b) => (cat === "all" || b.categorySlug === cat) && (!needle || b.title.toLowerCase().includes(needle) || (b.author ?? "").toLowerCase().includes(needle)))
      .slice(0, Math.max(1, cfg.limit));
  }, [rows, q, cat, cfg.limit]);

  return (
    <section id="library" className="section scroll-mt-20">
      <div className="container-x">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <SectionHead className="lg:col-span-7" icon={LibraryIcon} eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />
          <div className="lg:col-span-5">
            <ConceptImage src={cfg.image.src} alt={cfg.image.alt} />
          </div>
        </div>

        <FilterBar search={q} setSearch={setQ} categories={cats} cat={cat} setCat={setCat} placeholder="جست‌وجو در کتابخانه…" showSearch={cfg.showSearch} />

        <div className="mt-8">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="adm-skeleton h-80 rounded-[var(--radius-2xl)]" />
              ))}
            </div>
          ) : error ? (
            <ErrorNote message={error} onRetry={refetch} />
          ) : items.length === 0 ? (
            <EmptyState
              title={rows.length === 0 ? "کتابخانه هنوز منبعی ندارد" : "کتابی با این مشخصات پیدا نشد"}
              description="منابع منتشرشده‌ی کتابخانه با جلد واقعی و اطلاعات کامل اینجا نمایش داده می‌شوند."
              action={<Link to="/library" className="btn btn-secondary"><BookOpen className="h-4 w-4" />صفحه‌ی کتابخانه</Link>}
            />
          ) : (
            <div className="grid gap-5 sm:grid-cols-3">
              {items.map((b) => (
                <BookCard key={b.id} b={b} />
              ))}
            </div>
          )}
        </div>

        <MoreButton href={cfg.button.href} label={cfg.button.label} enabled={cfg.button.enabled} />
      </div>
    </section>
  );
}
