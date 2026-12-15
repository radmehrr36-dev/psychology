import { boolean, index, int, json, mysqlTable, double, text, uniqueIndex, primaryKey, varchar } from "drizzle-orm/mysql-core";
import { categories, createdAt, day, pk, stamp, str, uid, updatedAt, users } from "./core.js";

/* ═══════════ آزمون‌ها، نسخه‌بندی، پاسخ و نتیجه ═══════════ */

export const tests = mysqlTable("tests", {
  id: pk(),
  slug: str("slug", 90).notNull(),
  titleFa: str("title_fa", 240).notNull(),
  titleEn: str("title_en", 240),
  shortDescription: text("short_description"),
  description: text("description"),
  coverUrl: text("cover_url"),
  categoryId: uid("category_id").references(() => categories.id, { onDelete: "set null" }),
  durationMinutes: int("duration_minutes"),
  reportType: str("report_type", 60),
  status: str("status", 24).notNull().default("draft"),
  reviewStatus: str("review_status", 24).notNull().default("pending"),
  sortOrder: int("sort_order").notNull().default(0),
  language: str("language", 8).notNull().default("fa"),
  version: int("version").notNull().default(1),
  scientificLead: str("scientific_lead", 200),
  isFree: boolean("is_free").notNull().default(true),
  priceIrr: int("price_irr"),
  sourceReference: text("source_reference"),
  licenseInfo: text("license_info"),
  reviewDueAt: stamp("review_due_at"),
  aiGuidance: json("ai_guidance").$type<Record<string, unknown> | null>(),
  /** بسته‌ی مستقل آزمون (TestPackage) — منبع اجرای Runtime */
  packageManifest: json("package_manifest").$type<Record<string, unknown> | null>(),
  packageData: json("package_data").$type<Record<string, unknown> | null>(),
  publishedAt: stamp("published_at"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("tests_slug_uq").on(t.slug), index("tests_status_idx").on(t.status, t.sortOrder)]);

export const testVersions = mysqlTable("test_versions", {
  id: pk(),
  testId: uid("test_id").notNull().references(() => tests.id, { onDelete: "cascade" }),
  versionLabel: str("version_label", 60).notNull(),
  status: str("status", 24).notNull().default("draft"),
  scoringRules: json("scoring_rules").$type<Record<string, unknown>>().notNull().default({ method: "sum" }),
  snapshot: json("snapshot").$type<Record<string, unknown> | null>(),
  packageData: json("package_data").$type<Record<string, unknown> | null>(),
  interpretationLayout: json("interpretation_layout").$type<Record<string, unknown> | null>(),
  aiInterpretation: json("ai_interpretation").$type<Record<string, unknown> | null>(),
  reviewNote: text("review_note"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy: uid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: stamp("approved_at"),
  publishedAt: stamp("published_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("test_version_uq").on(t.testId, t.versionLabel), index("test_version_status_idx").on(t.testId, t.status)]);

export const testQuestions = mysqlTable("test_questions", {
  id: pk(),
  versionId: uid("version_id").notNull().references(() => testVersions.id, { onDelete: "cascade" }),
  prompt: text("prompt").notNull(),
  helpText: text("help_text"),
  type: str("type", 24).notNull().default("likert"),
  isRequired: boolean("is_required").notNull().default(true),
  reverseScored: boolean("reverse_scored").notNull().default(false),
  dimension: str("dimension", 120),
  config: json("config").$type<Record<string, unknown>>().notNull().default({}),
  sortOrder: int("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("question_version_idx").on(t.versionId, t.sortOrder)]);

export const testQuestionOptions = mysqlTable("test_question_options", {
  id: pk(),
  questionId: uid("question_id").notNull().references(() => testQuestions.id, { onDelete: "cascade" }),
  label: str("label", 400).notNull(),
  value: str("value", 120),
  score: double("score").notNull().default(0),
  sortOrder: int("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("option_question_idx").on(t.questionId, t.sortOrder)]);

export const testInterpretations = mysqlTable("test_interpretations", {
  id: pk(),
  versionId: uid("version_id").notNull().references(() => testVersions.id, { onDelete: "cascade" }),
  dimension: str("dimension", 120).notNull().default("total"),
  minScore: double("min_score").notNull(),
  maxScore: double("max_score").notNull(),
  label: str("label", 200).notNull(),
  description: text("description").notNull(),
  sortOrder: int("sort_order").notNull().default(0),
}, (t) => [index("interp_version_idx").on(t.versionId, t.dimension)]);

export const testAttempts = mysqlTable("test_attempts", {
  id: pk(),
  testId: uid("test_id").notNull().references(() => tests.id, { onDelete: "cascade" }),
  versionId: uid("version_id").references(() => testVersions.id, { onDelete: "set null" }),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: str("status", 24).notNull().default("started"),
  startedAt: stamp("started_at").notNull().$defaultFn(() => new Date()),
  completedAt: stamp("completed_at"),
}, (t) => [index("attempt_user_idx").on(t.userId, t.status), index("attempt_test_idx").on(t.testId)]);

export const testAnswers = mysqlTable("test_answers", {
  attemptId: uid("attempt_id").notNull().references(() => testAttempts.id, { onDelete: "cascade" }),
  questionId: uid("question_id").notNull(),
  optionIds: json("option_ids").$type<string[]>().notNull().default([]),
  answeredAt: stamp("answered_at").notNull().$defaultFn(() => new Date()),
}, (t) => [primaryKey({ columns: [t.attemptId, t.questionId] })]);

export const testResults = mysqlTable("test_results", {
  attemptId: uid("attempt_id").primaryKey().references(() => testAttempts.id, { onDelete: "cascade" }),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  testId: uid("test_id").notNull().references(() => tests.id, { onDelete: "cascade" }),
  versionId: uid("version_id").references(() => testVersions.id, { onDelete: "set null" }),
  totalScore: double("total_score").notNull(),
  minScore: double("min_score"),
  maxScore: double("max_score"),
  dimensionScores: json("dimension_scores").$type<Record<string, number>>().notNull().default({}),
  interpretation: json("interpretation").$type<Record<string, unknown>>().notNull().default({}),
  subscaleInterpretations: json("subscale_interpretations").$type<unknown[]>().notNull().default([]),
  computedAt: stamp("computed_at").notNull().$defaultFn(() => new Date()),
}, (t) => [index("result_user_idx").on(t.userId, t.computedAt), index("result_test_idx").on(t.testId, t.versionId)]);

/* ═══════════ مسیرهای بهبود استاندارد ═══════════ */

export const improvementExercises = mysqlTable("improvement_exercises", {
  id: pk(),
  title: str("title", 150).notNull(),
  description: text("description"),
  goal: text("goal"),
  category: str("category", 60).notNull(),
  instructions: text("instructions").notNull(),
  durationMinutes: int("duration_minutes"),
  exerciseType: str("exercise_type", 24).notNull().default("reflection"),
  content: json("content").$type<Record<string, unknown>>().notNull().default({}),
  responseRequired: boolean("response_required").notNull().default(false),
  status: str("status", 24).notNull().default("draft"),
  version: int("version").notNull().default(1),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("exercise_status_idx").on(t.status, t.category)]);

export const improvementPaths = mysqlTable("improvement_paths", {
  id: pk(),
  title: str("title", 150).notNull(),
  description: text("description"),
  goal: text("goal"),
  topic: str("topic", 60).notNull(),
  userDescription: text("user_description"),
  durationDays: int("duration_days").notNull(),
  status: str("status", 24).notNull().default("draft"),
  version: int("version").notNull().default(1),
  sortOrder: int("sort_order").notNull().default(0),
  exclusiveGroup: str("exclusive_group", 60),
  publishedAt: stamp("published_at"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("path_status_idx").on(t.status, t.sortOrder)]);

export const improvementPathSteps = mysqlTable("improvement_path_steps", {
  id: pk(),
  pathId: uid("path_id").notNull().references(() => improvementPaths.id, { onDelete: "cascade" }),
  dayNumber: int("day_number").notNull(),
  title: str("title", 150).notNull(),
  description: text("description"),
  sortOrder: int("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("path_step_idx").on(t.pathId, t.sortOrder)]);

export const improvementPathActivities = mysqlTable("improvement_path_activities", {
  id: pk(),
  stepId: uid("step_id").notNull().references(() => improvementPathSteps.id, { onDelete: "cascade" }),
  exerciseId: uid("exercise_id").notNull().references(() => improvementExercises.id, { onDelete: "cascade" }),
  sortOrder: int("sort_order").notNull().default(0),
  isRequired: boolean("is_required").notNull().default(true),
  suggestedTime: str("suggested_time", 40),
  createdAt: createdAt(),
}, (t) => [index("path_activity_idx").on(t.stepId, t.sortOrder)]);

export const improvementRecommendationRules = mysqlTable("improvement_recommendation_rules", {
  id: pk(),
  title: str("title", 150).notNull(),
  testId: uid("test_id").notNull().references(() => tests.id, { onDelete: "cascade" }),
  versionId: uid("version_id").references(() => testVersions.id, { onDelete: "cascade" }),
  conditionMode: str("condition_mode", 16).notNull().default("all"),
  conditions: json("conditions").$type<unknown[]>().notNull().default([]),
  pathId: uid("path_id").notNull().references(() => improvementPaths.id, { onDelete: "cascade" }),
  priority: int("priority").notNull().default(100),
  strength: str("strength", 24).notNull().default("suggested"),
  isActive: boolean("is_active").notNull().default(false),
  adminNote: text("admin_note"),
  userNote: text("user_note"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("rule_test_idx").on(t.testId, t.isActive, t.priority)]);

export const improvementRecommendations = mysqlTable("improvement_recommendations", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  attemptId: uid("attempt_id").notNull().references(() => testAttempts.id, { onDelete: "cascade" }),
  ruleId: uid("rule_id").references(() => improvementRecommendationRules.id, { onDelete: "set null" }),
  pathId: uid("path_id").notNull().references(() => improvementPaths.id, { onDelete: "cascade" }),
  rank: int("rank").notNull().default(1),
  strength: str("strength", 24).notNull().default("suggested"),
  reason: text("reason"),
  explanation: json("explanation").$type<unknown[]>().notNull().default([]),
  status: str("status", 24).notNull().default("new"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("reco_attempt_path_uq").on(t.attemptId, t.pathId), index("reco_user_idx").on(t.userId, t.status)]);

export const userImprovementPlans = mysqlTable("user_improvement_plans", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  pathId: uid("path_id").references(() => improvementPaths.id, { onDelete: "set null" }),
  pathVersion: int("path_version").notNull().default(1),
  pathTitle: str("path_title", 200).notNull(),
  pathGoal: text("path_goal"),
  sourceAttemptId: uid("source_attempt_id").references(() => testAttempts.id, { onDelete: "set null" }),
  status: str("status", 24).notNull().default("active"),
  startedAt: stamp("started_at").notNull().$defaultFn(() => new Date()),
  plannedEndDate: day("planned_end_date").notNull(),
  pausedAt: stamp("paused_at"),
  completedAt: stamp("completed_at"),
  cancelledAt: stamp("cancelled_at"),
  createdAt: createdAt(),
}, (t) => [index("plan_user_idx").on(t.userId, t.status)]);

export const userPlanSteps = mysqlTable("user_plan_steps", {
  id: pk(),
  planId: uid("plan_id").notNull().references(() => userImprovementPlans.id, { onDelete: "cascade" }),
  dayNumber: int("day_number").notNull(),
  title: str("title", 200).notNull(),
  description: text("description"),
  sortOrder: int("sort_order").notNull().default(0),
}, (t) => [index("plan_step_idx").on(t.planId, t.sortOrder)]);

export const userPlanActivities = mysqlTable("user_plan_activities", {
  id: pk(),
  planId: uid("plan_id").notNull().references(() => userImprovementPlans.id, { onDelete: "cascade" }),
  planStepId: uid("plan_step_id").notNull().references(() => userPlanSteps.id, { onDelete: "cascade" }),
  exerciseId: uid("exercise_id").references(() => improvementExercises.id, { onDelete: "set null" }),
  exerciseVersion: int("exercise_version").notNull().default(1),
  title: str("title", 200).notNull(),
  goal: text("goal"),
  instructions: text("instructions").notNull(),
  durationMinutes: int("duration_minutes"),
  exerciseType: str("exercise_type", 24).notNull().default("reflection"),
  content: json("content").$type<Record<string, unknown>>().notNull().default({}),
  responseRequired: boolean("response_required").notNull().default(false),
  isRequired: boolean("is_required").notNull().default(true),
  suggestedTime: str("suggested_time", 40),
  sortOrder: int("sort_order").notNull().default(0),
  status: str("status", 24).notNull().default("pending"),
  response: json("response").$type<Record<string, unknown> | null>(),
  userNote: text("user_note"),
  startedAt: stamp("started_at"),
  completedAt: stamp("completed_at"),
  updatedAt: updatedAt(),
}, (t) => [index("plan_activity_idx").on(t.planId, t.status), index("plan_activity_step_idx").on(t.planStepId, t.sortOrder)]);

/** مسیر شخصی کاربر (پیشنهاد AI + تأیید خود کاربر) */
export const userAiPaths = mysqlTable("user_ai_paths", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: str("title", 160).notNull(),
  goal: text("goal"),
  reason: text("reason"),
  status: str("status", 24).notNull().default("draft"),
  minutesPerDay: int("minutes_per_day"),
  reviewAt: day("review_at"),
  steps: json("steps").$type<unknown[]>().notNull().default([]),
  interview: json("interview").$type<Record<string, unknown>>().notNull().default({}),
  approvedAt: stamp("approved_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("ai_path_user_idx").on(t.userId, t.status)]);

/** گفت‌وگوهای دستیار و تفسیر آزمون */
export const assistantConversations = mysqlTable("assistant_conversations", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: str("kind", 24).notNull().default("assistant"),
  contextId: uid("context_id"),
  title: str("title", 160).notNull().default("گفت‌وگوی جدید"),
  payload: json("payload").$type<Record<string, unknown>>().notNull().default({}),
  archivedAt: stamp("archived_at"),
  lastMessageAt: stamp("last_message_at").notNull().$defaultFn(() => new Date()),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("conv_user_idx").on(t.userId, t.kind, t.lastMessageAt)]);

export const assistantMessages = mysqlTable("assistant_messages", {
  id: pk(),
  conversationId: uid("conversation_id").notNull().references(() => assistantConversations.id, { onDelete: "cascade" }),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: str("role", 16).notNull(),
  body: text("body").notNull(),
  meta: json("meta").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [index("msg_conv_idx").on(t.conversationId, t.createdAt)]);

export { varchar };
