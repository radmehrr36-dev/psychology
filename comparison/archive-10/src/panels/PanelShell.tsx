import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  Bell,
  BookOpen,
  CalendarClock,
  ClipboardList,
  FileText,
  History,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Sparkles,
  Stethoscope,
  Target,
  TrendingUp,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useNotifications } from "../lib/notify";
import { LogoMark } from "../components/Logo";
import { cn } from "../utils/cn";
import { SkyBackground } from "../components/SkyBackground";

export type PanelVariant = "user" | "pro" | "desk";

interface NavEntry {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const VARIANTS: Record<PanelVariant, { title: string; tagline: string; accent: string; tint: string; items: NavEntry[] }> = {
  user: {
    title: "پنل کاربر",
    tagline: "فضای شخصی خودشناسی",
    accent: "#0284c7",
    tint: "from-[#e0f2fe]/70 via-[#f0f7ff] to-white",
    items: [
      { to: "/account", label: "داشبورد من", icon: LayoutDashboard, end: true },
      { to: "/account/assistant", label: "دستیار هوشمند", icon: Sparkles },
      { to: "/account/dossier", label: "پرونده‌ی روان‌شناختی", icon: FileText },
      { to: "/account/growth", label: "مسیر رشد هوشمند", icon: Target },
      { to: "/account/sessions", label: "جلسات من", icon: CalendarClock },
      { to: "/account/messages", label: "پیام‌ها", icon: MessageSquare },
      { to: "/tests", label: "آزمون‌ها", icon: ClipboardList },
      { to: "/account/classic", label: "تاریخچه و گزارش‌ها", icon: History },
      { to: "/account/counselor", label: "مشاور و ارتباط", icon: Stethoscope },
      { to: "/account/progress", label: "گزارش پیشرفت", icon: TrendingUp },
      { to: "/library", label: "محتوای پیشنهادی", icon: BookOpen },
      { to: "/support", label: "پشتیبانی", icon: LifeBuoy },
      { to: "/account/profile", label: "تنظیمات حساب", icon: Settings },
    ],
  },
  pro: {
    title: "پنل روانشناس",
    tagline: "فضای حرفه‌ای متخصص",
    accent: "#0284c7",
    tint: "from-[#dbeafe]/70 via-[#f0f7ff] to-[#e0f2fe]/60",
    items: [
      { to: "/pro", label: "داشبورد مشاور", icon: LayoutDashboard, end: true },
      { to: "/pro/assistant", label: "دستیار هوشمند", icon: Sparkles },
      { to: "/pro/clients", label: "مراجعان من", icon: Users },
      { to: "/pro/schedule", label: "تقویم و نوبت‌ها", icon: CalendarClock },
      { to: "/pro/sessions", label: "مرکز جلسات", icon: CalendarClock },
      { to: "/pro/messages", label: "پیام‌ها", icon: MessageSquare },
      { to: "/pro/profile", label: "پروفایل حرفه‌ای", icon: Stethoscope },
      { to: "/pro/apply", label: "درخواست همکاری و مدارک", icon: FileText },
      { to: "/psychologists", label: "نمایش عمومی متخصصان", icon: UserRound },
      { to: "/support", label: "پشتیبانی", icon: LifeBuoy },
      { to: "/account/profile", label: "تنظیمات حساب", icon: Settings },
    ],
  },
  desk: {
    title: "پنل پشتیبانی",
    tagline: "صف تیکت‌ها و گفت‌وگوها",
    accent: "#0369a1",
    tint: "from-[#e0f2fe]/60 via-[#f0f7ff] to-white",
    items: [
      { to: "/desk", label: "صف تیکت‌ها", icon: Inbox, end: true },
      { to: "/account/profile", label: "تنظیمات حساب", icon: Settings },
    ],
  },
};

export function PanelShell({ variant, children }: { variant: PanelVariant | "auto"; children: ReactNode }) {
  const { profile, session, signOut, isPsychologist, isSupportSpecialist, error } = useAuth();
  const { unread } = useNotifications();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const resolved: PanelVariant = variant === "auto" ? (isSupportSpecialist ? "desk" : isPsychologist ? "pro" : "user") : variant;
  const cfg = VARIANTS[resolved];
  const name = profile?.full_name || session?.user.email || "حساب من";

  useEffect(() => setDrawer(false), [location.pathname, location.hash]);

  useEffect(() => {
    if (!location.hash) return;
    const id = decodeURIComponent(location.hash.slice(1));
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
    return () => window.clearTimeout(t);
  }, [location.hash, location.pathname]);

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link to="/" className="mb-6 flex items-center gap-2.5 px-2" aria-label="آریاسازه، صفحه‌ی اصلی">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/90 bg-white/80 shadow-xs backdrop-blur-md">
          <LogoMark className="h-7 w-7" />
        </div>
        <span className="leading-tight">
          <span className="block text-[18px] font-extrabold text-ink">آریاسازه</span>
          <span className="block text-[12.5px] font-semibold text-[#0369a1]">{cfg.tagline}</span>
        </span>
      </Link>
      <p className="mb-2 px-3 text-[12px] font-bold text-fog">{cfg.title}</p>
      <nav aria-label={cfg.title} className="flex-1 space-y-1">
        {cfg.items.map((item) => {
          const active = item.to.includes("#") ? false : undefined;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex min-h-11 items-center gap-3 rounded-2xl px-3.5 text-[14.5px] font-bold transition-all duration-200",
                  (active ?? isActive)
                    ? "bg-gradient-to-l from-[#0284c7] via-[#0ea5e9] to-[#38bdf8] text-white shadow-soft"
                    : "text-body hover:bg-white/80 hover:text-ink"
                )
              }
            >
              <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />
              {item.label}
            </NavLink>
          );
        })}
      </nav>
      <div className="mt-6 rounded-3xl border border-white/90 bg-white/80 p-3.5 shadow-chip backdrop-blur-md">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-[15px] font-black text-white shadow-xs" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14.5px] font-bold text-ink">{name}</span>
            <span className="block text-[12px] font-medium text-fog">{cfg.title}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl bg-[#fbeceb] text-[13.5px] font-bold text-[#a33a34] transition-colors hover:bg-[#f8dedb]"
        >
          <LogOut className="h-4 w-4" />
          خروج
        </button>
      </div>
    </div>
  );

  return (
    <div className="panel-theme relative min-h-screen font-sans text-ink">
      <SkyBackground variant="dashboard" />
      <div className="mx-auto flex min-h-screen max-w-[96rem] gap-5 p-3 md:p-5">
        <aside className="liquid-surface liquid-surface--work sticky top-5 hidden h-[calc(100vh-2.5rem)] w-[17.5rem] shrink-0 rounded-[25.2px] p-4 lg:block">
          {sidebar}
        </aside>

        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="منوی پنل">
            <div className="absolute inset-0 bg-ink/35 backdrop-blur-xs" onClick={() => setDrawer(false)} aria-hidden="true" />
            <aside className="liquid-surface liquid-surface--modal absolute inset-y-0 right-0 w-[min(19rem,88vw)] border-l border-white/90 p-4">
              {sidebar}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {error && <p role="alert" className="mb-3 rounded-2xl bg-[#fbeceb] px-4 py-3 text-sm font-semibold text-[#8f322d]">{error}</p>}
          <header className="glass-header mb-5 flex items-center justify-between gap-3 rounded-full px-4 py-2.5 shadow-chip">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDrawer(true)}
                className="flex h-10 w-10 items-center justify-center rounded-2xl text-ink hover:bg-white lg:hidden"
                aria-label="بازکردن منو"
                aria-expanded={drawer}
              >
                {drawer ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <p className="text-[14.5px] font-bold text-ink">{cfg.title}</p>
            </div>
            <div className="flex items-center gap-2">
              <Link to="/" className="btn-secondary min-h-9 px-4 text-[13.5px]">بازگشت به سایت</Link>
              <Link
                to={resolved === "pro" ? "/pro/messages" : resolved === "desk" ? "/desk" : "/account/messages"}
                aria-label={unread > 0 ? `${unread.toLocaleString("fa-IR")} اعلان خوانده‌نشده` : "اعلان‌ها"}
                title="اعلان‌ها و پیام‌ها"
                className="relative hidden h-9 w-9 items-center justify-center rounded-full border border-sky-200/60 bg-white/90 text-ink shadow-xs sm:flex"
              >
                <Bell className="h-4 w-4 text-steel" />
                {unread > 0 && (
                  <span className="absolute -left-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#c0392b] px-1 text-[10.5px] font-black text-white">
                    {unread > 99 ? "۹۹+" : unread.toLocaleString("fa-IR")}
                  </span>
                )}
              </Link>
              <Link
                to="/account/profile"
                aria-label="پروفایل من"
                className="hidden h-9 w-9 items-center justify-center rounded-full border border-sky-200/60 bg-white/90 text-ink shadow-xs sm:flex"
              >
                <UserRound className="h-4 w-4 text-steel" />
              </Link>
            </div>
          </header>
          <main className="min-w-0 flex-1 pb-10">{children}</main>
        </div>
      </div>
    </div>
  );
}
