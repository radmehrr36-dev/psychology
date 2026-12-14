import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { can, requirePermission, requireUsable, writeAudit } from "../../core/permissions.js";
import { publishToUser } from "../../core/realtime.js";
import { defineRpcGroup, num, obj, optStr, str, uuidOf, tehranToday } from "./types.js";
import type { RpcContext } from "./types.js";

/**
 * قواعد پیشنهاد مسیر — قرارداد واحد فرانت‌اند/بک‌اند:
 *   Leaf  = { metric: "total" | "dimension", dimension?, op, value?, value2? }
 *   Group = { mode: "all" | "any", conditions: ConditionNode[] }
 * برای سازگاری با قواعد قدیمی، { dimension, op, value, min, max } نیز پذیرفته می‌شود.
 */
export interface RuleLeaf {
  metric?: string;
  dimension?: string;
  op?: string;
  value?: number;
  value2?: number;
  min?: number;
  max?: number;
}
export interface RuleGroup {
  mode?: "all" | "any";
  conditions?: RuleNode[];
}
export type RuleNode = RuleLeaf | RuleGroup;

export interface LeafTrace {
  metric: string;
  op: string;
  expected: number | null;
  expected_to: number | null;
  actual: number | null;
  exists: boolean;
  matched: boolean;
}
export interface EvaluationTrace {
  matched: boolean;
  leaves: LeafTrace[];
}

export interface EngineRule {
  id: string;
  title: string;
  testId: string;
  versionId: string | null;
  conditionMode: string;
  conditions: unknown[];
  pathId: string;
  priority: number;
  strength: string;
  isActive: boolean;
  userNote: string | null;
}
export interface EnginePath {
  id: string;
  title: string;
  exclusiveGroup: string | null;
  status: string;
  durationDays: number;
}
export interface RuleEntry {
  rule_id: string;
  rule_title: string;
  path_id: string;
  path_title: string | null;
  priority: number;
  strength: string;
  matched: boolean;
  conditions: LeafTrace[];
  result: "suggested" | "not_matched" | "inactive" | "version_mismatch" | "path_unavailable" | "duplicate_path" | "exclusive_group" | "cap_reached" | "stopped_by_definite";
  message: string;
}
export interface EngineOutput {
  entries: RuleEntry[];
  suggested: Array<{ rule_id: string; path_id: string; path_title: string; rank: number; strength: string; reason: string | null; conditions: LeafTrace[] }>;
}

const MAX_RECOMMENDATIONS = 3;

function isGroup(node: RuleNode): node is RuleGroup {
  return Boolean(node && typeof node === "object" && Array.isArray((node as RuleGroup).conditions));
}

function metricOf(leaf: RuleLeaf): string {
  if (typeof leaf.metric === "string" && leaf.metric && leaf.metric !== "dimension") return leaf.metric;
  if (typeof leaf.dimension === "string" && leaf.dimension) return leaf.dimension;
  return "total";
}

function numericValue(v: unknown): number | null {
  const n = Number(v);
  return typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? (Number.isFinite(n) ? n : null) : null;
}

/** ارزیابی یک برگ شرط؛ exists/not_exists معنای واقعی «وجود بعد در نتیجه» را دارند */
export function evaluateLeaf(leaf: RuleLeaf, dims: Record<string, number>, total: number): LeafTrace {
  const metric = metricOf(leaf);
  const known = metric === "total" || Object.prototype.hasOwnProperty.call(dims, metric);
  const raw = metric === "total" ? total : dims[metric];
  const actual = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
  const op = String(leaf.op ?? "eq").toLowerCase();
  const value = numericValue(leaf.value);
  const value2 = numericValue(leaf.value2) ?? numericValue(leaf.max);
  let matched = false;
  switch (op) {
    case "exists": matched = known && actual !== null; break;
    case "not_exists": matched = !(known && actual !== null); break;
    case "eq": matched = known && actual !== null && value !== null && actual === value; break;
    case "neq": matched = known && actual !== null && value !== null && actual !== value; break;
    case "gt": matched = known && actual !== null && value !== null && actual > value; break;
    case "gte": matched = known && actual !== null && value !== null && actual >= value; break;
    case "lt": matched = known && actual !== null && value !== null && actual < value; break;
    case "lte": matched = known && actual !== null && value !== null && actual <= value; break;
    case "between": {
      const low = value ?? numericValue(leaf.min) ?? 0;
      const high = value2 ?? value;
      matched = known && actual !== null && high !== null && actual >= low && actual <= high;
      break;
    }
    default: matched = false;
  }
  return { metric, op, expected: value ?? numericValue(leaf.min) ?? null, expected_to: op === "between" ? (value2 ?? value) : null, actual, exists: known, matched };
}

