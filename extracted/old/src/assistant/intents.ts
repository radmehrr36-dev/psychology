import { normalizeFa, resolvePageByQuery } from "./registry";
import type { AssistantRole, Card, PageContext, PathDraftState } from "./types";

/**
 * تشخیص نیت قطعی و نقش‌محور دستیار:
 * درخواست‌هایی که با منطق و داده‌ی خود سایت قابل انجام‌اند پیش از هر چیز این‌جا تشخیص داده می‌شوند
 * و هیچ درخواست غیرضروری به مدل هوش مصنوعی ارسال نمی‌شود.
 * تابع خالص و قابل‌آزمون (tests/frontend-logic.test.ts و tests/assistant-architecture.test.ts).
 */
export interface Intent {
  tool: string;
  args: Record<string, unknown>;
}

export type ResolvedIntent =
  | { kind: "tool"; tool: string; args: Record<string, unknown> }
  | { kind: "clarify"; question: string; card?: Card }
  | { kind: "none" };

const USER_PAGE_PATTERNS: Array<[RegExp, string]> = [
  [/آزمون|تست/, "tests"],
  [/کتابخانه/, "library"],
  [/مقاله|مقالات/, "articles"],
  [/مجله|مجلات/, "magazines"],
  [/کتاب/, "books"],
  [/متخصص|روان ?شناس|مشاوران/, "psychologists"],
  [/جلسه|جلسات|نوبت/, "sessions"],
  [/پیام/, "messages"],
  [/پرونده/, "dossier"],
  [/مسیر|رشد/, "growth"],
  [/پروفایل|تنظیمات|حساب/, "profile"],
  [/پشتیبانی/, "support"],
  [/داشبورد|خانه/, "dashboard"],
];

const strip = (src: string, re: RegExp) => src.replace(re, " ").replace(/\s+/g, " ").trim();

function matchNavigation(raw: string, norm: string, role: AssistantRole): Intent | null {
  const isNav =
    /^(باز ?کن|برو به|صفحه ?ی?|ببر به|نمایش صفحه)\s/.test(norm) ||
    /(?:^|\s)(را )?(باز ?کن|ببرم|برویم)$/.test(norm);
  if (!isNav) return null;

  // استثنا: «پرونده علی را باز کن» یا «جلسه این مراجع را باز کن» ناوبری ثابت نیست
  if (role === "psychologist" && /(پرونده|جلسه)\s+(این مراجع|مراجع|[^ ]+)/.test(norm) && !/^صفحه/.test(norm)) {
    return null;
  }

  // حفظ سازگاری دقیق با تست‌های قبلی کاربر عادی
  if (role === "user" || role === "guest") {
    const hit = USER_PAGE_PATTERNS.find(([re]) => re.test(raw) || re.test(norm));
    if (hit) return { tool: "open_page", args: { page: hit[1] } };
  }

  const cleaned = strip(norm, /^(باز ?کن|برو به|صفحه ?ی?|ببر به|نمایش صفحه)\s+|\s*(را )?(باز ?کن|ببرم|برویم)$/g);
  const page = resolvePageByQuery(cleaned, role);
  if (page) return { tool: "open_page", args: { page: page.id } };
  return null;
}

function matchPublicSearch(raw: string, norm: string): Intent | null {
  if (/^(آزمون|تست)(ها| های)?(\s|$)|آزمون( ?های)?\s.*(نشان|بیاور|معرفی|پیدا|جست)/.test(norm)) {
    return { tool: "search_tests", args: { query: strip(raw, /آزمون(‌|\s)?(های|ها)?|تست(‌|\s)?(های|ها)?|را|نشان بده|نمایش بده|معرفی کن|پیدا کن|جست[‌ ]?و?جو کن|بیاور/g) } };
  }
  if (/^(متخصص|روان ?شناس|مشاور)(ان|ین| ها)?(\s|$)/.test(norm)) {
    return { tool: "search_psychologists", args: { query: strip(raw, /متخصص(ان)?|روان‌?شناس(ان)?|مشاور(ان|ین)?|را|نشان بده|پیدا کن|معرفی کن/g) } };
  }
  if (/^(مقاله|مقالات)|جست ?و?جوی مقاله/.test(norm)) {
    return { tool: "search_articles", args: { query: strip(raw, /مقاله(‌|\s)?(های|ها)?|مقالات|درباره‌ی?|جست[‌ ]?و?جوی?|را|نشان بده|پیدا کن/g) } };
  }
  if (/^(مجله|مجلات)|جست ?و?جوی مجله/.test(norm)) {
    return { tool: "search_magazines", args: { query: strip(raw, /مجله(‌|\s)?(های|ها)?|مجلات|درباره‌ی?|جست[‌ ]?و?جوی?|را|نشان بده|پیدا کن/g) } };
  }
  if (/^(کتاب|کتاب ?ها)|جست ?و?جوی کتاب/.test(norm)) {
    return { tool: "search_books", args: { query: strip(raw, /کتاب(‌|\s)?(های|ها)?|درباره‌ی?|جست[‌ ]?و?جوی?|را|نشان بده|پیدا کن/g) } };
  }
  return null;
}

