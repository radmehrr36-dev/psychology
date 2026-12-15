import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ChevronDown, ChevronLeft, Globe, LayoutDashboard, LifeBuoy, LogOut, Menu, ShieldCheck, Stethoscope, UserRound, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { LANGS, type Lang } from "../lib/locales";
import { cn } from "../utils/cn";
import { isSafeHref, useNavigation, type NavItem } from "../lib/navigation";
import { useAuth } from "../lib/auth";
import { useDesignTokens } from "../lib/tokens";
import { safeHref, useLanding, type HeaderSection } from "../lib/landing";
import { useDismiss } from "../admin/useDismiss";
import { BrandMark } from "./ui";

const LEGACY_HREF: Record<string, string> = {
  "/#top": "/",
  "/#about": "/about",
  "/#assistant": "/ai",
  "/#experts": "/psychologists",
  "/#map": "/services",
  "/#steps": "/services",
  "/#tests": "/tests",
  "/#cta": "/ai",
};
export function resolveNavHref(href: string): string {
  return LEGACY_HREF[href] ?? href;
}
function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

function ServicesMenu({ items, pathname, onNavigate, mobile }: { items: HeaderSection["services"]; pathname: string; onNavigate: () => void; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const list = items.filter((s) => safeHref(s.href));
  if (list.length === 0) return null;
  return (
    <div ref={ref} className={cn("relative", mobile && "w-full")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className={cn(
          "flex min-h-10 items-center gap-1 rounded-full px-3 py-1.5 text-[14.5px] font-bold transition-colors",
          mobile ? "w-full justify-between px-4 text-right" : "hover:bg-white/60",
          list.some((s) => isActive(pathname, s.href)) ? "text-[var(--c-primary-deep)]" : "text-ink"
        )}
      >
        <span>خدمات</span>
        <ChevronDown className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180")} />
      </button>
      {open && (
        <div
          className={cn(
            "z-50 mt-2 rounded-[var(--radius-xl)] border border-[var(--c-line)] bg-[var(--c-surface)] p-2 shadow-[var(--shadow-pop)]",
            mobile ? "static w-full" : "absolute right-0 top-full w-72"
          )}
        >
          {list.map((s) => (
            <Link
              key={s.href + s.label}
              to={s.href}
              onClick={onNavigate}
              className={cn(
                "flex min-h-11 items-center justify-between rounded-[var(--radius-md)] px-3 py-2 text-[14px] font-semibold transition-colors hover:bg-[var(--c-soft)]",
                isActive(pathname, s.href) ? "text-[var(--c-primary-deep)]" : "text-ink"
              )}
            >
              {s.label}
              <ChevronLeft className="h-4 w-4 text-fog" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function LanguageMenu({ mobile }: { mobile?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div ref={ref} className={mobile ? "w-full" : "relative"}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("header.language")}
        title={t("header.language")}
        className={mobile
          ? "flex min-h-11 w-full items-center justify-between rounded-[var(--radius-lg)] px-4 py-2.5 text-[15px] font-semibold text-body hover:bg-[var(--c-soft)]"
          : "flex h-10 w-10 items-center justify-center rounded-full border border-white/90 bg-white/85 text-ink shadow-[0_4px_12px_-6px_rgba(13,90,163,0.3)] hover:bg-white"}
      >
        <span className="flex items-center gap-2">
          <Globe className="h-[18px] w-[18px] text-[var(--c-primary)]" aria-hidden="true" />
          {mobile && <span>{t("header.language")}: {LANGS.find((l) => l.code === lang)?.native}</span>}
        </span>
        {mobile ? <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} /> : null}
      </button>
      {open && (
        <div role="menu" className={mobile ? "mt-1 space-y-0.5 rounded-[var(--radius-xl)] border border-[var(--c-line)] bg-[var(--c-surface)] p-2" : "absolute left-0 top-full z-50 mt-2 w-44 rounded-[var(--radius-xl)] border border-[var(--c-line)] bg-[var(--c-surface)] p-1.5 shadow-[var(--shadow-pop)]"}>
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              role="menuitemradio"
              aria-checked={lang === l.code}
              onClick={() => { void setLang(l.code as Lang); close(); }}
              className={cn("flex min-h-10 w-full items-center justify-between rounded-[var(--radius-md)] px-3 text-[14px] font-semibold hover:bg-[var(--c-soft)]", lang === l.code ? "text-[var(--c-primary-deep)]" : "text-ink")}
            >
              {l.native}
              {lang === l.code && <span className="h-2 w-2 rounded-full bg-[var(--c-primary)]" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountMenu({ mobile, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { session, profile, hasAnyRole, isPsychologist, isSupportSpecialist, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  if (!session) return null;
  const name = profile?.full_name || session.user.email || "حساب من";
  const panelHref = isSupportSpecialist ? "/desk" : isPsychologist ? "/pro" : "/account";
  const panelLabel = isSupportSpecialist ? "پنل پشتیبانی" : isPsychologist ? "پنل متخصص" : "داشبورد من";
  const PanelIcon = isSupportSpecialist || isPsychologist ? Stethoscope : LayoutDashboard;

  if (mobile) {
    return (
      <div className="space-y-1 border-t border-[var(--c-line)] pt-3">
        <p className="truncate px-4 pt-1 text-sm font-bold text-ink">{name}</p>
        <Link to={panelHref} onClick={onNavigate} className="flex min-h-11 items-center gap-2 rounded-[var(--radius-lg)] px-4 py-2.5 text-[15px] font-semibold text-body hover:bg-[var(--c-soft)] hover:text-ink">
          <PanelIcon className="h-4 w-4 text-steel" />
          {panelLabel}
        </Link>
        {hasAnyRole && (
          <Link to="/admin" onClick={onNavigate} className="flex min-h-11 items-center gap-2 rounded-[var(--radius-lg)] px-4 py-2.5 text-[15px] font-semibold text-body hover:bg-[var(--c-soft)] hover:text-ink">
            <ShieldCheck className="h-4 w-4" />
            پنل مدیریت
          </Link>
        )}
        <Link to="/support" onClick={onNavigate} className="flex min-h-11 items-center gap-2 rounded-[var(--radius-lg)] px-4 py-2.5 text-[15px] font-semibold text-body hover:bg-[var(--c-soft)] hover:text-ink">
          <LifeBuoy className="h-4 w-4" />
          پشتیبانی
        </Link>
        <Link to="/account/profile" onClick={onNavigate} className="flex min-h-11 items-center gap-2 rounded-[var(--radius-lg)] px-4 py-2.5 text-[15px] font-semibold text-body hover:bg-[var(--c-soft)] hover:text-ink">
          <UserRound className="h-4 w-4" />
          حساب من
        </Link>
        <button type="button" onClick={() => void signOut()} className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-lg)] px-4 py-2.5 text-right text-[15px] font-semibold text-danger hover:bg-[#fbeceb]">
          <LogOut className="h-4 w-4" />
          خروج
        </button>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative hidden sm:block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex min-h-10 items-center gap-2 rounded-full border border-white/90 bg-white/85 px-3 py-1 text-[13.5px] font-bold text-ink shadow-[0_6px_16px_-10px_rgba(13,90,163,0.3)] transition-colors hover:bg-white"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--c-primary)] text-xs font-black text-white" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="max-w-[8rem] truncate">{name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-fog" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-50 mt-2 w-64 rounded-[var(--radius-xl)] border border-[var(--c-line)] bg-[var(--c-surface)] p-2 shadow-[var(--shadow-pop)]">
          <p className="truncate px-3.5 pb-2 pt-1 text-sm font-bold text-ink">{name}</p>
          <Link to={panelHref} role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-[var(--radius-md)] px-3 text-[14px] font-semibold text-ink hover:bg-[var(--c-soft)]">
            <PanelIcon className="h-4 w-4 text-steel" />
            {panelLabel}
          </Link>
          {hasAnyRole && (
            <Link to="/admin" role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-[var(--radius-md)] px-3 text-[14px] font-semibold text-ink hover:bg-[var(--c-soft)]">
              <ShieldCheck className="h-4 w-4 text-body" />
              پنل مدیریت
            </Link>
          )}
          <Link to="/support" role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-[var(--radius-md)] px-3 text-[14px] font-semibold text-ink hover:bg-[var(--c-soft)]">
            <LifeBuoy className="h-4 w-4 text-body" />
            پشتیبانی
          </Link>
          <Link to="/account/profile" role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-[var(--radius-md)] px-3 text-[14px] font-semibold text-ink hover:bg-[var(--c-soft)]">
            <UserRound className="h-4 w-4 text-body" />
            حساب من
          </Link>
          <button type="button" role="menuitem" onClick={() => void signOut()} className="mt-1 flex min-h-10 w-full items-center gap-2 rounded-[var(--radius-md)] px-3 text-right text-[14px] font-bold text-danger hover:bg-[#fbeceb]">
            <LogOut className="h-4 w-4" />
            خروج
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * هدر سایت:
 * • قبل از اسکرول: یکپارچه با آسمان بدون کادر و پس‌زمینه
 * • پس از اسکرول: کپسول شناور شیشه‌ای و گرد (دقیقاً مطابق تصویر مرجع)
 */
export function Header({ solid = false }: { solid?: boolean }) {
  const { byLocation } = useNavigation();
  const { sections } = useLanding();
  const { tokens } = useDesignTokens();
  const { session } = useAuth();
  const cfg = sections.header;
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const navItems = byLocation("header").filter((n) => isSafeHref(n.href));
  const plain = (n: NavItem) => (n.label.includes("خدمات") ? null : resolveNavHref(n.href));
  const detached = solid || scrolled || open;
  const close = () => setOpen(false);

  const linkCls = (href: string) =>
    cn(
      "relative flex min-h-10 items-center rounded-full px-3 py-1.5 text-[14.5px] font-bold transition-colors hover:bg-white/60 hover:text-[var(--c-primary-deep)]",
      isActive(location.pathname, href)
        ? "text-[var(--c-primary)] after:absolute after:inset-x-3.5 after:bottom-1 after:h-[2.5px] after:rounded-full after:bg-[var(--c-primary)]"
        : "text-ink"
    );

  const cta = cfg.cta;
  const isLanding = location.pathname === "/";
  const ctaHref = isLanding ? safeHref(cta.href) : null;
  const modeCls = tokens.headerStyle === "solid" ? "header-mode-solid" : tokens.headerStyle === "tinted" ? "header-mode-tinted" : "header-mode-glass";

  return (
    <header className={cn("site-header", detached && "is-detached", modeCls)}>
      <div className="header-pill flex h-[4rem] items-center justify-between gap-3 sm:h-[4.25rem]">
        <BrandMark compact={open} />

        <nav aria-label="منوی اصلی" className="hidden items-center gap-0.5 lg:flex">
          {navItems.map((n) => {
            if (n.label.includes("خدمات")) return <ServicesMenu key={n.id} items={cfg.services} pathname={location.pathname} onNavigate={close} />;
            const href = plain(n);
            if (!href) return null;
            return (
              <Link key={n.id} to={href} className={linkCls(href)} aria-current={isActive(location.pathname, href) ? "page" : undefined}>
                {n.label}
              </Link>
            );
          })}
        </nav>

        {isLanding ? (
          /* هدر لندینگ (فقط صفحه‌ی اصلی): ترتیب از چپ به راست ← تغییر زبان · ورود/ثبت‌نام · شروع مسیر */
          <div className="hidden items-center gap-2 lg:flex rtl:flex-row-reverse">
            <LanguageMenu />
            {!session ? (
              <Link
                to="/login"
                className="header-pill-btn inline-flex min-h-10 items-center gap-2 border border-white/95 bg-white/85 px-4 text-[13.5px] font-bold text-ink shadow-[0_6px_16px_-10px_rgba(13,90,163,0.28)] transition-colors hover:bg-white"
              >
                <UserRound className="h-4 w-4 text-[var(--c-primary)]" />
                {cfg.loginLabel}
              </Link>
            ) : (
              <AccountMenu />
            )}
            {ctaHref && (
              <Link to={ctaHref} data-tour="start" className="btn btn-primary btn-sm header-pill-btn px-4" aria-label={cta.label}>
                {cta.label}
                <ArrowLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
              </Link>
            )}
          </div>
        ) : (
          /* هدر صفحات داخلی: بدون تغییر ناخواسته و بدون دکمه‌ی شروع مسیر */
          <div className="hidden items-center gap-2 lg:flex">
            {!session && (
              <Link
                to="/login"
                className="header-pill-btn inline-flex min-h-10 items-center gap-2 border border-white/95 bg-white/85 px-4 text-[13.5px] font-bold text-ink shadow-[0_6px_16px_-10px_rgba(13,90,163,0.28)] transition-colors hover:bg-white"
              >
                <UserRound className="h-4 w-4 text-[var(--c-primary)]" />
                {cfg.loginLabel}
              </Link>
            )}
            <AccountMenu />
            <LanguageMenu />
          </div>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "بستن منو" : "باز کردن منو"}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/90 bg-white/85 text-ink shadow-[0_4px_12px_-6px_rgba(13,90,163,0.3)] lg:hidden"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div
          id="mobile-menu"
          className="mx-auto mt-2 max-h-[calc(100vh-5.5rem)] max-w-[78rem] overflow-y-auto rounded-[var(--radius-2xl)] border border-white/90 bg-white/95 shadow-[var(--shadow-pop)] lg:hidden"
        >
          <nav aria-label="منوی موبایل" className="flex flex-col gap-0.5 p-3">
            {navItems.map((n) => {
              if (n.label.includes("خدمات")) return <ServicesMenu key={n.id} mobile items={cfg.services} pathname={location.pathname} onNavigate={close} />;
              const href = plain(n);
              if (!href) return null;
              return (
                <Link key={n.id} to={href} onClick={close} className={cn(linkCls(href), "w-full justify-start px-4 text-right")}>
                  {n.label}
                </Link>
              );
            })}
            <AccountMenu mobile onNavigate={close} />
            <LanguageMenu mobile />
            {!session && (
              <Link to="/login" onClick={close} className="btn btn-secondary header-pill-btn mt-3 w-full">
                <UserRound className="h-4 w-4 text-steel" />
                {cfg.loginLabel}
              </Link>
            )}
            {ctaHref && (
              <Link to={ctaHref} onClick={close} className="btn btn-primary header-pill-btn mt-2 w-full">
                {cta.label}
                <ArrowLeft className="h-4 w-4" />
              </Link>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}

export type { ReactNode };
