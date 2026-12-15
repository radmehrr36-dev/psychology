import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpRight, Bell, BookOpen, CalendarClock, CalendarDays, CheckCheck, ClipboardList, FileText, History, Inbox, LayoutDashboard,
  LifeBuoy, MessageSquare, Settings, Sparkles, Stethoscope, Target, TrendingUp, UserRound, Users,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import type { MsgKey } from "../lib/locales";
import { resolveLink, useNotifications, type AppNotification } from "../lib/notify";
import { useAssistant } from "../assistant/AssistantProvider";
import { AppShell, type ShellNavGroup } from "../layout/AppShell";
import { Avatar, Sheet } from "../design/ui";
import { cn } from "../utils/cn";

export type PanelVariant = "user" | "pro" | "desk";

const META: Record<PanelVariant, { title: MsgKey; tagline: MsgKey; role: MsgKey }> = {
  user: { title: "nav.userPanel", tagline: "nav.userTagline", role: "nav.userRole" },
  pro: { title: "nav.proPanel", tagline: "nav.proTagline", role: "nav.proRole" },
  desk: { title: "nav.deskPanel", tagline: "nav.deskTagline", role: "nav.deskRole" },
};

/**
 * پنل کاربر، متخصص و پشتیبانی — همگی روی قالب مشترک AppShell.
 * این فایل فقط «منوی مجاز هر نقش» و اکشن‌های سربرگ را تعریف می‌کند.
 */