function extractClientName(norm: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = re.exec(norm);
    if (m?.[1]) {
      const name = m[1]
        .replace(/(^|\s)(را|رو|لطفا|لطفاً|کن|بده|نشان|نمایش|باز|من)(?=\s|$)/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (name && !/^(این مراجع|مراجع فعلی|مراجع انتخاب شده|این|او|همین مراجع|مراجع)$/.test(name)) {
        return name;
      }
    }
  }
  return null;
}

function resolveProIntent(raw: string, norm: string, ctx: PageContext, activeDraft: PathDraftState | null): ResolvedIntent {
  // ۰) ناوبری صریح صفحه (مثلاً «صفحه مراجعان را باز کن» یا «برو به تقویم»)
  if (/^(برو به|صفحه ?ی?|ببر به|نمایش صفحه)\s/.test(norm)) {
    const explicitNav = matchNavigation(raw, norm, "psychologist");
    if (explicitNav) return { kind: "tool", ...explicitNav };
  }

  // ۱) ذخیره یا انتشار پیش‌نویس برنامه بهبود
  if (/(برنامه|مسیر|پیش ?نویس).*(ذخیره|ثبت).*(منتشر نکن|پیش ?نویس|فعلا|فعلاً)|(ذخیره|ثبت).*(پیش ?نویس|برنامه|مسیر)/.test(norm) && !/منتشر کن|انتشار بده/.test(norm)) {
    return { kind: "tool", tool: "save_improvement_path_draft", args: activeDraft ? { draft_id: activeDraft.draftId, title: activeDraft.plan.title } : {} };
  }
  if (/(برنامه|مسیر|پیش ?نویس).*(منتشر|انتشار|فعال ?کن)|انتشار (برنامه|مسیر)/.test(norm) && !/منتشر نکن/.test(norm)) {
    return {
      kind: "tool",
      tool: "publish_improvement_path",
      args: activeDraft
        ? {
            draft_id: activeDraft.draftId,
            ...(activeDraft.savedPathId ? { path_id: activeDraft.savedPathId } : {}),
            title: activeDraft.plan.title,
            client_name: activeDraft.clientName,
            steps_count: activeDraft.plan.steps.length,
            exercises_count: activeDraft.plan.steps.reduce((a, b) => a + b.exercises.length, 0),
          }
        : ctx.pathId
          ? { path_id: ctx.pathId }
          : {},
    };
  }

  // ۲) ویرایش پیش‌نویس فعال برنامه بهبود (وقتی پیش‌نویس در دسترس است)
  if (
    activeDraft &&
    activeDraft.status !== "published" &&
    /(تمرین|مرحله|برنامه|مسیر|پیش ?نویس).*(تغییر بده|عوض کن|ویرایش کن|اصلاح کن|اضافه کن|حذف کن|کوتاه ?تر|بیشتر|جابه ?جا|به روز)|این تمرین را به برنامه اضافه/.test(norm)
  ) {
    return { kind: "tool", tool: "update_improvement_path_draft", args: { instruction: raw } };
  }

  // ۳) تولید برنامه بهبود جدید (نیازمند AI — invokeAi("pro_plan"))
  if (
    /(برنامه|مسیر).*(بهبود|رشد|درمانی|مراقبت|مرحله ?ای|روزه|هفتگی)?.*(طراحی|بساز|پیشنهاد|بنویس|تولید|آماده)|(طراحی|ساخت|پیشنهاد).*(برنامه|مسیر)/.test(norm)
  ) {
    return { kind: "tool", tool: "generate_improvement_path", args: { prompt: raw } };
  }

  // ۴) درخواست‌های ارتباط مراجعان (تأیید / رد / فهرست)
  if (/درخواست( ?های)? (ارتباط|اتصال|مراجع)/.test(norm)) {
    if (/تایید|تأیید|قبول|بپذیر/.test(norm)) {
      if (ctx.selectedClient?.status === "requested_by_client") {
        return { kind: "tool", tool: "respond_client_request", args: { relationship_id: ctx.selectedClient.relationshipId, accept: true, client_name: ctx.selectedClient.name } };
      }
      return { kind: "tool", tool: "list_client_requests", args: {} };
    }
    if (/(^|\s)رد(\s|$)|نپذیر/.test(norm)) {
      if (ctx.selectedClient?.status === "requested_by_client") {
        return { kind: "tool", tool: "respond_client_request", args: { relationship_id: ctx.selectedClient.relationshipId, accept: false, client_name: ctx.selectedClient.name } };
      }
      return { kind: "tool", tool: "list_client_requests", args: {} };
    }
    return { kind: "tool", tool: "list_client_requests", args: {} };
  }

  // ۵) تب‌های پرونده مراجع فعال (Semantic Section)
  if (/^تب\s|بخش (یادداشت|رضایت|گزارش پیشرفت|آزمون ?ها|مسیرها|پیام ?ها)/.test(norm) && ctx.selectedClient) {
    const tabMap: Array<[RegExp, string]> = [
      [/رضایت|پرونده/, "pro.client_dossier.overview"],
      [/مسیر/, "pro.client_dossier.paths"],
      [/آزمون|نتایج/, "pro.client_dossier.tests"],
      [/پیشرفت/, "pro.client_dossier.progress"],
      [/یادداشت/, "pro.client_dossier.notes"],
      [/جلسه|جلسات/, "pro.client_dossier.sessions"],
      [/پیام/, "pro.client_dossier.messages"],
    ];
    const hit = tabMap.find(([re]) => re.test(norm));
    if (hit) return { kind: "tool", tool: "open_section", args: { section_id: hit[1], relationship_id: ctx.selectedClient.relationshipId } };
  }

  // ۶) مدیریت جلسات (تأیید/رد/لغو/فهرست/جست‌وجو)
  if (/(درخواست )?(جلسه|نوبت).*(تایید|تأیید|قبول)/.test(norm) && !/در انتظار/.test(norm)) {
    if (ctx.sessionId) {
      return { kind: "tool", tool: "respond_session_request", args: { session_id: ctx.sessionId, action: "confirm" } };
    }
    return { kind: "tool", tool: "list_pro_sessions", args: { filter: "requested", ...(ctx.selectedClient ? { use_selected_client: true } : {}) } };
  }
  if (/(درخواست )?(جلسه|نوبت).*(^|\s)رد(\s|$)/.test(norm)) {
    if (ctx.sessionId) {
      return { kind: "tool", tool: "respond_session_request", args: { session_id: ctx.sessionId, action: "reject" } };
    }
    return { kind: "tool", tool: "list_pro_sessions", args: { filter: "requested", ...(ctx.selectedClient ? { use_selected_client: true } : {}) } };
  }
  if (/(جلسه|نوبت).*لغو/.test(norm)) {
    if (ctx.sessionId) {
      return { kind: "tool", tool: "respond_session_request", args: { session_id: ctx.sessionId, action: "cancel" } };
    }
    return { kind: "tool", tool: "list_pro_sessions", args: { filter: "upcoming", ...(ctx.selectedClient ? { use_selected_client: true } : {}) } };
  }
  if (/جلسات|جلسه ?های|نوبت ?های|جلسه /.test(norm)) {
    if (/امروز/.test(norm)) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "today" } };
    if (/در انتظار|منتظر|جدید|درخواست/.test(norm)) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "requested" } };
    if (/پیش ?رو|آینده|بعدی/.test(norm)) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "upcoming" } };
    if (/گذشته|قبلی|تاریخچه|برگزار/.test(norm)) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "past" } };
    if (/این مراجع|همین مراجع|مراجع فعلی/.test(norm)) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "all", use_selected_client: true } };
    const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(norm);
    if (dateMatch) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "all", date: dateMatch[1] } };
    const byName = extractClientName(norm, [
      /جلس(?:ه|ات)\s+(?:مراجع\s+)?(.+?)(?:\s+را|\s+رو|\s+نشان|\s+نمایش|\s+باز|\s+پیدا|$)/,
    ]);
    if (byName && !/^(من|همه|امروز|آینده|گذشته|در انتظار|صفحه|مدیریت)$/.test(byName)) {
      return { kind: "tool", tool: "list_pro_sessions", args: { filter: "all", query: byName } };
    }
    if (/صفحه|مرکز جلسات|مدیریت جلسات/.test(norm)) {
      return { kind: "tool", tool: "open_page", args: { page: "pro.sessions" } };
    }
    return { kind: "tool", tool: "list_pro_sessions", args: { filter: "all" } };
  }

  // ۷) نتایج آزمون و تاریخچه ارزیابی مراجع
  if (/(نتایج|نتیجه|تاریخچه).*(آزمون|تست|ارزیابی)/.test(norm) || /آزمون ?های (این مراجع|مراجع)/.test(norm)) {
    return { kind: "tool", tool: "get_client_test_results", args: {} };
  }

  // ۸) تمرین‌های مراجع
  if (/تمرین( ?های| ?ها)?|فعالیت( ?های)?/.test(norm)) {
    if (/عقب ?افتاده|معوق|تاخیر|تأخیر/.test(norm)) return { kind: "tool", tool: "list_client_exercises", args: { filter: "overdue" } };
    if (/تکمیل|انجام ?شده/.test(norm)) return { kind: "tool", tool: "list_client_exercises", args: { filter: "completed" } };
    if (/در انتظار|باقی ?مانده|فعال/.test(norm)) return { kind: "tool", tool: "list_client_exercises", args: { filter: "pending" } };
    if (/مراجع|وضعیت|اختصاص|نشان|نمایش|پیشرفت|مشارکت/.test(norm)) return { kind: "tool", tool: "list_client_exercises", args: { filter: "all" } };
  }

  // ۹) مدیریت و جست‌وجوی مراجعان و پرونده
  if (/پاک ?کردن مراجع|لغو انتخاب مراجع|حذف مراجع فعال/.test(norm)) {
    return { kind: "tool", tool: "clear_selected_client", args: {} };
  }
  if (/مراجع (فعال|انتخاب ?شده)|اطلاعات (پایه )?(این مراجع|مراجع فعلی)|کی انتخاب/.test(norm)) {
    return { kind: "tool", tool: "get_selected_client_context", args: {} };
  }
  if (/^(خلاصه )?پرونده(\s|$)|پرونده.*(باز ?کن|نشان|نمایش|خلاصه)/.test(norm)) {
    if (/این مراجع|همین مراجع|مراجع فعلی|مراجع انتخاب/.test(norm) || /^خلاصه پرونده$/.test(norm)) {
      return { kind: "tool", tool: "get_client_dossier_summary", args: {} };
    }
    const name = extractClientName(norm, [
      /(?:خلاصه\s+)?پرونده\s+(?:مراجع\s+)?(.+?)(?:\s+را|\s+رو|\s+باز|\s+نشان|\s+نمایش|$)/,
    ]);
    if (name) return { kind: "tool", tool: "search_pro_clients", args: { query: name, open_if_single: true } };
    return { kind: "tool", tool: "get_client_dossier_summary", args: {} };
  }
  if (/انتخاب.*مراجع|مراجع.*انتخاب/.test(norm)) {
    const name = extractClientName(norm, [
      /مراجع\s+(.+?)\s+(?:را\s+)?انتخاب/,
      /انتخاب\s+(?:مراجع\s+)?(.+?)$/,
    ]);
    if (name) return { kind: "tool", tool: "search_pro_clients", args: { query: name, select_if_single: true } };
    return { kind: "tool", tool: "list_pro_clients", args: { status: "active" } };
  }
  if (/جست ?و?جو.*مراجع|مراجع.*پیدا/.test(norm)) {
    const name = extractClientName(norm, [
      /جست ?و?جو(?:ی)?\s+مراجع\s+(.+)$/,
      /مراجع\s+(.+?)\s+(?:را\s+)?پیدا/,
    ]);
    if (name) return { kind: "tool", tool: "search_pro_clients", args: { query: name } };
    return { kind: "clarify", question: "نام یا شناسه‌ی مراجع موردنظر را بنویسید تا جست‌وجو کنم." };
  }
  if (/مراجع(ان|ین)( من| فعال| بایگانی| همه)?|فهرست مراجع|لیست مراجع/.test(norm)) {
    if (/بایگانی|آرشیو/.test(norm)) return { kind: "tool", tool: "list_pro_clients", args: { status: "archived" } };
    if (/فعال/.test(norm)) return { kind: "tool", tool: "list_pro_clients", args: { status: "active" } };
    if (/دعوت/.test(norm)) return { kind: "tool", tool: "list_pro_clients", args: { status: "invited" } };
    if (/امروز/.test(norm)) return { kind: "tool", tool: "list_pro_sessions", args: { filter: "today" } };
    return { kind: "tool", tool: "list_pro_clients", args: {} };
  }

  // ۱۰) خلاصه داشبورد
  if (/خلاصه داشبورد|وضعیت امروز|آمار من|گزارش کلی/.test(norm)) {
    return { kind: "tool", tool: "pro_dashboard_summary", args: {} };
  }

  // ۱۱) ناوبری صفحات (از طریق Semantic Registry)
  const nav = matchNavigation(raw, norm, "psychologist");
  if (nav) return { kind: "tool", ...nav };

  // ۱۲) جست‌وجوی محتوای علمی عمومی (آزمون، مقاله، کتاب، مجله)
  const pub = matchPublicSearch(raw, norm);
  if (pub) return { kind: "tool", ...pub };

  return { kind: "none" };
}

