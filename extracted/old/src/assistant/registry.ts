import type { ConsentScopes } from "../pro/api";
import type { ActionCategory, ActionErrorKind, ActionSensitivity, AssistantRole, RegistryRole, ResolvedAssistantRole } from "./types";

/**
 * Semantic Registry مرکزی آریاسازه — منبع واحد حقیقت برای صفحات، بخش‌ها، کنترل‌ها،
 * قابلیت‌ها و قراردادهای عملیات دستیار هوشمند.
 * توجه امنیتی: این رجیستری برای هدایت، تفکیک قابلیت‌ها و مسدودسازی زودهنگام در کلاینت است؛
 * کنترل نهایی و الزام‌آور مجوزها همیشه در سمت سرور (RLS، RPCهای security definer و ai-gateway) انجام می‌شود.
 */

export type PageCategory = "public" | "auth" | "user" | "shared" | "pro" | "desk" | "admin";

export interface PageEntry {
  id: string;
  titleFa: string;
  titleEn: string;
  route: string;
  roles: RegistryRole[];
  description: string;
  category: PageCategory;
  sections: string[];
  capabilities: string[];
  /** کلیدهای سازگار با PAGE_ROUTES قبلی (مثل tests، sessions، dashboard) */
  legacyKeys?: string[];
  /** واژه‌های کلیدی فارسی/انگلیسی برای تطبیق معنایی بدون AI */
  aliases: string[];
  enabled: boolean;
  /** آیا پنجره‌ی شناور دستیار باید در این مسیر مخفی شود؟ */
  dockHidden?: boolean;
}

export interface SectionEntry {
  id: string;
  pageId: string;
  titleFa: string;
  titleEn: string;
  description: string;
  roles: RegistryRole[];
  /** اگر بخش با پارامتر کوئری فعال می‌شود (مثلاً tab=sessions) */
  query?: Record<string, string>;
  controlIds: string[];
}

export type ControlKind = "button" | "link" | "form" | "search" | "filter" | "tab" | "menu" | "dialog" | "action";

export interface ControlEntry {
  id: string;
  pageId: string;
  sectionId?: string;
  titleFa: string;
  titleEn: string;
  roles: RegistryRole[];
  kind: ControlKind;
  description: string;
  actionId?: string;
  enabledWhen?: string;
  sensitivity: ActionSensitivity;
  /** مقدار پایدار صفت data-assistant-control در DOM (به‌جای جست‌وجوی شکننده‌ی متن) */
  semanticId: string;
}

export interface ActionInputField {
  name: string;
  type: "string" | "number" | "boolean" | "uuid" | "iso_date" | "enum" | "string[]" | "object";
  required?: boolean;
  description: string;
  enumValues?: readonly string[];
  minLength?: number;
  maxLength?: number;
}

export interface ActionContract {
  id: string;
  titleFa: string;
  description: string;
  roles: AssistantRole[];
  category: ActionCategory;
  inputs: ActionInputField[];
  outputType: string;
  sensitivity: ActionSensitivity;
  /** آیا همیشه پیش از اجرا به کارت تأیید صریح نیاز دارد؟ */
  requiresConfirmation: boolean;
  /** آیا وقتی از طرف مدل AI صدا زده شود نیاز به تأیید دارد (حتی اگر دکمه‌ی صریح مستقیم باشد)؟ */
  requiresConfirmationFromModel?: boolean;
  requiresSelectedClient?: boolean;
  requiresVerifiedPro?: boolean;
  requiredScopes?: Array<keyof ConsentScopes>;
  preconditions?: string[];
  errorHandling: string;
  /** آیا اجرای تکراری بدون اثر جانبی است؟ عملیات تغییردهنده false هستند */
  idempotent: boolean;
  /** نام ماژول اجراکننده */
  executor: "public" | "user" | "pro" | "navigation" | "ui";
  /** پیام وضعیت هنگام اجرا */
  progressLabel?: string;
}

const ALL_PUBLIC: RegistryRole[] = ["guest", "user", "psychologist", "support_specialist", "admin"];
const ALL_AUTH: RegistryRole[] = ["user", "psychologist", "support_specialist", "admin"];

