import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { ArrowUpRight, ChevronsLeft, ChevronsRight, LogOut, MoreHorizontal, type LucideIcon } from "lucide-react";
import { LogoMark } from "../components/Logo";
import { SkyBackground } from "../components/SkyBackground";
import { Avatar, Sheet } from "../design/ui";
import { cn } from "../utils/cn";

/**
 * قالب مشترک همه‌ی پنل‌ها (کاربر، متخصص، پشتیبانی، مدیریت).
 * دسکتاپ: سایدبار شیشه‌ای سمت چپ با اسکرول مستقل و بخش حساب کاربری ثابت (Frosted Glass).
 * موبایل: نوار پایین اپلیکیشنی + منوی «بیشتر» به‌صورت Bottom Sheet.
 * هر نقش فقط گروه‌ها و گزینه‌های خودش را به این قالب می‌دهد.
 */
export interface ShellNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  to?: string;
  /** تطبیق دقیق مسیر */
  end?: boolean;
  /** برای گزینه‌هایی که مسیر نیستند (مثل بازکردن دستیار) */
  onSelect?: () => void;
  badge?: number;
  /** نمایش در نوار پایین موبایل */
  mobile?: boolean;
  mobileLabel?: string;
  /** گزینه‌ی برجسته‌ی وسط نوار پایین */
  accent?: boolean;
  /** ترتیب در نوار پایین */
  mobileOrder?: number;
  /** اگر تعریف شود، در نوار پایین به‌جای رفتن به مسیر اجرا می‌شود (مثل بازکردن دستیار شناور) */
  mobileAction?: () => void;
}
export interface ShellNavGroup {
  title?: string;
  items: ShellNavItem[];
}

export interface AppShellProps {
  tone?: "panel" | "admin";
  className?: string;
  tagline: string;
  panelTitle: string;
  groups: ShellNavGroup[];
  user: { name: string; role: string; avatarUrl?: string | null };
  onSignOut: () => void;
  headerActions?: ReactNode;
  /** عنوان و مسیر صفحه؛ اگر داده نشود از گزینه‌ی فعال منو ساخته می‌شود */
  pageTitle?: string;
  crumbs?: string[];
  banner?: ReactNode;
  collapsed?: boolean;
  onCollapsedChange?: (v: boolean) => void;
  wide?: boolean;
  footerNote?: string | null;
  children: ReactNode;
}

const COLLAPSE_KEY = "aria.ui.sidebarCollapsed";

