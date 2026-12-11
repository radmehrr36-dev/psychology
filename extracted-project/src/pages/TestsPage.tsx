import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ClipboardList, ArrowUpDown } from "lucide-react";
import { usedCategories, usePublicTests } from "../lib/content";
import { useLanding } from "../lib/landing";
import { useSeo } from "../lib/seo";
import { EmptyState, ErrorNote, LoadMore, PageHero } from "../components/ui";
import { TestCard, TestCardSkeleton } from "../components/TestCard";
import { FilterBar } from "../components/TestsSection";
import { SearchAssist } from "../search/SearchAssist";

const PAGE = 9;

export function TestsPage() {
  const cfg = useLanding().sections.tests;
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const cat = params.get("category") ?? "all";
  const sort = params.get("sort") ?? "default";
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (!v || v === "all" || v === "default") p.delete(k);
    else p.set(k, v);
    setParams(p, { replace: true });
  };

  const { rows, loading, error, refetch } = usePublicTests();
  const cats = useMemo(() => usedCategories(rows), [rows]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const l = rows.filter((t) => (cat === "all" || t.categorySlug === cat) && (!needle || t.title.toLowerCase().includes(needle) || (t.description ?? "").toLowerCase().includes(needle)));
    if (sort === "newest") return [...l].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    if (sort === "duration") return [...l].sort((a, b) => (a.duration ?? 1e6) - (b.duration ?? 1e6));
    if (sort === "title") return [...l].sort((a, b) => a.title.localeCompare(b.title, "fa"));
    return l;
  }, [rows, q, cat, sort]);
  const [count, setCount] = useState(PAGE);
  useEffect(() => setCount(PAGE), [q, cat, sort]);
  useSeo("آزمون‌های روان‌شناختی | آریاسازه", "فهرست کامل آزمون‌های منتشرشده و تأییدشده‌ی روان‌شناختی آریاسازه با جست‌وجو، فیلتر دسته‌بندی و مرتب‌سازی.");

  return (
    <>
      <PageHero eyebrow="کتابخانه‌ی آزمون‌ها" title="آزمون‌های روان‌شناختی" description="فقط آزمون‌های منتشرشده و تأییدشده‌ی علمی نمایش داده می‌شوند. با فیلتر و جست‌وجو، آزمون متناسب با خود را پیدا کنید.">
        <label className="flex items-center gap-2 text-[13px] font-bold text-body">
          <ArrowUpDown className="h-4 w-4 text-steel" />
          <select className="input sm:w-60" value={sort} onChange={(e) => set("sort", e.target.value)} aria-label="مرتب‌سازی">
            <option value="default">مرتب‌سازی: پیش‌فرض</option>
            <option value="newest">جدیدترین</option>
            <option value="duration">کوتاه‌ترین زمان</option>
            <option value="title">نام آزمون</option>
          </select>
        </label>
      </PageHero>

      <FilterBar search={q} setSearch={(v) => set("q", v)} categories={cats} cat={cat} setCat={(v) => set("category", v)} placeholder="جست‌وجو در آزمون‌ها…" />

      <div className="mt-8">
        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <TestCardSkeleton key={i} />
            ))}
          </div>
        ) : error ? (
          <ErrorNote message={error} onRetry={refetch} />
        ) : list.length === 0 ? (
          <>
            <EmptyState
              icon={ClipboardList}
              title={rows.length === 0 ? "هنوز آزمون منتشرشده‌ای وجود ندارد" : "آزمونی با این مشخصات پیدا نشد"}
              description={rows.length === 0 ? cfg.description : "عبارت جست‌وجو یا دسته‌بندی دیگری را امتحان کنید."}
              action={rows.length > 0 ? <button type="button" className="btn btn-secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>پاک کردن فیلترها</button> : undefined}
            />
            {rows.length > 0 && q.trim() && <SearchAssist query={q} kind="test" label="آزمون‌ها" />}
          </>
        ) : (
          <>
            <p className="mb-4 text-[13px] font-semibold text-fog">{list.length.toLocaleString("fa-IR")} آزمون</p>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {list.slice(0, count).map((t) => (
                <TestCard key={t.id} test={t} />
              ))}
            </div>
            <LoadMore shown={Math.min(count, list.length)} total={list.length} loading={loading} onLoadMore={() => setCount((c) => c + PAGE)} />
          </>
        )}
      </div>
    </>
  );
}
