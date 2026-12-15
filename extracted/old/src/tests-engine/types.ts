/**
 * معماری مستقل آزمون‌های روان‌شناسی (Test Package Architecture v1.0)
 * هر آزمون یک بسته‌ی مستقل، قابل حمل و بدون وابستگی اجباری به ساختار داخلی دیتابیس است.
 * هیچ کد دلخواه، HTML خام یا تابع اجرایی در این ساختار نگهداری نمی‌شود.
 */

export type TestQuestionKind = "single_choice" | "multi_choice" | "likert" | "boolean" | "scale";

export type TestPublishState = "draft" | "in_review" | "published" | "archived";
export type TestReviewState = "not_required" | "pending" | "approved" | "rejected";

export interface LocalizedText {
  fa: string;
  en?: string;
  ar?: string;
}

export interface TestPackageOption {
  id: string;
  label: string;
  value: string;
  score: number;
  sort_order: number;
  translations?: Partial<Record<"en" | "ar", string>>;
}

export interface TestPackageQuestion {
  id: string;
  prompt: string;
  help_text?: string | null;
  type: TestQuestionKind;
  is_required: boolean;
  dimension?: string | null;
  reverse_scored?: boolean;
  weight?: number;
  sort_order: number;
  options: TestPackageOption[];
  translations?: Partial<Record<"en" | "ar", { prompt?: string; help_text?: string }>>;
}

/** فرمول امن مبتنی بر ساختار قطعی — بدون eval یا کد دلخواه */
export type SafeFormulaKind = "sum" | "average" | "weighted_sum" | "percentage";

export interface SubscaleDefinition {
  id: string;
  name: string;
  description?: string;
  formula: SafeFormulaKind;
  min_score?: number | null;
  max_score?: number | null;
  question_ids?: string[];
}

export interface ScoringConfig {
  method: SafeFormulaKind;
  min_score?: number | null;
  max_score?: number | null;
  description?: string;
  subscales: SubscaleDefinition[];
}

export interface InterpretationRange {
  id: string;
  dimension: string; // "total" یا نام خرده‌مقیاس
  min_score: number;
  max_score: number;
  label: string;
  description: string;
  severity?: "low" | "moderate" | "elevated" | "high" | "info";
  sort_order: number;
}

export type ReadyBlockType =
  | "header"
  | "total_score"
  | "status_badge"
  | "standard_interpretation"
  | "subscales_table"
  | "range_message"
  | "text_note"
  | "scientific_disclaimer"
  | "specialist_referral"
  | "divider";

export interface ReadyLayoutBlock {
  id: string;
  type: ReadyBlockType;
  title?: string;
  body?: string;
  enabled: boolean;
  condition?: {
    dimension?: string;
    min?: number | null;
    max?: number | null;
    labelIn?: string[];
  } | null;
}

export interface ReadyInterpretationConfig {
  enabled: boolean;
  ranges: InterpretationRange[];
  layout?: {
    version: number;
    updated_at: string;
    blocks: ReadyLayoutBlock[];
  } | null;
}

export interface AiInterpretationConfig {
  enabled: boolean;
  measures?: string;
  not_measures?: string;
  scoring_notes?: string;
  forbidden_claims?: string[];
  allowed_exercises?: string[];
  referral_criteria?: string;
  custom_prompt?: string;
  required_inputs?: string[];
  layout?: Record<string, unknown> | null;
}

export interface TestMetadata {
  slug: string;
  title_fa: string;
  title_en?: string | null;
  short_description?: string | null;
  description?: string | null;
  category?: string | null;
  tags?: string[];
  duration_minutes?: number | null;
  report_type?: string | null;
  cover_url?: string | null;
  language: string;
  is_free: boolean;
  price_irr?: number | null;
}

export interface TestReferences {
  scientific_lead?: string | null;
  source_reference?: string | null;
  license_info?: string | null;
  limitations?: string[];
  review_due_at?: string | null;
}

export interface TestManifest {
  schema_version: "1.0";
  test_id: string;
  slug: string;
  version: string;
  status: TestPublishState;
  review_status: TestReviewState;
  published_at?: string | null;
  updated_at: string;
  files: {
    metadata: string;
    questions: string;
    scoring: string;
    interpretations: string;
    ai_interpretation: string;
    references: string;
  };
}

/** بسته‌ی کامل و خودکفای یک آزمون */
export interface TestPackage {
  manifest: TestManifest;
  metadata: TestMetadata;
  questions: TestPackageQuestion[];
  scoring: ScoringConfig;
  interpretations: ReadyInterpretationConfig;
  ai_interpretation: AiInterpretationConfig;
  references: TestReferences;
  translations?: Partial<Record<"en" | "ar", Record<string, unknown>>>;
  assets?: Array<{ key: string; path: string; kind: "image" | "audio" | "document" }>;
}

/** نمای ساختار چندفایلی معادل `tests/{test-id}/...` برای خروجی یا سرور خارجی */
export interface TestPackageFileBundle {
  "manifest.json": TestManifest;
  "metadata.json": TestMetadata;
  "questions.json": TestPackageQuestion[];
  "scoring.json": ScoringConfig;
  "interpretations.json": ReadyInterpretationConfig;
  "ai-interpretation.json": AiInterpretationConfig;
  "references.json": TestReferences;
}
