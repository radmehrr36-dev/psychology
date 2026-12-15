import type {
  AiInterpretationConfig,
  InterpretationRange,
  ReadyBlockType,
  ReadyInterpretationConfig,
  ReadyLayoutBlock,
  SafeFormulaKind,
  ScoringConfig,
  SubscaleDefinition,
  TestManifest,
  TestMetadata,
  TestPackage,
  TestPackageOption,
  TestPackageQuestion,
  TestQuestionKind,
  TestReferences,
} from "./types";

const QUESTION_KINDS: TestQuestionKind[] = ["single_choice", "multi_choice", "likert", "boolean", "scale"];
const FORMULAS: SafeFormulaKind[] = ["sum", "average", "weighted_sum", "percentage"];
const READY_BLOCK_TYPES: ReadyBlockType[] = [
  "header", "total_score", "status_badge", "standard_interpretation",
  "subscales_table", "range_message", "text_note", "scientific_disclaimer",
  "specialist_referral", "divider",
];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const cleanStr = (v: unknown, max = 500): string => (typeof v === "string" ? v.replace(/<[^>]*>/g, "").trim().slice(0, max) : "");
const safeUrl = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return null;
  if (/^(\/images\/|https:\/\/)/i.test(s)) return s.slice(0, 500);
  return null;
};

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  sanitized: TestPackage | null;
}

function sanitizeOption(raw: unknown, qNo: number, oNo: number, errors: string[]): TestPackageOption | null {
  if (!isRecord(raw)) {
    errors.push(`گزینه‌ی ${oNo} سؤال ${qNo} ساختار معتبر ندارد.`);
    return null;
  }
  const label = cleanStr(raw.label, 300);
  if (!label) {
    errors.push(`متن گزینه‌ی ${oNo} سؤال ${qNo} خالی است.`);
    return null;
  }
  const score = isNum(raw.score) ? raw.score : Number(raw.score);
  if (!Number.isFinite(score)) {
    errors.push(`امتیاز گزینه‌ی ${oNo} سؤال ${qNo} عدد معتبر نیست.`);
    return null;
  }
  return {
    id: cleanStr(raw.id, 80) || `opt-${qNo}-${oNo}`,
    label,
    value: cleanStr(raw.value, 80) || String(oNo),
    score,
    sort_order: isNum(raw.sort_order) ? Math.round(raw.sort_order) : oNo - 1,
    ...(isRecord(raw.translations) ? { translations: raw.translations as TestPackageOption["translations"] } : {}),
  };
}

function sanitizeQuestion(raw: unknown, qNo: number, errors: string[]): TestPackageQuestion | null {
  if (!isRecord(raw)) {
    errors.push(`سؤال ${qNo} ساختار معتبر ندارد.`);
    return null;
  }
  const prompt = cleanStr(raw.prompt, 1200);
  if (!prompt) {
    errors.push(`متن سؤال ${qNo} خالی است.`);
    return null;
  }
  const type = QUESTION_KINDS.includes(raw.type as TestQuestionKind) ? (raw.type as TestQuestionKind) : null;
  if (!type) {
    errors.push(`نوع سؤال ${qNo} معتبر نیست.`);
    return null;
  }
  const rawOpts = Array.isArray(raw.options) ? raw.options : [];
  if (rawOpts.length === 0) {
    errors.push(`سؤال ${qNo} حداقل یک گزینه نیاز دارد.`);
    return null;
  }
  const options = rawOpts
    .map((o, j) => sanitizeOption(o, qNo, j + 1, errors))
    .filter((o): o is TestPackageOption => o !== null)
    .sort((a, b) => a.sort_order - b.sort_order);

  if (options.length === 0) return null;
  return {
    id: cleanStr(raw.id, 80) || `q-${qNo}`,
    prompt,
    help_text: cleanStr(raw.help_text, 600) || null,
    type,
    is_required: raw.is_required !== false,
    dimension: cleanStr(raw.dimension, 80) || null,
    reverse_scored: raw.reverse_scored === true,
    weight: isNum(raw.weight) && raw.weight > 0 ? Math.min(raw.weight, 100) : 1,
    sort_order: isNum(raw.sort_order) ? Math.round(raw.sort_order) : qNo - 1,
    options,
  };
}

export function sanitizeReadyBlock(raw: unknown): ReadyLayoutBlock | null {
  if (!isRecord(raw)) return null;
  if (!READY_BLOCK_TYPES.includes(raw.type as ReadyBlockType)) return null;
  const condRaw = isRecord(raw.condition) ? raw.condition : null;
  const condition = condRaw
    ? {
        dimension: cleanStr(condRaw.dimension, 60) || undefined,
        min: isNum(condRaw.min) ? condRaw.min : null,
        max: isNum(condRaw.max) ? condRaw.max : null,
        labelIn: Array.isArray(condRaw.labelIn)
          ? condRaw.labelIn.map((x) => cleanStr(x, 80)).filter(Boolean).slice(0, 12)
          : undefined,
      }
    : null;
  return {
    id: cleanStr(raw.id, 60) || `rb-${Math.random().toString(36).slice(2, 8)}`,
    type: raw.type as ReadyBlockType,
    title: cleanStr(raw.title, 120) || undefined,
    body: cleanStr(raw.body, 2000) || undefined,
    enabled: raw.enabled !== false,
    condition: condition && (condition.dimension || condition.min != null || condition.max != null || condition.labelIn?.length) ? condition : null,
  };
}

