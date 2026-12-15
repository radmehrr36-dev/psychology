import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  BookOpen,
  ClipboardList,
  Compass,
  Home,
  LayoutDashboard,
  Library,
  LogIn,
  Newspaper,
  Sparkles,
  Stethoscope,
  UserRound,
  Video,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useAssistant } from "../assistant/AssistantProvider";
import { Sheet } from "../design/ui";
import { cn } from "../utils/cn";

const HIDDEN_ROUTES: RegExp[] = [
  /^\/admin(\/|$)/,
  /^\/account(\/|$)/,
  /^\/pro(\/|$)/,
  /^\/desk(\/|$)/,
  /^\/support(\/|$)/,
  /^\/(login|register|verify|forgot-password|reset-password)$/,
  /^\/tests\/[^/]+\/take$/,
];

const SERVICE_LINKS = [
  { to: "/tests", key: "services.tests" as const, desc: "آزمون‌های علمی و تفسیر استاندارد یا هوشمند", icon: ClipboardList },
  { to: "/library", key: "services.library" as const, desc: "کتاب‌ها و منابع دانلودی روان‌شناسی", icon: BookOpen },
  { to: "/articles", key: "services.articles" as const, desc: "مقالات آموزشی و خودشناسی", icon: Newspaper },
  { to: "/magazines", key: "services.magazines" as const, desc: "شماره‌های مجله‌ی آریاسازه", icon: Library },
  { to: "/ai", key: "services.ai" as const, desc: "ویدیوهای آموزشی و معرفی همراه هوشمند", icon: Video },
  { to: "/psychologists", key: "services.experts" as const, desc: "مشاهده و ارتباط با متخصصان تأییدشده", icon: Stethoscope },
  { to: "/services", key: "services.all" as const, desc: "نقشه‌ی کامل خدمات و پنل‌ها", icon: Compass },
];

/**
 * ناوبری موبایل سراسری برای صفحات عمومی.
 * پنل‌ها (کاربر، متخصص، پشتیبانی، مدیریت) از نوار پایین اختصاصی AppShell استفاده می‌کنند و
 * این کامپوننت در آن مسیرها رندر نمی‌شود تا هیچ تداخلی ایجاد نشود.
 */
export function MobileTabBar() {
  const { pathname } = useLocation();
  const { session, homePath } = useAuth();
  const { t } = useI18n();
  const assistant = useAssistant();
  const [servicesOpen, setServicesOpen] = useState(false);

  const visible = !HIDDEN_ROUTES.some((r) => r.test(pathname));

  useEffect(() => {
    setServicesOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!visible) return;
    document.documentElement.dataset.publicTabbar = "1";
    document.documentElement.dataset.bottomnav = "1";
    return () => {
      delete document.documentElement.dataset.publicTabbar;
      delete document.documentElement.dataset.bottomnav;
    };
  }, [visible]);

  if (!visible) return null;

  const isServiceActive = /^\/(tests|library|articles|magazines|ai|psychologists|services|books|panels)/.test(pathname);
  const accountHref = session ? homePath : "/login";
  const profileHref = session ? "/account/profile" : "/register";

  return (
    <>
      <nav className="ds-bottomnav lg:hidden" aria-label="ناوبری موبایل سایت">
        <Link to="/" className={cn("ds-bottomnav__item", pathname === "/" && "is-active")} aria-current={pathname === "/" ? "page" : undefined}>
          <Home className="h-5 w-5" strokeWidth={pathname === "/" ? 2.3 : 1.9} aria-hidden="true" />
          <span>{t("tab.home")}</span>
        </Link>

        <Link to={accountHref} className={cn("ds-bottomnav__item", pathname === accountHref && "is-active")}>
          {session ? <LayoutDashboard className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" /> : <LogIn className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />}
          <span>{session ? t("tab.dashboard") : t("header.login")}</span>
        </Link>

        <button
          type="button"
          data-assistant-trigger="1"
          onClick={() => assistant.setOpen(true)}
          className={cn("ds-bottomnav__item", assistant.open && "is-active")}
          aria-label={t("assistant.name")}
        >
          <span className="ds-bottomnav__accent" style={{ width: "2.25rem", height: "2.25rem" }}>
            <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span>{t("tab.assistant")}</span>
          {assistant.unseen && <span className="ds-badge">!</span>}
        </button>

        <button
          type="button"
          onClick={() => setServicesOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={servicesOpen}
          className={cn("ds-bottomnav__item", (servicesOpen || isServiceActive) && "is-active")}
        >
          <Compass className="h-5 w-5" strokeWidth={isServiceActive ? 2.3 : 1.9} aria-hidden="true" />
          <span>{t("tab.services")}</span>
        </button>

        <Link to={profileHref} className={cn("ds-bottomnav__item", pathname === profileHref && "is-active")}>
          <UserRound className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
          <span>{session ? t("tab.profile") : t("tab.account")}</span>
        </Link>
      </nav>

      <Sheet open={servicesOpen} onClose={() => setServicesOpen(false)} title={t("services.sheetTitle")}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {SERVICE_LINKS.map((item) => {
            const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  onClick={() => setServicesOpen(false)}
                  className={cn(
                    "flex items-center gap-3 rounded-2xl border p-3.5 transition-colors",
                    active ? "border-[var(--c-primary)] bg-[var(--c-soft)]" : "border-[var(--c-line)] bg-white/85 hover:bg-[var(--c-soft)]"
                  )}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-steel">
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-extrabold text-ink">{t(item.key)}</span>
                    <span className="block truncate text-[12px] text-body">{item.desc}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
