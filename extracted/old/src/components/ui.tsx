import { useState, type AnchorHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Cloud, FileText, Loader2, Star } from "lucide-react";
import { cn } from "../utils/cn";
import { safeHref } from "../lib/landing";
import { faNum } from "../lib/content";

/* ═════════ اجزای مشترک ظاهری لندینگ و صفحات عمومی ═════════ */

type LinkAttrs = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">;

/** لینک هوشمند: مسیر داخلی → React Router؛ خارجی → تب جدید؛ ناامن → متن ساده */
export function SmartLink({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode } & LinkAttrs) {
  const h = safeHref(href);
  if (!h) return <span className={className}>{children}</span>;
  if (h.startsWith("/"))
    return (
      <Link to={h} className={className} {...rest}>
        {children}
      </Link>
    );
  return (
    <a href={h} className={className} target="_blank" rel="noreferrer" {...rest}>
      {children}
    </a>
  );
}

export function Cover({
  src,
  alt,
  className,
  eager = false,
  tone = "sky",
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  eager?: boolean;
  tone?: "sky" | "peach" | "mint";
}) {
  const [failed, setFailed] = useState(false);
  const url = safeHref(src ?? undefined);
  if (!url || failed) {
    return (
      <div aria-hidden className={cn("flex items-center justify-center text-[var(--c-primary)]", toneClass(tone), className)}>
        <FileText className="h-6 w-6 opacity-50" />
      </div>
    );
  }
  return <img src={url} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailed(true)} className={cn("object-cover", className)} />;
}

export function toneClass(tone: "sky" | "peach" | "mint" | "lav") {
  switch (tone) {
    case "peach":
      return "bg-[#fff1e6]";
    case "mint":
      return "bg-[#e8f7ef]";
    case "lav":
      return "bg-[#efeeff]";
    default:
      return "bg-[var(--c-soft)]";
  }
}

/** برند: نشان + نام */
export function BrandMark({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <Link to="/" aria-label="آریاسازه، صفحه‌ی اصلی" className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-xl)] bg-[var(--c-primary)] text-white shadow-[var(--shadow-btn)]">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="16" cy="8" r="3" />
          <circle cx="8" cy="22" r="3" />
          <circle cx="24" cy="22" r="3" />
          <path d="M14 10.5 9.5 19.5M18 10.5l4.5 9M11 22h10" />
        </svg>
      </span>
      {!compact && (
        <span className="leading-tight">
          <span className="block text-[18px] font-extrabold text-ink">آریاسازه</span>
          <span className="block text-[12px] font-semibold text-[var(--c-primary-deep)]">پلتفرم هوشمند روان‌شناسی</span>
        </span>
      )}
    </Link>
  );
}

export function SectionHead({
  eyebrow,
  title,
  description,
  align = "start",
  icon: Icon,
  className,
  as: Tag = "h2",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "start" | "center";
  icon?: React.ComponentType<{ className?: string }>;
  className?: string;
  as?: "h1" | "h2";
}) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center", className)}>
      {eyebrow && (
        <span className="eyebrow">
          {Icon && <Icon className="h-4 w-4" />}
          {eyebrow}
        </span>
      )}
      <Tag className="section-title mt-4">{title}</Tag>
      {description && <p className="section-lead mt-3">{description}</p>}
    </div>
  );
}

/** سربرگ صفحات داخلی */
export function PageHero({ eyebrow, title, description, children }: { eyebrow?: string; title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
      <SectionHead as="h1" eyebrow={eyebrow} title={title} description={description} />
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Spinner({ label = "در حال دریافت…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-[14px] text-body">
      <Loader2 className="h-5 w-5 animate-spin text-steel" />
      {label}
    </div>
  );
}

export function EmptyState({ title, description, action, compact = false, icon: Icon = Cloud }: { title: string; description?: string; action?: ReactNode; compact?: boolean; icon?: React.ComponentType<{ className?: string; strokeWidth?: number }> }) {
  return (
    <div className={cn("lcard flex flex-col items-center text-center", compact ? "px-6 py-10" : "px-6 py-16")}>
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--c-soft)] text-[var(--c-primary)]">
        <Icon className="h-8 w-8" strokeWidth={1.6} />
      </span>
      <p className="mt-5 text-[17px] font-extrabold text-ink">{title}</p>
      {description && <p className="mt-2 max-w-md text-[14px] leading-7 text-body">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[#f3c7c3] bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="underline underline-offset-4">
          تلاش دوباره
        </button>
      )}
    </div>
  );
}

export function Stars({ value, className }: { value: number | null; className?: string }) {
  if (!value) return null;
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} aria-label={`امتیاز ${faNum(value)} از ۵`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn("h-4 w-4", i <= value ? "fill-[#f5b301] text-[#f5b301]" : "text-[#d7e3ef]")} />
      ))}
    </span>
  );
}

export function Avatar({ src, name, className }: { src: string | null | undefined; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const url = safeHref(src ?? undefined);
  if (url && !failed) return <img src={url} alt={name} loading="lazy" onError={() => setFailed(true)} className={cn("shrink-0 rounded-full object-cover", className)} />;
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center rounded-full bg-[var(--c-primary)] font-extrabold text-white", className)}>
      {name.trim().slice(0, 1) || "؟"}
    </span>
  );
}

/** نوار «نمایش بیشتر» */
export function LoadMore({ shown, total, loading, onLoadMore }: { shown: number; total: number; loading: boolean; onLoadMore: () => void }) {
  if (shown >= total) return null;
  return (
    <div className="mt-10 flex justify-center">
      <button type="button" onClick={onLoadMore} disabled={loading} className="btn btn-secondary">
        <Loader2 className={cn("h-4 w-4", loading && "animate-spin")} />
        نمایش بیشتر ({faNum(total - shown)} مورد دیگر)
      </button>
    </div>
  );
}

/** کاور آزمون: تصویر واقعی در صورت وجود؛ وگرنه یکی از شش تصویر اختصاصی (پایدار بر اساس slug) */
export function coverIndexFor(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return (h % 6) + 1;
}
export function testCover(slug: string, coverUrl: string | null | undefined): string {
  return safeHref(coverUrl ?? undefined) ?? `/images/landing/test-cover-${coverIndexFor(slug)}.webp`;
}