/** ارزیابی بازگشتی گروه‌های AND/OR تودرتو */
export function evaluateNode(node: RuleNode, dims: Record<string, number>, total: number, fallbackMode: "all" | "any" = "all"): EvaluationTrace {
  if (!isGroup(node)) return { matched: evaluateLeaf(node, dims, total).matched, leaves: [evaluateLeaf(node, dims, total)] };
  const children = Array.isArray(node.conditions) ? node.conditions : [];
  if (children.length === 0) return { matched: false, leaves: [] };
  const mode = node.mode === "any" || node.mode === "all" ? node.mode : fallbackMode;
  const traces = children.map((child) => evaluateNode(child, dims, total, mode));
  const matched = mode === "all" ? traces.every((t) => t.matched) : traces.some((t) => t.matched);
  return { matched, leaves: traces.flatMap((t) => t.leaves) };
}

/** موتور واقعی انتخاب پیشنهاد — مشترک بین اجرای آزمون و ابزار آزمایش مدیر */
export function runRecommendationEngine(input: {
  rules: EngineRule[];
  paths: Map<string, EnginePath>;
  dims: Record<string, number>;
  total: number;
  versionId: string | null;
}): EngineOutput {
  const entries: RuleEntry[] = [];
  const suggested: EngineOutput["suggested"] = [];
  const usedPaths = new Set<string>();
  const usedGroups = new Set<string>();
  let rank = 0;
  let definiteHit = false;

  const ordered = [...input.rules].sort((a, b) => Number(b.priority) - Number(a.priority));
  for (const rule of ordered) {
    const path = input.paths.get(rule.pathId) ?? null;
    const base = {
      rule_id: rule.id, rule_title: rule.title, path_id: rule.pathId, path_title: path?.title ?? null,
      priority: Number(rule.priority), strength: rule.strength,
    };
    const push = (result: RuleEntry["result"], message: string, matched = false, conditions: LeafTrace[] = []) =>
      entries.push({ ...base, matched, conditions, result, message });

    if (!rule.isActive) { push("inactive", "قاعده غیرفعال است و در پیشنهاد واقعی استفاده نمی‌شود."); continue; }
    if (definiteHit) { push("stopped_by_definite", "قاعده‌ی قطعی با اولویت بالاتر اجرای قواعد کم‌اولویت را متوقف کرده است."); continue; }
    if (rule.versionId && rule.versionId !== input.versionId) {
      push("version_mismatch", "این قاعده مخصوص نسخه‌ی دیگری از آزمون است."); continue;
    }
    const trace = evaluateNode({ mode: rule.conditionMode === "any" ? "any" : "all", conditions: (rule.conditions ?? []) as RuleNode[] }, input.dims, input.total);
    if (!trace.matched) { push("not_matched", "شرط‌های این قاعده با نتیجه‌ی آزمون برقرار نشد.", false, trace.leaves); continue; }
    if (!path || path.status !== "published") { push("path_unavailable", "مسیر این قاعده منتشر نشده یا در دسترس نیست.", true, trace.leaves); continue; }
    if (usedPaths.has(path.id)) { push("duplicate_path", "این مسیر قبلاً توسط قاعده‌ی دیگری پیشنهاد شده است.", true, trace.leaves); continue; }
    if (path.exclusiveGroup && usedGroups.has(path.exclusiveGroup)) {
      push("exclusive_group", "مسیر هم‌گروه قبلاً پیشنهاد شده و این مسیر با آن تداخل دارد.", true, trace.leaves); continue;
    }
    if (suggested.length >= MAX_RECOMMENDATIONS) { push("cap_reached", "سقف سه پیشنهاد پر شده است.", true, trace.leaves); continue; }

    usedPaths.add(path.id);
    if (path.exclusiveGroup) usedGroups.add(path.exclusiveGroup);
    rank += 1;
    suggested.push({
      rule_id: rule.id, path_id: path.id, path_title: path.title, rank, strength: rule.strength,
      reason: rule.userNote ?? rule.title, conditions: trace.leaves,
    });
    push("suggested", "قاعده برقرار است و مسیر پیشنهاد شد.", true, trace.leaves);
    if (rule.strength === "definite") definiteHit = true;
  }
  return { entries, suggested };
}

