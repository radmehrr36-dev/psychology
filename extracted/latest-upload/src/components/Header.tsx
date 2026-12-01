import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  Compass,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";
import { Logo } from "./Logo";
import { cn } from "../utils/cn";
import { useNavigation } from "../lib/navigation";
import { useAuth } from "../lib/auth";
import { useDismiss } from "../admin/useDismiss";

function NavAnchor({
  href,
  newTab,
  className,
  onClick,
  children,
  ariaCurrent,
}: {
  href: string;
  newTab?: boolean;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
  ariaCurrent?: "page";
}) {
  const internal = href.startsWith("/") && !href.includes("#");
  if (internal) {
    return (
      <Link to={href} className={className} onClick={onClick} aria-current={ariaCurrent}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className} onClick={onClick} aria-current={ariaCurrent} target={newTab ? "_blank" : undefined} rel={newTab ? "noreferrer" : undefined}>
      {children}
    </a>
  );
}

function ServicesDropdown({ closeMobile }: { closeMobile?: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));

  const items = [
    { to: "/tests", title: "آزمون‌های خودشناسی", desc: "سنجش علمی الگوها، اضطراب و خلق", icon: ClipboardList },
    { to: "/account/counselor", title: "مشاوره و جلسات", desc: "همراهی تخصصی با روان‌شناسان آریاسازه", icon: Stethoscope },
    { to: "/#map", title: "نقشه‌ی رشد فردی", desc: "ترسیم مسیر گام‌به‌گام تعادل ذهن", icon: Compass },
    { to: "/library", title: "کتابخانه و مقالات", desc: "منابع آموزشی و مقالات کاربردی سلامت روان", icon: Sparkles },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 px-3 py-2 text-[15px] font-bold text-ink transition-colors hover:text-[#0284c7]"
        aria-expanded={open}
      >
        <span>خدمات</span>
        <ChevronDown className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180 text-[#0284c7]")} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="absolute right-0 top-full z-50 mt-2 w-72 rounded-3xl border border-white/90 bg-white/95 p-2.5 shadow-card backdrop-blur-2xl"
          >
            {items.map((it) => (
              <Link
                key={it.to}
                to={it.to}
                onClick={() => {
                  setOpen(false);
                  closeMobile?.();
                }}
                className="flex items-start gap-3 rounded-2xl p-2.5 transition-colors hover:bg-sky-50/80"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#0284c7]">
                  <it.icon className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-[14px] font-bold text-ink">{it.title}</span>
                  <span className="block text-[12px] text-body">{it.desc}</span>
                </div>
              </Link>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AccountMenu({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { session, profile, hasAnyRole, isPsychologist, isSupportSpecialist, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  if (!session) {
    return mobile ? (
      <Link
        to="/login"
        onClick={onNavigate}
        className="block min-h-11 w-full rounded-2xl px-4 py-3 text-right text-base font-semibold text-body transition-colors hover:bg-white/80 hover:text-ink"
      >
        ورود / ثبت‌نام
      </Link>
    ) : (
      <Link
        to="/login"
        className="hidden min-h-11 items-center gap-2 rounded-full border border-sky-200/70 bg-white/80 px-4 py-1.5 text-[14.5px] font-bold text-ink shadow-chip transition-all duration-300 hover:-translate-y-0.5 hover:border-sky-300 hover:bg-white sm:flex"
      >
        <UserRound className="h-4 w-4 text-[#0284c7]" />
        ورود / ثبت‌نام
      </Link>
    );
  }

  const name = profile?.full_name || session.user.email || "حساب من";
  const panelHref = isSupportSpecialist ? "/desk" : isPsychologist ? "/pro" : "/account";
  const panelLabel = isSupportSpecialist ? "پنل پشتیبانی" : isPsychologist ? "پنل متخصص" : "داشبورد من";
  const PanelIcon = isSupportSpecialist || isPsychologist ? Stethoscope : LayoutDashboard;

  if (mobile) {
    return (
      <div className="space-y-1 border-t border-sky-100 pt-2">
        <p className="px-4 pt-1 text-sm font-bold text-ink">{name}</p>
        <Link to={panelHref} onClick={onNavigate} className="flex min-h-11 items-center gap-2 rounded-2xl px-4 py-3 text-base font-semibold text-body hover:bg-white/80 hover:text-ink">
          <PanelIcon className="h-4 w-4 text-[#0284c7]" />
          {panelLabel}
        </Link>
        {hasAnyRole && (
          <Link to="/admin" onClick={onNavigate} className="flex min-h-11 items-center gap-2 rounded-2xl px-4 py-3 text-base font-semibold text-body hover:bg-white/80 hover:text-ink">
            <ShieldCheck className="h-4 w-4" />
            پنل مدیریت
          </Link>
        )}
        <button type="button" onClick={() => void signOut()} className="flex min-h-11 w-full items-center gap-2 rounded-2xl px-4 py-3 text-right text-base font-semibold text-[#a33a34] hover:bg-white/80">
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
        className="flex min-h-10 items-center gap-2 rounded-full border border-sky-200/60 bg-white/85 px-3 py-1 text-[14px] font-bold text-ink shadow-chip transition-colors hover:bg-white"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-xs font-black text-white" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="max-w-[8.5rem] truncate">{name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-fog" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.16 }}
            role="menu"
            className="absolute left-0 top-full z-50 mt-2 w-64 rounded-3xl border border-white/90 bg-white/95 p-2 shadow-card backdrop-blur-2xl"
          >
            <p className="truncate px-3.5 pb-2 pt-1 text-sm font-bold text-ink">{name}</p>
            <Link to={panelHref} role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-ink hover:bg-sky-50">
              <PanelIcon className="h-4 w-4 text-[#0284c7]" />
              {panelLabel}
            </Link>
            {hasAnyRole && (
              <Link to="/admin" role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-ink hover:bg-sky-50">
                <ShieldCheck className="h-4 w-4 text-body" />
                پنل مدیریت
              </Link>
            )}
            <Link to="/support" role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-ink hover:bg-sky-50">
              <LifeBuoy className="h-4 w-4 text-body" />
              پشتیبانی
            </Link>
            <Link to="/account/profile" role="menuitem" onClick={close} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-ink hover:bg-sky-50">
              <UserRound className="h-4 w-4 text-body" />
              حساب من
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => void signOut()}
              className="mt-1 flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-right text-[14px] font-bold text-[#a33a34] hover:bg-[#fbeceb]"
            >
              <LogOut className="h-4 w-4" />
              خروج
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Header() {
  const { byLocation } = useNavigation();
  const navItems = byLocation("header");
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState("top");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const ids = navItems.map((n) => n.href.split("#")[1]).filter((v): v is string => Boolean(v));
    const targets = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => Boolean(el));
    if (targets.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActiveId(visible.target.id);
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: [0, 0.2, 0.5] }
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, [navItems, location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const isActive = (href: string) => {
    const hash = href.split("#")[1];
    if (hash) return location.pathname === "/" && activeId === hash;
    const path = href.split("#")[0];
    return path !== "/" && location.pathname.startsWith(path);
  };

  const linkClass = (active: boolean, mobile = false) =>
    cn(
      "relative font-bold transition-all duration-200",
      mobile ? "block min-h-11 px-4 py-3 text-base rounded-2xl" : "px-3 py-2 text-[15px]",
      active ? (mobile ? "bg-white text-[#0284c7]" : "text-[#0284c7]") : "text-ink hover:text-[#0284c7]",
      mobile && !active && "hover:bg-white/70"
    );

  return (
    <header className={cn("fixed inset-x-0 top-0 z-50 transition-all duration-300", scrolled ? "py-2.5" : "py-4 md:py-5")}>
      <div className="mx-auto max-w-[80rem] px-3.5 sm:px-5">
        <div
          className={cn(
            "flex items-center justify-between rounded-full px-3.5 py-2 transition-all duration-300 md:px-5",
            scrolled ? "glass-header shadow-glass" : "border border-white/70 bg-white/60 backdrop-blur-xl shadow-sm"
          )}
        >
          {/* سمت راست: لوگوی مدرن نیلوفر آسمانی */}
          <Logo />

          {/* مرکز: پیوندهای ناوبری با خط نشانگر آبی فیروزه‌ای مطابق تصویر مرجع */}
          <nav className="hidden items-center gap-5 lg:flex" aria-label="ناوبری اصلی">
            {navItems.map((item) => {
              const active = isActive(item.href);
              return (
                <NavAnchor
                  key={item.id}
                  href={item.href}
                  newTab={item.open_in_new_tab}
                  className={linkClass(active)}
                  ariaCurrent={active ? "page" : undefined}
                >
                  {item.label}
                  {active && (
                    <motion.span
                      layoutId="navIndicator"
                      className="absolute -bottom-1 right-3 left-3 h-[3px] rounded-full bg-[#0284c7]"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                </NavAnchor>
              );
            })}
            <ServicesDropdown />
          </nav>

          {/* سمت چپ: دکمه‌ی کپسولی آبی آسمانی «شروع مسیر» یا منوی حساب */}
          <div className="flex items-center gap-2 sm:gap-3">
            <AccountMenu />

            <Link
              to="/tests"
              className="hidden items-center gap-2 rounded-full bg-gradient-to-l from-[#0284c7] via-[#0ea5e9] to-[#38bdf8] px-5 py-2.5 text-[14.5px] font-bold text-white shadow-[0_10px_25px_-6px_rgba(2,132,199,0.38)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-6px_rgba(2,132,199,0.5)] md:inline-flex"
            >
              <span>شروع مسیر</span>
              <ArrowLeft className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? "بستن منو" : "بازکردن منو"}
              aria-expanded={open}
              aria-controls="mobile-nav"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-sky-200/70 bg-white/80 text-ink transition-colors hover:bg-white lg:hidden"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* منوی موبایل با گلس کامل */}
        <AnimatePresence>
          {open && (
            <motion.nav
              id="mobile-nav"
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="glass mt-2 space-y-1 rounded-3xl border border-white/90 p-4 shadow-card backdrop-blur-2xl lg:hidden"
              aria-label="منوی موبایل"
            >
              {navItems.map((item) => (
                <NavAnchor
                  key={item.id}
                  href={item.href}
                  newTab={item.open_in_new_tab}
                  onClick={() => setOpen(false)}
                  className={linkClass(isActive(item.href), true)}
                >
                  {item.label}
                </NavAnchor>
              ))}
              <ServicesDropdown closeMobile={() => setOpen(false)} />
              <AccountMenu mobile onNavigate={() => setOpen(false)} />
              <Link
                to="/tests"
                onClick={() => setOpen(false)}
                className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#0284c7] to-[#38bdf8] px-4 text-base font-bold text-white shadow-soft"
              >
                شروع مسیر من
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
