import type { Lang } from "../lib/locales";
import type { AccountKind, Profile } from "../lib/types";
import { getCapabilitiesForRole, getSectionsForPage, matchPage } from "./registry";
import type { AssistantRole, PageContext, ResolvedAssistantRole, SelectedClientContext } from "./types";

/**
 * تشخیص نقش مؤثر دستیار بر اساس پروفایل واقعی دریافت‌شده از سرور.
 * - مدیران (profile.role !== null) و متخصصان پشتیبانی سیاست دسترسی مستقل دارند.
 * - هم کاربر عادی و هم روان‌شناس فعال و تأییدشده (OTP) به دستیار واحد دسترسی دارند.
 */
export function resolveAssistantRole(input: {
  hasSession: boolean;
  profile: Pick<Profile, "role" | "account_status"> | null | undefined;
  accountKind: AccountKind;
  needsVerification: boolean;
}): { role: ResolvedAssistantRole; available: boolean; isGuest: boolean } {
  if (!input.hasSession) {
    return { role: "guest", available: false, isGuest: true };
  }
  const p = input.profile;
  if (!p || p.role || input.needsVerification || p.account_status !== "active") {
    return { role: "none", available: false, isGuest: false };
  }
  if (input.accountKind === "user") {
    return { role: "user", available: true, isGuest: false };
  }
  if (input.accountKind === "psychologist") {
    return { role: "psychologist", available: true, isGuest: false };
  }
  return { role: "none", available: false, isGuest: false };
}

/** استخراج relationshipId از مسیرهای پرونده و سازنده مسیر مشاور */
export function extractRouteRelationshipId(pathname: string): string | null {
  const m = /^\/pro\/clients\/([^/]+)(?:\/|$)/.exec(pathname);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  return id && id !== "new" ? id : null;
}

/**
 * محاسبه مراجع فعال با رعایت قاعده امنیتی تغییر صفحه:
 * - وقتی مشاور روی صفحه پرونده یک مراجع است، همان مراجع (پس از تأیید دسترسی) فعال است.
 * - با خروج از صفحه پرونده، Context مشتق‌شده از مسیر (source: "route") بلافاصله پاک می‌شود.
 * - انتخاب دستی (source: "manual") فقط در صفحات غیرپرونده حفظ می‌شود و با ورود به پرونده‌ی دیگری جایگزین می‌شود.
 */
export function resolveEffectiveClient(
  role: AssistantRole,
  pathname: string,
  routeClient: SelectedClientContext | null,
  manualClient: SelectedClientContext | null
): SelectedClientContext | null {
  if (role !== "psychologist") return null;
  const routeRelId = extractRouteRelationshipId(pathname);
  if (routeRelId) {
    if (routeClient && routeClient.relationshipId === routeRelId) return routeClient;
    // هنوز پرونده جدید از سرور تأیید نشده؛ مراجع قبلی را به‌عنوان فعال فرض نکن
    return null;
  }
  // بیرون از صفحه پرونده: فقط انتخاب صریح دستی معتبر است
  return manualClient && manualClient.source === "manual" ? manualClient : null;
}

export interface ResolveContextInput {
  role: AssistantRole;
  pathname: string;
  search?: string;
  lang: Lang;
  proVerified: boolean | null;
  routeClient: SelectedClientContext | null;
  manualClient: SelectedClientContext | null;
  activeControl?: string | null;
  sessionId?: string | null;
  activeOperation?: string | null;
}

export function resolvePageContext(input: ResolveContextInput): PageContext {
  const matched = matchPage(input.pathname);
  const page = matched?.page ?? null;
  const params = matched?.params ?? {};
  const sp = new URLSearchParams(input.search ?? "");
  const tab = sp.get("tab");

  let activeSection: string | null = null;
  if (page) {
    const sections = getSectionsForPage(page.id, input.role);
    if (tab) {
      activeSection = sections.find((s) => s.query?.tab === tab)?.id ?? null;
    } else if (sp.get("invite") === "1") {
      activeSection = sections.find((s) => s.query?.invite === "1")?.id ?? null;
    } else if (page.id === "pro.client_dossier") {
      activeSection = "pro.client_dossier.overview";
    }
  }

  const selectedClient = resolveEffectiveClient(input.role, input.pathname, input.routeClient, input.manualClient);
  const pathId = params.pathId ?? null;
  const sessionId = input.role === "psychologist" ? (sp.get("session") ?? input.sessionId ?? null) : null;

  return {
    role: input.role,
    route: input.pathname,
    search: input.search ?? "",
    pageId: page?.id ?? null,
    pageTitle: page?.titleFa ?? null,
    pageTitleEn: page?.titleEn ?? null,
    activeSection,
    activeControl: input.activeControl ?? null,
    routeParams: params,
    selectedClient,
    sessionId,
    pathId,
    activeOperation: input.activeOperation ?? null,
    capabilities: getCapabilitiesForRole(input.role, input.proVerified),
    lang: input.lang,
    proVerified: input.role === "psychologist" ? input.proVerified : null,
  };
}

/**
 * ساخت خلاصه‌ی حداقلی و غیرحساس از Context برای ارسال اختیاری به مدل.
 * هرگز شامل یادداشت خصوصی، نمرات آزمون، فهرست مراجعان یا اطلاعات شخصی حساس نیست.
 */
export function buildMinimalModelContext(ctx: PageContext): string {
  const parts: string[] = [
    `role=${ctx.role}`,
    `lang=${ctx.lang}`,
    ctx.pageId ? `page=${ctx.pageId}` : `route=${ctx.route}`,
  ];
  if (ctx.pageTitle) parts.push(`title=${ctx.pageTitle}`);
  if (ctx.activeSection) parts.push(`section=${ctx.activeSection}`);
  if (ctx.role === "psychologist") {
    parts.push(`pro_verified=${ctx.proVerified === true ? "yes" : "no"}`);
    if (ctx.selectedClient) {
      const sc = ctx.selectedClient.scopes;
      const flags = sc
        ? (Object.entries(sc) as Array<[string, boolean]>).filter(([, v]) => v).map(([k]) => k).join(",")
        : "none";
      // عمداً فقط شناسه ارتباط و نام نمایشی کوتاه + وضعیت و Scopeها؛ هیچ داده بالینی ارسال نمی‌شود
      parts.push(`selected_relationship=${ctx.selectedClient.relationshipId}`);
      parts.push(`client_status=${ctx.selectedClient.status}`);
      parts.push(`consent_scopes=${flags || "none"}`);
    } else {
      parts.push("selected_relationship=none");
    }
    if (ctx.pathId) parts.push(`path_id=${ctx.pathId}`);
    if (ctx.sessionId) parts.push(`session_id=${ctx.sessionId}`);
  }
  return `[زمینه فعلی صفحه: ${parts.join(" | ")}]`;
}
