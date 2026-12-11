import { useCallback, useMemo, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, ArrowUpRight, BarChart3, BookOpen, Bot, Dumbbell, FileText, GitBranch, Globe2, Image as ImageIcon, LayoutDashboard,
  LayoutTemplate, Library, LogOut, MessageSquare, MessageSquareQuote, Newspaper, Palette, PanelTop, Settings, ShieldCheck,
  SlidersHorizontal, Stethoscope, Target, Users, type LucideIcon,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { supabaseProjectHost } from "../lib/supabase";
import { roleLabels, type AppRole } from "../lib/types";
import { cn } from "../utils/cn";
import { AppShell, type ShellNavGroup } from "../layout/AppShell";
import { Avatar } from "../design/ui";
import { AttentionProvider } from "./dashboard/attention";
import { GlobalSearch } from "./GlobalSearch";
import { NotificationCenter } from "./NotificationCenter";
import { PrefsDialog } from "./PrefsDialog";
import { useAdminPrefs } from "./prefs";
import { Tooltip } from "./ui";
import { useDismiss } from "./useDismiss";
import { useI18n } from "../lib/i18n";
import type { MsgKey } from "../lib/locales";

interface NavItem {
  to: string;
  label: MsgKey;
  icon: LucideIcon;
  permission?: [string, string];
  end?: boolean;
  mobile?: number;
  mobileLabel?: MsgKey;
}

/** منوی مدیریت؛ هر گزینه فقط با مجوز مربوط نمایش داده می‌شود (کنترل واقعی در سرور/RLS است) */
const navGroups: Array<{ title: MsgKey; items: NavItem[] }> = [
  {
    title: "admin.gOverview" as MsgKey,
    items: [
      { to: "/admin", label: "admin.dashboard", icon: LayoutDashboard, end: true, mobile: 1 },
      { to: "/admin/audit-logs", label: "admin.audit", icon: Activity, permission: ["audit", "read"] },
    ],
  },
  {
    title: "admin.gContent" as MsgKey,
    items: [
      { to: "/admin/landing", label: "admin.landing", icon: LayoutTemplate, permission: ["content", "read"] },
      { to: "/admin/testimonials", label: "admin.testimonials", icon: MessageSquareQuote, permission: ["content", "read"] },
      { to: "/admin/pages", label: "admin.pages", icon: FileText, permission: ["content", "read"] },
      { to: "/admin/navigation", label: "admin.navigation", icon: PanelTop, permission: ["content", "read"] },
      { to: "/admin/articles", label: "admin.articles", icon: Newspaper, permission: ["content", "read"] },
      { to: "/admin/magazines", label: "admin.magazines", icon: Library, permission: ["content", "read"] },
      { to: "/admin/books", label: "admin.books", icon: BookOpen, permission: ["content", "read"] },
      { to: "/admin/media", label: "admin.media", icon: ImageIcon, permission: ["media", "read"] },
      { to: "/admin/content-requests", label: "admin.contentRequests", icon: MessageSquare, permission: ["content", "read"] },
    ],
  },
  {
    title: "admin.gPeople" as MsgKey,
    items: [
      { to: "/admin/tests", label: "admin.tests", icon: Bot, permission: ["tests", "read"], mobile: 2, mobileLabel: "admin.tests" },
      { to: "/admin/psychologists", label: "admin.psychologists", icon: Stethoscope, permission: ["psychologists", "read"] },
      { to: "/admin/session-ratings", label: "admin.sessionRatings", icon: MessageSquareQuote, permission: ["psychologists", "read"] },
      { to: "/admin/users", label: "admin.users", icon: Users, permission: ["users", "read"], mobile: 3 },
      { to: "/admin/admins", label: "admin.admins", icon: ShieldCheck, permission: ["admins", "read"] },
      { to: "/admin/messages", label: "admin.messages", icon: MessageSquare, permission: ["support", "read"], mobile: 4, mobileLabel: "admin.messages" },
    ],
  },
  {
    title: "admin.gGrowth" as MsgKey,
    items: [
      { to: "/admin/improvement/paths", label: "admin.paths", icon: Target, permission: ["paths", "read"] },
      { to: "/admin/improvement/exercises", label: "admin.exercises", icon: Dumbbell, permission: ["paths", "read"] },
      { to: "/admin/improvement/rules", label: "admin.rules", icon: GitBranch, permission: ["paths", "read"] },
      { to: "/admin/improvement/stats", label: "admin.impStats", icon: BarChart3, permission: ["paths", "read"] },
    ],
  },
  {
    title: "admin.gAi" as MsgKey,
    items: [{ to: "/admin/ai", label: "admin.ai", icon: Bot, permission: ["settings", "api"] }],
  },
  {
    title: "admin.gSystem" as MsgKey,
    items: [
      { to: "/admin/appearance", label: "admin.appearance", icon: Palette, permission: ["settings", "read"] },
      { to: "/admin/api-settings", label: "admin.apiSettings", icon: Globe2, permission: ["settings", "api"] },
      { to: "/admin/settings", label: "admin.settings", icon: Settings, permission: ["settings", "read"] },
    ],
  },
];

export function AdminShell() {
  return (
    <AttentionProvider>
      <ShellInner />
    </AttentionProvider>
  );
}

function ProfileMenu({ onOpenPrefs, onSignOut }: { onOpenPrefs: () => void; onSignOut: () => void }) {
  const { profile, can } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const display = profile?.full_name || profile?.email || "مدیر";
  const itemClass = "flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-right text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-[var(--c-soft)]";

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="منوی پروفایل" aria-expanded={open} aria-haspopup="menu" className={cn("flex h-10 items-center gap-2 rounded-full pe-1 ps-1 transition-colors duration-150 hover:bg-white/80", open && "bg-white/80")}>
        <Avatar name={display} src={profile?.avatar_url} size={34} />
        <span className="hidden max-w-[8rem] truncate text-[13px] font-bold text-ink xl:block">{display}</span>
      </button>
      {open && (
        <div role="menu" className="ds-anim-rise liquid-surface liquid-surface--modal absolute left-0 top-full z-50 mt-2 w-64 !rounded-3xl p-2">
          <div className="mb-1 px-3 pb-2.5 pt-1.5">
            <p className="truncate text-[14px] font-extrabold text-ink">{display}</p>
            <p dir="ltr" className="truncate text-left text-[12.5px] text-body">{profile?.email}</p>
            <p className="mt-1 inline-block rounded-full bg-steel/10 px-2 py-0.5 text-[12px] font-bold text-steel">{profile?.role ? roleLabels[profile.role as AppRole] : "—"}</p>
          </div>
          <button type="button" role="menuitem" className={itemClass} onClick={() => { close(); onOpenPrefs(); }}>
            <SlidersHorizontal className="h-4 w-4 text-body" />
            تنظیمات داشبورد من
          </button>
          {can("settings", "read") && (
            <Link to="/admin/settings" role="menuitem" onClick={close} className={itemClass}>
              <Settings className="h-4 w-4 text-body" />
              تنظیمات سایت
            </Link>
          )}
          <Link to="/" role="menuitem" onClick={close} className={itemClass}>
            <ArrowUpRight className="h-4 w-4 text-body" />
            مشاهده‌ی سایت
          </Link>
          <button type="button" role="menuitem" onClick={onSignOut} className="mt-1 flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-right text-[14px] font-bold text-[#a33a34] transition-colors duration-150 hover:bg-[#fbeceb]">
            <LogOut className="h-4 w-4" />
            خروج امن
          </button>
        </div>
      )}
    </div>
  );
}