/* ───────────────────────── ۱) رجیستری صفحات ───────────────────────── */
export const PAGE_REGISTRY: PageEntry[] = [
  // عمومی
  { id: "public.home", titleFa: "صفحه اصلی", titleEn: "Home", route: "/", roles: ALL_PUBLIC, description: "صفحه نخست و معرفی پلتفرم آریاسازه", category: "public", sections: [], capabilities: ["nav.public", "search.content"], legacyKeys: ["home"], aliases: ["صفحه اصلی", "صفحه نخست", "خانه سایت", "home"], enabled: true },
  { id: "public.tests", titleFa: "آزمون‌ها", titleEn: "Assessments", route: "/tests", roles: ALL_PUBLIC, description: "فهرست آزمون‌های روان‌شناختی منتشرشده", category: "public", sections: ["public.tests.list"], capabilities: ["search.tests", "nav.public"], legacyKeys: ["tests"], aliases: ["آزمون", "آزمون‌ها", "تست", "تست‌ها", "ارزیابی‌ها", "tests"], enabled: true },
  { id: "public.test_detail", titleFa: "جزئیات آزمون", titleEn: "Assessment Detail", route: "/tests/:slug", roles: ALL_PUBLIC, description: "معرفی و شروع یک آزمون مشخص", category: "public", sections: [], capabilities: ["search.tests"], aliases: [], enabled: true },
  { id: "public.test_take", titleFa: "اجرای آزمون", titleEn: "Take Assessment", route: "/tests/:slug/take", roles: ALL_AUTH, description: "صفحه پاسخ‌گویی به سؤالات آزمون (دستیار برای حفظ تمرکز مخفی است)", category: "public", sections: [], capabilities: [], aliases: [], enabled: true, dockHidden: true },
  { id: "public.test_result", titleFa: "نتیجه آزمون", titleEn: "Assessment Result", route: "/tests/:slug/result/:attemptId", roles: ALL_AUTH, description: "گزارش استاندارد نتیجه آزمون", category: "public", sections: [], capabilities: ["user.results"], aliases: [], enabled: true },
  { id: "public.test_result_ai", titleFa: "تفسیر هوشمند آزمون", titleEn: "AI Interpretation", route: "/tests/:slug/result/:attemptId/ai", roles: ALL_AUTH, description: "تفسیر آموزشی هوشمند نتیجه آزمون", category: "public", sections: [], capabilities: ["user.results"], aliases: [], enabled: true },
  { id: "public.library", titleFa: "کتابخانه", titleEn: "Library", route: "/library", roles: ALL_PUBLIC, description: "مرکز کتاب‌ها، مقالات و مجلات علمی", category: "public", sections: [], capabilities: ["search.content"], legacyKeys: ["library"], aliases: ["کتابخانه", "منابع", "محتوا", "library"], enabled: true },
  { id: "public.articles", titleFa: "مقالات", titleEn: "Articles", route: "/articles", roles: ALL_PUBLIC, description: "فهرست مقالات علمی و آموزشی", category: "public", sections: [], capabilities: ["search.content"], legacyKeys: ["articles"], aliases: ["مقاله", "مقالات", "مقاله‌ها", "articles"], enabled: true },
  { id: "public.article_detail", titleFa: "نمایش مقاله", titleEn: "Article Detail", route: "/articles/:slug", roles: ALL_PUBLIC, description: "مطالعه یک مقاله", category: "public", sections: [], capabilities: ["search.content"], aliases: [], enabled: true },
  { id: "public.books", titleFa: "کتاب‌ها", titleEn: "Books", route: "/books", roles: ALL_PUBLIC, description: "فهرست کتاب‌ها و منابع تخصصی", category: "public", sections: [], capabilities: ["search.content"], legacyKeys: ["books"], aliases: ["کتاب", "کتاب‌ها", "books"], enabled: true },
  { id: "public.book_detail", titleFa: "نمایش کتاب", titleEn: "Book Detail", route: "/books/:slug", roles: ALL_PUBLIC, description: "جزئیات یک کتاب", category: "public", sections: [], capabilities: ["search.content"], aliases: [], enabled: true },
  { id: "public.magazines", titleFa: "مجلات", titleEn: "Magazines", route: "/magazines", roles: ALL_PUBLIC, description: "فهرست شماره‌های مجله آریاسازه", category: "public", sections: [], capabilities: ["search.content"], legacyKeys: ["magazines"], aliases: ["مجله", "مجلات", "مجله‌ها", "magazines"], enabled: true },
  { id: "public.magazine_detail", titleFa: "نمایش مجله", titleEn: "Magazine Detail", route: "/magazines/:slug", roles: ALL_PUBLIC, description: "جزئیات یک شماره مجله", category: "public", sections: [], capabilities: ["search.content"], aliases: [], enabled: true },
  { id: "public.psychologists", titleFa: "متخصصان", titleEn: "Specialists", route: "/psychologists", roles: ALL_PUBLIC, description: "فهرست عمومی روان‌شناسان و متخصصان تأییدشده", category: "public", sections: [], capabilities: ["search.psychologists"], legacyKeys: ["psychologists"], aliases: ["متخصصان", "متخصص", "روانشناسان", "روان‌شناسان", "مشاوران", "psychologists"], enabled: true },
  { id: "public.ai", titleFa: "همراه هوشمند و آموزش", titleEn: "AI Companion", route: "/ai", roles: ALL_PUBLIC, description: "معرفی قابلیت‌های هوشمند و ویدیوهای آموزشی", category: "public", sections: [], capabilities: ["nav.public"], aliases: ["همراه هوشمند", "ویدیوهای آموزشی"], enabled: true },
  { id: "public.services", titleFa: "خدمات", titleEn: "Services", route: "/services", roles: ALL_PUBLIC, description: "نقشه خدمات و پنل‌های آریاسازه", category: "public", sections: [], capabilities: ["nav.public"], aliases: ["خدمات", "services"], enabled: true },
  { id: "public.about", titleFa: "درباره ما", titleEn: "About", route: "/about", roles: ALL_PUBLIC, description: "درباره پلتفرم آریاسازه", category: "public", sections: [], capabilities: ["nav.public"], aliases: ["درباره", "درباره ما", "about"], enabled: true },
  { id: "public.testimonials", titleFa: "نظرات کاربران", titleEn: "Testimonials", route: "/testimonials", roles: ALL_PUBLIC, description: "دیدگاه‌های ثبت‌شده کاربران", category: "public", sections: [], capabilities: ["nav.public"], aliases: ["نظرات", "دیدگاه‌ها"], enabled: true },
  { id: "public.page", titleFa: "صفحه محتوا", titleEn: "Static Page", route: "/p/:slug", roles: ALL_PUBLIC, description: "صفحه ثابت محتوایی", category: "public", sections: [], capabilities: ["nav.public"], aliases: [], enabled: true },
  { id: "public.panel_info", titleFa: "معرفی پنل", titleEn: "Panel Info", route: "/panels/:slug", roles: ALL_PUBLIC, description: "معرفی یکی از پنل‌های تخصصی", category: "public", sections: [], capabilities: ["nav.public"], aliases: [], enabled: true },

  // احراز هویت
  { id: "auth.login", titleFa: "ورود به حساب", titleEn: "Sign In", route: "/login", roles: ALL_PUBLIC, description: "ورود با ایمیل، موبایل، نام کاربری یا گوگل", category: "auth", sections: [], capabilities: [], aliases: ["ورود", "لاگین", "login"], enabled: true },
  { id: "auth.register", titleFa: "ثبت‌نام", titleEn: "Register", route: "/register", roles: ALL_PUBLIC, description: "ایجاد حساب کاربری جدید", category: "auth", sections: [], capabilities: [], aliases: ["ثبت نام", "ثبت‌نام", "register"], enabled: true },
  { id: "auth.verify", titleFa: "تأیید حساب", titleEn: "Verify Account", route: "/verify", roles: ALL_PUBLIC, description: "تأیید کد یک‌بارمصرف", category: "auth", sections: [], capabilities: [], aliases: [], enabled: true },
  { id: "auth.forgot", titleFa: "بازیابی رمز عبور", titleEn: "Forgot Password", route: "/forgot-password", roles: ALL_PUBLIC, description: "درخواست بازیابی رمز عبور", category: "auth", sections: [], capabilities: [], aliases: ["فراموشی رمز", "بازیابی رمز"], enabled: true },
  { id: "auth.reset", titleFa: "تعیین رمز جدید", titleEn: "Reset Password", route: "/reset-password", roles: ALL_PUBLIC, description: "ثبت رمز عبور جدید", category: "auth", sections: [], capabilities: [], aliases: [], enabled: true },

  // پنل کاربر عادی
  { id: "user.dashboard", titleFa: "داشبورد من", titleEn: "User Dashboard", route: "/account", roles: ["user"], description: "نمای کلی حساب، آزمون‌ها، مسیر رشد و جلسات کاربر", category: "user", sections: ["user.dashboard.overview"], capabilities: ["user.results", "user.growth", "user.sessions"], legacyKeys: ["dashboard"], aliases: ["داشبورد", "خانه", "پنل کاربری", "dashboard"], enabled: true },
  { id: "user.classic", titleFa: "تاریخچه و گزارش‌ها", titleEn: "History & Reports", route: "/account/classic", roles: ["user"], description: "تاریخچه کامل آزمون‌ها و گزارش‌های کاربر", category: "user", sections: [], capabilities: ["user.results"], aliases: ["تاریخچه آزمون", "گزارش‌های قدیمی"], enabled: true },
  { id: "user.dossier", titleFa: "پرونده‌ی من", titleEn: "My Dossier", route: "/account/dossier", roles: ["user"], description: "پرونده روان‌شناختی شخصی کاربر", category: "user", sections: [], capabilities: ["user.results"], legacyKeys: ["dossier"], aliases: ["پرونده", "پرونده من", "پرونده روان‌شناختی", "dossier"], enabled: true },
  { id: "user.growth", titleFa: "مسیر رشد", titleEn: "Growth Path", route: "/account/growth", roles: ["user"], description: "مسیرهای بهبود و تمرین‌های فعال کاربر", category: "user", sections: ["user.growth.active"], capabilities: ["user.growth"], legacyKeys: ["growth"], aliases: ["مسیر رشد", "مسیر بهبود", "رشد", "برنامه من", "growth"], enabled: true },
  { id: "user.growth_builder", titleFa: "ساخت مسیر شخصی", titleEn: "Personal Path Builder", route: "/account/growth/builder", roles: ["user"], description: "طراحی مسیر رشد شخصی کاربر", category: "user", sections: [], capabilities: ["user.growth"], aliases: ["ساخت مسیر", "طراح مسیر شخصی"], enabled: true },
  { id: "user.sessions", titleFa: "جلسات من", titleEn: "My Sessions", route: "/account/sessions", roles: ["user"], description: "رزرو و پیگیری جلسات کاربر با مشاور", category: "user", sections: ["user.sessions.booking", "user.sessions.list"], capabilities: ["user.sessions"], legacyKeys: ["sessions"], aliases: ["جلسات", "جلسه", "نوبت‌ها", "جلسات من", "sessions"], enabled: true },
  { id: "user.messages", titleFa: "پیام‌ها", titleEn: "Messages", route: "/account/messages", roles: ["user"], description: "پیام‌رسان کاربر با مشاور", category: "user", sections: [], capabilities: ["nav.user"], legacyKeys: ["messages"], aliases: ["پیام", "پیام‌ها", "چت", "گفتگو", "messages"], enabled: true },
  { id: "user.assistant", titleFa: "دستیار هوشمند (تمام‌صفحه)", titleEn: "Assistant Full Page", route: "/account/assistant", roles: ["user"], description: "نمای تمام‌صفحه همان گفت‌وگوی دستیار هوشمند", category: "user", sections: [], capabilities: [], aliases: ["دستیار", "صفحه دستیار"], enabled: true, dockHidden: true },
  { id: "user.progress", titleFa: "گزارش پیشرفت", titleEn: "Progress Report", route: "/account/progress", roles: ["user"], description: "گزارش مشارکت در تمرین‌ها و روند آزمون‌های کاربر", category: "user", sections: [], capabilities: ["user.growth", "user.results"], aliases: ["پیشرفت", "گزارش پیشرفت"], enabled: true },
  { id: "user.path_detail", titleFa: "جزئیات مسیر", titleEn: "Path Detail", route: "/account/paths/:pathId", roles: ["user"], description: "جزئیات یک مسیر بهبود استاندارد", category: "user", sections: [], capabilities: ["user.growth"], aliases: [], enabled: true },
  { id: "user.plan_detail", titleFa: "برنامه فعال", titleEn: "Plan Detail", route: "/account/plans/:planId", roles: ["user"], description: "مراحل و تمرین‌های برنامه فعال کاربر", category: "user", sections: [], capabilities: ["user.growth"], aliases: [], enabled: true },
  { id: "user.activity", titleFa: "اجرای تمرین", titleEn: "Activity", route: "/account/plans/:planId/activities/:activityId", roles: ["user"], description: "انجام و ثبت بازخورد یک تمرین", category: "user", sections: [], capabilities: ["user.growth"], aliases: [], enabled: true },
  { id: "user.counselor", titleFa: "مشاور و ارتباط", titleEn: "My Counselor", route: "/account/counselor", roles: ["user"], description: "مدیریت اتصال و رضایت‌نامه با مشاور", category: "user", sections: [], capabilities: ["user.sessions"], aliases: ["مشاور من", "ارتباط با مشاور", "رضایت‌نامه"], enabled: true },
  { id: "user.counselor_path", titleFa: "مسیر اختصاصی مشاور", titleEn: "Counselor Path", route: "/account/counselor/paths/:pathId", roles: ["user"], description: "مشاهده و انجام مسیر طراحی‌شده توسط مشاور", category: "user", sections: [], capabilities: ["user.growth"], aliases: [], enabled: true },

  // مشترک بین نقش‌های واردشده
  { id: "shared.profile", titleFa: "پروفایل و تنظیمات", titleEn: "Profile & Settings", route: "/account/profile", roles: ALL_AUTH, description: "تنظیمات حساب کاربری، زبان و امنیت", category: "shared", sections: [], capabilities: ["nav.shared"], legacyKeys: ["profile"], aliases: ["پروفایل", "تنظیمات", "حساب", "تنظیمات حساب", "profile"], enabled: true },
  { id: "shared.settings_classic", titleFa: "تنظیمات کلاسیک", titleEn: "Classic Settings", route: "/account/settings-classic", roles: ALL_AUTH, description: "صفحه تنظیمات قدیمی حساب", category: "shared", sections: [], capabilities: ["nav.shared"], aliases: [], enabled: true },
  { id: "shared.pro_apply", titleFa: "درخواست همکاری متخصص", titleEn: "Specialist Application", route: "/pro/apply", roles: ALL_AUTH, description: "ثبت و پیگیری مدارک صلاحیت حرفه‌ای روان‌شناس", category: "shared", sections: [], capabilities: ["nav.shared"], aliases: ["درخواست همکاری", "مدارک حرفه‌ای", "تأیید صلاحیت"], enabled: true },
  { id: "shared.support", titleFa: "پشتیبانی", titleEn: "Support", route: "/support", roles: ALL_AUTH, description: "مرکز تیکت‌ها و پشتیبانی کاربران", category: "shared", sections: [], capabilities: ["nav.shared"], legacyKeys: ["support"], aliases: ["پشتیبانی", "تیکت", "support"], enabled: true },
  { id: "shared.support_ticket", titleFa: "جزئیات تیکت", titleEn: "Support Ticket", route: "/support/:id", roles: ALL_AUTH, description: "گفت‌وگوی یک تیکت پشتیبانی", category: "shared", sections: [], capabilities: ["nav.shared"], aliases: [], enabled: true },

  // پنل روان‌شناس / مشاور
  { id: "pro.dashboard", titleFa: "داشبورد مشاور", titleEn: "Counselor Dashboard", route: "/pro", roles: ["psychologist"], description: "نمای لحظه‌ای آمار مراجعان، درخواست‌های جدید، جلسات پیش‌رو و پیگیری‌ها", category: "pro", sections: ["pro.dashboard.stats", "pro.dashboard.requests", "pro.dashboard.followups", "pro.dashboard.upcoming_sessions", "pro.dashboard.activities"], capabilities: ["pro.clients", "pro.sessions", "pro.paths", "pro.dashboard"], legacyKeys: ["dashboard", "pro_dashboard"], aliases: ["داشبورد مشاور", "داشبورد", "خانه", "پنل مشاور", "پنل متخصص"], enabled: true },
  { id: "pro.clients", titleFa: "مدیریت مراجعان", titleEn: "Client Management", route: "/pro/clients", roles: ["psychologist"], description: "فهرست، جست‌وجو، فیلتر و دعوت مراجعان مرتبط با مشاور", category: "pro", sections: ["pro.clients.invite", "pro.clients.filters", "pro.clients.list"], capabilities: ["pro.clients"], legacyKeys: ["clients", "pro_clients"], aliases: ["مراجعان", "مراجعین", "مراجعان من", "مدیریت مراجعان", "فهرست مراجعان", "clients"], enabled: true },
  { id: "pro.client_dossier", titleFa: "پرونده مراجع", titleEn: "Client Dossier", route: "/pro/clients/:relationshipId", roles: ["psychologist"], description: "پرونده کامل یک مراجع شامل رضایت‌نامه، مسیرها، آزمون‌ها، پیشرفت، یادداشت‌ها، جلسات و پیام‌ها", category: "pro", sections: ["pro.client_dossier.overview", "pro.client_dossier.paths", "pro.client_dossier.tests", "pro.client_dossier.progress", "pro.client_dossier.notes", "pro.client_dossier.sessions", "pro.client_dossier.messages"], capabilities: ["pro.clients", "pro.dossier", "pro.paths", "pro.sessions", "pro.exercises"], aliases: ["پرونده مراجع", "پرونده"], enabled: true },
  { id: "pro.path_builder", titleFa: "سازنده مسیر بهبود", titleEn: "Improvement Path Builder", route: "/pro/clients/:relationshipId/paths/:pathId", roles: ["psychologist"], description: "ویرایش مراحل، تمرین‌ها، زمان‌بندی و وضعیت انتشار مسیر بهبود مراجع", category: "pro", sections: ["pro.path_builder.meta", "pro.path_builder.steps", "pro.path_builder.events"], capabilities: ["pro.paths", "pro.exercises"], aliases: ["سازنده مسیر", "ویرایش مسیر"], enabled: true },
  { id: "pro.schedule", titleFa: "تقویم و نوبت‌ها", titleEn: "Schedule & Availability", route: "/pro/schedule", roles: ["psychologist"], description: "مدیریت زمان‌های آزاد، ثبت جلسه و صف درخواست‌های نوبت", category: "pro", sections: ["pro.schedule.availability", "pro.schedule.requests", "pro.schedule.create", "pro.schedule.list"], capabilities: ["pro.sessions"], legacyKeys: ["schedule", "pro_schedule"], aliases: ["تقویم", "نوبت‌دهی", "زمان‌های آزاد", "تقویم و نوبت‌ها", "schedule"], enabled: true },
  { id: "pro.sessions", titleFa: "مرکز جلسات", titleEn: "Sessions Center", route: "/pro/sessions", roles: ["psychologist"], description: "مدیریت متمرکز جلسات پیش‌رو، در انتظار تأیید و گذشته مراجعان", category: "pro", sections: ["pro.sessions.filters", "pro.sessions.list"], capabilities: ["pro.sessions"], legacyKeys: ["sessions", "pro_sessions"], aliases: ["مرکز جلسات", "جلسات", "جلسات من", "مدیریت جلسات", "جلسه", "sessions"], enabled: true },
  { id: "pro.messages", titleFa: "پیام‌های مشاور", titleEn: "Counselor Messages", route: "/pro/messages", roles: ["psychologist"], description: "پیام‌رسان مشاور با مراجعان دارای رضایت پیام‌رسانی", category: "pro", sections: [], capabilities: ["pro.clients"], legacyKeys: ["messages", "pro_messages"], aliases: ["پیام‌ها", "پیام", "گفتگو با مراجعان", "messages"], enabled: true },
  { id: "pro.messages_classic", titleFa: "پیام‌های کلاسیک", titleEn: "Classic Messages", route: "/pro/messages-classic", roles: ["psychologist"], description: "نمای کلاسیک پیام‌های مشاور", category: "pro", sections: [], capabilities: ["pro.clients"], aliases: [], enabled: true },
  { id: "pro.assistant", titleFa: "دستیار هوشمند مشاور", titleEn: "Counselor AI Assistant", route: "/pro/assistant", roles: ["psychologist"], description: "نمای تمام‌صفحه دستیار واحد مشاور و طراح مستقیم برنامه بهبود", category: "pro", sections: ["pro.assistant.chat", "pro.assistant.planner"], capabilities: ["pro.clients", "pro.sessions", "pro.paths", "pro.exercises", "pro.dossier"], legacyKeys: ["pro_assistant"], aliases: ["دستیار مشاور", "دستیار هوشمند مشاور", "طراح برنامه", "دستیار"], enabled: true, dockHidden: true },
  { id: "pro.profile", titleFa: "پروفایل حرفه‌ای", titleEn: "Professional Profile", route: "/pro/profile", roles: ["psychologist"], description: "ویرایش اطلاعات و تخصص‌های نمایش عمومی روان‌شناس", category: "pro", sections: [], capabilities: ["nav.pro"], legacyKeys: ["pro_profile"], aliases: ["پروفایل حرفه‌ای", "پروفایل متخصص", "پروفایل مشاور"], enabled: true },

  // پشتیبانی و مدیریت (سیاست مستقل)
  { id: "desk.queue", titleFa: "صف تیکت‌های پشتیبانی", titleEn: "Support Desk", route: "/desk", roles: ["support_specialist"], description: "میز کار متخصص پشتیبانی", category: "desk", sections: [], capabilities: [], aliases: ["میز پشتیبانی"], enabled: true, dockHidden: true },
  { id: "admin.root", titleFa: "پنل مدیریت", titleEn: "Admin Panel", route: "/admin/*", roles: ["admin"], description: "بخش مدیریت با سیاست دسترسی مستقل", category: "admin", sections: [], capabilities: [], aliases: [], enabled: true, dockHidden: true },
];