function resolveUserIntent(raw: string, norm: string, role: AssistantRole): ResolvedIntent {
  // مسدودسازی سریع درخواست‌های صرفاً مخصوص مشاور پیش از ارسال به AI
  if (/مراجع(ان|ین) من|فهرست مراجع(ان|ین)|درخواست( ?های)? ارتباط مراجع|داشبورد مشاور/.test(norm)) {
    return { kind: "tool", tool: "list_pro_clients", args: {} };
  }

  const nav = matchNavigation(raw, norm, role);
  if (nav) return { kind: "tool", ...nav };

  if (/نتایج? (آزمون|تست)( ?های)? ?من|نتیجه ?ی? من/.test(norm)) return { kind: "tool", tool: "my_test_results", args: {} };
  if (/جلسات? من|جلسه ?های من|نوبت ?های من/.test(norm)) return { kind: "tool", tool: "my_sessions", args: {} };
  if (/زمان( ?های)? ?(آزاد|خالی)/.test(norm)) return { kind: "tool", tool: "available_slots", args: {} };
  if (/تمرین( ?های)? ?(امروز|فعال)|فعالیت( ?های)? ?امروز/.test(norm)) return { kind: "tool", tool: "active_exercises", args: {} };
  if (/مسیر رشد|پیشرفت من|برنامه ?ی? (فعال|من)/.test(norm)) return { kind: "tool", tool: "growth_overview", args: {} };

  const pub = matchPublicSearch(raw, norm);
  if (pub) return { kind: "tool", ...pub };

  return { kind: "none" };
}