function ShellInner() {
  const { can, profile, signOut, error: authError } = useAuth();
  const { t } = useI18n();
  const { prefs, update } = useAdminPrefs();
  const location = useLocation();
  const navigate = useNavigate();
  const [prefsOpen, setPrefsOpen] = useState(false);

  const groups = useMemo<ShellNavGroup[]>(
    () =>
      navGroups
        .map((g) => ({
          title: t(g.title),
          items: g.items
            .filter((i) => !i.permission || can(i.permission[0], i.permission[1]))
            .map((i) => ({ key: i.to, to: i.to, label: t(i.label), icon: i.icon, end: i.end, mobile: Boolean(i.mobile), mobileOrder: i.mobile, mobileLabel: i.mobileLabel ? t(i.mobileLabel) : undefined })),
        }))
        .filter((g) => g.items.length > 0),
    [can, t]
  );

  const titles = useMemo(() => Object.fromEntries(navGroups.flatMap((g) => g.items.map((i) => [i.to, t(i.label)] as const))), [t]);
  const baseTitle =
    titles[location.pathname] ??
    Object.entries(titles)
      .filter(([k]) => k !== "/admin" && location.pathname.startsWith(k))
      .sort((a, b) => b[0].length - a[0].length)[0]?.[1] ??
    t("admin.panel");
  const crumbs = [t("admin.panel"), baseTitle];
  if (/^\/admin\/tests\/.+/.test(location.pathname)) crumbs.push("جزئیات آزمون");

  const handleSignOut = async () => {
    if (await signOut()) navigate("/admin/login", { replace: true });
  };
  const display = profile?.full_name || profile?.email || "مدیر";

  return (
    <>
      <AppShell
        tone="admin"
        className={prefs.density === "compact" ? "density-compact" : undefined}
        tagline={t("admin.panel")}
        panelTitle={t("admin.panel")}
        groups={groups}
        user={{ name: display, role: profile?.role ? roleLabels[profile.role as AppRole] : "—", avatarUrl: profile?.avatar_url }}
        onSignOut={() => void handleSignOut()}
        pageTitle={crumbs[crumbs.length - 1]}
        crumbs={crumbs}
        collapsed={prefs.sidebarCollapsed}
        onCollapsedChange={(v) => update({ sidebarCollapsed: v })}
        wide
        footerNote={supabaseProjectHost}
        banner={authError ? <p role="alert" className="mb-4 rounded-2xl bg-[#fbeceb] px-4 py-3 text-sm font-semibold text-[#8f322d]">{authError}</p> : null}
        headerActions={
          <>
            <GlobalSearch />
            <Tooltip label="تنظیمات داشبورد من">
              <button type="button" onClick={() => setPrefsOpen(true)} aria-label="تنظیمات داشبورد من" className="ds-icon-btn ds-only-desktop">
                <SlidersHorizontal className="h-5 w-5" strokeWidth={1.8} />
              </button>
            </Tooltip>
            <NotificationCenter />
            <ProfileMenu onOpenPrefs={() => setPrefsOpen(true)} onSignOut={() => void handleSignOut()} />
          </>
        }
      >
        <Outlet />
      </AppShell>
      <PrefsDialog open={prefsOpen} onClose={() => setPrefsOpen(false)} />
    </>
  );
}
