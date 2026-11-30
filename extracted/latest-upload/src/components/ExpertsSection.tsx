import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Brain,
  GraduationCap,
  Heart,
  Scale,
  Smile,
  Sparkles,
  Stethoscope,
  User,
  UserRound,
  Users,
} from "lucide-react";
import { supabase } from "../lib/supabase";

interface ExpertCard {
  id: string;
  display_name: string;
  title: string | null;
  avatar_url: string | null;
  credentials_summary?: string | null;
}

interface ArticleCard {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  cover_url?: string | null;
}

/** دسته‌های آموزشی پیش‌فرض الهام‌گرفته از تصویر مرجع */
const TOPIC_CHIPS = [
  { icon: Smile, title: "اعتماد به نفس", sub: "و راه‌های تقویت آن", href: "/articles?q=اعتماد" },
  { icon: Sparkles, title: "مدیریت استرس", sub: "در زندگی روزمره", href: "/articles?q=استرس" },
  { icon: Heart, title: "مدیریت اضطراب", sub: "و نگرانی‌های فکری", href: "/articles?q=اضطراب" },
  { icon: Scale, title: "تعادل کار و زندگی", sub: "و پیشگیری از فرسودگی", href: "/articles?q=تعادل" },
];

/** ۳ حوزه‌ی خدمات روانشناسی منطبق با تصویر مرجع */
const PSYCHOLOGY_SERVICES = [
  {
    icon: User,
    title: "مشاوره فردی",
    subtitle: "مسیر بهتر برای خود و کشف ظرفیت‌ها",
    href: "/account/counselor",
  },
  {
    icon: Users,
    title: "مشاوره خانواده",
    subtitle: "بهبود روابط، ارتباطات و حل تعارض‌ها",
    href: "/account/counselor",
  },
  {
    icon: GraduationCap,
    title: "مشاوره تحصیلی",
    subtitle: "موفقیت و هدایت در مسیر رشد و یادگیری",
    href: "/account/counselor",
  },
];

