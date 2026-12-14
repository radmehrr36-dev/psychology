import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Clock3, CalendarDays, Library as LibraryIcon, BookOpen } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDate, faNum, usedCategories, useArticles, useMagazines, type ArticleItem, type MagazineItem } from "../lib/content";
import type { MagazinesSectionCfg } from "../lib/landing";
import { Cover, EmptyState, ErrorNote, SectionHead } from "./ui";
import { ConceptImage, FilterBar, MoreButton } from "./TestsSection";

export function ArticleCard({ a, fallbackCover }: { a: ArticleItem; fallbackCover?: string }) {
  return (
    <Link to={`/articles/${a.slug}`} className="lcard lcard-hover group flex h-full flex-col overflow-hidden">
      <div className="relative aspect-[16/10] overflow-hidden bg-[var(--c-soft)]">
        <Cover src={a.coverUrl ?? fallbackCover} alt={a.title} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" />
        {a.publishedAt && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[12px] font-bold text-ink shadow-[var(--shadow-card)]">
            <CalendarDays className="h-3.5 w-3.5 text-steel" />
            {formatDate(a.publishedAt)}
          </span>
        )}
        {a.categoryName && (
          <span className="absolute bottom-3 right-3 rounded-full bg-[var(--c-primary)] px-2.5 py-1 text-[12px] font-bold text-white">{a.categoryName}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2x text-[16px] font-extrabold leading-7 text-ink">{a.title}</h3>
        {a.excerpt && <p className="line-clamp-2x mt-2 text-[13px] leading-6 text-body">{a.excerpt}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-[12.5px] font-semibold text-body">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {a.readingMinutes && (
              <>
                <Clock3 className="h-4 w-4 text-steel" />
                {faNum(a.readingMinutes)} دقیقه مطالعه
              </>
            )}
            {a.authorName && <span>· {a.authorName}</span>}
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--c-primary-deep)]">
            مطالعه مقاله
            <ChevronLeft className="h-4 w-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function MagazineCard({ m, fallbackCover }: { m: MagazineItem; fallbackCover?: string }) {
  return (
    <Link to={`/magazines/${m.slug}`} className="lcard lcard-hover group flex h-full flex-col overflow-hidden">
      <div className="relative aspect-[16/10] overflow-hidden bg-[var(--c-soft)]">
        <Cover src={m.coverUrl ?? fallbackCover} alt={m.title} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" />
        {m.issueNumber && <span className="absolute right-3 top-3 rounded-full bg-white px-2.5 py-1 text-[12px] font-bold text-ink shadow-[var(--shadow-card)]">شماره‌ی {m.issueNumber}</span>}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2x text-[16px] font-extrabold leading-7 text-ink">{m.title}</h3>
        {m.description && <p className="line-clamp-2x mt-2 text-[13px] leading-6 text-body">{m.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-[12.5px] font-semibold text-body">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {m.publisher && <BookOpen className="h-4 w-4 text-steel" />}
            {m.publisher}
            {m.publishedAt && <span>· {formatDate(m.publishedAt)}</span>}
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--c-primary-deep)]">
            مطالعه
            <ChevronLeft className="h-4 w-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}

/** ردیف افقی با اسکرول-اسنپ و دکمه‌های قبلی/بعدی (سبک، بدون کتابخانه) */
export function HorizontalRow({ children }: { children: ReactNode }) {
  const elRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState<{ start: boolean; end: boolean }>({ start: true, end: false });
  const update = useCallback((node: HTMLDivElement) => {
    const start = Math.abs(node.scrollLeft) < 2;
    const end = Math.abs(node.scrollLeft) + node.clientWidth >= node.scrollWidth - 2;
    setEdge((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  useEffect(() => {
    const node = elRef.current;
    if (!node) return;
    update(node);
    const onResize = () => update(node);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [children, update]);

  const by = (dir: 1 | -1) => elRef.current?.scrollBy({ left: dir * elRef.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <div className="relative">
      <div
        ref={elRef}
        onScroll={(e) => update(e.currentTarget)}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-2 scroll-smooth sm:-mx-6 sm:px-6"
      >
        {children}
      </div>
      {!edge.start && (
        <button type="button" aria-label="قبلی" onClick={() => by(1)} className="absolute -right-1 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--c-line)] bg-white text-[var(--c-primary-deep)] shadow-[var(--shadow-pop)] transition-transform hover:translate-x-0.5 md:flex">
          <ChevronRight className="h-5 w-5" />
        </button>
      )}
      {!edge.end && (
        <button type="button" aria-label="بعدی" onClick={() => by(-1)} className="absolute -left-1 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--c-line)] bg-white text-[var(--c-primary-deep)] shadow-[var(--shadow-pop)] transition-transform hover:-translate-x-0.5 md:flex">
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}

export function MagazinesSection({ cfg }: { cfg: MagazinesSectionCfg }) {
  const arts = useArticles();
  const mags = useMagazines();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const cats = useMemo(() => usedCategories(arts.rows), [arts.rows]);
  const loading = arts.loading || mags.loading;
  const error = arts.error ?? mags.error;
  const useMagazinesFallback = arts.rows.length === 0 && mags.rows.length > 0;

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (useMagazinesFallback) {
      return mags.rows.filter((m) => !needle || m.title.toLowerCase().includes(needle) || (m.description ?? "").toLowerCase().includes(needle)).slice(0, cfg.limit);
    }
    return arts.rows
      .filter((a) => (cat === "all" || a.categorySlug === cat) && (!needle || a.title.toLowerCase().includes(needle) || (a.excerpt ?? "").toLowerCase().includes(needle)))
      .slice(0, cfg.limit);
  }, [arts.rows, mags.rows, q, cat, cfg.limit, useMagazinesFallback]);

  const fallback = cfg.image.src;

  return (
    <section id="magazines" className="section scroll-mt-20">
      <div className="container-x">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <SectionHead className="lg:col-span-7" icon={LibraryIcon} eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />
          <div className="lg:col-span-5">
            <ConceptImage src={cfg.image.src} alt={cfg.image.alt} />
          </div>
        </div>

        <FilterBar search={q} setSearch={setQ} categories={useMagazinesFallback ? [] : cats} cat={cat} setCat={setCat} placeholder="جست‌وجو در مجلات…" showSearch={cfg.showSearch} />

        <div className="mt-8">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="adm-skeleton h-72 rounded-[var(--radius-2xl)]" />
              ))}
            </div>
          ) : error ? (
            <ErrorNote message={error} onRetry={() => { arts.refetch(); mags.refetch(); }} />
          ) : items.length === 0 ? (
            <EmptyState
              title={arts.rows.length === 0 && mags.rows.length === 0 ? "هنوز مطلبی منتشر نشده است" : "مطلبی با این مشخصات پیدا نشد"}
              description="جدیدترین مطالب به‌ترتیب تاریخ انتشار، همین‌جا نمایش داده می‌شوند."
            />
          ) : (
            <HorizontalRow>
              {useMagazinesFallback
                ? (items as MagazineItem[]).map((m) => (
                    <div key={m.id} className="w-[85%] shrink-0 snap-start sm:w-[48%] lg:w-[calc((100%-2.5rem)/3)]">
                      <MagazineCard m={m} fallbackCover={fallback} />
                    </div>
                  ))
                : (items as ArticleItem[]).map((a) => (
                    <div key={a.id} className="w-[85%] shrink-0 snap-start sm:w-[48%] lg:w-[calc((100%-2.5rem)/3)]">
                      <ArticleCard a={a} fallbackCover={fallback} />
                    </div>
                  ))}
            </HorizontalRow>
          )}
        </div>

        <MoreButton href={cfg.button.href} label={cfg.button.label} enabled={cfg.button.enabled} />
      </div>
    </section>
  );
}
