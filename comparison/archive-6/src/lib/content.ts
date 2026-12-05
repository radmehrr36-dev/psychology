import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { supabase } from "./supabase";
import type { Category } from "./types";

/* ═══════════════════════════════════════════════════════════════════
   خواندن محتوای عمومی از Supabase — فقط رکوردهای منتشرشده و مجاز.
   هیچ داده‌ی ساختگی تولید نمی‌شود؛ در نبود داده، حالت خالی داریم.
   ═══════════════════════════════════════════════════════════════════ */

export interface Remote<T> {
  rows: T[];
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

const faNumFmt = new Intl.NumberFormat("fa-IR");
export const faNum = (n: number | null | undefined) => (n === null || n === undefined ? "" : faNumFmt.format(n));
export const faDigits = (input: string | number) => String(input).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("fa-IR", withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(new Date(iso));
  } catch {
    return "";
  }
}

export const accountKindLabel = (k: string | null | undefined): string | null =>
  k === "user" ? "کاربر آریاسازه" : k === "psychologist" ? "روان‌شناس" : k === "support_specialist" ? "متخصص پشتیبان" : null;

function useRemote<T>(fetcher: () => Promise<{ rows: T[]; error?: string }>, deps: unknown[] = []): Remote<T> {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetcher()
      .then((r) => {
        if (cancelled) return;
        setRows(r.rows);
        setError(r.error ?? null);
      })
      .catch(() => {
        if (!cancelled) setError("دریافت اطلاعات با خطا مواجه شد.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const refetch = useCallback(() => setTick((t) => t + 1), []);
  return { rows, loading, error, refetch };
}

export function missingTable(error: { message: string } | null | undefined): boolean {
  return Boolean(error && /relation|does not exist|42P01|PGRST116|schema cache|could not find/i.test(error.message));
}

/* ───── آزمون‌ها ───── */
export interface TestItem {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  duration: number | null;
  reportType: string | null;
  coverUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  publishedAt: string | null;
  sortOrder: number;
}

export const REPORT_LABEL: Record<string, string> = {
  self_reflection: "گزارش خودشناسی",
  clinical: "گزارش بالینی",
  dimension: "گزارش چندبعدی",
  summary: "گزارش خلاصه",
};

export function usePublicTests(): Remote<TestItem> & { categories: Category[] } {
  const [cats, setCats] = useState<Category[]>([]);
  const r = useRemote<TestItem>(async () => {
    const [tests, c] = await Promise.all([
      supabase!
        .from("tests")
        .select("id,slug,title_fa,short_description,duration_minutes,report_type,cover_url,category_id,published_at,sort_order")
        .eq("status", "published")
        .eq("review_status", "approved")
        .order("sort_order", { ascending: true })
        .order("published_at", { ascending: false })
        .limit(200),
      supabase!.from("categories").select("id,slug,name,kind,sort_order").eq("kind", "test").order("sort_order"),
    ]);
    setCats((c.data ?? []) as Category[]);
    if (tests.error) return { rows: [], error: "دریافت آزمون‌ها ناموفق بود." };
    const catMap = new Map((c.data ?? []).map((x) => [x.id, x]));
    return {
      rows: (tests.data ?? []).map((t) => {
        const cat = t.category_id ? catMap.get(t.category_id) : undefined;
        return {
          id: t.id,
          slug: t.slug,
          title: t.title_fa,
          description: t.short_description,
          duration: t.duration_minutes,
          reportType: t.report_type,
          coverUrl: t.cover_url,
          categoryId: t.category_id,
          categoryName: cat?.name ?? null,
          categorySlug: cat?.slug ?? null,
          publishedAt: t.published_at,
          sortOrder: t.sort_order,
        };
      }),
    };
  });
  return { ...r, categories: cats };
}

/* ───── مقالات (مطالب مجلات) ───── */
export interface ArticleItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  coverUrl: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  authorName: string | null;
  publishedAt: string | null;
  /** زمان مطالعه از طول واقعی متن محاسبه می‌شود؛ بدون متن = null */
  readingMinutes: number | null;
}

export function useArticles(): Remote<ArticleItem> & { categories: Category[] } {
  const [cats, setCats] = useState<Category[]>([]);
  const r = useRemote<ArticleItem>(async () => {
    const [arts, c] = await Promise.all([
      supabase!
        .from("articles")
        .select("id,slug,title,excerpt,body,cover_url,category_id,author_name,published_at")
        .eq("status", "published")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(200),
      supabase!.from("categories").select("id,slug,name,kind,sort_order").eq("kind", "article").order("sort_order"),
    ]);
    setCats((c.data ?? []) as Category[]);
    if (arts.error) return { rows: [], error: "دریافت مقالات ناموفق بود." };
    const catMap = new Map((c.data ?? []).map((x) => [x.id, x]));
    return {
      rows: (arts.data ?? []).map((a) => {
        const cat = a.category_id ? catMap.get(a.category_id) : undefined;
        const words = (a.body ?? "").trim().split(/\s+/).filter(Boolean).length;
        return {
          id: a.id,
          slug: a.slug,
          title: a.title,
          excerpt: a.excerpt,
          coverUrl: a.cover_url,
          categoryName: cat?.name ?? null,
          categorySlug: cat?.slug ?? null,
          authorName: a.author_name,
          publishedAt: a.published_at,
          readingMinutes: words > 0 ? Math.max(1, Math.round(words / 180)) : null,
        };
      }),
    };
  });
  return { ...r, categories: cats };
}

/* ───── مجلات (شماره‌ها) ───── */
export interface MagazineItem {
  id: string;
  slug: string;
  title: string;
  issueNumber: string | null;
  description: string | null;
  coverUrl: string | null;
  publisher: string | null;
  publishedAt: string | null;
}

export function useMagazines(): Remote<MagazineItem> {
  return useRemote<MagazineItem>(async () => {
    const { data, error } = await supabase!
      .from("magazines")
      .select("id,slug,title,issue_number,description,cover_url,publisher,published_at")
      .eq("status", "published")
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return { rows: [], error: "دریافت مجلات ناموفق بود." };
    return {
      rows: (data ?? []).map((m) => ({
        id: m.id,
        slug: m.slug,
        title: m.title,
        issueNumber: m.issue_number,
        description: m.description,
        coverUrl: m.cover_url,
        publisher: m.publisher,
        publishedAt: m.published_at,
      })),
    };
  });
}

/* ───── کتاب‌ها ───── */
export interface BookItem {
  id: string;
  slug: string;
  title: string;
  author: string | null;
  description: string | null;
  coverUrl: string | null;
  publisher: string | null;
  year: number | null;
  categoryName: string | null;
  categorySlug: string | null;
  publishedAt: string | null;
  format: string | null;
  resourceIsPublic: boolean;
}

export function guessFormat(url: string | null): string | null {
  if (!url) return null;
  const m = url.toLowerCase().match(/\.(pdf|epub|mobi|zip|mp3|webm|mp4)(\?|$)/);
  if (m) return m[1] === "epub" ? "EPUB" : m[1] === "pdf" ? "PDF" : m[1].toUpperCase();
  return "فایل دیجیتال";
}

export function useBooks(): Remote<BookItem> & { categories: Category[] } {
  const [cats, setCats] = useState<Category[]>([]);
  const r = useRemote<BookItem>(async () => {
    const [books, c] = await Promise.all([
      supabase!
        .from("books")
        .select("id,slug,title,author,description,cover_url,publisher,published_year,category_id,published_at,resource_url,resource_is_public")
        .eq("status", "published")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(200),
      supabase!.from("categories").select("id,slug,name,kind,sort_order").eq("kind", "book").order("sort_order"),
    ]);
    setCats((c.data ?? []) as Category[]);
    if (books.error) return { rows: [], error: "دریافت کتاب‌ها ناموفق بود." };
    const catMap = new Map((c.data ?? []).map((x) => [x.id, x]));
    return {
      rows: (books.data ?? []).map((b) => {
        const cat = b.category_id ? catMap.get(b.category_id) : undefined;
        return {
          id: b.id,
          slug: b.slug,
          title: b.title,
          author: b.author,
          description: b.description,
          coverUrl: b.cover_url,
          publisher: b.publisher,
          year: b.published_year,
          categoryName: cat?.name ?? null,
          categorySlug: cat?.slug ?? null,
          publishedAt: b.published_at,
          format: guessFormat(b.resource_url),
          resourceIsPublic: Boolean(b.resource_is_public),
        };
      }),
    };
  });
  return { ...r, categories: cats };
}

/* ───── نظرات کاربران (جدول testimonials — migration جدید) ───── */
export interface Testimonial {
  id: string;
  displayName: string;
  body: string;
  rating: number | null;
  accountKind: string | null;
  avatarUrl: string | null;
  createdAt: string;
  publishedAt: string | null;
}

export function useTestimonials(): Remote<Testimonial> {
  return useRemote<Testimonial>(async () => {
    const { data, error } = await supabase!
      .from("testimonials")
      .select("id,display_name,body,rating,account_kind,avatar_url,created_at,published_at")
      .eq("status", "approved")
      .order("sort_order", { ascending: false })
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(300);
    if (error) {
      // جدول هنوز اعمال نشده → حالت خالی (نه خطای ترسناک)
      if (missingTable(error)) return { rows: [] };
      return { rows: [], error: "دریافت نظرات ناموفق بود." };
    }
    return {
      rows: (data ?? []).map((t) => ({
        id: t.id,
        displayName: t.display_name,
        body: t.body,
        rating: typeof t.rating === "number" ? t.rating : null,
        accountKind: t.account_kind,
        avatarUrl: t.avatar_url,
        createdAt: t.created_at,
        publishedAt: t.published_at,
      })),
    };
  });
}

export async function submitTestimonial(input: { displayName: string; body: string; rating: number | null }): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) return { ok: false, error: "اتصال به پایگاه داده پیکربندی نشده است." };
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return { ok: false, error: "برای ثبت نظر باید وارد حساب کاربری خود شوید." };
  const { data: prof } = await supabase.from("profiles").select("account_kind,avatar_url").eq("id", user.id).maybeSingle();
  const { error } = await supabase.from("testimonials").insert({
    user_id: user.id,
    display_name: input.displayName.trim().slice(0, 80),
    body: input.body.trim().slice(0, 1200),
    rating: input.rating,
    account_kind: prof?.account_kind ?? "user",
    avatar_url: prof?.avatar_url ?? null,
    status: "pending",
  });
  if (error) {
    if (missingTable(error)) return { ok: false, error: "ثبت نظر هنوز فعال نشده است." };
    if (/row-level security|42501|permission/i.test(error.message)) return { ok: false, error: "شما مجوز ثبت نظر را ندارید." };
    return { ok: false, error: "ثبت نظر ناموفق بود. دوباره تلاش کنید." };
  }
  return { ok: true, error: null };
}

