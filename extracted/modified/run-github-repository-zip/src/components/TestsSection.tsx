import { useMemo, useState } from "react";
import { LayoutGrid, Search, ClipboardList, X } from "lucide-react";
import { usedCategories, usePublicTests } from "../lib/content";
import type { TestsSectionCfg } from "../lib/landing";
import { EmptyState, ErrorNote, SectionHead, SmartLink } from "./ui";
import { TestCard, TestCardSkeleton } from "./TestCard";

const ALL = "all";

export function CategoryChips({
  categories,
  value,
  onChange,
  allLabel = "همه",
}: {
  categories: { slug: string; name: string; count: number }[];
  value: string;
  onChange: (v: string) => void;
  allLabel?: string;
}) {
  if (categories.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="دسته‌بندی‌ها">
      <button type="button" className="chip" aria-pressed={value === ALL} onClick={() => onChange(ALL)}>
        {allLabel}
      </button>
      {categories.map((c) => (
        <button key={c.slug} type="button" className="chip" aria-pressed={value === c.slug} onClick={() => onChange(c.slug)}>
          {c.name}
          <span className="text-[11px] font-bold opacity-70">({c.count.toLocaleString("fa-IR")})</span>
        </button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="search">
      <Search className="h-5 w-5 shrink-0 text-[var(--c-primary)]" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="پاک کردن جست‌وجو" className="text-fog hover:text-ink">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** نوار جست‌وجو + دسته‌بندی مشترک سکشن‌ها */
export function FilterBar({
  search,
  setSearch,
  categories,
  cat,
  setCat,
  placeholder,
  showSearch = true,
}: {
  search: string;
  setSearch: (v: string) => void;
  categories: { slug: string; name: string; count: number }[];
  cat: string;
  setCat: (v: string) => void;
  placeholder: string;
  showSearch?: boolean;
}) {
  return (
    <div className="mt-10 space-y-4">
      {showSearch && (
        <div className="w-full">
          <SearchBox value={search} onChange={setSearch} placeholder={placeholder} />
        </div>
      )}
      <CategoryChips categories={categories} value={cat} onChange={setCat} />
    </div>
  );
}

/** تصویر مفهومی PNG شفاف سمت چپ سکشن — مستقیم و آزاد روی آسمان بدون کادر سفید */
export function ConceptImage({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return (
    <div className={`relative mx-auto flex w-full max-w-[21rem] items-center justify-center sm:max-w-[24rem] ${className}`}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="h-auto max-h-[19rem] w-full object-contain drop-shadow-[0_20px_28px_rgba(13,90,163,0.18)]"
      />
    </div>
  );
}

export function MoreButton({ href, label, enabled = true }: { href: string; label: string; enabled?: boolean }) {
  if (!enabled) return null;
  return (
    <div className="mt-12 flex items-center gap-6">
      <div className="divider-line flex-1" />
      <SmartLink href={href} className="btn btn-primary">
        <LayoutGrid className="h-5 w-5" />
        {label}
      </SmartLink>
      <div className="divider-line flex-1" />
    </div>
  );
}

export function TestsSection({ cfg }: { cfg: TestsSectionCfg }) {
  const { rows, loading, error, refetch } = usePublicTests();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState(ALL);
  const cats = useMemo(() => usedCategories(rows), [rows]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const l = rows.filter(
      (t) => (cat === ALL || t.categorySlug === cat) && (!needle || t.title.toLowerCase().includes(needle) || (t.description ?? "").toLowerCase().includes(needle))
    );
    if (cfg.featuredTestIds.length) {
      const idx = new Map(cfg.featuredTestIds.map((id, i) => [id, i]));
      return [...l].sort((a, b) => (idx.get(a.id) ?? 1e9) - (idx.get(b.id) ?? 1e9));
    }
    return l;
  }, [rows, q, cat, cfg.featuredTestIds]);
  const limit = Math.max(1, cfg.perCategory);
  const shown = list.slice(0, limit);
  const moreHref = cat === ALL ? cfg.button.href : `/tests?category=${cat}`;

  return (
    <section id="tests" className="section scroll-mt-20">
      <div className="container-x">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <SectionHead className="lg:col-span-7" icon={ClipboardList} eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />
          <div className="lg:col-span-5">
            <ConceptImage src={cfg.image.src} alt={cfg.image.alt} />
          </div>
        </div>

        <FilterBar search={q} setSearch={setQ} categories={cats} cat={cat} setCat={setCat} placeholder="جست‌وجو در آزمون‌ها…" showSearch={cfg.showSearch} />

        <div className="mt-8">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <TestCardSkeleton key={i} />
              ))}
            </div>
          ) : error ? (
            <ErrorNote message={error} onRetry={refetch} />
          ) : shown.length === 0 ? (
            <EmptyState
              title={rows.length === 0 ? "هنوز آزمون منتشرشده‌ای وجود ندارد" : "آزمونی با این مشخصات پیدا نشد"}
              description={rows.length === 0 ? "به‌محض انتشار اولین آزمون‌های تأییدشده، اینجا نمایش داده می‌شوند." : "عبارت جست‌وجو یا دسته‌بندی دیگری را امتحان کنید."}
              action={rows.length > 0 ? <button type="button" className="btn btn-secondary" onClick={() => { setQ(""); setCat(ALL); }}>پاک کردن فیلترها</button> : undefined}
            />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((t) => (
                <TestCard key={t.id} test={t} />
              ))}
            </div>
          )}
        </div>

        <MoreButton href={moreHref} label={cfg.button.label} enabled={cfg.button.enabled} />
      </div>
    </section>
  );
}