export function PanelShell({ variant, children }: { variant: PanelVariant | "auto"; children: ReactNode }) {
  const { profile, session, signOut, isPsychologist, isSupportSpecialist, error } = useAuth();
  const { notifications, unread, markRead, markAllRead } = useNotifications();
  const assistant = useAssistant();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const resolved: PanelVariant = variant === "auto" ? (isSupportSpecialist ? "desk" : isPsychologist ? "pro" : "user") : variant;
  const { t, num, date } = useI18n();
  const metaKeys = META[resolved];
  const meta = { title: t(metaKeys.title), tagline: t(metaKeys.tagline), role: t(metaKeys.role) };
  const name = profile?.full_name || session?.user.email || "حساب من";
  const unreadMessages = notifications.filter((n) => !n.is_read && n.kind === "message").length;

  const groups = useMemo<ShellNavGroup[]>(() => {
    if (resolved === "pro") {
      return [
        {
          items: [
            { key: "home", to: "/pro", end: true, label: t("nav.proHome"), icon: LayoutDashboard, mobile: true, mobileOrder: 1, mobileLabel: t("common.home") },
            { key: "assistant", to: "/pro/assistant", label: t("nav.assistant"), icon: Sparkles, mobile: true, mobileOrder: 3, mobileLabel: t("nav.mobileAssistant"), accent: true, mobileAction: () => assistant.setOpen(true) },
          ],
        },
        {
          title: t("nav.proHome") && "مراجعان و جلسات",
          items: [
            { key: "clients", to: "/pro/clients", label: t("nav.clients"), icon: Users, mobile: true, mobileOrder: 2, mobileLabel: t("nav.clients") },
            { key: "sessions", to: "/pro/sessions", label: t("nav.sessionsCenter"), icon: CalendarClock },
            { key: "schedule", to: "/pro/schedule", label: t("nav.schedule"), icon: CalendarDays },
            { key: "messages", to: "/pro/messages", label: t("nav.messages"), icon: MessageSquare, badge: unreadMessages, mobile: true, mobileOrder: 4 },
          ],
        },
        {
          title: "حرفه‌ای",
          items: [
            { key: "profile-pro", to: "/pro/profile", label: t("nav.proProfile"), icon: Stethoscope },
            { key: "apply", to: "/pro/apply", label: t("nav.apply"), icon: FileText },
            { key: "public", to: "/psychologists", label: t("nav.publicExperts"), icon: UserRound },
          ],
        },
        {
          title: "حساب",
          items: [
            { key: "support", to: "/support", label: t("nav.support"), icon: LifeBuoy },
            { key: "account", to: "/account/profile", label: t("nav.settings"), icon: Settings },
          ],
        },
      ];
    }
    if (resolved === "desk") {
      return [
        {
          items: [
            { key: "desk", to: "/desk", end: true, label: t("nav.queue"), icon: Inbox, mobile: true, mobileOrder: 1, mobileLabel: t("nav.queue") },
            { key: "account", to: "/account/profile", label: t("nav.settings"), icon: Settings, mobile: true, mobileOrder: 2, mobileLabel: t("common.account") },
          ],
        },
      ];
    }
    return [
      {
        items: [
          { key: "home", to: "/account", end: true, label: t("nav.home"), icon: LayoutDashboard, mobile: true, mobileOrder: 1, mobileLabel: t("nav.mobileHome") },
          { key: "assistant", to: "/account/assistant", label: t("nav.assistant"), icon: Sparkles, mobile: true, mobileOrder: 3, mobileLabel: t("nav.mobileAssistant"), accent: true, mobileAction: () => assistant.setOpen(true) },
        ],
      },
      {
        title: "خودشناسی",
        items: [
          { key: "tests", to: "/tests", label: t("nav.tests"), icon: ClipboardList },
          { key: "dossier", to: "/account/dossier", label: t("nav.dossier"), icon: FileText },
          { key: "history", to: "/account/classic", label: t("nav.history"), icon: History },
          { key: "progress", to: "/account/progress", label: t("nav.progress"), icon: TrendingUp },
        ],
      },
      {
        title: "مسیر و همراهی",
        items: [
          { key: "growth", to: "/account/growth", label: t("nav.growth"), icon: Target, mobile: true, mobileOrder: 2, mobileLabel: t("nav.mobilePath") },
          { key: "sessions", to: "/account/sessions", label: t("nav.sessions"), icon: CalendarClock },
          { key: "messages", to: "/account/messages", label: t("nav.messages"), icon: MessageSquare, badge: unreadMessages, mobile: true, mobileOrder: 4 },
          { key: "counselor", to: "/account/counselor", label: t("nav.counselor"), icon: Stethoscope },
        ],
      },
      {
        title: "بیشتر",
        items: [
          { key: "library", to: "/library", label: t("nav.library"), icon: BookOpen },
          { key: "support", to: "/support", label: t("nav.support"), icon: LifeBuoy },
          { key: "account", to: "/account/profile", label: t("nav.settings"), icon: Settings },
        ],
      },
    ];
  }, [resolved, unreadMessages, assistant, t]);

  const openNotification = (n: AppNotification) => {
    setNotifOpen(false);
    void markRead(n.id);
    if (n.link) navigate(resolveLink(n.link, resolved === "pro"));
  };
  const rel = (v: string) => date(v, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <AppShell
        tone="panel"
        tagline={meta.tagline}
        panelTitle={meta.title}
        groups={groups}
        user={{ name, role: meta.role, avatarUrl: profile?.avatar_url }}
        onSignOut={() => void signOut()}
        banner={error ? <p role="alert" className="mb-4 rounded-2xl bg-[#fbeceb] px-4 py-3 text-sm font-semibold text-[#8f322d]">{error}</p> : null}
        headerActions={
          <>
            <Link to="/" className="ds-btn ds-btn--ghost ds-btn--sm ds-only-desktop" title="بازگشت به سایت">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              {t("common.site")}
            </Link>
            <button type="button" className="ds-icon-btn" onClick={() => setNotifOpen(true)} aria-label={unread > 0 ? `${t("common.notifications")} — ${num(unread)} ${t("common.unread")}` : t("common.notifications")} aria-haspopup="dialog" title={t("common.notifications")}>
              <Bell className="h-[18px] w-[18px]" />
              {unread > 0 && <span className="ds-badge absolute -top-0.5 end-0">{unread > 99 ? num(99) + "+" : num(unread)}</span>}
            </button>
            <Link to="/account/profile" className="ms-0.5 flex" aria-label="پروفایل و تنظیمات حساب" title="پروفایل من">
              <Avatar name={name} src={profile?.avatar_url} size={36} />
            </Link>
          </>
        }
      >
        {children}
      </AppShell>

      <Sheet open={notifOpen} onClose={() => setNotifOpen(false)} title={t("common.notifications")}>
        {notifications.length === 0 ? (
          <p className="rounded-2xl bg-white/80 px-4 py-8 text-center text-[13.5px] text-body">{t("common.noNotifications")}</p>
        ) : (
          <ul className="space-y-2">
            {notifications.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => openNotification(n)} className={cn("w-full rounded-2xl px-4 py-3 text-right transition-colors", n.is_read ? "bg-white/75 hover:bg-white" : "bg-[var(--c-soft)] ring-1 ring-[var(--c-line-strong)]")}>
                  <span className="flex items-center justify-between gap-2">
                    <strong className="min-w-0 truncate text-[13.5px] text-ink">{n.title}</strong>
                    <time className="shrink-0 text-[11px] text-fog">{rel(n.created_at)}</time>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-6 text-body">{n.body}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {unread > 0 && (
          <button type="button" onClick={() => void markAllRead()} className="ds-btn ds-btn--secondary ds-btn--sm mt-3">
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            {t("common.markAllRead")}
          </button>
        )}
      </Sheet>
    </>
  );
}