export function ExpertsSection() {
  const [experts, setExperts] = useState<ExpertCard[]>([]);
  const [articles, setArticles] = useState<ArticleCard[]>([]);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void (async () => {
      const [e, a] = await Promise.all([
        supabase!.from("psychologists").select("id,display_name,title,avatar_url,credentials_summary").eq("is_active", true).eq("verification_status", "verified").limit(4),
        supabase!.from("articles").select("id,slug,title,excerpt,cover_url").eq("status", "published").order("published_at", { ascending: false }).limit(4),
      ]);
      if (cancelled) return;
      if (!e.error) setExperts((e.data ?? []) as ExpertCard[]);
      if (!a.error) setArticles((a.data ?? []) as ArticleCard[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const featured = articles[0] ?? {
    id: "f1",
    slug: "qudrate-zehn-mosbat",
    title: "قدرت ذهن مثبت: چگونه افکارمان را مدیریت کنیم؟",
    excerpt: "راهکارهای عملی روانشناسی برای جایگزینی نشخوار فکری با بینش‌های کارآمد و بازیابی آرامش ذهن.",
    cover_url: "/images/cta-mountains.jpg",
  };

  return (
    <section id="experts" className="relative py-20 md:py-28">
      <div className="mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        {/* ── بخش تازه‌ترین نوشته‌های ما (مطابق تصویر مرجع) ── */}
        <div className="mb-20">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-sky-200/80 bg-white/80 px-3.5 py-1 text-[13px] font-bold text-[#0284c7] shadow-xs backdrop-blur-md">
                <Brain className="h-3.5 w-3.5" />
                مطالب آموزشی
              </span>
              <h2 className="section-title">تازه‌ترین نوشته‌های ما</h2>
              <p className="mt-1 text-[14.5px] text-body">مقالات و مطالب کاربردی برای بهبود کیفیت زندگی و سلامت روان شما</p>
            </div>
            <Link to="/articles" className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[#0284c7] hover:underline">
              <span>مشاهده همه مقالات</span>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* کارت برجسته‌ی چپ با تصویر طبیعت و نوشته (طراحی مرجع) */}
            <div className="group relative min-h-[340px] overflow-hidden rounded-[25.2px] border border-white/80 shadow-card lg:col-span-5">
              <img
                src={featured.cover_url || "/images/cta-mountains.jpg"}
                alt={featured.title}
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-sky-950/85 via-sky-900/40 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex flex-col justify-end p-6 sm:p-7">
                <span className="mb-2 inline-block w-fit rounded-full bg-white/20 px-3 py-0.5 text-[12px] font-bold text-white backdrop-blur-md">
                  مقاله ویژه
                </span>
                <h3 className="text-xl font-bold leading-relaxed text-white sm:text-2xl">
                  {featured.title}
                </h3>
                <p className="mt-2 line-clamp-2 text-[13.5px] leading-6 text-sky-100">
                  {featured.excerpt}
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-white/20 pt-4">
                  <Link
                    to={articles.length > 0 ? `/articles/${featured.slug}` : "/articles"}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-4 py-1.5 text-[13px] font-bold text-sky-900 shadow-sm backdrop-blur-md transition-all hover:bg-white"
                  >
                    مطالعه بیشتر <ArrowLeft className="h-3.5 w-3.5" />
                  </Link>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md">
                    <ArrowLeft className="h-4 w-4" />
                  </span>
                </div>
              </div>
            </div>

            {/* گرید دسته‌های آموزشی سمت راست (مطابق تصویر مرجع) */}
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {TOPIC_CHIPS.map((chip) => (
                <Link
                  key={chip.title}
                  to={chip.href}
                  className="card-glass group flex flex-col justify-between p-5 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-sky-100 to-sky-50 text-[#0284c7] shadow-xs transition-transform duration-300 group-hover:scale-110">
                      <chip.icon className="h-5 w-5" strokeWidth={1.8} />
                    </span>
                    <ArrowLeft className="h-4 w-4 text-fog transition-transform duration-300 group-hover:-translate-x-1 group-hover:text-[#0284c7]" />
                  </div>
                  <div>
                    <h4 className="text-[16px] font-bold text-ink transition-colors group-hover:text-[#0284c7]">
                      {chip.title}
                    </h4>
                    <p className="mt-0.5 text-[13px] text-body">{chip.sub}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* ── بخش خدمات ما در حوزه روانشناسی (مطابق انتهای تصویر مرجع) ── */}
        <div>
          <div className="mb-8 text-center">
            <h2 className="section-title">خدمات ما در حوزه روانشناسی</h2>
            <p className="mt-2 text-[15px] text-body">ارائه خدمات تخصصی و علمی برای داشتن زندگی سالم‌تر و شادتر</p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PSYCHOLOGY_SERVICES.map((srv) => (
              <Link
                key={srv.title}
                to={srv.href}
                className="card-glass group flex flex-col items-center p-7 text-center transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
              >
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-3xl bg-gradient-to-tr from-sky-100 to-sky-50 text-[#0284c7] shadow-sm transition-transform duration-300 group-hover:scale-110">
                  <srv.icon className="h-7 w-7" strokeWidth={1.8} />
                </span>
                <h3 className="mb-1 text-lg font-bold text-ink transition-colors group-hover:text-[#0284c7]">
                  {srv.title}
                </h3>
                <p className="text-[13.5px] text-body">{srv.subtitle}</p>
              </Link>
            ))}
          </div>

          {/* اگر متخصص تأییدشده‌ای در دیتابیس وجود دارد، در یک ردیف شیشه‌ای ظریف نشان داده شود */}
          {experts.length > 0 && (
            <div className="card-glass mt-8 p-6">
              <div className="mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2 text-[15px] font-bold text-ink">
                  <Stethoscope className="h-4.5 w-4.5 text-[#0284c7]" />
                  متخصصان تأییدشده آریاسازه
                </span>
                <Link to="/psychologists" className="text-[13px] font-bold text-[#0284c7] hover:underline">
                  مشاهده همه
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {experts.map((x) => (
                  <Link
                    key={x.id}
                    to="/psychologists"
                    className="flex items-center gap-3 rounded-2xl border border-sky-100/60 bg-white/70 p-3 transition-colors hover:bg-white"
                  >
                    {x.avatar_url ? (
                      <img src={x.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-[#0284c7]">
                        <UserRound className="h-4.5 w-4.5" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-bold text-ink">{x.display_name}</p>
                      <p className="truncate text-[11.5px] text-body">{x.title ?? "روان‌شناس"}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
