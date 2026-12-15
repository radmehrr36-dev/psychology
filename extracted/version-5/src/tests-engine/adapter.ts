import type { TestInterpretation, TestOption, TestQuestion, TestRow, TestVersion } from "../lib/types";
import type { PublishedVersion, SnapshotQuestion } from "../site/publishedVersion";
import { validateTestPackage } from "./schema";
import type {
  ReadyInterpretationConfig,
  SafeFormulaKind,
  TestPackage,
  TestPackageFileBundle,
  TestPackageQuestion,
} from "./types";

/**
 * لایه‌ی سازگاری بین دیتابیس فعلی (MySQL) و معماری مستقل بسته آزمون.
 * • هیچ داده‌ی موجودی حذف یا تغییر داده نمی‌شود.
 * • مدیر می‌تواند هر آزمون دیتابیس را به‌صورت بسته استاندارد JSON صادر کند یا
 *   یک بسته معتبر را به نسخه‌ی پیش‌نویس آزمون در دیتابیس وارد کند.
 */
export function buildPackageFromDb(params: {
  test: TestRow & { ai_guidance?: Record<string, unknown> | null };
  version: TestVersion | null;
  questions: TestQuestion[];
  options: TestOption[];
  interpretations: TestInterpretation[];
}): TestPackage {
  const { test, version, questions, options, interpretations } = params;
  const g = (test.ai_guidance ?? {}) as Record<string, unknown>;
  const rules = (version?.scoring_rules ?? {}) as Record<string, unknown>;
  const method = (["sum", "average", "weighted_sum", "percentage"].includes(String(rules.method))
    ? String(rules.method)
    : "sum") as SafeFormulaKind;

  const pkgQuestions: TestPackageQuestion[] = [...questions]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((q) => {
      const qOpts = options
        .filter((o) => o.question_id === q.id)
        .sort((a, b) => a.sort_order - b.sort_order);
      return {
        id: q.id,
        prompt: q.prompt,
        help_text: q.help_text,
        type: q.type,
        is_required: q.is_required,
        dimension: q.dimension,
        reverse_scored: false,
        weight: 1,
        sort_order: q.sort_order,
        options: qOpts.map((o) => ({
          id: o.id,
          label: o.label,
          value: o.value ?? String(o.sort_order + 1),
          score: o.score,
          sort_order: o.sort_order,
        })),
      };
    });

  const dims = Array.from(new Set(pkgQuestions.map((q) => q.dimension).filter((d): d is string => Boolean(d))));
  const readyRaw = (g.ready_interpretation && typeof g.ready_interpretation === "object"
    ? g.ready_interpretation
    : {}) as Record<string, unknown>;

  const readyConfig: ReadyInterpretationConfig = {
    enabled: readyRaw.enabled !== false,
    ranges: [...interpretations]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((i) => ({
        id: i.id,
        dimension: i.dimension || "total",
        min_score: i.min_score,
        max_score: i.max_score,
        label: i.label,
        description: i.description,
        sort_order: i.sort_order,
      })),
    layout: (readyRaw.layout as ReadyInterpretationConfig["layout"]) ?? null,
  };

  return {
    manifest: {
      schema_version: "1.0",
      test_id: test.id,
      slug: test.slug,
      version: version?.version_label ?? `v${test.version}`,
      status: test.status,
      review_status: test.review_status,
      published_at: test.published_at,
      updated_at: version?.updated_at ?? test.updated_at,
      files: {
        metadata: "metadata.json",
        questions: "questions.json",
        scoring: "scoring.json",
        interpretations: "interpretations.json",
        ai_interpretation: "ai-interpretation.json",
        references: "references.json",
      },
    },
    metadata: {
      slug: test.slug,
      title_fa: test.title_fa,
      title_en: test.title_en,
      short_description: test.short_description,
      description: test.description,
      duration_minutes: test.duration_minutes,
      report_type: test.report_type,
      cover_url: test.cover_url,
      language: test.language || "fa",
      is_free: test.is_free,
      price_irr: test.price_irr,
    },
    questions: pkgQuestions,
    scoring: {
      method,
      description: typeof rules.description === "string" ? rules.description : undefined,
      subscales: dims.map((d, idx) => ({
        id: `sub-${idx + 1}`,
        name: d,
        formula: method,
      })),
    },
    interpretations: readyConfig,
    ai_interpretation: {
      enabled: g.ai_enabled !== false,
      measures: typeof g.measures === "string" ? g.measures : undefined,
      not_measures: typeof g.not_measures === "string" ? g.not_measures : undefined,
      scoring_notes: typeof g.scoring_notes === "string" ? g.scoring_notes : undefined,
      forbidden_claims: Array.isArray(g.forbidden_claims) ? (g.forbidden_claims as string[]) : undefined,
      allowed_exercises: Array.isArray(g.allowed_exercises) ? (g.allowed_exercises as string[]) : undefined,
      referral_criteria: typeof g.referral_criteria === "string" ? g.referral_criteria : undefined,
      custom_prompt: typeof g.custom_prompt === "string" ? g.custom_prompt : undefined,
      layout: g.layout && typeof g.layout === "object" ? (g.layout as Record<string, unknown>) : null,
    },
    references: {
      scientific_lead: test.scientific_lead,
      source_reference: test.source_reference ?? null,
      license_info: test.license_info ?? null,
      review_due_at: test.review_due_at ?? null,
      limitations: typeof g.not_measures === "string" && g.not_measures.trim() ? [g.not_measures.trim()] : [],
    },
  };
}

