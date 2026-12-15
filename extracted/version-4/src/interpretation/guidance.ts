import { extractJsonObject } from "../growth/logic";

/**
 * دستورالعمل تفسیری اختصاصی هر آزمون (منطق خالص و قابل‌آزمون).
 * منبع: مشخصات خود آزمون + بازه‌های استاندارد همان نسخه + (در صورت وجود) ستون tests.ai_guidance
 * که مدیر علمی برای هر آزمون تنظیم می‌کند. مدل هرگز با یک قالب عمومی و بدون این چارچوب تفسیر نمی‌کند.
 */
export interface TestMeta {
  id: string;
  title: string;
  description: string | null;
  short_description: string | null;
  scientific_lead: string | null;
  source_reference: string | null;
  /** { measures, not_measures, scoring_notes, forbidden_claims[], allowed_exercises[], referral_criteria } */
  ai_guidance: Record<string, unknown> | null;
}
export interface RangeRow {
  dimension: string;
  min_score: number;
  max_score: number;
  label: string;
  description: string | null;
}
export interface ResultInfo {
  total_score: number;
  min_score: number | null;
  max_score: number | null;
  dimension_scores: Record<string, number>;
  label: string | null;
  description: string | null;
  computed_at: string;
}
export interface OtherResult {
  title: string;
  label: string | null;
  date: string;
}
export interface AiInterpretation {
  summary: string;
  detailed: string;
  dimensions: Array<{ name: string; note: string }>;
  strengths: string[];
  attention: string[];
  connections: string;
  limitations: string[];
  suggestions: Array<{ title: string; how: string }>;
  path_hint: string;
  referral: string;
}

const GENERAL_FORBIDDEN = [
  "صدور تشخیص پزشکی یا روان‌شناختی یا نام‌بردن از اختلال به‌عنوان وضعیت قطعی کاربر",
  "توصیه‌ی دارویی یا تغییر درمان",
  "پیش‌بینی قطعی آینده یا نسبت‌دادن علت قطعی به نتیجه",
  "استناد به بازه یا هنجاری که در داده‌های همین آزمون نیامده است",
];

const text = (g: Record<string, unknown>, k: string): string | null => (typeof g[k] === "string" && (g[k] as string).trim() ? (g[k] as string).trim().slice(0, 1200) : null);
const list = (g: Record<string, unknown>, k: string): string[] => (Array.isArray(g[k]) ? (g[k] as unknown[]).filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim().slice(0, 300)).slice(0, 12) : []);

export function hasCustomGuidance(test: TestMeta): boolean {
  const g = test.ai_guidance ?? {};
  return Boolean(text(g, "measures") || text(g, "not_measures") || list(g, "forbidden_claims").length || list(g, "allowed_exercises").length || text(g, "referral_criteria"));
}

