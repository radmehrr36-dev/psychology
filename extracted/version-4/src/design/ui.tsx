import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ImageOff, Loader2, X } from "lucide-react";
import { LogoMark } from "../components/Logo";
import { useDesignTokensOptional } from "../lib/tokens";
import { cn } from "../utils/cn";

/**
 * اجزای مشترک Design System. سبک‌ها در src/design/system.css تعریف شده‌اند؛
 * این فایل فقط رفتار (دسترس‌پذیری، قفل اسکرول، ظهور تدریجی) را اضافه می‌کند.
 */

/* ───────── دکمه ───────── */
type DsButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  block?: boolean;
};

export function DsButton({ variant = "primary", size = "md", loading, block, className, children, disabled, type = "button", ...rest }: DsButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      data-loading={loading ? "true" : undefined}
      className={cn("ds-btn", `ds-btn--${variant}`, size !== "md" && `ds-btn--${size}`, block && "ds-btn--block", className)}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/* ───────── قلاب‌های کمکی ───────── */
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

let scrollLocks = 0;
export function useLockBodyScroll(active: boolean) {
  useEffect(() => {
    if (!active) return;
    scrollLocks++;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      scrollLocks--;
      if (scrollLocks <= 0) {
        scrollLocks = 0;
        document.body.style.overflow = prev === "hidden" ? "" : prev;
      }
    };
  }, [active]);
}

/* ───────── Sheet: در موبایل Bottom Sheet، در دسکتاپ پنجره‌ی وسط ───────── */
export function Sheet({ open, onClose, title, children, size = "md", labelledBy }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; size?: "md" | "lg"; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLockBodyScroll(open);
  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prevFocus?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <>
      <div className="ds-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={ref} tabIndex={-1} className="ds-sheet" data-size={size} role="dialog" aria-modal="true" aria-label={labelledBy ? undefined : title} aria-labelledby={labelledBy}>
        <div className="ds-sheet__grip" aria-hidden="true" />
        {title && (
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-extrabold text-ink">{title}</h2>
            <button type="button" onClick={onClose} className="ds-icon-btn" aria-label="بستن">
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        )}
        {children}
      </div>
    </>,
    document.body
  );
}

/* ───────── Skeleton ───────── */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("ds-skeleton", className)} aria-hidden="true" />;
}

export function SkeletonCards({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4", className)} role="status" aria-label="در حال بارگذاری">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="ds-card p-5">
          <Skeleton className="mb-3 h-10 w-10 !rounded-2xl" />
          <Skeleton className="mb-2 h-3 w-2/3" />
          <Skeleton className="h-6 w-1/3" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-2.5", className)} role="status" aria-label="در حال بارگذاری">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ds-card flex items-center gap-3 p-4">
          <Skeleton className="h-10 w-10 shrink-0 !rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ───────── ظهور تدریجی هنگام اسکرول (فقط یک‌بار) ───────── */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) {
      el.classList.add("is-visible");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            el.classList.add("is-visible");
            io.disconnect();
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.04 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={cn("ds-reveal", className)} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}

/* ───────── تصویر هوشمند: Lazy + Placeholder + مدیریت خطا ───────── */
export function SmartImage({ src, alt, className, imgClassName }: { src: string | null | undefined; alt: string; className?: string; imgClassName?: string }) {
  const [state, setState] = useState<"loading" | "ok" | "error">(src ? "loading" : "error");
  useEffect(() => setState(src ? "loading" : "error"), [src]);
  return (
    <div className={cn("relative overflow-hidden bg-[#e3eff9]", className)}>
      {state === "loading" && <Skeleton className="absolute inset-0 !rounded-none" />}
      {state === "error" ? (
        <div className="flex h-full min-h-16 w-full flex-col items-center justify-center gap-1 text-[11.5px] font-semibold text-fog" role="img" aria-label={alt || "تصویر در دسترس نیست"}>
          <ImageOff className="h-5 w-5" aria-hidden="true" />
          تصویر در دسترس نیست
        </div>
      ) : (
        <img
          src={src ?? undefined}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setState("ok")}
          onError={() => setState("error")}
          className={cn("h-full w-full object-cover transition-opacity duration-300", state === "ok" ? "opacity-100" : "opacity-0", imgClassName)}
        />
      )}
    </div>
  );
}

/* ───────── انتقال نرم صفحات ───────── */
export function PageTransition({ routeKey, children, className }: { routeKey: string; children: ReactNode; className?: string }) {
  return (
    <div key={routeKey} className={cn("ds-page min-w-0", className)}>
      {children}
    </div>
  );
}

/* ───────── لودینگ اختصاصی (ضد Flicker در عملیات کوتاه) ───────── */
export function AppLoader({
  label: labelProp,
  inline = false,
  brand = "آریاسازه",
  delayMs = 150,
}: {
  label?: string;
  inline?: boolean;
  brand?: string;
  delayMs?: number;
}) {
  const ctx = useDesignTokensOptional();
  const label = labelProp ?? ctx?.tokens.loaderText ?? "در حال آماده‌سازی فضای شما…";
  const [shown, setShown] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) {
      setShown(true);
      return;
    }
    const t = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(t);
  }, [delayMs]);

  if (!shown) {
    return inline ? <div className="min-h-[60dvh]" aria-hidden="true" /> : null;
  }

  return (
    <div className={cn("ds-loader", inline && "ds-loader--inline")} role="status" aria-live="polite">
      {!inline && (
        <div className="ds-loader__clouds" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
      <div className="ds-loader__core" aria-hidden="true">
        <div className="ds-loader__ring" />
        <div className="ds-loader__mark">
          <LogoMark className="" />
        </div>
      </div>
      <p className="ds-loader__brand">{brand}</p>
      <p className="ds-loader__label">{label}</p>
      <div className="ds-loader__bar" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

export function InlineLoader({ label = "در حال دریافت…" }: { label?: string }) {
  return (
    <p className="flex items-center gap-2 py-6 text-[14px] text-body" role="status">
      <Loader2 className="h-4 w-4 animate-spin text-steel" aria-hidden="true" />
      {label}
    </p>
  );
}

/* ───────── آواتار ───────── */
export function Avatar({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return (
    <span className="ds-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : (name || "؟").trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

/* ───────── حالت خالی ───────── */
export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="ds-card px-5 py-10 text-center">
      {icon && <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--c-soft)] text-steel">{icon}</div>}
      <p className="text-[15.5px] font-extrabold text-ink">{title}</p>
      {description && <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-7 text-body">{description}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
