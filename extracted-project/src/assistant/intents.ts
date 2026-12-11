/**
 * مسیرهای قطعی دستیار: درخواست‌هایی که با منطق و داده‌ی خود سایت قابل انجام‌اند
 * پیش از هر چیز این‌جا تشخیص داده می‌شوند و هیچ درخواستی به مدل ارسال نمی‌شود.
 * تابع خالص و قابل‌آزمون (tests/frontend-logic.test.ts).
 */
export interface Intent {
  tool: string;
  args: Record<string, unknown>;
}

const PAGE_PATTERNS: Array<[RegExp, string]> = [
  [/آزمون/, "tests"],
  [/کتابخانه/, "library"],
  [/مقاله/, "articles"],
  [/کتاب/, "books"],
  [/متخصص|مشاور/, "psychologists"],
  [/جلسه/, "sessions"],
  [/پیام/, "messages"],
  [/پرونده/, "dossier"],
  [/مسیر|رشد/, "growth"],
  [/پروفایل|تنظیمات|حساب/, "profile"],
  [/پشتیبانی/, "support"],
  [/داشبورد|خانه/, "dashboard"],
];

export function deterministicIntent(q: string): Intent | null {
  const t = q.trim();
  if (!t) return null;
  const strip = (re: RegExp) => t.replace(re, " ").replace(/\s+/g, " ").trim();
  if (/^(باز ?کن|برو به|صفحه‌ی?)\s/.test(t)) {
    const hit = PAGE_PATTERNS.find(([re]) => re.test(t));
    if (hit) return { tool: "open_page", args: { page: hit[1] } };
  }
  if (/نتایج? (آزمون|تست)(‌|\s)?(های)? ?من|نتیجه‌ی? من/.test(t)) return { tool: "my_test_results", args: {} };
  if (/جلسات? من|جلسه‌های من|نوبت‌های من/.test(t)) return { tool: "my_sessions", args: {} };
  if (/زمان(‌|\s)?(های)? ?(آزاد|خالی)/.test(t)) return { tool: "available_slots", args: {} };
  if (/تمرین(‌|\s)?(های)? ?(امروز|فعال)|فعالیت(‌|\s)?(های)? ?امروز/.test(t)) return { tool: "active_exercises", args: {} };
  if (/مسیر رشد|پیشرفت من|برنامه‌ی? (فعال|من)/.test(t)) return { tool: "growth_overview", args: {} };
  if (/^(آزمون|تست)|آزمون(‌|\s)?(های)?\s.*(نشان|بیاور|معرفی|پیدا)/.test(t)) return { tool: "search_tests", args: { query: strip(/آزمون(‌|\s)?(های)?|تست|را|نشان بده|معرفی کن|پیدا کن|بیاور/g) } };
  if (/^(متخصص|روان‌?شناس|مشاور)(ان|ین|‌ها)?\s?/.test(t)) return { tool: "search_psychologists", args: { query: strip(/متخصص(ان)?|روان‌?شناس(ان)?|مشاور(ان|ین)?|را|نشان بده|پیدا کن|معرفی کن/g) } };
  if (/^مقاله/.test(t)) return { tool: "search_articles", args: { query: strip(/مقاله(‌|\s)?(های)?|درباره‌ی?|را|نشان بده|پیدا کن/g) } };
  if (/^کتاب/.test(t)) return { tool: "search_books", args: { query: strip(/کتاب(‌|\s)?(های)?|درباره‌ی?|را|نشان بده|پیدا کن/g) } };
  return null;
}