/** تشخیص نیت کامل با درنظرگرفتن نقش، Context صفحه و پیش‌نویس فعال */
export function resolveIntent(
  q: string,
  ctx: PageContext,
  opts?: { hasActiveDraft?: boolean; activeDraft?: PathDraftState | null }
): ResolvedIntent {
  const raw = q.trim();
  if (!raw) return { kind: "none" };
  const norm = normalizeFa(raw);
  if (ctx.role === "psychologist") {
    return resolveProIntent(raw, norm, ctx, opts?.activeDraft ?? null);
  }
  return resolveUserIntent(raw, norm, ctx.role);
}

/**
 * رابط سازگار با نسخه‌ی قبلی (پیش‌فرض: نقش user).
 * در صورت نیاز می‌توان role و context را هم پاس داد.
 */
export function deterministicIntent(
  q: string,
  opts?: { role?: AssistantRole; context?: PageContext; activeDraft?: PathDraftState | null }
): Intent | null {
  const role = opts?.role ?? opts?.context?.role ?? "user";
  const ctx: PageContext = opts?.context ?? {
    role,
    route: "/",
    search: "",
    pageId: null,
    pageTitle: null,
    pageTitleEn: null,
    activeSection: null,
    activeControl: null,
    routeParams: {},
    selectedClient: null,
    sessionId: null,
    pathId: null,
    activeOperation: null,
    capabilities: [],
    lang: "fa",
    proVerified: role === "psychologist" ? true : null,
  };
  const res = resolveIntent(q, ctx, { activeDraft: opts?.activeDraft ?? null });
  return res.kind === "tool" ? { tool: res.tool, args: res.args } : null;
}
