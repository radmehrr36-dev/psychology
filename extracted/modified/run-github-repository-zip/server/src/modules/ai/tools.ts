/**
 * تعریف ابزارهای دستیار (Function Calling) — منبع واحد حقیقت در سمت سرور.
 * این تعاریف داخل توکن موقت Live قفل می‌شوند تا کلاینت نتواند ابزار دلخواه اضافه کند.
 * اجرای هر ابزار در مرورگر از طریق APIهای مجاز انجام می‌شود؛ کنترل نهایی مجوز در بک‌اند است.
 */
import type { AssistantRole } from "./roles.js";

type Schema = { type: string; description?: string; properties?: Record<string, Schema>; required?: string[]; enum?: string[]; items?: Schema };

export interface ToolDecl {
  name: string;
  description: string;
  parameters?: Schema;
  sensitive?: boolean;
  roles: AssistantRole[];
}

const str = (description: string): Schema => ({ type: "STRING", description });
const ALL: AssistantRole[] = ["guest", "user", "psychologist"];
const USER: AssistantRole[] = ["user"];
const PRO: AssistantRole[] = ["psychologist"];

export const ASSISTANT_TOOLS: ToolDecl[] = [
  { name: "search_tests", roles: ALL, description: "جست‌وجوی آزمون‌های منتشرشده‌ی سایت بر اساس کلیدواژه", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه؛ خالی = همه") } } },
  { name: "open_test", roles: ALL, description: "بازکردن صفحه‌ی یک آزمون مشخص با slug", parameters: { type: "OBJECT", properties: { slug: str("slug آزمون") }, required: ["slug"] } },
  { name: "search_articles", roles: ALL, description: "جست‌وجوی مقاله‌های منتشرشده", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه") } } },
  { name: "search_books", roles: ALL, description: "جست‌وجوی کتاب‌ها و منابع کتابخانه", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه") } } },
  { name: "search_magazines", roles: ALL, description: "جست‌وجوی مجلات منتشرشده", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه") } } },
  { name: "search_psychologists", roles: ALL, description: "جست‌وجوی متخصصان تأییدشده‌ی واقعی", parameters: { type: "OBJECT", properties: { query: str("نام یا حوزه") } } },
  { name: "compare_psychologists", roles: ALL, description: "مقایسه‌ی چند متخصص بر اساس داده‌ی واقعی", parameters: { type: "OBJECT", properties: { ids: { type: "ARRAY", items: { type: "STRING" } } }, required: ["ids"] } },
  { name: "open_page", roles: ALL, description: "هدایت کاربر به یکی از صفحات مجاز سایت (نقش‌محور)", parameters: { type: "OBJECT", properties: { page: str("شناسه یا کلید صفحه") }, required: ["page"] } },
  { name: "open_section", roles: ["user", "psychologist"], description: "بازکردن بخش یا تب مشخصی از یک صفحه", parameters: { type: "OBJECT", properties: { section_id: str("شناسه بخش"), relationship_id: str("شناسه پرونده در صورت نیاز") }, required: ["section_id"] } },

  { name: "my_test_results", roles: USER, description: "نمایش نتایج آزمون‌های تکمیل‌شده‌ی خود کاربر" },
  { name: "growth_overview", roles: USER, description: "نمایش مسیر رشد و برنامه‌ی فعال کاربر" },
  { name: "active_exercises", roles: USER, description: "فهرست تمرین‌های امروز و معوق کاربر" },
  { name: "submit_exercise_feedback", roles: USER, sensitive: true, description: "ثبت انجام و بازخورد یک فعالیت برنامه", parameters: { type: "OBJECT", properties: { activity_id: str("شناسه فعالیت"), note: str("بازخورد") }, required: ["activity_id"] } },
  { name: "available_slots", roles: USER, description: "زمان‌های آزاد مشاورِ متصل به کاربر", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه ارتباط") } } },
  { name: "my_sessions", roles: USER, description: "جلسات آینده و گذشته‌ی کاربر" },
  { name: "request_session", roles: USER, sensitive: true, description: "ثبت درخواست جلسه", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه ارتباط"), scheduled_at: str("زمان ISO"), mode: { type: "STRING", enum: ["online", "in_person", "phone"] }, note: str("توضیح") }, required: ["relationship_id", "scheduled_at", "mode"] } },
  { name: "cancel_session", roles: USER, sensitive: true, description: "لغو جلسه", parameters: { type: "OBJECT", properties: { session_id: str("شناسه جلسه") }, required: ["session_id"] } },
  { name: "respond_alternative", roles: USER, sensitive: true, description: "پذیرش یا رد زمان جایگزین پیشنهادی مشاور", parameters: { type: "OBJECT", properties: { session_id: str("شناسه جلسه"), accept: { type: "BOOLEAN" } }, required: ["session_id", "accept"] } },
  { name: "submit_content_request", roles: ["user", "psychologist"], sensitive: true, description: "ثبت پیشنهاد محتوای جدید", parameters: { type: "OBJECT", properties: { title: str("عنوان"), kind: { type: "STRING", enum: ["test", "book", "article", "magazine"] }, note: str("توضیح") }, required: ["title", "kind"] } },

  { name: "pro_dashboard_summary", roles: PRO, description: "خلاصه آمار داشبورد مشاور" },
  { name: "list_pro_clients", roles: PRO, description: "فهرست مراجعان مشاور", parameters: { type: "OBJECT", properties: { status: str("فیلتر وضعیت") } } },
  { name: "search_pro_clients", roles: PRO, description: "جست‌وجوی مراجع با نام یا شناسه", parameters: { type: "OBJECT", properties: { query: str("نام یا شناسه"), open_if_single: { type: "BOOLEAN" }, select_if_single: { type: "BOOLEAN" } }, required: ["query"] } },
  { name: "select_pro_client", roles: PRO, description: "انتخاب مراجع فعال گفتگو", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه ارتباط") }, required: ["relationship_id"] } },
  { name: "get_selected_client_context", roles: PRO, description: "وضعیت مراجع انتخاب‌شده" },
  { name: "list_client_requests", roles: PRO, description: "درخواست‌های ارتباط در انتظار تأیید" },
  { name: "respond_client_request", roles: PRO, sensitive: true, description: "تأیید یا رد درخواست ارتباط", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه"), accept: { type: "BOOLEAN" }, note: str("توضیح") }, required: ["relationship_id", "accept"] } },
  { name: "list_pro_sessions", roles: PRO, description: "جلسات مشاور با فیلتر زمانی", parameters: { type: "OBJECT", properties: { filter: { type: "STRING", enum: ["all", "today", "upcoming", "requested", "past"] }, query: str("نام مراجع"), relationship_id: str("شناسه مراجع") } } },
  { name: "get_session_details", roles: PRO, description: "جزئیات یک جلسه", parameters: { type: "OBJECT", properties: { session_id: str("شناسه جلسه") }, required: ["session_id"] } },
  { name: "respond_session_request", roles: PRO, sensitive: true, description: "تأیید، رد، لغو یا ثبت برگزاری جلسه", parameters: { type: "OBJECT", properties: { session_id: str("شناسه جلسه"), action: { type: "STRING", enum: ["confirm", "reject", "cancel", "complete", "no_show"] }, reason: str("توضیح") }, required: ["session_id", "action"] } },
  { name: "propose_alternative_session", roles: PRO, sensitive: true, description: "پیشنهاد زمان جایگزین جلسه", parameters: { type: "OBJECT", properties: { session_id: str("شناسه جلسه"), new_at: str("زمان ISO"), note: str("توضیح") }, required: ["session_id", "new_at"] } },
  { name: "get_client_dossier_summary", roles: PRO, description: "خلاصه مجاز پرونده مراجع", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه ارتباط") } } },
  { name: "get_client_test_results", roles: PRO, description: "نتایج مجاز آزمون مراجع (با رضایت view_tests)", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه ارتباط") } } },
  { name: "list_client_exercises", roles: PRO, description: "تمرین‌های مراجع و وضعیت مشارکت", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه ارتباط"), filter: { type: "STRING", enum: ["all", "overdue", "pending", "completed"] } } } },
  { name: "generate_improvement_path", roles: PRO, description: "تولید پیش‌نویس برنامه بهبود (بدون انتشار خودکار)", parameters: { type: "OBJECT", properties: { prompt: str("درخواست مشاور"), relationship_id: str("شناسه ارتباط") }, required: ["prompt"] } },
  { name: "update_improvement_path_draft", roles: PRO, description: "ویرایش پیش‌نویس فعال برنامه", parameters: { type: "OBJECT", properties: { instruction: str("درخواست تغییر") } } },
  { name: "save_improvement_path_draft", roles: PRO, sensitive: true, description: "ذخیره پیش‌نویس برنامه (منتشر نمی‌شود)", parameters: { type: "OBJECT", properties: { draft_id: str("شناسه پیش‌نویس") } } },
  { name: "publish_improvement_path", roles: PRO, sensitive: true, description: "انتشار برنامه برای مراجع (فقط با تأیید صریح مشاور)", parameters: { type: "OBJECT", properties: { path_id: str("شناسه مسیر"), draft_id: str("شناسه پیش‌نویس") } } },
];

export const ASSISTANT_SYSTEM_PROMPT = `تو دستیار هوشمند فارسی پلتفرم روان‌شناسی آریاسازه هستی.
- همیشه فارسی، کوتاه و کاربردی پاسخ بده.
- برای هر داده‌ی سایت (آزمون، مقاله، کتاب، متخصص، زمان جلسه، نتیجه، آمار) فقط از ابزارها استفاده کن و هرگز نام یا عدد ساختگی تولید نکن. اگر ابزار نتیجه‌ای نداد، صادقانه بگو.
- برای عملیات حساس (رزرو، لغو، پاسخ به زمان جایگزین، ثبت بازخورد) ابزار را صدا بزن؛ رابط کاربری از کاربر تأیید صریح می‌گیرد. تا تأیید نشده، عملیات را انجام‌شده اعلام نکن.
- تشخیص پزشکی، تجویز دارو یا تصمیم درمانی ممنوع است؛ نتایج آزمون تشخیص قطعی نیستند.
- در نشانه‌های بحران (خودآسیبی/خودکشی) فوراً اورژانس ۱۱۵ و اورژانس اجتماعی ۱۲۳ را معرفی کن.`;

export const PRO_ASSISTANT_SYSTEM_PROMPT = `تو دستیار هوشمند اختصاصی مشاور در پلتفرم آریاسازه هستی.
- همیشه فارسی، حرفه‌ای، دقیق و کوتاه پاسخ بده.
- اگر مراجعی انتخاب نشده است، هرگز مراجع را حدس نزن و بدون درخواست مشاور فهرست مراجعان را نمایش نده.
- اگر چند مراجع هم‌نام وجود دارد، از مشاور بخواه مورد دقیق را انتخاب کند.
- برای هر داده از ابزارها استفاده کن؛ هیچ نام، نمره یا آماری را جعل نکن.
- مشارکت در تمرین را هرگز با بهبود واقعی وضعیت روان‌شناختی یا تغییر نتیجه آزمون یکی فرض نکن.
- عملیات حساس (تأیید/رد درخواست، تغییر وضعیت جلسه، انتشار برنامه) نیازمند تأیید صریح مشاور در رابط کاربری است؛ تا تأیید نشده آن را انجام‌شده اعلام نکن.
- هیچ برنامه بهبودی بدون تأیید صریح مشاور منتشر نمی‌شود.
- یادداشت خصوصی مراجع و نمرات بدون رضایت ai_summary را هرگز بازگو یا حدس نزن.
- تشخیص و تصمیم درمانی مستقل ممنوع است؛ مسئولیت نهایی با متخصص است.`;

export function toolsForRole(role: AssistantRole, verified: boolean): ToolDecl[] {
  return ASSISTANT_TOOLS.filter((t) => {
    if (!t.roles.includes(role)) return false;
    if (role === "psychologist" && !verified && t.roles.length === 1 && t.roles[0] === "psychologist") return false;
    return true;
  });
}

export function liveFunctionDeclarations(role: AssistantRole, verified: boolean) {
  return toolsForRole(role, verified).map((t) => ({
    name: t.name,
    description: t.description + (t.sensitive ? " [حساس: نیازمند تأیید کاربر]" : ""),
    ...(t.parameters ? { parameters: t.parameters } : {}),
  }));
}
