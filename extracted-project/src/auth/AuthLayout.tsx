import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ClipboardList, Newspaper, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useSiteData } from "../lib/siteData";
import { LogoMark } from "../components/Logo";
import { SmartImage } from "../design/ui";
import { cn } from "../utils/cn";

/** کلید ردیف تصویر صفحه‌ی ورود در site_settings (is_public = true؛ بدون نیاز به migration) */
export const AUTH_ARTWORK_KEY = "auth.artwork";
export const DEFAULT_ARTWORK = "/images/landing/ai-assistant.webp";

export interface AuthArtwork {
  image_url: string;
  caption_title?: string;
  caption_subtitle?: string;
}

/** تصویر پنل ورود؛ مدیر از «ظاهر، حرکت و لودینگ» آن را عوض می‌کند و همین‌جا اعمال می‌شود */
export function useAuthArtwork(): AuthArtwork {
  const [art, setArt] = useState<AuthArtwork>({ image_url: DEFAULT_ARTWORK });
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void supabase
      .from("site_settings")
      .select("value")
      .eq("key", AUTH_ARTWORK_KEY)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const v = (data?.value ?? {}) as Record<string, unknown>;
        const url = typeof v.image_url === "string" && v.image_url.trim() ? v.image_url.trim() : DEFAULT_ARTWORK;
        setArt({
          image_url: url,
          caption_title: typeof v.caption_title === "string" ? v.caption_title : undefined,
          caption_subtitle: typeof v.caption_subtitle === "string" ? v.caption_subtitle : undefined,
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return art;
}

/** نوار اعتماد فقط با آمار واقعی و قابل‌استناد محتوای منتشرشده؛ اگر داده‌ای نبود نمایش داده نمی‌شود */
function TrustBar() {
  const site = useSiteData() as unknown as Record<string, Array<unknown> | undefined>;
  const stats = [
    { n: site.tests?.length ?? 0, label: "آزمون معتبر", icon: ClipboardList },
    { n: site.articles?.length ?? 0, label: "مقاله‌ی علمی", icon: Newspaper },
    { n: site.books?.length ?? 0, label: "کتاب و منبع", icon: BookOpen },
  ].filter((s) => s.n > 0);
  if (stats.length === 0) return null;
  return (
    <div className="ds-glass mx-auto mt-4 flex w-full max-w-3xl flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-full px-5 py-2.5" role="note" aria-label="اعتماد">
      <span className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-steel-deep">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        محتوای تأییدشده‌ی آریاسازه
      </span>
      {stats.map((s) => (
        <span key={s.label} className="flex items-center gap-1.5 text-[12.5px] font-bold text-body">
          <s.icon className="h-3.5 w-3.5 text-steel" aria-hidden="true" />
          {s.n.toLocaleString("fa-IR")} {s.label}
        </span>
      ))}
    </div>
  );
}

/**
 * قالب دوقسمتی ورود/ثبت‌نام. ترتیب DOM [فرم، تصویر] است تا در RTL فرم راست و تصویر چپ قرار بگیرد
 * (مطابق تصویر مرجع) و در LTR به‌صورت طبیعی برعکس شود. در موبایل فرم در اولویت است و تصویر
 * به بنر کوتاه بالای کارت تبدیل می‌شود.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const art = useAuthArtwork();
  return (
    <div className="mx-auto w-full max-w-5xl">
      <div className="ds-glass grid overflow-hidden !rounded-[2rem] md:grid-cols-[1.02fr_0.98fr]">
        {/* فرم (در RTL سمت راست) */}
        <div className="flex min-w-0 flex-col px-5 py-7 sm:px-9 sm:py-9">
          <Link to="/" className="mb-5 flex items-center gap-2.5" aria-label="آریاسازه، صفحه‌ی اصلی">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white bg-white/85 shadow-xs">
              <LogoMark className="h-7 w-7" />
            </span>
            <span className="leading-tight">
              <span className="block text-[19px] font-black text-ink">آریاسازه</span>
              <span className="block text-[12px] font-semibold text-steel-deep">به سوی شکوفه پنهان تو</span>
            </span>
          </Link>
          <h1 className="text-[1.55rem] font-black leading-snug text-ink">{title}</h1>
          <p className="mt-1.5 text-[14px] leading-7 text-body">{subtitle}</p>
          <div className="mt-6 min-w-0 flex-1">{children}</div>
          {footer && <div className="mt-5 border-t border-[var(--c-line)] pt-4 text-center text-[13.5px] text-body">{footer}</div>}
        </div>

        {/* پنل تصویری (در RTL سمت چپ) */}
        <div className="relative min-h-44 overflow-hidden md:min-h-full">
          <SmartImage src={art.image_url} alt="" className="absolute inset-0 h-full !bg-transparent" imgClassName="object-cover" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[rgba(13,90,163,0.42)] via-transparent to-[rgba(13,90,163,0.08)]" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 hidden p-7 md:block">
            <p className="text-[1.35rem] font-black leading-snug text-white drop-shadow">{art.caption_title || "مسیر آگاهی، آرامش و رشد فردی"}</p>
            <p className="mt-1 text-[13.5px] font-semibold leading-7 text-white/90 drop-shadow">{art.caption_subtitle || "با همراهی علم روان‌شناسی و فناوری هوشمند"}</p>
            <span className="mt-2 block h-1 w-24 rounded-full bg-white/70" aria-hidden="true" />
          </div>
        </div>
      </div>
      <TrustBar />
    </div>
  );
}

export function authCardClass(extra?: string) {
  return cn(extra);
}
