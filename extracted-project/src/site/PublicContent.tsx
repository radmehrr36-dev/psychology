import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { SearchAssist } from "../search/SearchAssist";
import { ArrowRight, Clock3, Loader2 } from "lucide-react";
import { friendlyError, supabase, supabaseConfigured } from "../lib/supabase";
import { formatDate } from "../admin/ui";

const str = (v: unknown): string => (typeof v === "string" ? v : "");

interface ContentBase {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  cover_url: string | null;
  cover_alt: string | null;
  published_at: string | null;
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="card-glass p-6 text-[14px] leading-7 text-body">{children}</div>
  );
}

function Loading() {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-[14px] text-body">
      <Loader2 className="h-4 w-4 animate-spin text-steel" />
      دریافت محتوا…
    </div>
  );
}

function PageHead({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-8">
      <Link to="/" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-bold text-steel hover:underline">
        <ArrowRight className="h-3.5 w-3.5" />
        بازگشت به آریاسازه
      </Link>
      <h1 className="text-2xl font-black text-ink md:text-3xl">{title}</h1>
      {description && <p className="mt-2 max-w-2xl text-[14px] leading-7 text-body">{description}</p>}
    </header>
  );
}

function ContentGrid({ items, basePath }: { items: ContentBase[]; basePath: string }) {
  if (items.length === 0) {
    return <Notice>هنوز محتوای منتشرشده‌ای در این بخش وجود ندارد. محتوا فقط پس از ایجاد و انتشار در پنل مدیریت نمایش داده می‌شود.</Notice>;
  }
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {items.map((item) => (
        <Link
          key={item.id}
          to={`${basePath}/${item.slug}`}
          className="card-glass group flex flex-col overflow-hidden p-0 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
        >
          {item.cover_url ? (
            <img src={item.cover_url} alt={item.cover_alt ?? item.title} loading="lazy" className="h-44 w-full object-cover transition-transform duration-500 group-hover:scale-105" />
          ) : (
            <div className="h-44 w-full bg-gradient-to-br from-sky-100 to-sky-200" aria-hidden="true" />
          )}
          <div className="p-5">
            <h2 className="text-[16px] font-bold leading-6 text-ink transition-colors group-hover:text-steel">{item.title}</h2>
            {item.description && <p className="mt-2 line-clamp-2 text-[13px] leading-6 text-body">{item.description}</p>}
            <p className="mt-4 flex items-center gap-1.5 text-[12px] text-fog">
              <Clock3 className="h-3.5 w-3.5 text-steel" />
              {formatDate(item.published_at)}
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}

function useCollection<T>(table: string, select: string, mapper: (row: Record<string, unknown>) => T, order = "published_at") {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState<string | null>(supabaseConfigured ? null : "این بخش هنوز به پایگاه داده متصل نیست.");

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase
        .from(table)
        .select(select)
        .eq("status", "published")
        .order(order, { ascending: false })
        .limit(50);
      if (cancelled) return;
      if (err) setError(friendlyError(err));
      else {
        setItems(((data ?? []) as unknown as Record<string, unknown>[]).map(mapper));
        setError(null);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table]);

  return { items, loading, error };
}

const mapContent = (row: Record<string, unknown>): ContentBase => ({
  id: String(row.id),
  slug: String(row.slug),
  title: String(row.title),
  description: (row.description as string | null) ?? (row.excerpt as string | null) ?? null,
  cover_url: (row.cover_url as string | null) ?? null,
  cover_alt: (row.cover_alt as string | null) ?? null,
  published_at: (row.published_at as string | null) ?? null,
});

export function PublicArticlesPage() {
  const { items, loading, error } = useCollection("articles", "id,slug,title,excerpt,cover_url,cover_alt,published_at", mapContent);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = needle ? items.filter((a) => a.title.toLowerCase().includes(needle) || (a.description ?? "").toLowerCase().includes(needle)) : items;
  return (
    <>
      <PageHead title="مقالات آریاسازه" description="مقالات منتشرشده درباره‌ی خودشناسی، روان‌شناسی و رشد فردی." />
      <div className="search mb-5 max-w-xl">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در مقالات…" aria-label="جست‌وجو در مقالات" />
      </div>
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : list.length === 0 && needle ? (
        <>
          <Notice> مقاله‌ای با این مشخصات پیدا نشد؛ عبارت دیگری را امتحان کنید.</Notice>
          <SearchAssist query={q} kind="article" label="مقاله‌ها" />
        </>
      ) : <ContentGrid items={list} basePath="/articles" />}
    </>
  );
}

export function PublicMagazinesPage() {
  const { items, loading, error } = useCollection("magazines", "id,slug,title,description,cover_url,cover_alt,published_at", mapContent);
  return (
    <>
      <PageHead title="مجلات" description="شماره‌های منتشرشده‌ی مجله‌ی آریاسازه." />
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : <MagazineList items={items} />}
    </>
  );
}