/** تبدیل بسته به ساختار چندفایلی معادل tests/{test-id}/... */
export function toPackageFileBundle(pkg: TestPackage): TestPackageFileBundle {
  return {
    "manifest.json": pkg.manifest,
    "metadata.json": pkg.metadata,
    "questions.json": pkg.questions,
    "scoring.json": pkg.scoring,
    "interpretations.json": pkg.interpretations,
    "ai-interpretation.json": pkg.ai_interpretation,
    "references.json": pkg.references,
  };
}

/** تبدیل پوشه‌ی چندفایلی (درصورت بارگذاری از سرور خارجی) به TestPackage واحد */
export function fromPackageFileBundle(files: Partial<TestPackageFileBundle>): ReturnType<typeof validateTestPackage> {
  return validateTestPackage({
    manifest: files["manifest.json"],
    metadata: files["metadata.json"],
    questions: files["questions.json"],
    scoring: files["scoring.json"],
    interpretations: files["interpretations.json"],
    ai_interpretation: files["ai-interpretation.json"],
    references: files["references.json"],
  });
}

/** تبدیل یک TestPackage معتبر به PublishedVersion برای موتور مشترک اجرای آزمون */
export function packageToPublishedVersion(pkg: TestPackage): PublishedVersion {
  const questions: SnapshotQuestion[] = pkg.questions
    .filter((q) => q.type === "single_choice" || q.type === "multi_choice" || q.type === "likert" || q.type === "boolean" || q.type === "scale")
    .map((q) => ({
      id: q.id,
      prompt: q.prompt,
      help_text: q.help_text ?? null,
      // انواع boolean و scale روی موتور انتخابگر یک‌تایی نگاشت می‌شوند تا سازگار بمانند
      type: q.type === "multi_choice" ? "multi_choice" : q.type === "likert" ? "likert" : "single_choice",
      is_required: q.is_required,
      dimension: q.dimension ?? null,
      sort_order: q.sort_order,
      options: q.options.map((o) => ({ id: o.id, label: o.label, sort_order: o.sort_order })),
    }));
  return {
    id: pkg.manifest.test_id,
    version_label: pkg.manifest.version,
    scoring_rules: { method: pkg.scoring.method, description: pkg.scoring.description },
    questions,
  };
}

export interface PackageDiff {
  questionsAdded: number;
  questionsRemoved: number;
  questionsChanged: number;
  scoringChanged: boolean;
  interpretationsChanged: boolean;
  details: string[];
}

/** مقایسه‌ی دو نسخه‌ی بسته یا نسخه‌ی دیتابیس برای پیش‌نمایش تغییرات مدیر */
export function diffTestVersions(
  base: { questions: Array<{ prompt: string; type: string; dimension?: string | null }>; scoringMethod: string; interpretationsCount: number },
  target: { questions: Array<{ prompt: string; type: string; dimension?: string | null }>; scoringMethod: string; interpretationsCount: number }
): PackageDiff {
  const basePrompts = new Map(base.questions.map((q) => [q.prompt.trim(), q]));
  const targetPrompts = new Map(target.questions.map((q) => [q.prompt.trim(), q]));
  let questionsAdded = 0;
  let questionsRemoved = 0;
  let questionsChanged = 0;
  const details: string[] = [];

  for (const [prompt, q] of targetPrompts) {
    const old = basePrompts.get(prompt);
    if (!old) {
      questionsAdded++;
      details.push(`+ سؤال جدید: ${prompt.slice(0, 60)}`);
    } else if (old.type !== q.type || (old.dimension ?? "") !== (q.dimension ?? "")) {
      questionsChanged++;
      details.push(`~ تغییر در سؤال: ${prompt.slice(0, 60)}`);
    }
  }
  for (const [prompt] of basePrompts) {
    if (!targetPrompts.has(prompt)) {
      questionsRemoved++;
      details.push(`- حذف سؤال: ${prompt.slice(0, 60)}`);
    }
  }

  const scoringChanged = base.scoringMethod !== target.scoringMethod;
  if (scoringChanged) details.push(`~ روش امتیازدهی: ${base.scoringMethod} ← ${target.scoringMethod}`);
  const interpretationsChanged = base.interpretationsCount !== target.interpretationsCount;
  if (interpretationsChanged) details.push(`~ تعداد بازه‌های تفسیر: ${base.interpretationsCount} ← ${target.interpretationsCount}`);

  return { questionsAdded, questionsRemoved, questionsChanged, scoringChanged, interpretationsChanged, details };
}