/** چارچوب تفسیری همین آزمون */
export function buildGuidance(test: TestMeta, ranges: RangeRow[]): string {
  const g = test.ai_guidance ?? {};
  const lines: string[] = [`═ چارچوب تفسیری آزمون «${test.title}» ═`];
  lines.push(`• آنچه می‌سنجد: ${text(g, "measures") ?? test.short_description ?? (test.description ?? "").slice(0, 500) ?? "در مشخصات آزمون ثبت نشده است."}`);
  lines.push(`• آنچه نمی‌تواند مشخص کند: ${text(g, "not_measures") ?? "این آزمون ابزار خودسنجی و غربالگری آموزشی است و وجود یا نبود هیچ اختلال یا بیماری را مشخص نمی‌کند."}`);
  const scoring = text(g, "scoring_notes");
  if (scoring) lines.push(`• نحوه‌ی تفسیر نمره: ${scoring}`);
  if (ranges.length > 0) {
    lines.push("• بازه‌های استاندارد همین نسخه (تنها مرجع مجاز برای برچسب‌ها):");
    for (const r of ranges.slice(0, 30)) lines.push(`   - ${r.dimension === "total" ? "نمره‌ی کل" : r.dimension}: ${r.min_score} تا ${r.max_score} ← ${r.label}`);
  } else {
    lines.push("• بازه‌های استاندارد در دسترس نیست؛ فقط از برچسب ثبت‌شده در نتیجه استفاده کن و بازه‌ی جدید نساز.");
  }
  lines.push(`• ادعاهای غیرمجاز: ${[...list(g, "forbidden_claims"), ...GENERAL_FORBIDDEN].join("؛ ")}`);
  const allowed = list(g, "allowed_exercises");
  lines.push(`• تمرین‌های قابل پیشنهاد: ${allowed.length > 0 ? allowed.join("؛ ") : "فقط تمرین‌های خودیاری عمومی و کم‌خطر (تنفس آرام، ثبت افکار، برنامه‌ریزی فعالیت، بهداشت خواب، ذهن‌آگاهی کوتاه)."}`);
  lines.push(`• زمان ارجاع به متخصص: ${text(g, "referral_criteria") ?? "اگر نتیجه در بالاترین بازه‌ی شدت است، ناراحتی پایدار یا اختلال در کارکرد روزانه گزارش می‌شود، یا هر نشانه‌ای از آسیب به خود وجود دارد (در این حالت ۱۱۵ و ۱۲۳ را هم معرفی کن)."}`);
  if (test.source_reference) lines.push(`• منبع علمی آزمون: ${test.source_reference.slice(0, 300)}`);
  return lines.join("\n");
}

function resultBlock(result: ResultInfo): string {
  const dims = Object.entries(result.dimension_scores ?? {}).filter(([k]) => k !== "total");
  return [
    "═ نتیجه‌ی ثبت‌شده‌ی کاربر ═",
    `• نمره‌ی کل: ${result.total_score}${result.min_score !== null && result.max_score !== null ? ` (بازه‌ی ممکن ${result.min_score} تا ${result.max_score})` : ""}`,
    `• برچسب استاندارد ثبت‌شده: ${result.label ?? "ندارد"}`,
    result.description ? `• تفسیر استاندارد: ${result.description.slice(0, 900)}` : "",
    dims.length > 0 ? `• نمره‌ی ابعاد: ${dims.map(([k, v]) => `${k} = ${v}`).join("؛ ")}` : "• این آزمون نمره‌ی ابعاد جداگانه ندارد.",
    `• تاریخ: ${result.computed_at.slice(0, 10)}`,
  ].filter(Boolean).join("\n");
}

export const INTERPRETATION_FORMAT = `خروجی را فقط به‌صورت یک شیء JSON معتبر برگردان (بدون متن قبل یا بعد):
{"summary": string, "detailed": string, "dimensions": [{"name": string, "note": string}], "strengths": [string], "attention": [string],
 "connections": string, "limitations": [string], "suggestions": [{"title": string, "how": string}], "path_hint": string, "referral": string}
- summary: خلاصه‌ی ۲ تا ۳ جمله‌ای نتیجه.
- detailed: تفسیر تفصیلی (۶ تا ۱۰ جمله) فقط در چارچوب همین آزمون.
- dimensions: برای هر بُعد موجود یک توضیح؛ اگر آزمون بُعد ندارد آرایه‌ی خالی.
- strengths و attention: فقط مواردی که همین آزمون پشتیبانی می‌کند.
- connections: فقط اگر «سایر نتایج» ارائه شده، ارتباط احتمالی (نه قطعی)؛ وگرنه رشته‌ی خالی.
- limitations: محدودیت‌های علمی این آزمون و این تفسیر.
- suggestions: ۲ تا ۴ تمرین عملی مجاز با شیوه‌ی انجام.
- path_hint: یک جمله درباره‌ی این‌که مسیر بهبود مناسب روی چه چیزی تمرکز کند.
- referral: اگر طبق معیار ارجاع لازم است توضیح بده، وگرنه رشته‌ی خالی.`;