/* ───────────────────────── ۲) رجیستری بخش‌های صفحه ───────────────────────── */
export const SECTION_REGISTRY: SectionEntry[] = [
  { id: "pro.dashboard.stats", pageId: "pro.dashboard", titleFa: "آمار مراجعان و شاخص‌ها", titleEn: "Operational KPIs", description: "شمارنده‌های مراجعان فعال، مسیرها، تمرین‌ها و جلسات", roles: ["psychologist"], controlIds: [] },
  { id: "pro.dashboard.requests", pageId: "pro.dashboard", titleFa: "درخواست‌های جدید مراجعان", titleEn: "Pending Client Requests", description: "درخواست‌های ارتباط در انتظار تأیید یا رد", roles: ["psychologist"], controlIds: ["pro.dashboard.invite_btn"] },
  { id: "pro.dashboard.followups", pageId: "pro.dashboard", titleFa: "تمرین‌ها و موارد نیازمند پیگیری", titleEn: "Follow-ups", description: "پاسخ‌های بررسی‌نشده، پیام‌های جدید و تمرین‌های معوق", roles: ["psychologist"], controlIds: [] },
  { id: "pro.dashboard.upcoming_sessions", pageId: "pro.dashboard", titleFa: "جلسات پیش‌رو", titleEn: "Upcoming Sessions", description: "جلسات نزدیک و امروز مشاور", roles: ["psychologist"], controlIds: ["pro.dashboard.schedule_btn"] },
  { id: "pro.dashboard.activities", pageId: "pro.dashboard", titleFa: "فعالیت‌های اخیر", titleEn: "Recent Activities", description: "رویدادهای اخیر مسیرها و آزمون‌های مراجعان", roles: ["psychologist"], controlIds: [] },

  { id: "pro.clients.invite", pageId: "pro.clients", titleFa: "فرم دعوت مراجع", titleEn: "Invite Client Form", description: "ایجاد دعوت‌نامه با تعیین محدوده رضایت", roles: ["psychologist"], query: { invite: "1" }, controlIds: ["pro.clients.invite_toggle"] },
  { id: "pro.clients.filters", pageId: "pro.clients", titleFa: "جست‌وجو و فیلتر مراجعان", titleEn: "Client Filters", description: "جست‌وجوی نام و فیلتر وضعیت ارتباط", roles: ["psychologist"], controlIds: ["pro.clients.search_input", "pro.clients.status_filter"] },
  { id: "pro.clients.list", pageId: "pro.clients", titleFa: "فهرست پرونده‌ها", titleEn: "Clients List", description: "کارت‌های مراجعان متصل به مشاور", roles: ["psychologist"], controlIds: [] },

  { id: "pro.client_dossier.overview", pageId: "pro.client_dossier", titleFa: "پرونده و رضایت‌نامه", titleEn: "Overview & Consent", description: "اطلاعات پایه و وضعیت رضایت مراجع", roles: ["psychologist"], query: {}, controlIds: ["pro.dossier.tab.overview"] },
  { id: "pro.client_dossier.paths", pageId: "pro.client_dossier", titleFa: "مسیرهای بهبود", titleEn: "Improvement Paths", description: "مسیرهای اختصاصی و ساخت مسیر جدید", roles: ["psychologist"], query: { tab: "paths" }, controlIds: ["pro.dossier.tab.paths"] },
  { id: "pro.client_dossier.tests", pageId: "pro.client_dossier", titleFa: "آزمون‌ها و نتایج", titleEn: "Tests & Results", description: "اختصاص آزمون و مشاهده نتایج مجاز", roles: ["psychologist"], query: { tab: "tests" }, controlIds: ["pro.dossier.tab.tests"] },
  { id: "pro.client_dossier.progress", pageId: "pro.client_dossier", titleFa: "گزارش پیشرفت", titleEn: "Progress Report", description: "مشارکت در تمرین‌ها، روند آزمون‌ها و خوداظهاری", roles: ["psychologist"], query: { tab: "progress" }, controlIds: ["pro.dossier.tab.progress"] },
  { id: "pro.client_dossier.notes", pageId: "pro.client_dossier", titleFa: "یادداشت‌های خصوصی", titleEn: "Private Notes", description: "یادداشت‌های محرمانه بالینی مشاور (در Context مدل ارسال نمی‌شود)", roles: ["psychologist"], query: { tab: "notes" }, controlIds: ["pro.dossier.tab.notes"] },
  { id: "pro.client_dossier.sessions", pageId: "pro.client_dossier", titleFa: "جلسات مراجع", titleEn: "Client Sessions", description: "ثبت و مدیریت جلسات همین مراجع", roles: ["psychologist"], query: { tab: "sessions" }, controlIds: ["pro.dossier.tab.sessions"] },
  { id: "pro.client_dossier.messages", pageId: "pro.client_dossier", titleFa: "پیام‌های مراجع", titleEn: "Client Messages", description: "گفت‌وگوی مستقیم با مراجع", roles: ["psychologist"], query: { tab: "messages" }, controlIds: ["pro.dossier.tab.messages"] },

  { id: "pro.path_builder.meta", pageId: "pro.path_builder", titleFa: "مشخصات مسیر", titleEn: "Path Metadata", description: "عنوان، هدف و وضعیت انتشار مسیر", roles: ["psychologist"], controlIds: [] },
  { id: "pro.path_builder.steps", pageId: "pro.path_builder", titleFa: "مراحل و تمرین‌ها", titleEn: "Steps & Exercises", description: "ویرایش ترتیب و محتوای مراحل و تمرین‌ها", roles: ["psychologist"], controlIds: [] },
  { id: "pro.path_builder.events", pageId: "pro.path_builder", titleFa: "تاریخچه رویدادهای مسیر", titleEn: "Path Events", description: "گزارش تغییرات و فعالیت‌های مسیر", roles: ["psychologist"], controlIds: [] },

  { id: "pro.sessions.filters", pageId: "pro.sessions", titleFa: "پالایش جلسات", titleEn: "Session Filters", description: "تب‌های همه، آینده، در انتظار و گذشته", roles: ["psychologist"], controlIds: ["pro.sessions.filter.all", "pro.sessions.filter.upcoming", "pro.sessions.filter.requested", "pro.sessions.filter.past"] },
  { id: "pro.sessions.list", pageId: "pro.sessions", titleFa: "فهرست جلسات", titleEn: "Sessions List", description: "کارت‌های جلسات و عملیات تأیید/رد/لغو/جایگزین", roles: ["psychologist"], controlIds: [] },

  { id: "pro.schedule.availability", pageId: "pro.schedule", titleFa: "زمان‌های آزاد من", titleEn: "Availability Slots", description: "تعریف بازه‌های هفتگی و تاریخ‌های خاص", roles: ["psychologist"], controlIds: [] },
  { id: "pro.schedule.requests", pageId: "pro.schedule", titleFa: "درخواست‌های نوبت", titleEn: "Pending Session Requests", description: "صف درخواست‌های نوبت در انتظار تأیید", roles: ["psychologist"], controlIds: [] },
  { id: "pro.schedule.create", pageId: "pro.schedule", titleFa: "ثبت جلسه جدید", titleEn: "Create Session", description: "فرم ثبت مستقیم جلسه برای مراجع فعال", roles: ["psychologist"], controlIds: [] },
  { id: "pro.schedule.list", pageId: "pro.schedule", titleFa: "تاریخچه و تقویم جلسات", titleEn: "Sessions History", description: "لیست کامل جلسات با فیلتر وضعیت", roles: ["psychologist"], controlIds: ["pro.schedule.status_filter"] },

  { id: "pro.assistant.chat", pageId: "pro.assistant", titleFa: "گفت‌وگوی هوشمند مشاور", titleEn: "Unified Chat", description: "همان نشست چت دستیار شناور در نمای تمام‌صفحه", roles: ["psychologist"], controlIds: [] },
  { id: "pro.assistant.planner", pageId: "pro.assistant", titleFa: "طراح مستقیم برنامه بهبود", titleEn: "Direct Plan Designer", description: "فرم ساختاریافته تولید و ویرایش پیش‌نویس مسیر بهبود", roles: ["psychologist"], controlIds: [] },

  { id: "user.dashboard.overview", pageId: "user.dashboard", titleFa: "خلاصه وضعیت کاربر", titleEn: "User Overview", description: "خلاصه آزمون‌ها، مسیر رشد و جلسات", roles: ["user"], controlIds: [] },
  { id: "user.growth.active", pageId: "user.growth", titleFa: "برنامه و تمرین‌های فعال", titleEn: "Active Growth Plan", description: "تمرین‌های روزانه و مراحل مسیر رشد", roles: ["user"], controlIds: [] },
  { id: "user.sessions.booking", pageId: "user.sessions", titleFa: "رزرو نوبت جدید", titleEn: "Book Session", description: "انتخاب مشاور و زمان آزاد برای درخواست جلسه", roles: ["user"], controlIds: [] },
  { id: "user.sessions.list", pageId: "user.sessions", titleFa: "فهرست جلسات من", titleEn: "My Sessions List", description: "جلسات آینده و گذشته کاربر", roles: ["user"], controlIds: [] },
  { id: "public.tests.list", pageId: "public.tests", titleFa: "فهرست آزمون‌ها", titleEn: "Tests Catalog", description: "آزمون‌های منتشرشده و قابل جست‌وجو", roles: ALL_PUBLIC, controlIds: [] },
];

