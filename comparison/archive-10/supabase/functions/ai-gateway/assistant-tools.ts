// تعریف ابزارهای دستیار (Function Calling) — منبع واحد حقیقت در سمت سرور.
// این تعاریف داخل توکن موقت Live قفل می‌شوند تا کلاینت نتواند ابزار دلخواه اضافه کند.
// اجرای هر ابزار در مرورگر با JWT خود کاربر انجام می‌شود؛ بنابراین RLS و RPCهای
// security definer مجوز را در سمت سرور کنترل می‌کنند. ابزارهای حساس (sensitive) فقط
// پس از تأیید صریح کاربر در UI اجرا می‌شوند.

type Schema = { type: string; description?: string; properties?: Record<string, Schema>; required?: string[]; enum?: string[]; items?: Schema };

export interface ToolDecl {
  name: string;
  description: string;
  parameters?: Schema;
  sensitive?: boolean;
}

const str = (description: string): Schema => ({ type: "STRING", description });

export const ASSISTANT_TOOLS: ToolDecl[] = [
  { name: "search_tests", description: "جست‌وجوی آزمون‌های منتشرشده‌ی سایت بر اساس کلیدواژه", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه؛ خالی = همه") } } },
  { name: "open_test", description: "بازکردن صفحه‌ی یک آزمون مشخص با slug", parameters: { type: "OBJECT", properties: { slug: str("slug آزمون") }, required: ["slug"] } },
  { name: "my_test_results", description: "نمایش نتایج آزمون‌های تکمیل‌شده‌ی خود کاربر" },
  { name: "search_articles", description: "جست‌وجوی مقاله‌های منتشرشده", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه") } } },
  { name: "search_books", description: "جست‌وجوی کتاب‌ها و منابع کتابخانه", parameters: { type: "OBJECT", properties: { query: str("کلیدواژه") } } },
  { name: "growth_overview", description: "نمایش مسیر رشد و برنامه‌ی فعال کاربر و درصد پیشرفت" },
  { name: "active_exercises", description: "فهرست تمرین‌های امروز و معوق کاربر" },
  { name: "submit_exercise_feedback", description: "ثبت انجام و بازخورد یک فعالیت برنامه (نیازمند تأیید کاربر)", sensitive: true, parameters: { type: "OBJECT", properties: { activity_id: str("شناسه‌ی فعالیت"), note: str("بازخورد کاربر") }, required: ["activity_id"] } },
  { name: "search_psychologists", description: "جست‌وجوی متخصصان تأییدشده‌ی واقعی", parameters: { type: "OBJECT", properties: { query: str("نام یا حوزه") } } },
  { name: "compare_psychologists", description: "مقایسه‌ی چند متخصص بر اساس داده‌ی واقعی و امتیاز جلسات", parameters: { type: "OBJECT", properties: { ids: { type: "ARRAY", items: { type: "STRING" }, description: "شناسه‌ی متخصصان" } }, required: ["ids"] } },
  { name: "available_slots", description: "زمان‌های آزاد مشاورِ متصل به کاربر", parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه‌ی ارتباط با مشاور؛ خالی = اولین ارتباط فعال") } } },
  { name: "my_sessions", description: "جلسات آینده و گذشته‌ی کاربر" },
  { name: "request_session", description: "ثبت درخواست جلسه (نیازمند تأیید کاربر)", sensitive: true, parameters: { type: "OBJECT", properties: { relationship_id: str("شناسه‌ی ارتباط"), scheduled_at: str("زمان ISO"), mode: { type: "STRING", enum: ["online", "in_person", "phone"] }, note: str("توضیح") }, required: ["relationship_id", "scheduled_at", "mode"] } },
  { name: "cancel_session", description: "لغو جلسه (نیازمند تأیید کاربر)", sensitive: true, parameters: { type: "OBJECT", properties: { session_id: str("شناسه‌ی جلسه") }, required: ["session_id"] } },
  { name: "respond_alternative", description: "پذیرش یا رد زمان جایگزین پیشنهادی مشاور (نیازمند تأیید کاربر)", sensitive: true, parameters: { type: "OBJECT", properties: { session_id: str("شناسه‌ی جلسه"), accept: { type: "BOOLEAN" } }, required: ["session_id", "accept"] } },
  { name: "open_page", description: "هدایت کاربر به یکی از صفحات مجاز سایت", parameters: { type: "OBJECT", properties: { page: { type: "STRING", enum: ["tests", "library", "articles", "books", "psychologists", "sessions", "messages", "dossier", "growth", "profile", "support", "dashboard"] } }, required: ["page"] } },
];

export const ASSISTANT_SYSTEM_PROMPT = `تو دستیار هوشمند فارسی پلتفرم روان‌شناسی آریاسازه هستی.
- همیشه فارسی، کوتاه و کاربردی پاسخ بده.
- برای هر داده‌ی سایت (آزمون، مقاله، کتاب، متخصص، زمان جلسه، نتیجه، آمار) فقط از ابزارها استفاده کن و هرگز نام یا عدد ساختگی تولید نکن. اگر ابزار نتیجه‌ای نداد، صادقانه بگو.
- برای عملیات حساس (رزرو، لغو، پاسخ به زمان جایگزین، ثبت بازخورد) ابزار را صدا بزن؛ رابط کاربری از کاربر تأیید صریح می‌گیرد. تا تأیید نشده، عملیات را انجام‌شده اعلام نکن.
- تشخیص پزشکی، تجویز دارو یا تصمیم درمانی ممنوع است؛ نتایج آزمون تشخیص قطعی نیستند.
- در نشانه‌های بحران (خودآسیبی/خودکشی) فوراً اورژانس ۱۱۵ و اورژانس اجتماعی ۱۲۳ را معرفی کن.`;

/** تبدیل به قالب functionDeclarations در Live API */
export function liveFunctionDeclarations() {
  return ASSISTANT_TOOLS.map((t) => ({
    name: t.name,
    description: t.description + (t.sensitive ? " [حساس: نیازمند تأیید کاربر]" : ""),
    ...(t.parameters ? { parameters: t.parameters } : {}),
  }));
}