/* ───── آمار واقعی برای صفحه‌ی «درباره ما» ───── */
export interface StatItem {
  key: string;
  label: string;
  value: number;
}

export function useRealStats(): Remote<StatItem> {
  return useRemote<StatItem>(async () => {
    const [t, p, a, m, b] = await Promise.all([
      supabase!.from("tests").select("id", { count: "exact", head: true }).eq("status", "published").eq("review_status", "approved"),
      supabase!.from("psychologists").select("id", { count: "exact", head: true }).eq("is_active", true).eq("verification_status", "verified"),
      supabase!.from("articles").select("id", { count: "exact", head: true }).eq("status", "published"),
      supabase!.from("magazines").select("id", { count: "exact", head: true }).eq("status", "published"),
      supabase!.from("books").select("id", { count: "exact", head: true }).eq("status", "published"),
    ]);
    const n = (r: { count: number | null }) => r.count ?? 0;
    return {
      rows: [
        { key: "tests", label: "آزمون منتشرشده", value: n(t) },
        { key: "experts", label: "متخصص تأییدشده", value: n(p) },
        { key: "articles", label: "مقاله و مطلب", value: n(a) },
        { key: "resources", label: "مجله و کتاب", value: n(m) + n(b) },
      ],
    };
  });
}

/** دسته‌بندی‌های واقعاً استفاده‌شده در یک فهرست (بدون دسته‌ی ساختگی) */
export function usedCategories<T extends { categorySlug: string | null; categoryName: string | null }>(rows: T[]): { slug: string; name: string; count: number }[] {
  const m = new Map<string, { slug: string; name: string; count: number }>();
  for (const r of rows) {
    if (!r.categorySlug || !r.categoryName) continue;
    const e = m.get(r.categorySlug) ?? { slug: r.categorySlug, name: r.categoryName, count: 0 };
    e.count += 1;
    m.set(r.categorySlug, e);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "fa"));
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => (typeof window !== "undefined" ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

export function useContainerWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setW(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}