export function defaultReadyBlocks(): ReadyLayoutBlock[] {
  return [
    { id: "rb-head", type: "header", enabled: true },
    { id: "rb-score", type: "total_score", enabled: true },
    { id: "rb-interp", type: "standard_interpretation", enabled: true },
    { id: "rb-sub", type: "subscales_table", enabled: true },
    { id: "rb-disc", type: "scientific_disclaimer", enabled: true },
    { id: "rb-ref", type: "specialist_referral", enabled: true },
  ];
}

/** اعتبارسنجی و پاک‌سازی کامل یک بسته آزمون (JSON خام) پیش از اجرا، واردکردن یا انتشار */
export function validateTestPackage(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(raw)) {
    return { valid: false, errors: ["فایل بسته باید یک شیء JSON معتبر باشد."], warnings, sanitized: null };
  }

  const mRaw = isRecord(raw.manifest) ? raw.manifest : {};
  const metaRaw = isRecord(raw.metadata) ? raw.metadata : {};
  const slug = cleanStr(metaRaw.slug ?? mRaw.slug, 100).toLowerCase();
  const titleFa = cleanStr(metaRaw.title_fa, 180);
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) errors.push("شناسه/slug آزمون معتبر نیست (فقط حروف انگلیسی کوچک، عدد و خط تیره).");
  if (!titleFa) errors.push("نام فارسی آزمون (metadata.title_fa) الزامی است.");

  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  if (rawQuestions.length === 0) errors.push("بسته باید حداقل یک سؤال داشته باشد.");
  const questions = rawQuestions
    .map((q, i) => sanitizeQuestion(q, i + 1, errors))
    .filter((q): q is TestPackageQuestion => q !== null)
    .sort((a, b) => a.sort_order - b.sort_order);

  // بررسی یکتا بودن شناسه‌ی سؤالات
  const qIds = new Set<string>();
  for (const q of questions) {
    if (qIds.has(q.id)) errors.push(`شناسه‌ی سؤال تکراری است: ${q.id}`);
    qIds.add(q.id);
  }

  const scRaw = isRecord(raw.scoring) ? raw.scoring : {};
  const method = FORMULAS.includes(scRaw.method as SafeFormulaKind) ? (scRaw.method as SafeFormulaKind) : "sum";
  const subscales: SubscaleDefinition[] = (Array.isArray(scRaw.subscales) ? scRaw.subscales : [])
    .filter(isRecord)
    .map((s, i) => ({
      id: cleanStr(s.id, 60) || `sub-${i + 1}`,
      name: cleanStr(s.name, 100) || `خرده‌مقیاس ${i + 1}`,
      description: cleanStr(s.description, 400) || undefined,
      formula: FORMULAS.includes(s.formula as SafeFormulaKind) ? (s.formula as SafeFormulaKind) : method,
      min_score: isNum(s.min_score) ? s.min_score : null,
      max_score: isNum(s.max_score) ? s.max_score : null,
      question_ids: Array.isArray(s.question_ids) ? s.question_ids.map((x) => cleanStr(x, 80)).filter(Boolean) : undefined,
    }));

  const scoring: ScoringConfig = {
    method,
    min_score: isNum(scRaw.min_score) ? scRaw.min_score : null,
    max_score: isNum(scRaw.max_score) ? scRaw.max_score : null,
    description: cleanStr(scRaw.description, 600) || undefined,
    subscales,
  };

  const intRaw = isRecord(raw.interpretations) ? raw.interpretations : {};
  const ranges: InterpretationRange[] = (Array.isArray(intRaw.ranges) ? intRaw.ranges : [])
    .filter(isRecord)
    .map((r, i) => {
      const min = isNum(r.min_score) ? r.min_score : Number(r.min_score);
      const max = isNum(r.max_score) ? r.max_score : Number(r.max_score);
      const label = cleanStr(r.label, 120);
      const description = cleanStr(r.description, 2000);
      if (!label || !Number.isFinite(min) || !Number.isFinite(max) || max < min) {
        errors.push(`بازه‌ی تفسیری شماره‌ی ${i + 1} معتبر نیست.`);
        return null;
      }
      return {
        id: cleanStr(r.id, 60) || `rng-${i + 1}`,
        dimension: cleanStr(r.dimension, 80) || "total",
        min_score: min,
        max_score: max,
        label,
        description,
        sort_order: isNum(r.sort_order) ? Math.round(r.sort_order) : i,
      } satisfies InterpretationRange;
    })
    .filter((r): r is InterpretationRange => r !== null)
    .sort((a, b) => a.sort_order - b.sort_order);

  if (ranges.length === 0) warnings.push("هیچ بازه‌ی تفسیری آماده تعریف نشده است.");

  const readyLayoutRaw = isRecord(intRaw.layout) ? intRaw.layout : null;
  const readyBlocks = readyLayoutRaw && Array.isArray(readyLayoutRaw.blocks)
    ? readyLayoutRaw.blocks.map(sanitizeReadyBlock).filter((b): b is ReadyLayoutBlock => b !== null)
    : [];

  const interpretations: ReadyInterpretationConfig = {
    enabled: intRaw.enabled !== false,
    ranges,
    layout: readyBlocks.length > 0
      ? {
          version: isNum(readyLayoutRaw?.version) ? Math.round(readyLayoutRaw!.version as number) : 1,
          updated_at: cleanStr(readyLayoutRaw?.updated_at, 40) || new Date().toISOString(),
          blocks: readyBlocks,
        }
      : null,
  };

  const aiRaw = isRecord(raw.ai_interpretation) ? raw.ai_interpretation : {};
  const ai_interpretation: AiInterpretationConfig = {
    enabled: aiRaw.enabled !== false,
    measures: cleanStr(aiRaw.measures, 1200) || undefined,
    not_measures: cleanStr(aiRaw.not_measures, 1200) || undefined,
    scoring_notes: cleanStr(aiRaw.scoring_notes, 1200) || undefined,
    forbidden_claims: Array.isArray(aiRaw.forbidden_claims) ? aiRaw.forbidden_claims.map((x) => cleanStr(x, 300)).filter(Boolean).slice(0, 12) : undefined,
    allowed_exercises: Array.isArray(aiRaw.allowed_exercises) ? aiRaw.allowed_exercises.map((x) => cleanStr(x, 300)).filter(Boolean).slice(0, 12) : undefined,
    referral_criteria: cleanStr(aiRaw.referral_criteria, 1200) || undefined,
    custom_prompt: cleanStr(aiRaw.custom_prompt, 3000) || undefined,
    required_inputs: Array.isArray(aiRaw.required_inputs) ? aiRaw.required_inputs.map((x) => cleanStr(x, 80)).filter(Boolean).slice(0, 12) : undefined,
    layout: isRecord(aiRaw.layout) ? aiRaw.layout : null,
  };

  const refRaw = isRecord(raw.references) ? raw.references : {};
  const references: TestReferences = {
    scientific_lead: cleanStr(refRaw.scientific_lead, 160) || null,
    source_reference: cleanStr(refRaw.source_reference, 600) || null,
    license_info: cleanStr(refRaw.license_info, 400) || null,
    limitations: Array.isArray(refRaw.limitations) ? refRaw.limitations.map((x) => cleanStr(x, 400)).filter(Boolean).slice(0, 12) : [],
    review_due_at: cleanStr(refRaw.review_due_at, 40) || null,
  };

  const metadata: TestMetadata = {
    slug,
    title_fa: titleFa,
    title_en: cleanStr(metaRaw.title_en, 180) || null,
    short_description: cleanStr(metaRaw.short_description, 500) || null,
    description: cleanStr(metaRaw.description, 4000) || null,
    category: cleanStr(metaRaw.category, 80) || null,
    tags: Array.isArray(metaRaw.tags) ? metaRaw.tags.map((x) => cleanStr(x, 40)).filter(Boolean).slice(0, 12) : [],
    duration_minutes: isNum(metaRaw.duration_minutes) && metaRaw.duration_minutes > 0 ? Math.round(metaRaw.duration_minutes) : null,
    report_type: cleanStr(metaRaw.report_type, 60) || "score",
    cover_url: safeUrl(metaRaw.cover_url),
    language: cleanStr(metaRaw.language, 10) || "fa",
    is_free: metaRaw.is_free !== false,
    price_irr: isNum(metaRaw.price_irr) ? Math.max(0, Math.round(metaRaw.price_irr)) : null,
  };

  const manifest: TestManifest = {
    schema_version: "1.0",
    test_id: cleanStr(mRaw.test_id, 80) || slug,
    slug,
    version: cleanStr(mRaw.version, 30) || "v1",
    status: (["draft", "in_review", "published", "archived"].includes(String(mRaw.status)) ? mRaw.status : "draft") as TestManifest["status"],
    review_status: (["not_required", "pending", "approved", "rejected"].includes(String(mRaw.review_status)) ? mRaw.review_status : "not_required") as TestManifest["review_status"],
    published_at: cleanStr(mRaw.published_at, 40) || null,
    updated_at: cleanStr(mRaw.updated_at, 40) || new Date().toISOString(),
    files: {
      metadata: "metadata.json",
      questions: "questions.json",
      scoring: "scoring.json",
      interpretations: "interpretations.json",
      ai_interpretation: "ai-interpretation.json",
      references: "references.json",
    },
  };

  if (errors.length > 0) return { valid: false, errors, warnings, sanitized: null };

  const sanitized: TestPackage = {
    manifest,
    metadata,
    questions,
    scoring,
    interpretations,
    ai_interpretation,
    references,
    ...(isRecord(raw.translations) ? { translations: raw.translations as TestPackage["translations"] } : {}),
  };
  return { valid: true, errors: [], warnings, sanitized };
}
