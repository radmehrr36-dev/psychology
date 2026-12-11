import { useEffect, useMemo, useState } from "react";
import { ArrowUpDown, BookOpen, Lock } from "lucide-react";
import { faNum, usedCategories, useBooks } from "../lib/content";
import { useLanding } from "../lib/landing";
import { useSeo } from "../lib/seo";
import { EmptyState, ErrorNote, LoadMore, PageHero } from "../components/ui";
import { FilterBar } from "../components/TestsSection";
import { BookCard } from "../components/LibrarySection";
import { SearchAssist } from "../search/SearchAssist";

const PAGE = 9;

export function LibraryPage() {
  const cfg = useLanding().sections.library;
  const { rows, loading, error, refetch, categories } = useBooks();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [sort, setSort] = useState("newest");
  const [count, setCount] = useState(PAGE);
  useSeo("کتابخانه‌ی روان‌شناسی | آریاسازه", cfg.description);
  const cats = useMemo(() => (rows.length ? usedCategories(rows) : categories.map((c) => ({ slug: c.slug, name: c.name, count: 0 }))), [rows, categories]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const l = rows.filter((b) => (cat === "all" || b.categorySlug === cat) && (!needle || b.title.toLowerCase().includes(needle) || (b.author ?? "").toLowerCase().includes(needle) || (b.description ?? "").toLowerCase().includes(needle)));
    if (sort === "oldest") return [...l].sort((a, b) => (a.publishedAt ?? "9").localeCompare(b.publishedAt ?? "0"));
    if (sort === "title") return [...l].sort((a, b) => a.title.localeCompare(b.title, "fa"));
    if (sort === "year") return [...l].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    return l;
  }, [rows, q, cat, sort]);
  useEffect(() => setCount(PAGE), [q, cat, sort]);

  return (
    <>
      <PageHero eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description}>
        <label className="flex items-center gap-2 text-[13px] font-bold text-body">
          <ArrowUpDown className="h-4 w-4 text-steel" />
          <select className="input sm:w-56" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="مرتب‌سازی">
            <option value="newest">جدیدترین</option>
            <option value="oldest">قدیمی‌ترین</option>
            <option value="title">عنوان کتاب</option>
            <option value="year">سال انتشار</option>
          </select>
        </label>
      </PageHero>

      <FilterBar search={q} setSearch={setQ} categories={cats} cat={cat} setCat={setCat} placeholder="جست‌وجو در کتابخانه…" />

      <div className="mt-8">
        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="adm-skeleton h-80 rounded-[var(--radius-2xl)]" />
            ))}
          </div>
        ) : error ? (
          <ErrorNote message={error} onRetry={refetch} />
        ) : list.length === 0 ? (
          <>
            <EmptyState icon={BookOpen} title={rows.length === 0 ? "کتابخانه هنوز منبعی ندارد" : "کتابی با این مشخصات پیدا نشد"} description={rows.length === 0 ? "منابع منتشرشده با جلد واقعی و اطلاعات کامل اینجا نمایش داده می‌شوند." : "عبارت یا دسته‌بندی دیگری را امتحان کنید."} action={rows.length > 0 ? <button type="button" className="btn btn-secondary" onClick={() => { setQ(""); setCat("all"); }}>پاک کردن فیلترها</button> : undefined} />
            {rows.length > 0 && q.trim() && <SearchAssist query={q} kind="book" label="کتاب‌ها" />}
          </>
        ) : (
          <>
            <p className="mb-4 text-[13px] font-semibold text-fog">{faNum(list.length)} منبع</p>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {list.slice(0, count).map((b) => (
                <BookCard key={b.id} b={b} />
              ))}
            </div>
            <LoadMore shown={Math.min(count, list.length)} total={list.length} loading={loading} onLoadMore={() => setCount((c) => c + PAGE)} />
          </>
        )}
      </div>

      <p className="mt-10 flex items-start gap-2 text-[13px] leading-6 text-fog">
        <Lock className="mt-1 h-4 w-4 shrink-0" />
        دریافت فایل‌ها فقط برای منابع عمومی یا از طریق صفحه‌ی جزئیات و مطابق مجوز دسترسی امکان‌پذیر است.
      </p>
    </>
  );
}
