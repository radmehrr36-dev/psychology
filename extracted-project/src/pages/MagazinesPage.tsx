import { useEffect, useMemo, useState } from "react";
import { ArrowUpDown, Library as LibraryIcon } from "lucide-react";
import { faNum, usedCategories, useArticles, useMagazines } from "../lib/content";
import { useLanding } from "../lib/landing";
import { useSeo } from "../lib/seo";
import { EmptyState, ErrorNote, LoadMore, PageHero } from "../components/ui";
import { FilterBar } from "../components/TestsSection";
import { ArticleCard, MagazineCard } from "../components/MagazinesSection";
import { SearchAssist } from "../search/SearchAssist";

const PAGE = 9;

export function MagazinesPage() {
  const cfg = useLanding().sections.magazines;
  const arts = useArticles();
  const mags = useMagazines();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [sort, setSort] = useState("newest");
  const [count, setCount] = useState(PAGE);
  useSeo("مجله‌های روان‌شناسی | آریاسازه", cfg.description);
  const cats = useMemo(() => usedCategories(arts.rows), [arts.rows]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const l = arts.rows.filter((a) => (cat === "all" || a.categorySlug === cat) && (!needle || a.title.toLowerCase().includes(needle) || (a.excerpt ?? "").toLowerCase().includes(needle)));
    if (sort === "oldest") return [...l].sort((a, b) => (a.publishedAt ?? "9").localeCompare(b.publishedAt ?? "0"));
    if (sort === "reading") return [...l].sort((a, b) => (b.readingMinutes ?? 0) - (a.readingMinutes ?? 0));
    return l;
  }, [arts.rows, q, cat, sort]);
  useEffect(() => setCount(PAGE), [q, cat, sort]);
  const loading = arts.loading || mags.loading;
  const error = arts.error ?? mags.error;
  const issues = mags.rows.slice(0, 6);

  return (
    <>
      <PageHero eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description}>
        <label className="flex items-center gap-2 text-[13px] font-bold text-body">
          <ArrowUpDown className="h-4 w-4 text-steel" />
          <select className="input sm:w-56" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="مرتب‌سازی">
            <option value="newest">جدیدترین</option>
            <option value="oldest">قدیمی‌ترین</option>
            <option value="reading">بیشترین زمان مطالعه</option>
          </select>
        </label>
      </PageHero>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="adm-skeleton h-72 rounded-[var(--radius-2xl)]" />
          ))}
        </div>
      ) : error ? (
        <ErrorNote message={error} onRetry={() => { arts.refetch(); mags.refetch(); }} />
      ) : arts.rows.length === 0 && mags.rows.length === 0 ? (
        <EmptyState icon={LibraryIcon} title="هنوز مطلبی منتشر نشده است" description="مجله‌ها و مقالات علمی آریاسازه پس از انتشار، به‌ترتیب تاریخ انتشار همین‌جا نمایش داده می‌شوند." />
      ) : (
        <>
          {issues.length > 0 && (
            <section className="mb-12">
              <h2 className="section-title !text-[22px]">شماره‌های منتشرشده</h2>
              <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {issues.map((m) => (
                  <MagazineCard key={m.id} m={m} fallbackCover={cfg.image.src} />
                ))}
              </div>
            </section>
          )}

          <section>
            <h2 className="section-title !text-[22px]">مطالب و مقالات</h2>
            <FilterBar search={q} setSearch={setQ} categories={cats} cat={cat} setCat={setCat} placeholder="جست‌وجو در مطالب…" />
            {list.length === 0 ? (
              <>
                <EmptyState compact title="مطلبی با این مشخصات پیدا نشد" description="عبارت یا دسته‌بندی دیگری را امتحان کنید." action={<button type="button" className="btn btn-secondary" onClick={() => { setQ(""); setCat("all"); }}>پاک کردن فیلترها</button>} />
                {q.trim() && <SearchAssist query={q} kind="article" label="مقاله‌ها" />}
              </>
            ) : (
              <>
                <p className="mt-6 mb-3 text-[13px] font-semibold text-fog">{faNum(list.length)} مطلب</p>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {list.slice(0, count).map((a) => (
                    <ArticleCard key={a.id} a={a} fallbackCover={cfg.image.src} />
                  ))}
                </div>
                <LoadMore shown={Math.min(count, list.length)} total={list.length} loading={arts.loading} onLoadMore={() => setCount((c) => c + PAGE)} />
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