/** تولید پیشنهاد مسیر بر اساس نتیجه‌ی ذخیره‌شده؛ idempotent برای همان تلاش آزمون */
export async function generateRecommendations(attemptId: string, userId: string): Promise<number> {
  const [result] = await db.select().from(S.testResults).where(eq(S.testResults.attemptId, attemptId)).limit(1);
  if (!result || result.userId !== userId) return 0;
  const rules = await db.select().from(S.improvementRecommendationRules)
    .where(and(eq(S.improvementRecommendationRules.testId, result.testId), eq(S.improvementRecommendationRules.isActive, true)))
    .orderBy(desc(S.improvementRecommendationRules.priority));
  const pathRows = await db.select().from(S.improvementPaths).where(inArray(S.improvementPaths.id, [...new Set(rules.map((r) => r.pathId))]));
  const paths = new Map<string, EnginePath>(pathRows.map((p) => [p.id, { id: p.id, title: p.title, exclusiveGroup: p.exclusiveGroup, status: p.status, durationDays: p.durationDays }]));
  const output = runRecommendationEngine({
    rules: rules.map((r) => ({
      id: r.id, title: r.title, testId: r.testId, versionId: r.versionId, conditionMode: r.conditionMode,
      conditions: (r.conditions ?? []) as unknown[], pathId: r.pathId, priority: r.priority, strength: r.strength,
      isActive: r.isActive, userNote: r.userNote,
    })),
    paths,
    dims: (result.dimensionScores ?? {}) as Record<string, number>,
    total: Number(result.totalScore),
    versionId: result.versionId,
  });

  const chosenPaths = new Set(output.suggested.map((s) => s.path_id));
  const existing = await db.select().from(S.improvementRecommendations).where(eq(S.improvementRecommendations.attemptId, attemptId));
  const stale = existing.filter((r) => !chosenPaths.has(r.pathId) && r.status === "new").map((r) => r.id);
  if (stale.length) await db.delete(S.improvementRecommendations).where(inArray(S.improvementRecommendations.id, stale));

  for (const item of output.suggested) {
    await db.insert(S.improvementRecommendations).values({
      userId, attemptId, ruleId: item.rule_id, pathId: item.path_id, rank: item.rank,
      strength: item.strength, reason: item.reason, explanation: item.conditions as unknown as Record<string, unknown>[],
      status: "new",
    }).onDuplicateKeyUpdate({
      set: { rank: item.rank, strength: item.strength, reason: item.reason, explanation: item.conditions as unknown as Record<string, unknown>[] },
    });
  }
  if (output.suggested.length) publishToUser(userId, "recommendations", { attempt_id: attemptId });
  return output.suggested.length;
}

/* ─────────── محاسبات برنامه و شاخص‌های پیشرفت ─────────── */

interface PlanActivityLike { status: string; isRequired: boolean; planStepId: string }
const isDone = (status: string) => status === "completed";
const isSkipped = (status: string) => status === "skipped";
const isOpen = (status: string) => !isDone(status) && !isSkipped(status);

export function planMetrics(activities: PlanActivityLike[], dayNumber: number, stepDayById: Map<string, number>) {
  const total = activities.length;
  const completed = activities.filter((a) => isDone(a.status)).length;
  const skipped = activities.filter((a) => isSkipped(a.status)).length;
  const eligible = total - skipped;
  const required = activities.filter((a) => a.isRequired);
  const due = activities.filter((a) => (stepDayById.get(a.planStepId) ?? 1) <= dayNumber);
  const dueCompleted = due.filter((a) => isDone(a.status)).length;
  return {
    total, completed, skipped, remaining: total - completed - skipped,
    percent: eligible > 0 ? Math.round((completed / eligible) * 100) : 0,
    required_total: required.length,
    required_completed: required.filter((a) => isDone(a.status)).length,
    due_total: due.length,
    due_completed: dueCompleted,
    adherence: due.length > 0 ? Math.round((dueCompleted / due.length) * 100) : null,
  };
}

function dayIndex(startedAt: Date) {
  return Math.max(1, Math.floor((Date.now() - startedAt.getTime()) / 86400_000) + 1);
}

function plannedDaysOf(startedAt: Date, plannedEnd: string) {
  const end = new Date(`${plannedEnd}T23:59:59Z`);
  const diff = Math.floor((end.getTime() - startedAt.getTime()) / 86400_000) + 1;
  return Math.max(1, Number.isFinite(diff) ? diff : 1);
}

async function summariesForPlans(plans: Array<typeof S.userImprovementPlans.$inferSelect>) {
  if (plans.length === 0) return [];
  const planIds = plans.map((p) => p.id);
  const steps = await db.select().from(S.userPlanSteps).where(inArray(S.userPlanSteps.planId, planIds)).orderBy(asc(S.userPlanSteps.sortOrder));
  const activities = await db.select().from(S.userPlanActivities).where(inArray(S.userPlanActivities.planId, planIds)).orderBy(asc(S.userPlanActivities.sortOrder));
  return plans.map((plan) => {
    const planSteps = steps.filter((s) => s.planId === plan.id);
    const stepDayById = new Map(planSteps.map((s) => [s.id, s.dayNumber]));
    const acts = activities.filter((a) => a.planId === plan.id);
    const index = dayIndex(plan.startedAt);
    const plannedDays = plannedDaysOf(plan.startedAt, plan.plannedEndDate);
    return {
      id: plan.id, path_id: plan.pathId, title: plan.pathTitle, status: plan.status,
      started_at: plan.startedAt.toISOString(), planned_end_date: plan.plannedEndDate,
      completed_at: plan.completedAt?.toISOString() ?? null,
      metrics: { ...planMetrics(acts, index, stepDayById), day_index: index, planned_days: plannedDays },
      steps: planSteps, activities: acts, stepDayById,
    };
  });
}

function briefActivity(a: typeof S.userPlanActivities.$inferSelect, stepDayById: Map<string, number>) {
  return {
    id: a.id, title: a.title, status: a.status === "pending" ? "not_started" : a.status,
    duration_minutes: a.durationMinutes, exercise_type: a.exerciseType, is_required: a.isRequired,
    suggested_time: a.suggestedTime, day_number: stepDayById.get(a.planStepId) ?? 1,
  };
}