function MagazineList({ items }: { items: ContentBase[] }) {
  const { error } = useCollection("magazines", "id", () => ({}));
  if (error) return <Notice>{error}</Notice>;
  if (items.length === 0) return <Notice>هنوز مجله‌ای منتشر نشده است.</Notice>;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.map((m) => (
        <Link key={m.id} to={`/magazines/${m.slug}`} className="block rounded-2xl border border-ink/8 bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-glass">
          {m.cover_url && <img src={m.cover_url} alt={m.cover_alt ?? m.title} loading="lazy" className="mb-3 h-44 w-full rounded-xl object-cover" />}
          <h2 className="text-[15px] font-bold text-ink">{m.title}</h2>
          {m.description && <p className="mt-1.5 line-clamp-3 text-[14px] leading-6 text-body">{m.description}</p>}
          <p className="mt-2 text-[13px] text-body">{formatDate(m.published_at)}</p>
        </Link>
      ))}
    </div>
  );
}

export function PublicBooksPage() {
  const { items, loading, error } = useCollection("books", "id,slug,title,description,cover_url,cover_alt,published_at", mapContent);
  return (
    <>
      <PageHead title="کتاب‌ها و منابع" description="منابع معرفی‌شده برای مطالعه‌ی بیشتر. فایل‌ها فقط در صورت داشتن مجوز انتشار عمومی هستند." />
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : <ContentGrid items={items} basePath="/books" />}
    </>
  );
}