/* ───────────────────────── ۳) رجیستری کنترل‌ها ───────────────────────── */
export const CONTROL_REGISTRY: ControlEntry[] = [
  { id: "pro.dashboard.invite_btn", pageId: "pro.dashboard", titleFa: "افزودن / دعوت مراجع", titleEn: "Invite Client", roles: ["psychologist"], kind: "link", description: "بازکردن فرم دعوت مراجع جدید", actionId: "open_section", enabledWhen: "proVerified", sensitivity: "low", semanticId: "pro.dashboard.invite_btn" },
  { id: "pro.dashboard.schedule_btn", pageId: "pro.dashboard", titleFa: "تقویم و نوبت‌ها", titleEn: "Open Schedule", roles: ["psychologist"], kind: "link", description: "رفتن به صفحه تقویم و نوبت‌ها", actionId: "open_page", enabledWhen: "proVerified", sensitivity: "low", semanticId: "pro.dashboard.schedule_btn" },

  { id: "pro.clients.invite_toggle", pageId: "pro.clients", sectionId: "pro.clients.invite", titleFa: "باز/بستن فرم دعوت", titleEn: "Toggle Invite Form", roles: ["psychologist"], kind: "button", description: "نمایش یا بستن فرم دعوت مراجع", enabledWhen: "proVerified", sensitivity: "low", semanticId: "pro.clients.invite_toggle" },
  { id: "pro.clients.search_input", pageId: "pro.clients", sectionId: "pro.clients.filters", titleFa: "جست‌وجوی مراجعان", titleEn: "Search Clients", roles: ["psychologist"], kind: "search", description: "فیلتر فهرست مراجعان با نام یا برچسب", actionId: "search_pro_clients", enabledWhen: "proVerified", sensitivity: "low", semanticId: "pro.clients.search_input" },
  { id: "pro.clients.status_filter", pageId: "pro.clients", sectionId: "pro.clients.filters", titleFa: "فیلتر وضعیت مراجع", titleEn: "Client Status Filter", roles: ["psychologist"], kind: "filter", description: "فیلتر بر اساس فعال، درخواست، دعوت‌شده یا بایگانی", actionId: "list_pro_clients", enabledWhen: "proVerified", sensitivity: "low", semanticId: "pro.clients.status_filter" },

  { id: "pro.dossier.tab.overview", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.overview", titleFa: "تب پرونده و رضایت‌نامه", titleEn: "Overview Tab", roles: ["psychologist"], kind: "tab", description: "نمایش اطلاعات پایه و رضایت‌نامه", actionId: "open_section", sensitivity: "low", semanticId: "pro.dossier.tab.overview" },
  { id: "pro.dossier.tab.paths", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.paths", titleFa: "تب مسیرهای بهبود", titleEn: "Paths Tab", roles: ["psychologist"], kind: "tab", description: "نمایش مسیرهای بهبود مراجع", actionId: "open_section", sensitivity: "low", semanticId: "pro.dossier.tab.paths" },
  { id: "pro.dossier.tab.tests", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.tests", titleFa: "تب آزمون‌ها و نتایج", titleEn: "Tests Tab", roles: ["psychologist"], kind: "tab", description: "نمایش آزمون‌های اختصاص‌یافته و نتایج مجاز", actionId: "open_section", sensitivity: "low", semanticId: "pro.dossier.tab.tests" },
  { id: "pro.dossier.tab.progress", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.progress", titleFa: "تب گزارش پیشرفت", titleEn: "Progress Tab", roles: ["psychologist"], kind: "tab", description: "نمایش گزارش مشارکت و روند", actionId: "open_section", sensitivity: "low", semanticId: "pro.dossier.tab.progress" },
  { id: "pro.dossier.tab.notes", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.notes", titleFa: "تب یادداشت‌های خصوصی", titleEn: "Notes Tab", roles: ["psychologist"], kind: "tab", description: "نمایش یادداشت‌های محرمانه مشاور", actionId: "open_section", sensitivity: "medium", semanticId: "pro.dossier.tab.notes" },
  { id: "pro.dossier.tab.sessions", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.sessions", titleFa: "تب جلسات", titleEn: "Sessions Tab", roles: ["psychologist"], kind: "tab", description: "نمایش و ثبت جلسات مراجع", actionId: "open_section", sensitivity: "low", semanticId: "pro.dossier.tab.sessions" },
  { id: "pro.dossier.tab.messages", pageId: "pro.client_dossier", sectionId: "pro.client_dossier.messages", titleFa: "تب پیام‌ها", titleEn: "Messages Tab", roles: ["psychologist"], kind: "tab", description: "نمایش گفت‌وگو با مراجع", actionId: "open_section", sensitivity: "low", semanticId: "pro.dossier.tab.messages" },

  { id: "pro.sessions.filter.all", pageId: "pro.sessions", sectionId: "pro.sessions.filters", titleFa: "همه جلسات", titleEn: "All Sessions", roles: ["psychologist"], kind: "tab", description: "نمایش تمام جلسات", actionId: "list_pro_sessions", sensitivity: "low", semanticId: "pro.sessions.filter.all" },
  { id: "pro.sessions.filter.upcoming", pageId: "pro.sessions", sectionId: "pro.sessions.filters", titleFa: "جلسات آینده", titleEn: "Upcoming Sessions", roles: ["psychologist"], kind: "tab", description: "نمایش جلسات پیش‌رو", actionId: "list_pro_sessions", sensitivity: "low", semanticId: "pro.sessions.filter.upcoming" },
  { id: "pro.sessions.filter.requested", pageId: "pro.sessions", sectionId: "pro.sessions.filters", titleFa: "جلسات در انتظار", titleEn: "Pending Sessions", roles: ["psychologist"], kind: "tab", description: "نمایش جلسات در انتظار تأیید", actionId: "list_pro_sessions", sensitivity: "low", semanticId: "pro.sessions.filter.requested" },
  { id: "pro.sessions.filter.past", pageId: "pro.sessions", sectionId: "pro.sessions.filters", titleFa: "جلسات گذشته", titleEn: "Past Sessions", roles: ["psychologist"], kind: "tab", description: "نمایش جلسات گذشته", actionId: "list_pro_sessions", sensitivity: "low", semanticId: "pro.sessions.filter.past" },

  { id: "pro.schedule.status_filter", pageId: "pro.schedule", sectionId: "pro.schedule.list", titleFa: "فیلتر وضعیت جلسات", titleEn: "Schedule Status Filter", roles: ["psychologist"], kind: "filter", description: "فیلتر جلسات تقویم بر اساس وضعیت", actionId: "list_pro_sessions", sensitivity: "low", semanticId: "pro.schedule.status_filter" },
];

/* ───────────────────────── ۴) رجیستری عملیات (قراردادها) ───────────────────────── */
const R_ALL: AssistantRole[] = ["guest", "user", "psychologist"];
const R_AUTH: AssistantRole[] = ["user", "psychologist"];
const R_USER: AssistantRole[] = ["user"];
const R_PRO: AssistantRole[] = ["psychologist"];

export const ACTION_REGISTRY: ActionContract[] = [
  // عمومی (قطعی)
  { id: "search_tests", titleFa: "جست‌وجوی آزمون‌ها", description: "جست‌وجوی آزمون‌های منتشرشده بر اساس کلیدواژه", roles: R_ALL, category: "deterministic", inputs: [{ name: "query", type: "string", description: "کلیدواژه", maxLength: 160 }], outputType: "list<Test>", sensitivity: "public", requiresConfirmation: false, errorHandling: "نمایش خطای جست‌وجو بدون تغییر تاریخچه", idempotent: true, executor: "public", progressLabel: "در حال جست‌وجوی آزمون‌ها…" },
  { id: "open_test", titleFa: "بازکردن آزمون", description: "هدایت به صفحه جزئیات یک آزمون منتشرشده", roles: R_ALL, category: "deterministic", inputs: [{ name: "slug", type: "string", required: true, description: "slug آزمون", minLength: 1, maxLength: 120 }], outputType: "navigation", sensitivity: "public", requiresConfirmation: false, errorHandling: "اعلام صادقانه در صورت نبود آزمون", idempotent: true, executor: "public" },
  { id: "search_articles", titleFa: "جست‌وجوی مقالات", description: "جست‌وجوی مقالات علمی منتشرشده", roles: R_ALL, category: "deterministic", inputs: [{ name: "query", type: "string", description: "کلیدواژه", maxLength: 160 }], outputType: "list<Article>", sensitivity: "public", requiresConfirmation: false, errorHandling: "نمایش خطای جست‌وجو", idempotent: true, executor: "public", progressLabel: "در حال جست‌وجوی مقالات…" },
  { id: "search_books", titleFa: "جست‌وجوی کتاب‌ها", description: "جست‌وجوی کتاب‌ها و منابع منتشرشده", roles: R_ALL, category: "deterministic", inputs: [{ name: "query", type: "string", description: "کلیدواژه", maxLength: 160 }], outputType: "list<Book>", sensitivity: "public", requiresConfirmation: false, errorHandling: "نمایش خطای جست‌وجو", idempotent: true, executor: "public", progressLabel: "در حال جست‌وجوی کتاب‌ها…" },
  { id: "search_magazines", titleFa: "جست‌وجوی مجلات", description: "جست‌وجوی شماره‌های منتشرشده مجله", roles: R_ALL, category: "deterministic", inputs: [{ name: "query", type: "string", description: "کلیدواژه", maxLength: 160 }], outputType: "list<Magazine>", sensitivity: "public", requiresConfirmation: false, errorHandling: "نمایش خطای جست‌وجو", idempotent: true, executor: "public", progressLabel: "در حال جست‌وجوی مجلات…" },
  { id: "search_psychologists", titleFa: "جست‌وجوی متخصصان", description: "جست‌وجوی روان‌شناسان تأییدشده", roles: R_ALL, category: "deterministic", inputs: [{ name: "query", type: "string", description: "نام یا حوزه", maxLength: 160 }], outputType: "list<Psychologist>", sensitivity: "public", requiresConfirmation: false, errorHandling: "نمایش خطای جست‌وجو", idempotent: true, executor: "public", progressLabel: "در حال جست‌وجوی متخصصان…" },
  { id: "compare_psychologists", titleFa: "مقایسه متخصصان", description: "مقایسه چند متخصص تأییدشده بر اساس داده واقعی", roles: R_ALL, category: "deterministic", inputs: [{ name: "ids", type: "string[]", required: true, description: "شناسه‌ها" }], outputType: "list<Psychologist>", sensitivity: "public", requiresConfirmation: false, errorHandling: "بررسی وجود شناسه‌ها", idempotent: true, executor: "public" },
  { id: "open_page", titleFa: "بازکردن صفحه", description: "هدایت نقش‌محور به یکی از صفحات ثبت‌شده و مجاز سایت", roles: R_ALL, category: "deterministic", inputs: [{ name: "page", type: "string", required: true, description: "شناسه صفحه یا کلید کوتاه" }], outputType: "navigation", sensitivity: "public", requiresConfirmation: false, errorHandling: "رد مسیر غیرمجاز بر اساس نقش", idempotent: true, executor: "navigation" },
  { id: "open_section", titleFa: "بازکردن بخش صفحه", description: "هدایت و فوکوس روی بخش یا تب معنایی یک صفحه", roles: R_AUTH, category: "deterministic", inputs: [{ name: "section_id", type: "string", required: true, description: "شناسه پایدار بخش" }, { name: "relationship_id", type: "uuid", description: "شناسه پرونده (در صورت نیاز)" }], outputType: "navigation", sensitivity: "low", requiresConfirmation: false, errorHandling: "بررسی وجود بخش و نقش مجاز", idempotent: true, executor: "navigation" },
  { id: "submit_content_request", titleFa: "ثبت پیشنهاد محتوا", description: "ثبت درخواست افزودن آزمون، کتاب، مقاله یا مجله جدید", roles: R_AUTH, category: "mutation", inputs: [{ name: "title", type: "string", required: true, description: "عنوان", minLength: 2, maxLength: 160 }, { name: "kind", type: "enum", required: true, description: "نوع", enumValues: ["test", "book", "article", "magazine"] }], outputType: "info", sensitivity: "medium", requiresConfirmation: true, errorHandling: "اعلام خطا یا فعال‌نبودن جدول", idempotent: false, executor: "public", progressLabel: "در حال ثبت پیشنهاد…" },

  // اختصاصی کاربر عادی
  { id: "my_test_results", titleFa: "نتایج آزمون‌های من", description: "نمایش نتایج آزمون‌های تکمیل‌شده خود کاربر", roles: R_USER, category: "deterministic", inputs: [], outputType: "list<TestResult>", sensitivity: "low", requiresConfirmation: false, errorHandling: "نمایش خطای دریافت نتایج", idempotent: true, executor: "user", progressLabel: "در حال دریافت نتایج…" },
  { id: "growth_overview", titleFa: "خلاصه مسیر رشد من", description: "نمایش برنامه فعال و درصد تکمیل فعالیت‌های کاربر", roles: R_USER, category: "deterministic", inputs: [], outputType: "list<Plan>", sensitivity: "low", requiresConfirmation: false, errorHandling: "نمایش خطای RPC", idempotent: true, executor: "user", progressLabel: "در حال دریافت مسیر رشد…" },
  { id: "active_exercises", titleFa: "تمرین‌های فعال من", description: "فهرست تمرین‌های امروز و معوق کاربر", roles: R_USER, category: "deterministic", inputs: [], outputType: "list<Activity>", sensitivity: "low", requiresConfirmation: false, errorHandling: "نمایش خطای RPC", idempotent: true, executor: "user", progressLabel: "در حال دریافت تمرین‌ها…" },
  { id: "submit_exercise_feedback", titleFa: "ثبت انجام و بازخورد تمرین", description: "ثبت تکمیل فعالیت برنامه کاربر", roles: R_USER, category: "mutation", inputs: [{ name: "activity_id", type: "uuid", required: true, description: "شناسه فعالیت" }, { name: "note", type: "string", description: "بازخورد", maxLength: 1000 }], outputType: "info", sensitivity: "medium", requiresConfirmation: true, errorHandling: "عدم اعلام موفقیت در صورت خطای RPC", idempotent: false, executor: "user", progressLabel: "در حال ثبت بازخورد…" },
  { id: "available_slots", titleFa: "زمان‌های آزاد مشاور", description: "دریافت نوبت‌های آزاد مشاور متصل به کاربر", roles: R_USER, category: "deterministic", inputs: [{ name: "relationship_id", type: "uuid", description: "شناسه ارتباط" }], outputType: "list<Slot>", sensitivity: "low", requiresConfirmation: false, errorHandling: "اعلام نبود مشاور فعال یا نبود نوبت", idempotent: true, executor: "user", progressLabel: "در حال دریافت زمان‌های آزاد…" },
  { id: "my_sessions", titleFa: "جلسات من", description: "نمایش جلسات آینده و گذشته کاربر", roles: R_USER, category: "deterministic", inputs: [], outputType: "list<Session>", sensitivity: "low", requiresConfirmation: false, errorHandling: "نمایش خطای RPC", idempotent: true, executor: "user", progressLabel: "در حال دریافت جلسات…" },
  { id: "request_session", titleFa: "ثبت درخواست جلسه", description: "ارسال درخواست رزرو نوبت برای مشاور", roles: R_USER, category: "mutation", inputs: [{ name: "relationship_id", type: "uuid", required: true, description: "شناسه ارتباط" }, { name: "scheduled_at", type: "iso_date", required: true, description: "زمان ISO" }, { name: "mode", type: "enum", required: true, description: "نوع جلسه", enumValues: ["online", "in_person", "phone"] }, { name: "note", type: "string", description: "توضیح", maxLength: 300 }], outputType: "info", sensitivity: "high", requiresConfirmation: true, errorHandling: "تشخیص خطای تداخل زمانی", idempotent: false, executor: "user", progressLabel: "در حال ثبت درخواست جلسه…" },
  { id: "cancel_session", titleFa: "لغو جلسه", description: "لغو جلسه توسط کاربر", roles: R_USER, category: "mutation", inputs: [{ name: "session_id", type: "uuid", required: true, description: "شناسه جلسه" }], outputType: "info", sensitivity: "high", requiresConfirmation: true, errorHandling: "نمایش خطای واقعی سرور", idempotent: false, executor: "user", progressLabel: "در حال لغو جلسه…" },
  { id: "respond_alternative", titleFa: "پاسخ به زمان جایگزین", description: "پذیرش یا رد زمان جایگزین پیشنهادی مشاور", roles: R_USER, category: "mutation", inputs: [{ name: "session_id", type: "uuid", required: true, description: "شناسه جلسه" }, { name: "accept", type: "boolean", required: true, description: "پذیرش؟" }], outputType: "info", sensitivity: "high", requiresConfirmation: true, errorHandling: "نمایش خطای واقعی سرور", idempotent: false, executor: "user", progressLabel: "در حال ثبت پاسخ…" },

  // اختصاصی مشاور (قطعی، AI و تغییردهنده)
  { id: "pro_dashboard_summary", titleFa: "خلاصه داشبورد مشاور", description: "نمای کلی آمار عملیاتی، درخواست‌ها و پیگیری‌های مشاور", roles: R_PRO, category: "deterministic", inputs: [], outputType: "list<Summary>", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "بررسی صلاحیت و خطای RPC", idempotent: true, executor: "pro", progressLabel: "در حال دریافت خلاصه داشبورد…" },
  { id: "list_pro_clients", titleFa: "فهرست مراجعان مشاور", description: "نمایش مراجعان مرتبط با مشاور با فیلتر وضعیت", roles: R_PRO, category: "deterministic", inputs: [{ name: "status", type: "string", description: "فیلتر وضعیت ارتباط", maxLength: 40 }], outputType: "list<Client>", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "فقط مراجعان خود مشاور (کنترل در RPC)", idempotent: true, executor: "pro", progressLabel: "در حال دریافت فهرست مراجعان…" },
  { id: "search_pro_clients", titleFa: "جست‌وجوی مراجع", description: "جست‌وجوی مراجع با نام، برچسب یا شناسه مجاز و رفع ابهام در موارد هم‌نام", roles: R_PRO, category: "deterministic", inputs: [{ name: "query", type: "string", required: true, description: "نام یا شناسه", minLength: 1, maxLength: 120 }, { name: "status", type: "string", description: "فیلتر وضعیت" }, { name: "open_if_single", type: "boolean", description: "بازکردن خلاصه پرونده در صورت یک نتیجه" }, { name: "select_if_single", type: "boolean", description: "انتخاب مراجع در صورت یک نتیجه" }], outputType: "list<Client>|client_picker|dossier_summary", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "در صورت چند نتیجه، درخواست انتخاب صریح", idempotent: true, executor: "pro", progressLabel: "در حال جست‌وجوی مراجع…" },
  { id: "select_pro_client", titleFa: "انتخاب مراجع فعال", description: "تعیین یک مراجع مجاز به‌عنوان مراجع فعال گفتگو پس از بررسی دسترسی در سرور", roles: R_PRO, category: "deterministic", inputs: [{ name: "relationship_id", type: "uuid", required: true, description: "شناسه ارتباط مراجع" }], outputType: "info|dossier_summary", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "رد پرونده غیرمجاز یا متعلق به مشاور دیگر", idempotent: true, executor: "pro", progressLabel: "در حال بررسی دسترسی مراجع…" },
  { id: "clear_selected_client", titleFa: "پاک‌کردن مراجع فعال", description: "حذف انتخاب دستی مراجع از زمینه گفتگو", roles: R_PRO, category: "deterministic", inputs: [], outputType: "info", sensitivity: "low", requiresConfirmation: false, errorHandling: "بدون خطای خارجی", idempotent: true, executor: "pro" },
  { id: "get_selected_client_context", titleFa: "وضعیت مراجع انتخاب‌شده", description: "نمایش اطلاعات پایه و رضایت‌های مراجع فعال بدون افشای خودکار سایر مراجعان", roles: R_PRO, category: "deterministic", inputs: [], outputType: "info|dossier_summary", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "اگر مراجعی انتخاب نشده، درخواست انتخاب", idempotent: true, executor: "pro" },
  { id: "list_client_requests", titleFa: "درخواست‌های ارتباط مراجعان", description: "نمایش درخواست‌های ارتباط جدید در انتظار تأیید مشاور", roles: R_PRO, category: "deterministic", inputs: [], outputType: "list<ClientRequest>", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "فقط درخواست‌های خود مشاور", idempotent: true, executor: "pro", progressLabel: "در حال دریافت درخواست‌های ارتباط…" },
  { id: "respond_client_request", titleFa: "پاسخ به درخواست ارتباط", description: "تأیید یا رد درخواست ارتباط مراجع", roles: R_PRO, category: "mutation", inputs: [{ name: "relationship_id", type: "uuid", required: true, description: "شناسه درخواست" }, { name: "accept", type: "boolean", required: true, description: "تأیید یا رد" }, { name: "note", type: "string", description: "دلیل رد (اختیاری)", maxLength: 500 }, { name: "client_name", type: "string", description: "نام نمایشی برای کارت تأیید", maxLength: 120 }], outputType: "info", sensitivity: "high", requiresConfirmation: true, requiresVerifiedPro: true, errorHandling: "بررسی مالکیت و وضعیت در RPC + قفل تکرار", idempotent: false, executor: "pro", progressLabel: "در حال ثبت پاسخ درخواست…" },
  { id: "list_pro_sessions", titleFa: "فهرست جلسات مشاور", description: "نمایش جلسات امروز، پیش‌رو، در انتظار تأیید یا گذشته با امکان جست‌وجو", roles: R_PRO, category: "deterministic", inputs: [{ name: "filter", type: "enum", description: "بازه/وضعیت", enumValues: ["all", "today", "upcoming", "requested", "past"] }, { name: "query", type: "string", description: "نام مراجع", maxLength: 120 }, { name: "date", type: "string", description: "تاریخ YYYY-MM-DD", maxLength: 10 }, { name: "relationship_id", type: "uuid", description: "فیلتر روی یک مراجع" }, { name: "use_selected_client", type: "boolean", description: "استفاده از مراجع فعال" }], outputType: "list<Session>", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "فقط جلسات خود مشاور (کنترل در RPC)", idempotent: true, executor: "pro", progressLabel: "در حال دریافت جلسات…" },
  { id: "get_session_details", titleFa: "جزئیات جلسه", description: "نمایش جزئیات کامل و عملیات مجاز یک جلسه", roles: R_PRO, category: "deterministic", inputs: [{ name: "session_id", type: "uuid", required: true, description: "شناسه جلسه" }], outputType: "list<Session>", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "اعلام نبود جلسه یا عدم مالکیت", idempotent: true, executor: "pro", progressLabel: "در حال دریافت جزئیات جلسه…" },
  { id: "respond_session_request", titleFa: "تغییر وضعیت جلسه", description: "تأیید، رد، لغو، ثبت برگزاری یا عدم حضور جلسه", roles: R_PRO, category: "mutation", inputs: [{ name: "session_id", type: "uuid", required: true, description: "شناسه جلسه" }, { name: "action", type: "enum", required: true, description: "نوع عملیات", enumValues: ["confirm", "reject", "cancel", "complete", "no_show"] }, { name: "reason", type: "string", description: "توضیح/دلیل", maxLength: 400 }, { name: "session_label", type: "string", description: "عنوان برای کارت تأیید", maxLength: 200 }], outputType: "info", sensitivity: "high", requiresConfirmation: true, requiresVerifiedPro: true, errorHandling: "تشخیص تداخل، بررسی مالکیت و Scope جلسات در RPC", idempotent: false, executor: "pro", progressLabel: "در حال به‌روزرسانی جلسه…" },
  { id: "open_alternative_session_form", titleFa: "فرم پیشنهاد زمان جایگزین", description: "نمایش فرم انتخاب تاریخ و ساعت جایگزین در چت", roles: R_PRO, category: "deterministic", inputs: [{ name: "session_id", type: "uuid", required: true, description: "شناسه جلسه" }, { name: "client_name", type: "string", description: "نام مراجع" }, { name: "session_title", type: "string", description: "عنوان جلسه" }, { name: "current_scheduled_at", type: "string", description: "زمان فعلی" }], outputType: "session_alt_form", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "نمایش فرم محلی", idempotent: true, executor: "ui" },
  { id: "propose_alternative_session", titleFa: "پیشنهاد زمان جایگزین جلسه", description: "ارسال زمان جایگزین برای جلسه در انتظار یا تأییدشده", roles: R_PRO, category: "mutation", inputs: [{ name: "session_id", type: "uuid", required: true, description: "شناسه جلسه" }, { name: "new_at", type: "iso_date", required: true, description: "زمان جایگزین ISO (حداقل ۱ ساعت بعد)" }, { name: "note", type: "string", description: "توضیح", maxLength: 300 }, { name: "session_label", type: "string", description: "عنوان برای کارت تأیید", maxLength: 200 }], outputType: "info", sensitivity: "high", requiresConfirmation: true, requiresVerifiedPro: true, errorHandling: "اعتبارسنجی زمان و بررسی مالکیت در RPC", idempotent: false, executor: "pro", progressLabel: "در حال ارسال پیشنهاد زمان جایگزین…" },
  { id: "get_client_dossier_summary", titleFa: "خلاصه پرونده مراجع", description: "نمایش خلاصه مجاز پرونده، رضایت‌نامه، مسیرها و جلسه بعدی مراجع", roles: R_PRO, category: "deterministic", inputs: [{ name: "relationship_id", type: "uuid", description: "شناسه ارتباط (یا مراجع فعال)" }], outputType: "dossier_summary", sensitivity: "medium", requiresConfirmation: false, requiresSelectedClient: true, requiresVerifiedPro: true, errorHandling: "هرگز یادداشت خصوصی به مدل فرستاده نمی‌شود", idempotent: true, executor: "pro", progressLabel: "در حال دریافت خلاصه پرونده…" },
  { id: "get_client_test_results", titleFa: "نتایج آزمون مراجع", description: "مشاهده نتایج مجاز و تاریخچه ارزیابی مراجع (با رعایت view_tests و ai_summary)", roles: R_PRO, category: "deterministic", inputs: [{ name: "relationship_id", type: "uuid", description: "شناسه ارتباط (یا مراجع فعال)" }], outputType: "list<TestResult>", sensitivity: "medium", requiresConfirmation: false, requiresSelectedClient: true, requiresVerifiedPro: true, requiredScopes: ["view_tests"], errorHandling: "رد در نبود رضایت view_tests؛ حذف نمرات از داده مدل در نبود ai_summary", idempotent: true, executor: "pro", progressLabel: "در حال دریافت نتایج آزمون مراجع…" },
  { id: "list_client_exercises", titleFa: "تمرین‌های مراجع", description: "نمایش تمرین‌های اختصاص‌یافته، وضعیت انجام، معوق‌ها و آمار مشارکت (مجزا از نتیجه روان‌شناختی)", roles: R_PRO, category: "deterministic", inputs: [{ name: "relationship_id", type: "uuid", description: "شناسه ارتباط (یا مراجع فعال)" }, { name: "path_id", type: "uuid", description: "مسیر مشخص (اختیاری)" }, { name: "filter", type: "enum", description: "فیلتر", enumValues: ["all", "overdue", "pending", "completed"] }], outputType: "list<Exercise>", sensitivity: "low", requiresConfirmation: false, requiresSelectedClient: true, requiresVerifiedPro: true, requiredScopes: ["manage_paths"], errorHandling: "تفکیک صریح مشارکت از تغییر وضعیت روان‌شناختی", idempotent: true, executor: "pro", progressLabel: "در حال دریافت تمرین‌های مراجع…" },
  { id: "add_path_exercise", titleFa: "افزودن تمرین به مسیر ذخیره‌شده", description: "افزودن یک تمرین جدید به یکی از مراحل مسیر مراجع", roles: R_PRO, category: "mutation", inputs: [{ name: "step_id", type: "uuid", required: true, description: "شناسه مرحله" }, { name: "title", type: "string", required: true, description: "عنوان تمرین", minLength: 2, maxLength: 180 }, { name: "instructions", type: "string", required: true, description: "دستورالعمل", minLength: 2, maxLength: 1500 }, { name: "exercise_type", type: "enum", description: "نوع", enumValues: ["reflection", "checklist", "rating", "practice", "reading"] }, { name: "duration_minutes", type: "number", description: "مدت (دقیقه)" }, { name: "due_date", type: "string", description: "مهلت YYYY-MM-DD" }, { name: "recurrence", type: "enum", description: "تکرار", enumValues: ["none", "daily", "weekly"] }], outputType: "info", sensitivity: "medium", requiresConfirmation: true, requiresVerifiedPro: true, requiredScopes: ["manage_paths"], errorHandling: "بررسی مالکیت و Scope مسیر در RPC", idempotent: false, executor: "pro", progressLabel: "در حال افزودن تمرین…" },
  { id: "update_path_exercise", titleFa: "ویرایش تمرین مسیر", description: "ویرایش عنوان، دستورالعمل، وضعیت یا زمان‌بندی یک تمرین موجود با حفظ سایر فیلدها", roles: R_PRO, category: "mutation", inputs: [{ name: "path_id", type: "uuid", required: true, description: "شناسه مسیر" }, { name: "exercise_id", type: "uuid", required: true, description: "شناسه تمرین" }, { name: "title", type: "string", description: "عنوان جدید", maxLength: 180 }, { name: "instructions", type: "string", description: "دستورالعمل جدید", maxLength: 1500 }, { name: "start_date", type: "string", description: "تاریخ شروع YYYY-MM-DD" }, { name: "due_date", type: "string", description: "مهلت YYYY-MM-DD" }, { name: "recurrence", type: "enum", description: "تکرار", enumValues: ["none", "daily", "weekly"] }, { name: "duration_minutes", type: "number", description: "مدت" }, { name: "status", type: "enum", description: "وضعیت", enumValues: ["pending", "in_progress", "completed", "needs_revision", "skipped", "archived"] }], outputType: "info", sensitivity: "medium", requiresConfirmation: true, requiresVerifiedPro: true, requiredScopes: ["manage_paths"], errorHandling: "بارگذاری نسخه فعلی قبل از ذخیره برای جلوگیری از پاک‌شدن فیلدها", idempotent: false, executor: "pro", progressLabel: "در حال ویرایش تمرین…" },
  { id: "generate_improvement_path", titleFa: "تولید پیش‌نویس برنامه بهبود (AI)", description: "تولید پیش‌نویس قابل ویرایش مسیر بهبود با invokeAi('pro_plan')؛ هرگز خودکار منتشر نمی‌شود", roles: R_PRO, category: "ai", inputs: [{ name: "prompt", type: "string", required: true, description: "درخواست مشاور", minLength: 4, maxLength: 2000 }, { name: "relationship_id", type: "uuid", description: "شناسه ارتباط (یا مراجع فعال)" }], outputType: "path_draft", sensitivity: "medium", requiresConfirmation: false, requiresSelectedClient: true, requiresVerifiedPro: true, requiredScopes: ["manage_paths"], preconditions: ["ارتباط فعال", "رضایت manage_paths"], errorHandling: "مدیریت صف، خطای AI و JSON نامعتبر بدون ذخیره خودکار", idempotent: true, executor: "pro", progressLabel: "در حال طراحی پیش‌نویس برنامه با هوش مصنوعی…" },
  { id: "update_improvement_path_draft", titleFa: "ویرایش پیش‌نویس برنامه بهبود", description: "اصلاح پیش‌نویس فعال (قطعی یا با درخواست زبانی از AI) بدون انتشار", roles: R_PRO, category: "ai", inputs: [{ name: "instruction", type: "string", description: "درخواست تغییر به زبان طبیعی", maxLength: 1800 }, { name: "patch", type: "object", description: "تغییرات ساختاریافته قطعی" }], outputType: "path_draft", sensitivity: "low", requiresConfirmation: false, requiresVerifiedPro: true, errorHandling: "اعلام نبود پیش‌نویس فعال؛ حفظ نسخه قبلی در صورت خطا", idempotent: true, executor: "pro", progressLabel: "در حال به‌روزرسانی پیش‌نویس…" },
  { id: "save_improvement_path_draft", titleFa: "ذخیره پیش‌نویس برنامه", description: "ذخیره پیش‌نویس فعال در پایگاه داده با وضعیت draft (منتشر نمی‌شود)", roles: R_PRO, category: "mutation", inputs: [{ name: "draft_id", type: "string", description: "شناسه پیش‌نویس فعال" }], outputType: "path_draft", sensitivity: "medium", requiresConfirmation: false, requiresConfirmationFromModel: true, requiresVerifiedPro: true, requiredScopes: ["manage_paths"], errorHandling: "اعتبارسنجی کامل + جلوگیری از ذخیره تکراری", idempotent: false, executor: "pro", progressLabel: "در حال ذخیره پیش‌نویس…" },
  { id: "publish_improvement_path", titleFa: "انتشار برنامه بهبود برای مراجع", description: "فعال‌سازی و نمایش مسیر بهبود در پنل مراجع (فقط پس از تأیید صریح مشاور)", roles: R_PRO, category: "mutation", inputs: [{ name: "path_id", type: "uuid", description: "شناسه مسیر ذخیره‌شده (اختیاری اگر پیش‌نویس فعال موجود است)" }, { name: "draft_id", type: "string", description: "شناسه پیش‌نویس فعال" }, { name: "title", type: "string", description: "عنوان برای کارت تأیید" }, { name: "client_name", type: "string", description: "نام مراجع برای کارت تأیید" }], outputType: "info", sensitivity: "high", requiresConfirmation: true, requiresVerifiedPro: true, requiredScopes: ["manage_paths"], preconditions: ["تأیید صریح مشاور"], errorHandling: "بررسی مجوز سمت سرور و گزارش دقیق خطا", idempotent: false, executor: "pro", progressLabel: "در حال انتشار برنامه…" },
];

/* ───────────────────────── ایندکس‌ها و توابع کمکی ───────────────────────── */
interface CompiledPage {
  page: PageEntry;
  regex: RegExp;
  paramNames: string[];
  specificity: number;
}

function compileRoute(pattern: string): { regex: RegExp; paramNames: string[]; specificity: number } {
  const paramNames: string[] = [];
  if (pattern === "/") return { regex: /^\/$/, paramNames, specificity: 100 };
  const parts = pattern.split("/").filter(Boolean);
  let specificity = 0;
  const src = parts
    .map((seg) => {
      if (seg === "*") {
        specificity += 1;
        return "(?:/.*)?";
      }
      if (seg.startsWith(":")) {
        paramNames.push(seg.slice(1));
        specificity += 10;
        return "/([^/]+)";
      }
      specificity += 50;
      return `/${seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
    })
    .join("");
  return { regex: new RegExp(`^${src}/?$`), paramNames, specificity };
}

const COMPILED_PAGES: CompiledPage[] = PAGE_REGISTRY.filter((p) => p.enabled)
  .map((page) => ({ page, ...compileRoute(page.route) }))
  .sort((a, b) => b.specificity - a.specificity);

const PAGE_BY_ID = new Map(PAGE_REGISTRY.map((p) => [p.id, p]));
const SECTION_BY_ID = new Map(SECTION_REGISTRY.map((s) => [s.id, s]));
const CONTROL_BY_ID = new Map(CONTROL_REGISTRY.map((c) => [c.id, c]));
const ACTION_BY_ID = new Map(ACTION_REGISTRY.map((a) => [a.id, a]));

/** نرمال‌سازی متن فارسی برای تطبیق پایدار */
export function normalizeFa(input: string): string {
  return input
    .replace(/[\u064A\u06CC]/g, "ی")
    .replace(/[\u0643\u06A9]/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function matchPage(pathname: string): { page: PageEntry; params: Record<string, string> } | null {
  const clean = pathname || "/";
  for (const cp of COMPILED_PAGES) {
    const m = cp.regex.exec(clean);
    if (!m) continue;
    const params: Record<string, string> = {};
    cp.paramNames.forEach((name, i) => {
      params[name] = decodeURIComponent(m[i + 1] ?? "");
    });
    return { page: cp.page, params };
  }
  return null;
}

export function getPageById(id: string): PageEntry | null {
  return PAGE_BY_ID.get(id) ?? null;
}

export function getSectionById(id: string): SectionEntry | null {
  return SECTION_BY_ID.get(id) ?? null;
}

export function getControlById(id: string): ControlEntry | null {
  return CONTROL_BY_ID.get(id) ?? null;
}

export function getActionContract(id: string): ActionContract | null {
  return ACTION_BY_ID.get(id) ?? null;
}

export function getSectionsForPage(pageId: string, role: RegistryRole): SectionEntry[] {
  return SECTION_REGISTRY.filter((s) => s.pageId === pageId && s.roles.includes(role));
}

export function getControlsForPage(pageId: string, role: RegistryRole): ControlEntry[] {
  return CONTROL_REGISTRY.filter((c) => c.pageId === pageId && c.roles.includes(role));
}

/** یافتن صفحه بر اساس شناسه یا کلید قدیمی، با اولویت‌دهی به نقش فعلی */
export function resolvePageByKey(key: string, role: AssistantRole): PageEntry | null {
  const k = key.trim();
  if (!k) return null;
  const direct = PAGE_BY_ID.get(k);
  if (direct && direct.enabled && !direct.route.includes(":") && !direct.route.includes("*")) {
    return direct.roles.includes(role) ? direct : null;
  }
  const candidates = PAGE_REGISTRY.filter(
    (p) => p.enabled && !p.route.includes(":") && !p.route.includes("*") && p.roles.includes(role) && p.legacyKeys?.includes(k)
  );
  if (candidates.length === 0) return null;
  // صفحه اختصاصی نقش بر صفحه عمومی/مشترک اولویت دارد
  return candidates.find((c) => c.category === (role === "psychologist" ? "pro" : "user")) ?? candidates[0];
}

/** یافتن صفحه از عبارت طبیعی فارسی/انگلیسی (بدون AI) */
export function resolvePageByQuery(query: string, role: AssistantRole): PageEntry | null {
  const nq = normalizeFa(query);
  if (!nq) return null;
  let best: { page: PageEntry; score: number } | null = null;
  for (const p of PAGE_REGISTRY) {
    if (!p.enabled || p.route.includes(":") || p.route.includes("*")) continue;
    if (!p.roles.includes(role)) continue;
    const terms = [p.titleFa, p.titleEn, ...p.aliases].map(normalizeFa).filter(Boolean);
    for (const term of terms) {
      if (nq === term) {
        const score = 1000 + term.length + (p.category === (role === "psychologist" ? "pro" : "user") ? 20 : 0);
        if (!best || score > best.score) best = { page: p, score };
      } else if (nq.includes(term) && term.length >= 2) {
        const score = 100 + term.length * 5 + (p.category === (role === "psychologist" ? "pro" : "user") ? 15 : 0);
        if (!best || score > best.score) best = { page: p, score };
      }
    }
  }
  return best?.page ?? null;
}

/** ساخت آدرس صفحه با پارامترها */
export function buildPageUrl(page: PageEntry, params?: Record<string, string>, query?: Record<string, string>): string | null {
  if (page.route.includes("*")) return null;
  let url = page.route;
  const needed = [...page.route.matchAll(/:([a-zA-Z0-9_]+)/g)].map((m) => m[1]);
  for (const name of needed) {
    const val = params?.[name];
    if (!val) return null;
    url = url.replace(`:${name}`, encodeURIComponent(val));
  }
  if (query && Object.keys(query).length > 0) {
    const sp = new URLSearchParams(query).toString();
    if (sp) url += `?${sp}`;
  }
  return url;
}

/** فهرست عملیات مجاز برای یک نقش */
export function getAllowedActions(role: AssistantRole, proVerified?: boolean | null): ActionContract[] {
  return ACTION_REGISTRY.filter((a) => {
    if (!a.roles.includes(role)) return false;
    if (a.requiresVerifiedPro && proVerified !== true) return false;
    return true;
  });
}

/** شناسه‌های قابلیت‌های فعال نقش */
export function getCapabilitiesForRole(role: AssistantRole, proVerified?: boolean | null): string[] {
  return getAllowedActions(role, proVerified).map((a) => a.id);
}

/** بررسی مجوز اجرای یک عملیات پیش از فراخوانی Executor */
export function canRoleExecute(
  actionId: string,
  role: AssistantRole,
  proVerified?: boolean | null
): { allowed: boolean; reason?: string; code?: ActionErrorKind } {
  const c = ACTION_BY_ID.get(actionId);
  if (!c) return { allowed: false, reason: "این عملیات در سیستم تعریف نشده است.", code: "not_found" };
  if (!c.roles.includes(role)) {
    if (role === "guest") {
      return { allowed: false, reason: "برای استفاده از این قابلیت باید وارد حساب شوید.", code: "auth" };
    }
    if (c.roles.length === 1 && c.roles[0] === "psychologist") {
      return { allowed: false, reason: "این قابلیت فقط برای روان‌شناسان تأییدشده در دسترس است.", code: "permission" };
    }
    if (c.roles.length === 1 && c.roles[0] === "user") {
      return { allowed: false, reason: "این عملیات مخصوص پنل کاربران عادی است و در حساب مشاور اجرا نمی‌شود.", code: "permission" };
    }
    return { allowed: false, reason: "شما مجوز اجرای این عملیات را ندارید.", code: "permission" };
  }
  if (c.requiresVerifiedPro && proVerified !== true) {
    if (proVerified === null) {
      return { allowed: false, reason: "وضعیت تأیید صلاحیت حرفه‌ای شما در حال بررسی است؛ چند لحظه دیگر تلاش کنید.", code: "permission" };
    }
    return {
      allowed: false,
      reason: "امکانات بالینی و مدیریت مراجعان تنها پس از تأیید نهایی مدارک حرفه‌ای شما فعال می‌شوند. وضعیت را از «درخواست همکاری» پیگیری کنید.",
      code: "permission",
    };
  }
  return { allowed: true };
}

/**
 * سیاست نمایش دستیار شناور:
 * - /admin/* و /desk/* و حین انجام آزمون و صفحات تمام‌صفحه‌ی خود دستیار مخفی است.
 * - برای مشاور در تمام صفحات /pro/* (به‌جز /pro/assistant) نمایش داده می‌شود.
 * - برای کاربر عادی در صفحات عمومی و /account/* (به‌جز /account/assistant) نمایش داده می‌شود.
 * - برای مهمان در صفحات عمومی نمایش داده می‌شود.
 */
export function isDockHidden(pathname: string, role: ResolvedAssistantRole, available: boolean, isGuest: boolean): boolean {
  if (!available && !isGuest) return true;
  if (role === "none") return true;
  const matched = matchPage(pathname);
  if (matched?.page.dockHidden) return true;
  // محافظ تکمیلی برای مسیرهای حساس حتی اگر در رجیستری نباشند
  if (/^\/admin(\/|$)/.test(pathname)) return true;
  if (/^\/desk(\/|$)/.test(pathname)) return true;
  if (/^\/tests\/[^/]+\/take\/?$/.test(pathname)) return true;
  // مهمان یا کاربر عادی در مسیرهای /pro (به‌جز /pro/apply) نباید دستیار را ببیند
  if (/^\/pro(\/|$)/.test(pathname) && pathname !== "/pro/apply" && role !== "psychologist") return true;
  return false;
}

export const SENSITIVE_ACTION_IDS = new Set(ACTION_REGISTRY.filter((a) => a.requiresConfirmation).map((a) => a.id));
export const GUEST_ACTION_IDS = new Set(ACTION_REGISTRY.filter((a) => a.roles.includes("guest")).map((a) => a.id));
export const PRO_ONLY_ACTION_IDS = new Set(ACTION_REGISTRY.filter((a) => a.roles.length === 1 && a.roles[0] === "psychologist").map((a) => a.id));