async function setPlanStatus(ctx: RpcContext, args: Record<string, unknown>) {
  requireUsable(ctx.actor);
  const id = uuidOf(args.p_plan_id);
  const status = str(args.p_status);
  if (!["active", "paused", "cancelled"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
  const [plan] = await db.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, id)).limit(1);
  if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
  if (plan.status === "completed" || plan.status === "cancelled") throw conflict("برنامه‌ی تکمیل‌شده یا لغوشده قابل تغییر وضعیت نیست.");
  await db.update(S.userImprovementPlans).set({
    status, pausedAt: status === "paused" ? new Date() : null,
    cancelledAt: status === "cancelled" ? new Date() : null,
  }).where(eq(S.userImprovementPlans.id, id));
  return true;
}

export function registerImprovementRpcs(): void {
  defineRpcGroup({
    async my_improvement_overview(_args, ctx) {
      requireUsable(ctx.actor);
      const plans = await db.select().from(S.userImprovementPlans)
        .where(eq(S.userImprovementPlans.userId, ctx.actor.id)).orderBy(desc(S.userImprovementPlans.startedAt)).limit(20);
      const summaries = await summariesForPlans(plans);
      const activeSummary = summaries.find((s) => s.status === "active") ?? null;
      const active = activeSummary ? {
        id: activeSummary.id, path_id: activeSummary.path_id, title: activeSummary.title, status: activeSummary.status,
        goal: plans.find((p) => p.id === activeSummary.id)?.pathGoal ?? null,
        started_at: activeSummary.started_at, planned_end_date: activeSummary.planned_end_date, completed_at: activeSummary.completed_at,
        metrics: activeSummary.metrics,
        today: activeSummary.activities
          .filter((a) => (activeSummary.stepDayById.get(a.planStepId) ?? 1) <= activeSummary.metrics.day_index && isOpen(a.status))
          .slice(0, 8).map((a) => briefActivity(a, activeSummary.stepDayById)),
        overdue: activeSummary.activities
          .filter((a) => (activeSummary.stepDayById.get(a.planStepId) ?? 1) < activeSummary.metrics.day_index && isOpen(a.status))
          .slice(0, 8).map((a) => briefActivity(a, activeSummary.stepDayById)),
        overdue_count: activeSummary.activities.filter((a) => (activeSummary.stepDayById.get(a.planStepId) ?? 1) < activeSummary.metrics.day_index && isOpen(a.status)).length,
      } : null;
      return {
        active_plan: active,
        today: tehranToday(),
        plans: summaries.map(({ steps: _steps, activities: _acts, stepDayById: _days, ...rest }) => rest),
      };
    },

    async my_path_recommendations(_args, ctx) {
      requireUsable(ctx.actor);
      const rows = await db.select().from(S.improvementRecommendations)
        .where(eq(S.improvementRecommendations.userId, ctx.actor.id)).orderBy(asc(S.improvementRecommendations.rank)).limit(20);
      if (rows.length === 0) return [];
      const pathIds = [...new Set(rows.map((r) => r.pathId))];
      const paths = await db.select().from(S.improvementPaths).where(inArray(S.improvementPaths.id, pathIds));
      const plans = await db.select().from(S.userImprovementPlans)
        .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), inArray(S.userImprovementPlans.pathId, pathIds)));
      const byId = new Map(paths.map((p) => [p.id, p]));
      return rows.map((r) => {
        const p = byId.get(r.pathId);
        return {
          id: r.id, attempt_id: r.attemptId, path_id: r.pathId, title: p?.title ?? "", topic: p?.topic ?? "", goal: p?.goal ?? null,
          description: p?.description ?? null, user_description: p?.userDescription ?? null, duration_days: p?.durationDays ?? 0,
          strength: r.strength, reason: r.reason, explanation: r.explanation, rank: r.rank, status: r.status,
          plan_id: plans.find((pl) => pl.pathId === r.pathId && pl.status === "active")?.id ?? null,
        };
      }).filter((r) => r.title);
    },

    async result_path_recommendations(args, ctx) {
      requireUsable(ctx.actor);
      const attemptId = uuidOf(args.p_attempt_id);
      const [attempt] = await db.select().from(S.testAttempts).where(eq(S.testAttempts.id, attemptId)).limit(1);
      if (!attempt || attempt.userId !== ctx.actor.id) throw forbidden("دسترسی به این نتیجه مجاز نیست.");
      const [result] = await db.select().from(S.testResults).where(eq(S.testResults.attemptId, attemptId)).limit(1);
      if (!result) throw notFound("نتیجه‌ی این آزمون هنوز آماده نیست.");
      let rows = await db.select().from(S.improvementRecommendations)
        .where(and(eq(S.improvementRecommendations.attemptId, attemptId), eq(S.improvementRecommendations.userId, ctx.actor.id)))
        .orderBy(asc(S.improvementRecommendations.rank));
      if (rows.length === 0) {
        await generateRecommendations(attemptId, ctx.actor.id);
        rows = await db.select().from(S.improvementRecommendations)
          .where(and(eq(S.improvementRecommendations.attemptId, attemptId), eq(S.improvementRecommendations.userId, ctx.actor.id)))
          .orderBy(asc(S.improvementRecommendations.rank));
      }
      if (rows.length === 0) return [];
      const pathIds = [...new Set(rows.map((r) => r.pathId))];
      const paths = await db.select().from(S.improvementPaths).where(inArray(S.improvementPaths.id, pathIds));
      const plans = await db.select().from(S.userImprovementPlans)
        .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), inArray(S.userImprovementPlans.pathId, pathIds)));
      const byId = new Map(paths.map((p) => [p.id, p]));
      return rows.map((r) => {
        const p = byId.get(r.pathId);
        return {
          id: r.id, attempt_id: r.attemptId, path_id: r.pathId, title: p?.title ?? "", topic: p?.topic ?? "", goal: p?.goal ?? null,
          description: p?.description ?? null, duration_days: p?.durationDays ?? 0, reason: r.reason,
          strength: r.strength, rank: r.rank, status: r.status,
          plan_id: plans.find((pl) => pl.pathId === r.pathId && pl.status === "active")?.id ?? null,
        };
      }).filter((r) => r.title && r.path_id);
    },

    async get_improvement_path_detail(args, ctx) {
      const pathId = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, pathId)).limit(1);
      if (!path) throw notFound("مسیر یافت نشد.");
      const privileged = can(ctx.actor, "paths", "write") || can(ctx.actor, "paths", "publish");
      if (path.status !== "published" && !privileged) throw notFound("این مسیر در دسترس نیست.");
      const steps = await db.select().from(S.improvementPathSteps).where(eq(S.improvementPathSteps.pathId, pathId)).orderBy(asc(S.improvementPathSteps.sortOrder));
      const stepIds = steps.map((s) => s.id);
      const links = stepIds.length ? await db.select().from(S.improvementPathActivities).where(inArray(S.improvementPathActivities.stepId, stepIds)).orderBy(asc(S.improvementPathActivities.sortOrder)) : [];
      const exIds = [...new Set(links.map((l) => l.exerciseId))];
      const exercises = exIds.length ? await db.select().from(S.improvementExercises).where(inArray(S.improvementExercises.id, exIds)) : [];
      const exById = new Map(exercises.map((e) => [e.id, e]));
      const pathData = {
        id: path.id, title: path.title, description: path.description, goal: path.goal, topic: path.topic,
        user_description: path.userDescription, duration_days: path.durationDays, status: path.status, version: path.version,
      };
      return {
        ...pathData,
        path: pathData,
        steps: steps.map((s) => ({
          id: s.id, day_number: s.dayNumber, title: s.title, description: s.description, sort_order: s.sortOrder,
          activities: links.filter((l) => l.stepId === s.id).map((l) => {
            const e = exById.get(l.exerciseId);
            return {
              id: l.id, exercise_id: l.exerciseId, is_required: l.isRequired, suggested_time: l.suggestedTime,
              title: e?.title ?? "", goal: e?.goal ?? null, description: e?.description ?? null,
              duration_minutes: e?.durationMinutes ?? null, exercise_type: e?.exerciseType ?? "reflection",
            };
          }),
        })),
        viewer_is_admin: privileged,
      };
    },

    /** شروع برنامه از مسیر منتشرشده — Snapshot گرفتن از تمرین‌ها (اتمیک) */
    async start_improvement_plan(args, ctx) {
      requireUsable(ctx.actor);
      const pathId = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, pathId)).limit(1);
      if (!path || path.status !== "published") throw notFound("این مسیر در دسترس نیست.");
      const recommendationId = optStr(args.p_recommendation_id);
      const attemptId = optStr(args.p_attempt_id);
      if (attemptId) {
        const [attempt] = await db.select().from(S.testAttempts).where(eq(S.testAttempts.id, attemptId)).limit(1);
        if (!attempt || attempt.userId !== ctx.actor.id) throw forbidden("این تلاش آزمون به حساب شما تعلق ندارد.");
      }
      if (recommendationId) {
        const [rec] = await db.select().from(S.improvementRecommendations).where(eq(S.improvementRecommendations.id, recommendationId)).limit(1);
        if (!rec || rec.userId !== ctx.actor.id || rec.pathId !== pathId) throw forbidden("این پیشنهاد برای حساب یا مسیر شما معتبر نیست.");
        if (attemptId && rec.attemptId !== attemptId) throw forbidden("شناسه‌ی پیشنهاد و تلاش آزمون هم‌خوانی ندارند.");
      }

      return await withTransaction(async (tx) => {
        const running = await tx.select().from(S.userImprovementPlans)
          .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), eq(S.userImprovementPlans.status, "active"))).for("update");
        if (path.exclusiveGroup) {
          const sameGroup = await tx.select({ id: S.userImprovementPlans.id }).from(S.userImprovementPlans)
            .innerJoin(S.improvementPaths, eq(S.improvementPaths.id, S.userImprovementPlans.pathId))
            .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), eq(S.userImprovementPlans.status, "active"), eq(S.improvementPaths.exclusiveGroup, path.exclusiveGroup)));
          if (sameGroup.length) throw conflict("یک مسیر هم‌گروه هم‌اکنون فعال است؛ ابتدا آن را کامل یا متوقف کنید.");
        }
        if (running.some((r) => r.pathId === pathId)) return running.find((r) => r.pathId === pathId)!.id;

        const steps = await tx.select().from(S.improvementPathSteps).where(eq(S.improvementPathSteps.pathId, pathId)).orderBy(asc(S.improvementPathSteps.sortOrder));
        if (steps.length === 0) throw conflict("برای این مسیر هنوز مرحله‌ای تعریف نشده است.");
        const links = await tx.select().from(S.improvementPathActivities).where(inArray(S.improvementPathActivities.stepId, steps.map((s) => s.id))).orderBy(asc(S.improvementPathActivities.sortOrder));
        if (links.length === 0) throw conflict("برای این مسیر هنوز تمرینی تعریف نشده است.");
        const exIds = [...new Set(links.map((l) => l.exerciseId))];
        const exercises = exIds.length ? await tx.select().from(S.improvementExercises).where(inArray(S.improvementExercises.id, exIds)) : [];
        const exById = new Map(exercises.map((e) => [e.id, e]));

        const plannedEnd = new Date(Date.now() + path.durationDays * 86400_000).toISOString().slice(0, 10);
        const [plan] = await tx.insert(S.userImprovementPlans).values({
          userId: ctx.actor.id, pathId, pathVersion: path.version, pathTitle: path.title, pathGoal: path.goal,
          sourceAttemptId: attemptId || null, status: "active", plannedEndDate: plannedEnd,
        }).$returningId();

        for (const s of steps) {
          const [step] = await tx.insert(S.userPlanSteps).values({ planId: plan.id, dayNumber: s.dayNumber, title: s.title, description: s.description, sortOrder: s.sortOrder }).$returningId();
          for (const l of links.filter((x) => x.stepId === s.id)) {
            const e = exById.get(l.exerciseId);
            if (!e || e.status !== "published") continue;
            await tx.insert(S.userPlanActivities).values({
              planId: plan.id, planStepId: step.id, exerciseId: e.id, exerciseVersion: e.version,
              title: e.title, goal: e.goal, instructions: e.instructions, durationMinutes: e.durationMinutes,
              exerciseType: e.exerciseType, content: e.content, responseRequired: e.responseRequired,
              isRequired: l.isRequired, suggestedTime: l.suggestedTime, sortOrder: l.sortOrder, status: "not_started",
            });
          }
        }
        if (recommendationId) {
          await tx.update(S.improvementRecommendations).set({ status: "started" }).where(eq(S.improvementRecommendations.id, recommendationId));
        }
        return plan.id;
      });
    },

    async begin_plan_activity(args, ctx) {
      requireUsable(ctx.actor);
      const id = uuidOf(args.p_activity_id);
      const [a] = await db.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.id, id)).limit(1);
      if (!a) throw notFound("فعالیت یافت نشد.");
      const [plan] = await db.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, a.planId)).limit(1);
      if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
      if (plan.status !== "active") throw conflict("این برنامه فعال نیست.");
      if (a.status === "completed" || a.status === "skipped") throw conflict("این فعالیت بسته شده است.");
      if (a.status === "not_started" || a.status === "pending") {
        await db.update(S.userPlanActivities).set({ status: "in_progress", startedAt: new Date(), updatedAt: new Date() }).where(eq(S.userPlanActivities.id, id));
      }
      return true;
    },

    /** ثبت انجام فعالیت + پیشروی مرحله + تکمیل خودکار برنامه؛ خروجی PlanMetrics */
    async complete_plan_activity(args, ctx) {
      requireUsable(ctx.actor);
      const id = uuidOf(args.p_activity_id);
      const response = obj(args.p_response);
      const note = optStr(args.p_note);

      const result = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.id, id)).limit(1).for("update");
        const activity = rows[0];
        if (!activity) throw notFound("فعالیت یافت نشد.");
        const [plan] = await tx.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, activity.planId)).limit(1).for("update");
        if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
        if (plan.status !== "active") throw conflict("این برنامه فعال نیست.");
        if (activity.status === "skipped") throw conflict("این فعالیت رد شده و قابل تکمیل نیست.");
        if (activity.responseRequired && Object.keys(response).length === 0 && !note) {
          throw badRequest("برای این تمرین ثبت پاسخ یا یادداشت الزامی است.");
        }
        await tx.update(S.userPlanActivities).set({
          status: "completed", response, userNote: note,
          startedAt: activity.startedAt ?? new Date(), completedAt: new Date(), updatedAt: new Date(),
        }).where(eq(S.userPlanActivities.id, id));

        const all = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.planId, plan.id));
        const required = all.filter((a) => a.isRequired && a.status !== "skipped");
        const done = required.length > 0 && required.every((a) => a.status === "completed" || a.id === id);
        if (done) {
          await tx.update(S.userImprovementPlans).set({ status: "completed", completedAt: new Date() }).where(eq(S.userImprovementPlans.id, plan.id));
          await tx.insert(S.notifications).values({
            userId: ctx.actor.id, kind: "plan_completed", title: "برنامه‌ی شما کامل شد",
            body: `همه‌ی تمرین‌های الزامی «${plan.pathTitle}» انجام شد. برای ارزیابی مجدد می‌توانید آزمون را تکرار کنید.`,
            link: "/account/progress", relatedId: plan.id,
          });
        }
        return { planId: plan.id, completedPlan: done };
      });
      publishToUser(ctx.actor.id, "plan_activity", { plan_id: result.planId });
      const [plan] = await db.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, result.planId)).limit(1);
      const [summary] = await summariesForPlans(plan ? [plan] : []);
      return summary?.metrics ?? null;
    },

    async skip_plan_activity(args, ctx) {
      requireUsable(ctx.actor);
      const id = uuidOf(args.p_activity_id);
      const result = await withTransaction(async (tx) => {
        const [activity] = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.id, id)).limit(1).for("update");
        if (!activity) throw notFound("فعالیت یافت نشد.");
        const [plan] = await tx.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, activity.planId)).limit(1).for("update");
        if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
        if (plan.status !== "active") throw conflict("این برنامه فعال نیست.");
        if (activity.isRequired) throw badRequest("فعالیت‌های الزامی قابل ردکردن نیستند.");
        if (activity.status === "completed") throw conflict("فعالیت تکمیل‌شده قابل ردکردن نیست.");
        await tx.update(S.userPlanActivities).set({ status: "skipped", updatedAt: new Date() }).where(eq(S.userPlanActivities.id, id));
        return plan.id;
      });
      publishToUser(ctx.actor.id, "plan_activity", { plan_id: result });
      const [plan] = await db.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, result)).limit(1);
      const [summary] = await summariesForPlans(plan ? [plan] : []);
      return summary?.metrics ?? null;
    },

    async set_improvement_plan_status(args, ctx) { return await setPlanStatus(ctx, args); },
    async set_plan_status(args, ctx) { return await setPlanStatus(ctx, args); },

    async generate_improvement_recommendations(args, ctx) {
      requireUsable(ctx.actor);
      return await generateRecommendations(uuidOf(args.p_attempt_id), ctx.actor.id);
    },

    /* ─────────── مدیریت ─────────── */
    async set_improvement_path_status(args, ctx) {
      const status = str(args.p_status);
      if (!["draft", "published", "archived"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
      requirePermission(ctx.actor, "paths", status === "published" ? "publish" : "write");
      const id = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, id)).limit(1);
      if (!path) throw notFound("مسیر یافت نشد.");
      if (status === "published" && path.status === "archived") throw conflict("مسیر آرشیوشده ابتدا باید بازبینی شود.");
      await db.update(S.improvementPaths).set({
        status, publishedAt: status === "published" ? new Date() : path.publishedAt, updatedAt: new Date(), updatedBy: ctx.actor.id,
      }).where(eq(S.improvementPaths.id, id));
      await writeAudit(ctx.actor, "improvement.path.status", "improvement_paths", { resourceId: id, metadata: { from: path.status, to: status } });
      return true;
    },

    async admin_improvement_overview(args, ctx) {
      requirePermission(ctx.actor, "paths", "read");
      const days = Math.min(Math.max(num(args.p_days, 30), 1), 365);
      const since = new Date(Date.now() - days * 86400_000);

      const [pathRows, exerciseRows, ruleRows, planRows] = await Promise.all([
        db.select({ status: S.improvementPaths.status, n: sql<number>`count(*)` }).from(S.improvementPaths).groupBy(S.improvementPaths.status),
        db.select({ status: S.improvementExercises.status, n: sql<number>`count(*)` }).from(S.improvementExercises).groupBy(S.improvementExercises.status),
        db.select({ active: S.improvementRecommendationRules.isActive, n: sql<number>`count(*)` }).from(S.improvementRecommendationRules).groupBy(S.improvementRecommendationRules.isActive),
        db.select({ status: S.userImprovementPlans.status, n: sql<number>`count(*)`, period: sql<number>`sum(case when ${S.userImprovementPlans.createdAt} >= ${since} then 1 else 0 end)` })
          .from(S.userImprovementPlans).groupBy(S.userImprovementPlans.status),
      ]);
      const pathCount = (st: string) => Number(pathRows.find((r) => r.status === st)?.n ?? 0);
      const exCount = (st: string) => Number(exerciseRows.find((r) => r.status === st)?.n ?? 0);
      const planCount = (st: string) => Number(planRows.find((r) => r.status === st)?.n ?? 0);

      const [activityAgg] = await db.select({
        assigned: sql<number>`count(*)`,
        completed: sql<number>`sum(case when ${S.userPlanActivities.status} = 'completed' then 1 else 0 end)`,
        skipped: sql<number>`sum(case when ${S.userPlanActivities.status} = 'skipped' then 1 else 0 end)`,
        completed_period: sql<number>`sum(case when ${S.userPlanActivities.status} = 'completed' and ${S.userPlanActivities.updatedAt} >= ${since} then 1 else 0 end)`,
      }).from(S.userPlanActivities);

      const startedTotal = planRows.reduce((sum, r) => sum + Number(r.n), 0);
      const startedPeriod = planRows.reduce((sum, r) => sum + Number(r.period), 0);
      const completed = planCount("completed");
      const cancelled = planCount("cancelled");
      const rateBase = startedTotal - cancelled;
      const assigned = Number(activityAgg?.assigned ?? 0);
      const skipped = Number(activityAgg?.skipped ?? 0);
      const completedActs = Number(activityAgg?.completed ?? 0);

      const popularPaths = await db.select({
        path_id: S.userImprovementPlans.pathId, title: S.improvementPaths.title,
        plans: sql<number>`count(*)`,
        completed: sql<number>`sum(case when ${S.userImprovementPlans.status} = 'completed' then 1 else 0 end)`,
      }).from(S.userImprovementPlans)
        .innerJoin(S.improvementPaths, eq(S.improvementPaths.id, S.userImprovementPlans.pathId))
        .groupBy(S.userImprovementPlans.pathId, S.improvementPaths.title)
        .orderBy(desc(sql`count(*)`)).limit(5);

      const popularExercises = await db.select({
        exercise_id: S.userPlanActivities.exerciseId, title: S.improvementExercises.title,
        assigned: sql<number>`count(${S.userPlanActivities.id})`,
        completed: sql<number>`sum(case when ${S.userPlanActivities.status} = 'completed' then 1 else 0 end)`,
      }).from(S.userPlanActivities)
        .innerJoin(S.improvementExercises, eq(S.improvementExercises.id, S.userPlanActivities.exerciseId))
        .groupBy(S.userPlanActivities.exerciseId, S.improvementExercises.title)
        .orderBy(desc(sql`count(${S.userPlanActivities.id})`)).limit(5);

      // ریزش: اولین مرحله‌ای که الزامی‌هایش در برنامه‌های متوقف/لغوشده ناتمام مانده است
      const stoppedPlans = await db.select().from(S.userImprovementPlans)
        .where(inArray(S.userImprovementPlans.status, ["paused", "cancelled"])).limit(500);
      const dropoffMap = new Map<string, { path_title: string; day_number: number; step_title: string; count: number }>();
      if (stoppedPlans.length) {
        const stoppedIds = stoppedPlans.map((p) => p.id);
        const steps = await db.select().from(S.userPlanSteps).where(inArray(S.userPlanSteps.planId, stoppedIds)).orderBy(asc(S.userPlanSteps.dayNumber));
        const acts = await db.select().from(S.userPlanActivities).where(inArray(S.userPlanActivities.planId, stoppedIds));
        for (const plan of stoppedPlans) {
          const planSteps = steps.filter((s) => s.planId === plan.id);
          for (const step of planSteps) {
            const stepActs = acts.filter((a) => a.planStepId === step.id && a.isRequired);
            if (stepActs.some((a) => a.status !== "completed")) {
              const key = `${plan.pathTitle}|${step.dayNumber}|${step.title}`;
              const cur = dropoffMap.get(key) ?? { path_title: plan.pathTitle, day_number: step.dayNumber, step_title: step.title, count: 0 };
              cur.count += 1;
              dropoffMap.set(key, cur);
              break;
            }
          }
        }
      }

      return {
        period_days: days,
        paths: { total: pathRows.reduce((a, r) => a + Number(r.n), 0), published: pathCount("published"), draft: pathCount("draft"), archived: pathCount("archived") },
        exercises: { total: exerciseRows.reduce((a, r) => a + Number(r.n), 0), published: exCount("published") },
        rules: { total: ruleRows.reduce((a, r) => a + Number(r.n), 0), active: Number(ruleRows.find((r) => r.active)?.n ?? 0) },
        plans: {
          started_total: startedTotal, started_period: startedPeriod, active: planCount("active"), completed,
          paused: planCount("paused"), cancelled, completion_rate: rateBase > 0 ? Math.round((completed / rateBase) * 100) : null,
        },
        activities: {
          assigned, completed: completedActs, completed_period: Number(activityAgg?.completed_period ?? 0), skipped,
          completion_rate: assigned - skipped > 0 ? Math.round((completedActs / (assigned - skipped)) * 100) : null,
        },
        popular_paths: popularPaths.map((p) => ({ path_id: p.path_id, title: p.title, plans: Number(p.plans), completed: Number(p.completed) })),
        popular_exercises: popularExercises.map((p) => ({ exercise_id: p.exercise_id, title: p.title, assigned: Number(p.assigned), completed: Number(p.completed) })),
        dropoff: [...dropoffMap.values()].sort((a, b) => b.count - a.count).slice(0, 8),
      };
    },
  });
}
