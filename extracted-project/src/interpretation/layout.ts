/**
 * مدل امن چیدمان تفسیر اختصاصی هر آزمون (Visual Interpretation Builder).
 * مدیر فقط از بلوک‌های از پیش تعریف‌شده استفاده می‌کند؛ هیچ کد، HTML یا CSS دلخواهی
 * اجرا یا تزریق نمی‌شود. خطای یک بلوک، بقیه‌ی صفحه را از کار نمی‌اندازد (BlockBoundary).
 * ذخیره‌سازی: tests.ai_guidance.layout = { version, updated_at, blocks, history[] }
 * نتایج قبلی کاربران دست‌نخورده می‌مانند چون خروجی تولیدشده (payload) رندر می‌شود، نه قالب زنده.
 */

export const BLOCK_TYPES = [
  "intro", "text", "summary", "score", "status_card", "dimension", "strengths", "attention",
  "limitations", "range_note", "referral", "followups", "path_cta", "warning", "divider",
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_FA: Record<BlockType, { title: string; desc: string }> = {
  intro: { title: "عنوان و معرفی", desc: "سربرگ تفسیر با نام آزمون" },
  text: { title: "متن توضیحی", desc: "متن آزاد مدیر (امن، بدون HTML)" },
  summary: { title: "خلاصه نتیجه", desc: "خلاصه‌ی تولیدشده توسط AI" },
  score: { title: "امتیاز و سطح", desc: "نمره، بازه و نوار پیشرفت از نتیجه‌ی ثبت‌شده" },
  status_card: { title: "کارت وضعیت", desc: "برچسب استاندارد نتیجه" },
  dimension: { title: "تحلیل یک بُعد", desc: "توضیح علمی + بازه‌های اختصاصی همان بُعد" },
  strengths: { title: "نقاط قوت", desc: "فهرست تولیدشده توسط AI" },
  attention: { title: "حوزه‌های نیازمند توجه", desc: "فهرست تولیدشده توسط AI" },
  limitations: { title: "محدودیت‌های علمی", desc: "فهرست تولیدشده توسط AI" },
  range_note: { title: "توضیح بازه امتیازی", desc: "متن متفاوت برای هر بازه‌ی نمره" },
  referral: { title: "پیام ارجاع به مشاور", desc: "فقط در شرایط تعیین‌شده نمایش داده می‌شود" },
  followups: { title: "بخش گفت‌وگو", desc: "پرسش‌های تکمیلی متصل به همین نتیجه" },
  path_cta: { title: "پیشنهاد ساخت مسیر بهبود", desc: "دکمه‌های مسیر بهبود" },
  warning: { title: "متن هشدار", desc: "هشدار علمی با ظاهر متمایز" },
  divider: { title: "جداکننده", desc: "فاصله و تفکیک بصری بخش‌ها" },
};

/** قالب‌های ظاهری امن (فقط نام؛ نگاشت به کلاس در رندرر) */
export const BLOCK_VARIANTS: Record<string, string[]> = {
  text: ["soft", "plain", "outline"],
  warning: ["amber", "red", "blue"],
  divider: ["space", "line"],
  score: ["card", "compact"],
  status_card: ["pill", "card"],
  referral: ["card", "banner"],
};
export const DEFAULT_VARIANT = "default";

export interface RangeRule {
  min: number;
  max: number;
  label: string;
  text: string;
}
export interface ShowCondition {
  /** نام بُعد یا "total" برای نمره‌ی کل */
  dimension?: string;
  min?: number | null;
  max?: number | null;
  /** فقط اگر برچسب استاندارد نتیجه یکی از این‌ها بود */
  labelIn?: string[];
}
export interface LayoutBlock {
  id: string;
  type: BlockType;
  title?: string;
  note?: string;
  enabled: boolean;
  variant?: string;
  dimension?: string;
  dimensionNote?: string;
  ranges?: RangeRule[];
  referral?: string;
  condition?: ShowCondition | null;
}
export interface LayoutVersion {
  version: number;
  updated_at: string;
  blocks: LayoutBlock[];
}
export interface InterpretLayout extends LayoutVersion {
  history?: LayoutVersion[];
}
export const MAX_HISTORY = 5;

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}
export function newBlock(type: BlockType): LayoutBlock {
  return { id: `b-${Date.now().toString(36)}-${newId()}`, type, enabled: true, variant: DEFAULT_VARIANT };
}

/* ───────────────── اعتبارسنجی ───────────────── */
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const cleanText = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim().slice(0, max);
  return t ? t : undefined;
};

function sanitizeRange(r: unknown): RangeRule | null {
  const o = (r ?? {}) as Record<string, unknown>;
  if (!isNum(o.min) || !isNum(o.max)) return null;
  const label = cleanText(o.label, 80) ?? "";
  const text = cleanText(o.text, 1200) ?? "";
  if (!label || !text) return null;
  return { min: Math.min(o.min, o.max), max: Math.max(o.min, o.max), label, text };
}