export function buildInterpretationPrompt(test: TestMeta, ranges: RangeRow[], result: ResultInfo, others: OtherResult[], includeOthers: boolean): string {
  return [
    "[تفسیر اختصاصی نتیجه‌ی یک آزمون — آموزشی، نه تشخیصی]",
    buildGuidance(test, ranges),
    resultBlock(result),
    includeOthers && others.length > 0
      ? `═ سایر نتایج کاربر (با اجازه‌ی خود او) ═\n${others.map((o) => `• ${o.title}: ${o.label ?? "بدون برچسب"} (${o.date})`).join("\n")}`
      : "کاربر اجازه‌ی استفاده از سایر نتایج را نداده است؛ فقط همین آزمون را تفسیر کن.",
    "لحن: فارسی، روشن، محترمانه و حمایتی. از عبارت‌های احتمالی استفاده کن («ممکن است»، «نشان می‌دهد که احتمالاً»).",
    INTERPRETATION_FORMAT,
  ].join("\n\n");
}

export function buildFollowupPrompt(test: TestMeta, ranges: RangeRow[], result: ResultInfo, interp: AiInterpretation | null, turns: Array<{ role: "user" | "assistant"; text: string }>, question: string): string {
  return [
    "[گفت‌وگوی تکمیلی درباره‌ی نتیجه‌ی همین آزمون — آموزشی، نه تشخیصی]",
    buildGuidance(test, ranges),
    resultBlock(result),
    interp ? `═ خلاصه‌ی تفسیر قبلی ═\n${interp.summary}\n${interp.detailed.slice(0, 1200)}` : "",
    turns.length > 0 ? `═ ادامه‌ی گفت‌وگو ═\n${turns.slice(-6).map((t) => `${t.role === "user" ? "کاربر" : "دستیار"}: ${t.text.slice(0, 600)}`).join("\n")}` : "",
    `═ پرسش جدید کاربر ═\n${question.slice(0, 1500)}`,
    "فقط در چارچوب همین آزمون و نتیجه پاسخ بده. پاسخ متنی ساده‌ی فارسی، حداکثر ۸ جمله، بدون JSON. اگر پرسش بیرون از حدود این آزمون است یا به تشخیص/دارو مربوط می‌شود، صادقانه بگو که این تفسیر نمی‌تواند پاسخ دهد و مراجعه به متخصص را پیشنهاد کن.",
  ].filter(Boolean).join("\n\n");
}

const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim().slice(0, 500)).slice(0, max) : []);

/** تبدیل پاسخ مدل به ساختار بخش‌بندی‌شده؛ اگر JSON معتبر نبود null (متن خام جداگانه نمایش داده می‌شود) */
export function parseInterpretation(raw: string): AiInterpretation | null {
  const o = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!o) return null;
  const summary = s(o.summary, 900);
  const detailed = s(o.detailed, 4000);
  if (!summary && !detailed) return null;
  return {
    summary,
    detailed,
    dimensions: (Array.isArray(o.dimensions) ? o.dimensions : []).slice(0, 12).map((d) => ({ name: s((d as Record<string, unknown>)?.name, 80), note: s((d as Record<string, unknown>)?.note, 700) })).filter((d) => d.name && d.note),
    strengths: arr(o.strengths, 6),
    attention: arr(o.attention, 6),
    connections: s(o.connections, 1200),
    limitations: arr(o.limitations, 6),
    suggestions: (Array.isArray(o.suggestions) ? o.suggestions : []).slice(0, 5).map((d) => ({ title: s((d as Record<string, unknown>)?.title, 120), how: s((d as Record<string, unknown>)?.how, 700) })).filter((d) => d.title),
    path_hint: s(o.path_hint, 400),
    referral: s(o.referral, 600),
  };
}