export function PublicArticleView() {
  const { slug = "" } = useParams();
  const [row, setRow] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState<string | null>(supabaseConfigured ? null : "این بخش هنوز به پایگاه داده متصل نیست.");

  useEffect(() => {
    if (!supabase || !slug) return;
    let cancelled = false;
    supabase
      .from("articles")
      .select("id,title,excerpt,body,author_name,cover_url,cover_alt,published_at,seo_title,seo_description")
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (cancelled) return;
        if (err) setError(friendlyError(err));
        else if (!data) setError("این مقاله یافت نشد یا هنوز منتشر نشده است.");
        else setRow(data as Record<string, unknown>);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) return <Loading />;
  if (error || !row) return <Notice>{error ?? "مقاله یافت نشد."}</Notice>;

  return (
    <article className="mx-auto max-w-2xl">
      <Link to="/articles" className="mb-4 inline-flex items-center gap-1.5 text-[12px] font-bold text-steel"><ArrowRight className="h-3.5 w-3.5" />همه‌ی مقالات</Link>
      <h1 className="text-2xl font-black leading-relaxed text-ink md:text-3xl">{String(row.title)}</h1>
      <p className="mt-2 text-[11.5px] text-body">
        {str(row.author_name) ? `نویسنده: ${str(row.author_name)} · ` : ""}
        {formatDate(row.published_at as string | null)}
      </p>
      {str(row.cover_url) ? <img src={str(row.cover_url)} alt={str(row.cover_alt) || str(row.title)} className="my-5 h-64 w-full rounded-2xl object-cover" /> : null}
      {str(row.excerpt) ? <p className="mb-4 rounded-xl bg-white p-4 text-[13.5px] font-medium leading-8 text-ink">{str(row.excerpt)}</p> : null}
      <div className="whitespace-pre-line text-[13.5px] leading-8 text-body">{String(row.body ?? "")}</div>
      <p className="mt-8 rounded-xl border border-ink/8 bg-white p-4 text-[11.5px] leading-6 text-body">
        این محتوا برای خودشناسی و رشد فردی است و جایگزین ارزیابی یا درمان تخصصی روان‌شناختی نیست.
      </p>
    </article>
  );
}

export function PublicPageView() {
  const { slug = "" } = useParams();
  const [row, setRow] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(supabaseConfigured ? null : "این بخش هنوز به پایگاه داده متصل نیست.");
  const [loading, setLoading] = useState(supabaseConfigured);

  useEffect(() => {
    if (!supabase || !slug) return;
    let cancelled = false;
    supabase
      .from("pages")
      .select("id,title,content,meta_description,published_at")
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (cancelled) return;
        if (err) setError(friendlyError(err));
        else if (!data) setError("این صفحه یافت نشد یا هنوز منتشر نشده است.");
        else setRow(data as Record<string, unknown>);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) return <Loading />;
  if (error || !row) return <Notice>{error ?? "صفحه یافت نشد."}</Notice>;
  return (
    <>
      <PageHead title={String(row.title)} description={row.meta_description ? String(row.meta_description) : undefined} />
      <div className="rounded-2xl border border-ink/8 bg-white p-6 whitespace-pre-line text-[13.5px] leading-8 text-body">{String(row.content ?? "")}</div>
    </>
  );
}

export function PublicPsychologistsPage() {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [ratings, setRatings] = useState<Record<string, { avg: number; count: number }>>({});
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState<string | null>(supabaseConfigured ? null : "این بخش هنوز به پایگاه داده متصل نیست.");
  const [query, setQuery] = useState("");
  const [specFilter, setSpecFilter] = useState("");

  useEffect(() => {
    const db = supabase;
    if (!db) return;
    let cancelled = false;
    void (async () => {
      const full = await db
        .from("psychologists")
        .select("id,display_name,title,bio,avatar_url,credentials_summary,specialties,years_experience,consultation_modes,accepting_clients,approaches,languages,city")
        .eq("is_active", true)
        .eq("verification_status", "verified")
        .order("display_name");
      if (cancelled) return;
      const fail = async (message: string) => {
        const basic = await db
          .from("psychologists")
          .select("id,display_name,title,bio,avatar_url,credentials_summary")
          .eq("is_active", true)
          .eq("verification_status", "verified")
          .order("display_name");
        if (cancelled) return;
        if (basic.error) setError(friendlyError(basic.error));
        else setItems((basic.data ?? []) as Record<string, unknown>[]);
        void message;
      };
      if (!full.error) {
        setItems((full.data ?? []) as Record<string, unknown>[]);
      } else if (/column|schema cache|does not exist/i.test(full.error.message)) {
        await fail(full.error.message);
      } else {
        setError(friendlyError(full.error));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // امتیازهای معتبر و واقعی (فقط جلسات تکمیل‌شده) — بدون عدد فرضی
  useEffect(() => {
    const db = supabase;
    if (!db || items.length === 0) return;
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        items.slice(0, 24).map(async (p) => {
          const { data } = await db.rpc("psychologist_public_rating", { p_psychologist_id: String(p.id) });
          const r = (Array.isArray(data) ? data[0] : data) as { avg?: number; count?: number } | null;
          return [String(p.id), { avg: Number(r?.avg ?? 0), count: Number(r?.count ?? 0) }] as const;
        })
      );
      if (!cancelled) setRatings(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [items]);

  const allSpecs = Array.from(new Set(items.flatMap((p) => (Array.isArray(p.specialties) ? (p.specialties as string[]) : [])))).slice(0, 20);
  const filtered = items.filter((p) => {
    const q = query.trim();
    if (q && !`${String(p.display_name)} ${String(p.title ?? "")} ${str(p.bio)}`.includes(q)) return false;
    if (specFilter && !(Array.isArray(p.specialties) && (p.specialties as string[]).includes(specFilter))) return false;
    return true;
  });
  const modeFa = (m: string) => (m === "online" ? "آنلاین" : m === "in_person" ? "حضوری" : m === "phone" ? "تلفنی" : m);

  return (
    <>
      <PageHead title="متخصصان آریاسازه" description="فقط متخصصانی که مدارک آن‌ها توسط مدیریت بررسی و تأیید شده و پروفایلشان فعال است در این فهرست نمایش داده می‌شوند. امتیازها صرفاً از جلسات واقعی و تکمیل‌شده محاسبه می‌شوند." />
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : items.length === 0 ? (
        <Notice>هنوز متخصص تأییدشده‌ای برای نمایش عمومی وجود ندارد.</Notice>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <div className="search min-w-52 flex-1">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی نام، تخصص…" aria-label="جست‌وجوی متخصص" />
            </div>
            <select value={specFilter} onChange={(e) => setSpecFilter(e.target.value)} className="input w-auto" aria-label="پالایش حوزه تخصصی">
              <option value="">همه‌ی حوزه‌ها</option>
              {allSpecs.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {filtered.length === 0 ? <Notice>متخصصی با این مشخصات یافت نشد.</Notice> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {filtered.map((p) => {
              const specs = Array.isArray(p.specialties) ? (p.specialties as string[]) : [];
              const modes = Array.isArray(p.consultation_modes) ? (p.consultation_modes as string[]) : [];
              const exp = typeof p.years_experience === "number" ? p.years_experience : null;
              const r = ratings[String(p.id)];
              return (
                <article key={String(p.id)} className="rounded-2xl border border-ink/8 bg-white p-5">
                  <div className="mb-2 flex items-center gap-3">
                    {p.avatar_url ? (
                      <img src={String(p.avatar_url)} alt="" className="h-12 w-12 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-mist text-[14px] font-bold text-steel">{String(p.display_name).slice(0, 1)}</span>
                    )}
                    <div className="min-w-0">
                      <h2 className="flex flex-wrap items-center gap-1.5 truncate text-[14.5px] font-bold text-ink">
                        {String(p.display_name)}
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#e7f5f0] px-2 py-0.5 text-[10.5px] font-extrabold text-[#256b5e]" title="مدارک توسط مدیریت بررسی و تأیید شده است">✓ تأییدشده</span>
                      </h2>
                      <p className="text-[12px] text-body">
                        {String(p.title ?? "")}
                        {exp !== null ? ` · ${exp.toLocaleString("fa-IR")} سال سابقه` : ""}
                        {str(p.city) ? ` · ${str(p.city)}` : ""}
                      </p>
                    </div>
                  </div>
                  {r && r.count > 0 ? (
                    <p className="mb-2 text-[12.5px] font-bold text-ink">★ {r.avg.toLocaleString("fa-IR")} <span className="font-normal text-body">از {r.count.toLocaleString("fa-IR")} جلسه‌ی واقعی</span></p>
                  ) : (
                    <p className="mb-2 text-[12px] text-body">هنوز نظر ثبت‌شده‌ای وجود ندارد (نظر فقط پس از جلسه‌ی واقعی).</p>
                  )}
                  {str(p.credentials_summary) ? <p className="mb-2 text-[12px] font-semibold text-steel">{str(p.credentials_summary)}</p> : null}
                  {specs.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {specs.slice(0, 4).map((s) => (
                        <span key={s} className="rounded-full bg-mist px-2.5 py-0.5 text-[11.5px] font-semibold text-ink">{s}</span>
                      ))}
                    </div>
                  )}
                  {modes.length > 0 && <p className="mb-1 text-[12px] text-body">روش برگزاری: {modes.map(modeFa).join("، ")}</p>}
                  {str(p.bio) ? <p className="line-clamp-4 text-[13px] leading-6 text-body">{str(p.bio)}</p> : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/8 pt-3">
                    {p.accepting_clients === true ? (
                      <span className="text-[12px] font-bold text-[#2f7556]">پذیرش مراجع جدید فعال است</span>
                    ) : (
                      <span className="text-[12px] text-body">در حال حاضر پذیرش ندارد</span>
                    )}
                    <Link to="/account/counselor" className="btn-primary ms-auto min-h-9 px-4 text-[12.5px]">درخواست ارتباط و رزرو جلسه</Link>
                  </div>
                </article>
              );
            })}
          </div>
          )}
        </>
      )}
    </>
  );
}


/* ───────────────────────── قالب مشترک جزئیات (کتاب / مجله) ───────────────────────── */
interface DetailSpec {
  table: "books" | "magazines";
  select: string;
  backTo: string;
  backLabel: string;
  notFound: string;
}

function useDetail(spec: DetailSpec, slug: string) {
  const [row, setRow] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState<string | null>(supabaseConfigured ? null : "این بخش هنوز به پایگاه داده متصل نیست.");
  useEffect(() => {
    if (!supabase || !slug) return;
    let cancelled = false;
    supabase
      .from(spec.table)
      .select(spec.select)
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (cancelled) return;
        if (err) setError(friendlyError(err));
        else if (!data) setError(spec.notFound);
        else setRow(data as unknown as Record<string, unknown>);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [spec, slug]);
  return { row, loading, error };
}

function DetailLayout({ spec, row, meta, children }: { spec: DetailSpec; row: Record<string, unknown>; meta: Array<[string, string]>; children?: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl">
      <Link to={spec.backTo} className="mb-4 inline-flex items-center gap-1.5 text-[14px] font-bold text-steel"><ArrowRight className="h-3.5 w-3.5" />{spec.backLabel}</Link>
      <div className="grid gap-6 md:grid-cols-12">
        {str(row.cover_url) ? (
          <img src={str(row.cover_url)} alt={str(row.cover_alt) || str(row.title)} className="h-72 w-full rounded-2xl object-cover shadow-soft md:col-span-4 md:h-auto md:max-h-96" />
        ) : null}
        <div className={str(row.cover_url) ? "md:col-span-8" : "md:col-span-12"}>
          <h1 className="text-2xl font-semibold leading-relaxed text-ink md:text-3xl">{str(row.title)}</h1>
          <dl className="mt-4 grid gap-2 text-[14px] sm:grid-cols-2">
            {meta.filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-ink/5"><dt className="text-body">{k}</dt><dd className="font-bold text-ink">{v}</dd></div>
            ))}
          </dl>
          {str(row.description) ? <p className="mt-5 whitespace-pre-line text-base leading-8 text-body">{str(row.description)}</p> : null}
          {children}
        </div>
      </div>
    </article>
  );
}

const bookSpec: DetailSpec = {
  table: "books",
  select: "id,slug,title,author,description,cover_url,cover_alt,publisher,published_year,isbn,published_at,resource_url,resource_is_public",
  backTo: "/books",
  backLabel: "همه‌ی کتاب‌ها",
  notFound: "این کتاب یافت نشد یا هنوز منتشر نشده است.",
};

export function PublicBookView() {
  const { slug = "" } = useParams();
  const { row, loading, error } = useDetail(bookSpec, slug);
  if (loading) return <Loading />;
  if (error || !row) return <Notice>{error ?? "کتاب یافت نشد."}</Notice>;
  const resource = row.resource_is_public === true ? str(row.resource_url) : "";
  return (
    <DetailLayout
      spec={bookSpec}
      row={row}
      meta={[
        ["نویسنده", str(row.author)],
        ["ناشر", str(row.publisher)],
        ["سال انتشار", typeof row.published_year === "number" ? row.published_year.toLocaleString("fa-IR", { useGrouping: false }) : ""],
        ["شابک", str(row.isbn)],
      ]}
    >
      {resource ? (
        <a href={resource} target="_blank" rel="noreferrer" className="mt-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 text-base font-bold text-white">دسترسی به منبع</a>
      ) : (
        <p className="mt-6 rounded-xl bg-white p-4 text-[14px] leading-7 text-body ring-1 ring-ink/5">فایل یا لینک عمومی برای این منبع منتشر نشده است.</p>
      )}
    </DetailLayout>
  );
}

const magazineSpec: DetailSpec = {
  table: "magazines",
  select: "id,slug,title,issue_number,description,cover_url,cover_alt,pdf_url,publisher,published_at",
  backTo: "/magazines",
  backLabel: "همه‌ی مجلات",
  notFound: "این شماره یافت نشد یا هنوز منتشر نشده است.",
};

export function PublicMagazineView() {
  const { slug = "" } = useParams();
  const { row, loading, error } = useDetail(magazineSpec, slug);
  if (loading) return <Loading />;
  if (error || !row) return <Notice>{error ?? "مجله یافت نشد."}</Notice>;
  return (
    <DetailLayout spec={magazineSpec} row={row} meta={[["شماره", str(row.issue_number)], ["ناشر", str(row.publisher)], ["تاریخ انتشار", formatDate(row.published_at as string | null)]]}>
      {str(row.pdf_url) ? (
        <a href={str(row.pdf_url)} target="_blank" rel="noreferrer" className="mt-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 text-base font-bold text-white">دریافت فایل PDF</a>
      ) : (
        <p className="mt-6 rounded-xl bg-white p-4 text-[14px] leading-7 text-body ring-1 ring-ink/5">فایل این شماره هنوز منتشر نشده است.</p>
      )}
    </DetailLayout>
  );
}

/* ───────────────────────── کتابخانه و منابع (قالب مستقل) ───────────────────────── */
export function PublicLibraryPage() {
  const articles = useCollection("articles", "id,slug,title,excerpt,cover_url,cover_alt,published_at", mapContent);
  const books = useCollection("books", "id,slug,title,description,cover_url,cover_alt,published_at", mapContent);
  const magazines = useCollection("magazines", "id,slug,title,description,cover_url,cover_alt,published_at", mapContent);
  const loading = articles.loading || books.loading || magazines.loading;
  const sections = [
    { title: "تازه‌ترین مقالات", items: articles.items.slice(0, 4), base: "/articles", all: "/articles" },
    { title: "کتاب‌ها و منابع", items: books.items.slice(0, 4), base: "/books", all: "/books" },
    { title: "مجلات", items: magazines.items.slice(0, 4), base: "/magazines", all: "/magazines" },
  ];
  return (
    <>
      <PageHead title="کتابخانه‌ی آریاسازه" description="مقالات، کتاب‌ها و مجلات منتشرشده در یک نگاه." />
      {loading ? (
        <Loading />
      ) : (
        <div className="space-y-10">
          {sections.map((s) => (
            <section key={s.title}>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink">{s.title}</h2>
                <Link to={s.all} className="text-[14px] font-bold text-steel">مشاهده‌ی همه</Link>
              </div>
              {s.items.length === 0 ? <Notice>هنوز موردی منتشر نشده است.</Notice> : <ContentGrid items={s.items} basePath={s.base} />}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