function sanitizeCondition(c: unknown): ShowCondition | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  const cond: ShowCondition = {};
  if (typeof o.dimension === "string" && o.dimension.trim()) cond.dimension = o.dimension.trim().slice(0, 60);
  if (isNum(o.min)) cond.min = o.min;
  if (isNum(o.max)) cond.max = o.max;
  if (Array.isArray(o.labelIn)) {
    const labels = o.labelIn.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim().slice(0, 80)).slice(0, 12);
    if (labels.length > 0) cond.labelIn = labels;
  }
  return cond.dimension || cond.min != null || cond.max != null || cond.labelIn ? cond : null;
}

export function sanitizeBlock(raw: unknown): LayoutBlock | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (!BLOCK_TYPES.includes(o.type as BlockType)) return null;
  const type = o.type as BlockType;
  const allowedVariants = BLOCK_VARIANTS[type] ?? [DEFAULT_VARIANT];
  const variant = typeof o.variant === "string" && allowedVariants.includes(o.variant) ? o.variant : DEFAULT_VARIANT;
  const ranges = type === "dimension" || type === "range_note"
    ? (Array.isArray(o.ranges) ? o.ranges : []).map(sanitizeRange).filter((r): r is RangeRule => r !== null).slice(0, 12)
    : undefined;
  return {
    id: typeof o.id === "string" && o.id ? o.id.slice(0, 40) : newId(),
    type,
    title: cleanText(o.title, 120),
    note: cleanText(o.note, 2000),
    enabled: o.enabled !== false,
    variant,
    dimension: type === "dimension" ? cleanText(o.dimension, 60) : undefined,
    dimensionNote: type === "dimension" ? cleanText(o.dimensionNote, 1200) : undefined,
    ranges,
    referral: type === "referral" ? cleanText(o.referral, 1200) : undefined,
    condition: sanitizeCondition(o.condition),
  };
}

/** ورودی ناشناخته (از دیتابیس) ← چیدمان معتبر یا null */
export function parseLayout(raw: unknown): InterpretLayout | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.blocks) || o.blocks.length === 0) return null;
  const blocks = o.blocks.map(sanitizeBlock).filter((b): b is LayoutBlock => b !== null).slice(0, 40);
  if (blocks.length === 0) return null;
  const history = (Array.isArray(o.history) ? o.history : [])
    .map((h) => {
      const ho = (h ?? {}) as Record<string, unknown>;
      const hb = (Array.isArray(ho.blocks) ? ho.blocks : []).map(sanitizeBlock).filter((b): b is LayoutBlock => b !== null).slice(0, 40);
      return isNum(ho.version) && hb.length > 0 ? { version: Math.round(ho.version), updated_at: typeof ho.updated_at === "string" ? ho.updated_at : "", blocks: hb } : null;
    })
    .filter((h): h is LayoutVersion => h !== null)
    .slice(0, MAX_HISTORY);
  return {
    version: isNum(o.version) && o.version > 0 ? Math.round(o.version) : 1,
    updated_at: typeof o.updated_at === "string" ? o.updated_at : "",
    blocks,
    history,
  };
}

/** نسخه‌ی جدید از روی نسخه‌ی فعلی + انتقال نسخه‌ی قبلی به تاریخچه */
export function nextVersion(current: InterpretLayout | null, blocks: LayoutBlock[]): InterpretLayout {
  const clean = blocks.map(sanitizeBlock).filter((b): b is LayoutBlock => b !== null);
  const prev = current && current.blocks.length > 0 ? [{ version: current.version, updated_at: current.updated_at, blocks: current.blocks }] : [];
  const history = [...prev, ...(current?.history ?? [])].slice(0, MAX_HISTORY);
  return { version: (current?.version ?? 0) + 1, updated_at: new Date().toISOString(), blocks: clean, history };
}

/* ───────────────── شرط نمایش ───────────────── */
export interface ResultLike {
  total_score: number;
  dimension_scores: Record<string, number>;
  label: string | null;
}
export function blockVisible(block: LayoutBlock, result: ResultLike): boolean {
  if (!block.enabled) return false;
  const c = block.condition;
  if (!c) return true;
  const key = c.dimension && c.dimension !== "total" ? c.dimension : null;
  const v = key ? result.dimension_scores[key] : result.total_score;
  if (v == null || !Number.isFinite(v)) return false;
  if (c.min != null && v < c.min) return false;
  if (c.max != null && v > c.max) return false;
  if (c.labelIn && c.labelIn.length > 0 && !c.labelIn.includes(result.label ?? "")) return false;
  return true;
}

/** چیدمان پیش‌فرضِ هم‌ارز با ترتیب استاندارد صفحه‌ی تفسیر */
export function defaultBlocks(): LayoutBlock[] {
  const mk = (type: BlockType): LayoutBlock => ({ ...newBlock(type) });
  return [
    "summary", "score", "status_card", "dimension", "strengths", "attention",
    "limitations", "referral", "followups", "path_cta",
  ].map((t) => mk(t as BlockType));
}