function matches(item: ShellNavItem, pathname: string): boolean {
  if (!item.to) return false;
  const to = item.to.split(/[?#]/)[0];
  return item.end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
}

const fa = (n: number) => (n > 99 ? "۹۹+" : n.toLocaleString("fa-IR"));

export function AppShell({
  tone = "panel", className, tagline, panelTitle, groups, user, onSignOut, headerActions, pageTitle, crumbs, banner,
  collapsed: collapsedProp, onCollapsedChange, wide = false, footerNote, children,
}: AppShellProps) {
  const location = useLocation();
  const [localCollapsed, setLocalCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const collapsed = collapsedProp ?? localCollapsed;
  const setCollapsed = (v: boolean) => {
    if (onCollapsedChange) onCollapsedChange(v);
    else {
      setLocalCollapsed(v);
      try {
        window.localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0"); // فقط ترجیح نمایشی؛ داده‌ی حساس نیست
      } catch {
        /* نادیده */
      }
    }
  };
  const [moreOpen, setMoreOpen] = useState(false);

  const allItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const activeItem = useMemo(() => {
    const hits = allItems.filter((i) => matches(i, location.pathname));
    return hits.sort((a, b) => (b.to?.length ?? 0) - (a.to?.length ?? 0))[0] ?? null;
  }, [allItems, location.pathname]);
  const mobileItems = useMemo(() => allItems.filter((i) => i.mobile).sort((a, b) => (a.mobileOrder ?? 0) - (b.mobileOrder ?? 0)).slice(0, 4), [allItems]);
  const title = pageTitle ?? activeItem?.label ?? panelTitle;
  const trail = crumbs ?? (activeItem && activeItem.label !== panelTitle ? [panelTitle, activeItem.label] : [panelTitle]);

  // بستن منوی «بیشتر» هنگام جابه‌جایی (مدیریت اسکرول با ScrollManager سراسری است)
  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname, location.hash]);

  // عناصر شناور (مثل دکمه‌ی دستیار) در موبایل نباید روی نوار پایین بیفتند
  useEffect(() => {
    document.documentElement.dataset.bottomnav = "1";
    return () => {
      delete document.documentElement.dataset.bottomnav;
    };
  }, []);

  const renderNavItem = (item: ShellNavItem, onNavigate?: () => void) => {
    const inner = (
      <>
        <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
        <span className="ds-nav-item__label">{item.label}</span>
        {item.badge ? <span className="ds-badge" aria-label={`${fa(item.badge)} مورد جدید`}>{fa(item.badge)}</span> : null}
      </>
    );
    if (item.to) {
      return (
        <NavLink key={item.key} to={item.to} end={item.end} className="ds-nav-item" title={collapsed ? item.label : undefined} onClick={onNavigate}>
          {inner}
        </NavLink>
      );
    }
    return (
      <button
        key={item.key}
        type="button"
        className="ds-nav-item"
        title={collapsed ? item.label : undefined}
        onClick={() => {
          onNavigate?.();
          item.onSelect?.();
        }}
      >
        {inner}
      </button>
    );
  };

  return (
    <div className={cn("ds-app", tone === "admin" && "admin-theme", className)} data-collapsed={collapsed ? "true" : "false"} data-tone={tone}>
      <SkyBackground variant="dashboard" />

      {/* ───── سایدبار دسکتاپ (سمت چپ) ───── */}
      <aside className="ds-sidebar" aria-label={panelTitle}>
        <div className="ds-sidebar__head">
          <Link to="/" className="flex min-w-0 items-center gap-2.5" aria-label="آریاسازه، صفحه‌ی اصلی" title="صفحه‌ی اصلی سایت">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white bg-white/80 shadow-xs">
              <LogoMark className="h-7 w-7" />
            </span>
            <span className="ds-hide-collapsed min-w-0 leading-tight">
              <span className="block truncate text-[17px] font-extrabold text-ink">آریاسازه</span>
              <span className="block truncate text-[12px] font-semibold text-steel-deep">{tagline}</span>
            </span>
          </Link>
          <button
            type="button"
            className="ds-icon-btn"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "بازکردن نوار کناری" : "جمع‌کردن نوار کناری"}
            aria-pressed={collapsed}
            title={collapsed ? "بازکردن نوار کناری" : "جمع‌کردن نوار کناری"}
          >
            {collapsed ? <ChevronsRight className="h-4.5 w-4.5" /> : <ChevronsLeft className="h-4.5 w-4.5" />}
          </button>
        </div>

        <div className="ds-sidebar__body">
          <nav className="ds-sidebar__scroll" aria-label={`ناوبری ${panelTitle}`}>
            {groups.map((g, gi) =>
              g.items.length === 0 ? null : (
                <div key={g.title ?? `g-${gi}`} className="ds-nav-group">
                  {g.title && <p className="ds-nav-group__title">{g.title}</p>}
                  {g.items.map((item) => renderNavItem(item))}
                </div>
              )
            )}
          </nav>

          {/* حساب کاربری: ثابت در پایین، لایه‌ی Frosted Glass، بدون خط جداکننده */}
          <div className="ds-sidebar__account">
            <div className="flex min-w-0 items-center gap-2.5" title={collapsed ? `${user.name} — ${user.role}` : undefined}>
              <Avatar name={user.name} src={user.avatarUrl} size={collapsed ? 36 : 40} />
              <span className="ds-hide-collapsed min-w-0">
                <span className="block truncate text-[14px] font-extrabold text-ink">{user.name}</span>
                <span className="block truncate text-[12px] font-semibold text-body">{user.role}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="خروج از حساب"
              title="خروج از حساب"
              className={cn(
                "flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#fbeceb]/90 text-[13px] font-bold text-[#a33a34] transition-colors hover:bg-[#f8dedb]",
                collapsed ? "h-9 w-9" : "min-h-9 w-full"
              )}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="ds-hide-collapsed">خروج</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ───── محتوای اصلی ───── */}
      <div className="ds-main">
        <div className={cn("ds-content", wide && "ds-content--wide")}>
          <header className="ds-header">
            <div className="flex min-w-0 items-center gap-2">
              <Link to="/" className="ds-only-mobile flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white bg-white/85" aria-label="آریاسازه، صفحه‌ی اصلی">
                <LogoMark className="h-6 w-6" />
              </Link>
              <div className="ds-header__title">
                <p className="truncate text-[15px] font-extrabold leading-6 text-ink">{title}</p>
                <nav aria-label="مسیر صفحه" className="hidden truncate text-[11.5px] font-semibold leading-4 text-body sm:block">
                  {trail.join(" / ")}
                </nav>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">{headerActions}</div>
          </header>

          {banner}
          <main key={location.pathname} className="ds-page min-w-0">
            {children}
          </main>
          {footerNote && <p dir="ltr" className="mt-8 text-center text-[11px] text-body/70">{footerNote}</p>}
        </div>
      </div>

      {/* ───── نوار پایین موبایل ───── */}
      <nav className="ds-bottomnav" aria-label="ناوبری اصلی">
        {mobileItems.map((item) => {
          const active = matches(item, location.pathname);
          const content = (
            <>
              {item.accent ? (
                <span className="ds-bottomnav__accent" style={{ width: "2.25rem", height: "2.25rem" }}>
                  <item.icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
              ) : (
                <item.icon className="h-5 w-5" strokeWidth={active ? 2.3 : 1.9} aria-hidden="true" />
              )}
              <span>{item.mobileLabel ?? item.label}</span>
              {item.badge ? <span className="ds-badge">{fa(item.badge)}</span> : null}
            </>
          );
          return item.to && !item.mobileAction ? (
            <Link key={item.key} to={item.to} className={cn("ds-bottomnav__item", active && "is-active")} aria-current={active ? "page" : undefined}>
              {content}
            </Link>
          ) : (
            <button key={item.key} type="button" data-assistant-trigger={item.key === "assistant" ? "1" : undefined} className={cn("ds-bottomnav__item", active && "is-active")} onClick={item.mobileAction ?? item.onSelect}>
              {content}
            </button>
          );
        })}
        <button type="button" className={cn("ds-bottomnav__item", moreOpen && "is-active")} onClick={() => setMoreOpen(true)} aria-haspopup="dialog" aria-expanded={moreOpen}>
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          <span>بیشتر</span>
        </button>
      </nav>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title={panelTitle}>
        <div className="mb-4 flex items-center gap-3 rounded-3xl bg-white/80 p-3">
          <Avatar name={user.name} src={user.avatarUrl} size={44} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-extrabold text-ink">{user.name}</span>
            <span className="block truncate text-[12.5px] font-semibold text-body">{user.role}</span>
          </span>
        </div>
        {groups.map((g, gi) =>
          g.items.length === 0 ? null : (
            <div key={g.title ?? `m-${gi}`} className="mb-2">
              {g.title && <p className="ds-nav-group__title">{g.title}</p>}
              <div className="grid grid-cols-1 gap-x-2 sm:grid-cols-2">{g.items.map((item) => renderNavItem(item, () => setMoreOpen(false)))}</div>
            </div>
          )
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link to="/" className="ds-btn ds-btn--secondary" onClick={() => setMoreOpen(false)}>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            صفحه‌ی اصلی سایت
          </Link>
          <button type="button" className="ds-btn ds-btn--danger" onClick={onSignOut}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            خروج از حساب
          </button>
        </div>
      </Sheet>
    </div>
  );
}
