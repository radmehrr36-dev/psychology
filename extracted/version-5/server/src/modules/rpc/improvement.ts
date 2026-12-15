import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, withTransaction, type Executor } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { requirePermission, requireUsable, writeAudit } from "../../core/permissions.js";
import { publishToUser } from "../../core/realtime.js";
import { defineRpcGroup, num, obj, optStr, str, uuidOf, type RpcHandler } from "./types.js";

interface RuleCondition { dimension?: string; op?: string; value?: number; min?: number; max?: number }

function matches(condition: RuleCondition, dims: Record<string, number>, total: number): boolean {
  const dim = condition.dimension || "total";
  const value = dim === "total" ? total : (dims[dim] ?? 0);
  switch (condition.op) {
    case "gte": return value >= num(condition.value);
    case "gt": return value > num(condition.value);
    case "lte": return value <= num(condition.value);
    case "lt": return value < num(condition.value);
    case "eq": return value === num(condition.value);
    case "between": return value >= num(condition.min) && value <= num(condition.max);
    default: return false;
  }
}

/** تولید پیشنهاد مسیر بر اساس قواعد فعال (منطق generate_improvement_recommendations) */
export async function generateRecommendations(attemptId: string, userId: string): Promise<number> {
  const [result] = await db.select().from(S.testResults).where(eq(S.testResults.attemptId, attemptId)).limit(1);
  if (!result || result.userId !== userId) return 0;
  const rules = await db.select().from(S.improvementRecommendationRules)
    .where(and(eq(S.improvementRecommendationRules.testId, result.testId), eq(S.improvementRecommendationRules.isActive, true)))
    .orderBy(asc(S.improvementRecommendationRules.priority));
  if (rules.length === 0) return 0;

  const dims = (result.dimensionScores ?? {}) as Record<string, number>;
  const total = Number(result.totalScore);
  let rank = 0;
  let created = 0;

  for (const rule of rules) {
    if (rule.versionId && result.versionId && rule.versionId !== result.versionId) continue;
    const conditions = (rule.conditions ?? []) as RuleCondition[];
    if (conditions.length === 0) continue;
    const results = conditions.map((c) => matches(c, dims, total));
    const ok = rule.conditionMode === "any" ? results.some(Boolean) : results.every(Boolean);
    if (!ok) continue;
    const [path] = await db.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, rule.pathId)).limit(1);
    if (!path || path.status !== "published") continue;
    rank += 1;
    const inserted = await db.insert(S.improvementRecommendations).values({
      userId, attemptId, ruleId: rule.id, pathId: rule.pathId, rank,
      strength: rule.strength, reason: rule.userNote ?? rule.title,
      explanation: conditions.map((c, i) => ({ dimension: c.dimension ?? "total", op: c.op, matched: results[i] })),
    }).onDuplicateKeyUpdate({ set: { rank } }).catch(() => null);
    if (inserted) created += 1;
  }
  if (created > 0) publishToUser(userId, "recommendations", { attempt_id: attemptId });
  return created;
}

const DAY_MS = 86_400_000;
const faDateKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

interface MetricActivity { status: string; isRequired: boolean; planStepId: string | null }
interface MetricStep { id: string; dayNumber: number }

/** متریک‌های برنامه — معادل improvement_plan_metrics در مهاجرت Supabase */
function computePlanMetrics(activities: MetricActivity[], steps: MetricStep[], startedAt: Date, now = new Date()) {
  const total = activities.length;
  const completed = activities.filter((a) => a.status === "completed").length;
  const skipped = activities.filter((a) => a.status === "skipped").length;
  const required = activities.filter((a) => a.isRequired);
  const requiredCompleted = required.filter((a) => a.status === "completed").length;
  const plannedDays = Math.max(1, ...steps.map((s) => s.dayNumber || 1));
  const startMs = Date.parse(`${faDateKey(startedAt)}T00:00:00Z`);
  const todayMs = Date.parse(`${faDateKey(now)}T00:00:00Z`);
  const dayIndex = Math.max(1, Math.round((todayMs - startMs) / DAY_MS) + 1);
  const dueStepIds = new Set(steps.filter((s) => (s.dayNumber || 0) <= dayIndex).map((s) => s.id));
  const due = activities.filter((a) => a.planStepId !== null && dueStepIds.has(a.planStepId));
  const dueTotal = due.filter((a) => a.status !== "skipped").length;
  const dueCompleted = due.filter((a) => a.status === "completed").length;
  const countable = total - skipped;
  return {
    total, completed, skipped,
    required_total: required.length,
    required_completed: requiredCompleted,
    percent: countable <= 0 ? 0 : Math.round((100 * completed) / countable),
    due_total: dueTotal,
    due_completed: dueCompleted,
    adherence: dueTotal === 0 ? null : Math.round((100 * dueCompleted) / dueTotal),
    day_index: dayIndex,
    planned_days: plannedDays,
  };
}

async function planMetricsFor(planId: string, exec: Executor = db) {
  const [plan] = await exec.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, planId)).limit(1);
  if (!plan) return null;
  const steps = await exec.select().from(S.userPlanSteps).where(eq(S.userPlanSteps.planId, planId));
  const acts = await exec.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.planId, planId));
  return computePlanMetrics(acts, steps, plan.startedAt);
}

export function registerImprovementRpcs(): void {
  /** تغییر وضعیت برنامه توسط صاحب برنامه — معادل set_improvement_plan_status در مهاجرت Supabase */
  const setImprovementPlanStatus: RpcHandler = async (args, ctx) => {
    requireUsable(ctx.actor);
    const id = uuidOf(args.p_plan_id);
    const status = str(args.p_status).trim();
    if (!["paused", "active", "cancelled"].includes(status)) throw conflict("این تغییر وضعیت برای برنامه مجاز نیست");
    return await withTransaction(async (tx) => {
      const [plan] = await tx.select().from(S.userImprovementPlans)
        .where(and(eq(S.userImprovementPlans.id, id), eq(S.userImprovementPlans.userId, ctx.actor.id))).limit(1).for("update");
      if (!plan) throw notFound("برنامه یافت نشد");
      const now = new Date();
      if (status === "paused" && plan.status === "active") {
        await tx.update(S.userImprovementPlans).set({ status: "paused", pausedAt: now }).where(eq(S.userImprovementPlans.id, plan.id));
        return true;
      }
      if (status === "active" && plan.status === "paused") {
        const others = await tx.select({ id: S.userImprovementPlans.id }).from(S.userImprovementPlans)
          .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), eq(S.userImprovementPlans.status, "active"))).limit(1);
        if (others.length) throw conflict("ابتدا مسیر فعال فعلی را متوقف یا کامل کنید");
        await tx.update(S.userImprovementPlans).set({ status: "active", pausedAt: null }).where(eq(S.userImprovementPlans.id, plan.id));
        return true;
      }
      if (status === "cancelled" && ["active", "paused", "pending"].includes(plan.status)) {
        await tx.update(S.userImprovementPlans).set({ status: "cancelled", cancelledAt: now }).where(eq(S.userImprovementPlans.id, plan.id));
        return true;
      }
      throw conflict("این تغییر وضعیت برای برنامه مجاز نیست");
    });
  };

  defineRpcGroup({
    set_improvement_plan_status: setImprovementPlanStatus,
    set_plan_status: setImprovementPlanStatus,

    async my_improvement_overview(_args, ctx) {
      requireUsable(ctx.actor);
      const plans = await db.select().from(S.userImprovementPlans)
        .where(eq(S.userImprovementPlans.userId, ctx.actor.id)).orderBy(desc(S.userImprovementPlans.createdAt));
      const planIds = plans.map((p) => p.id);
      const allSteps = planIds.length ? await db.select().from(S.userPlanSteps).where(inArray(S.userPlanSteps.planId, planIds)) : [];
      const allActs = planIds.length ? await db.select().from(S.userPlanActivities).where(inArray(S.userPlanActivities.planId, planIds)) : [];
      const stepsByPlan = new Map<string, typeof allSteps>();
      for (const s of allSteps) stepsByPlan.set(s.planId, [...(stepsByPlan.get(s.planId) ?? []), s]);
      const actsByPlan = new Map<string, typeof allActs>();
      for (const a of allActs) actsByPlan.set(a.planId, [...(actsByPlan.get(a.planId) ?? []), a]);
      const now = new Date();
      const summaries = plans.map((p) => ({
        id: p.id, path_id: p.pathId, title: p.pathTitle, status: p.status,
        started_at: p.startedAt, planned_end_date: p.plannedEndDate, completed_at: p.completedAt,
        metrics: computePlanMetrics(actsByPlan.get(p.id) ?? [], stepsByPlan.get(p.id) ?? [], p.startedAt, now),
      }));

      const current = plans.find((p) => p.status === "active") ?? null;
      let activePlan: Record<string, unknown> | null = null;
      if (current) {
        const steps = (stepsByPlan.get(current.id) ?? []).slice().sort((a, b) => (a.sortOrder - b.sortOrder) || (a.dayNumber - b.dayNumber) || a.id.localeCompare(b.id));
        const acts = (actsByPlan.get(current.id) ?? []).slice().sort((a, b) => (a.sortOrder - b.sortOrder) || a.id.localeCompare(b.id));
        const metrics = computePlanMetrics(acts, steps, current.startedAt, now);
        const stepIndex = new Map(steps.map((s, i) => [s.id, i]));
        const stepDay = new Map(steps.map((s) => [s.id, s.dayNumber]));
        const sortByStep = (a: typeof acts[number], b: typeof acts[number]) =>
          ((stepIndex.get(a.planStepId) ?? 0) - (stepIndex.get(b.planStepId) ?? 0)) || (a.sortOrder - b.sortOrder);
        const today = acts.filter((a) => stepDay.get(a.planStepId) === metrics.day_index).sort(sortByStep).map((a) => ({
          id: a.id, title: a.title, status: a.status, duration_minutes: a.durationMinutes, exercise_type: a.exerciseType,
          is_required: a.isRequired, suggested_time: a.suggestedTime,
        }));
        const overdueActs = acts.filter((a) => {
          const day = stepDay.get(a.planStepId) ?? 0;
          return day < metrics.day_index && ["not_started", "in_progress", "pending"].includes(a.status);
        }).sort((a, b) => ((stepDay.get(a.planStepId) ?? 0) - (stepDay.get(b.planStepId) ?? 0)) || (a.sortOrder - b.sortOrder));
        activePlan = {
          id: current.id, path_id: current.pathId, title: current.pathTitle, goal: current.pathGoal, status: current.status,
          started_at: current.startedAt, planned_end_date: current.plannedEndDate, completed_at: current.completedAt,
          metrics, day_number: metrics.day_index,
          today,
          overdue: overdueActs.slice(0, 10).map((a) => ({ id: a.id, title: a.title, status: a.status, day_number: stepDay.get(a.planStepId) ?? null, is_required: a.isRequired })),
          overdue_count: overdueActs.length,
          steps: steps.map((s) => ({ id: s.id, day_number: s.dayNumber, title: s.title, activities: acts.filter((a) => a.planStepId === s.id).length })),
        };
      }
      return { active_plan: activePlan, plans: summaries };
    },

    /** پیشنهادهای مسیر برای داشبورد کاربر — معادل my_path_recommendations (آخرین پیشنهاد هر مسیر، حداکثر ۶ مورد) */
    async my_path_recommendations(_args, ctx) {
      requireUsable(ctx.actor);
      const rows = await db.select().from(S.improvementRecommendations)
        .where(eq(S.improvementRecommendations.userId, ctx.actor.id)).orderBy(desc(S.improvementRecommendations.createdAt));
      if (rows.length === 0) return [];
      const pathIds = [...new Set(rows.map((r) => r.pathId))];
      const attemptIds = [...new Set(rows.map((r) => r.attemptId))];
      const paths = await db.select().from(S.improvementPaths)
        .where(and(inArray(S.improvementPaths.id, pathIds), eq(S.improvementPaths.status, "published")));
      const results = await db.select({ attemptId: S.testResults.attemptId, testId: S.testResults.testId }).from(S.testResults)
        .where(and(eq(S.testResults.userId, ctx.actor.id), inArray(S.testResults.attemptId, attemptIds)));
      const plans = await db.select().from(S.userImprovementPlans)
        .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), inArray(S.userImprovementPlans.pathId, pathIds), inArray(S.userImprovementPlans.status, ["active", "paused", "pending"])));
      const pathById = new Map(paths.map((p) => [p.id, p]));
      const testByAttempt = new Map(results.map((r) => [r.attemptId, r.testId]));
      const seen = new Set<string>();
      const out = [];
      for (const r of rows) {
        if (seen.has(r.pathId)) continue;
        const p = pathById.get(r.pathId);
        if (!p || !testByAttempt.has(r.attemptId)) continue;
        seen.add(r.pathId);
        out.push({
          id: r.id, attempt_id: r.attemptId, test_id: testByAttempt.get(r.attemptId) ?? null, path_id: p.id,
          title: p.title, description: p.userDescription ?? p.description, goal: p.goal, duration_days: p.durationDays,
          reason: r.reason, strength: r.strength, rank: r.rank, status: r.status,
          plan_id: plans.find((pl) => pl.pathId === p.id)?.id ?? null,
        });
        if (out.length >= 6) break;
      }
      return out;
    },

    async get_improvement_path_detail(args, ctx) {
      const pathId = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, pathId)).limit(1);
      if (!path) throw notFound("مسیر یافت نشد.");
      const steps = await db.select().from(S.improvementPathSteps).where(eq(S.improvementPathSteps.pathId, pathId)).orderBy(asc(S.improvementPathSteps.sortOrder));
      const stepIds = steps.map((s) => s.id);
      const links = stepIds.length ? await db.select().from(S.improvementPathActivities).where(inArray(S.improvementPathActivities.stepId, stepIds)).orderBy(asc(S.improvementPathActivities.sortOrder)) : [];
      const exIds = [...new Set(links.map((l) => l.exerciseId))];
      const exercises = exIds.length ? await db.select().from(S.improvementExercises).where(inArray(S.improvementExercises.id, exIds)) : [];
      const exById = new Map(exercises.map((e) => [e.id, e]));
      return {
        path: { id: path.id, title: path.title, description: path.description, goal: path.goal, topic: path.topic, duration_days: path.durationDays, status: path.status, version: path.version },
        steps: steps.map((s) => ({
          id: s.id, day_number: s.dayNumber, title: s.title, description: s.description, sort_order: s.sortOrder,
          activities: links.filter((l) => l.stepId === s.id).map((l) => {
            const e = exById.get(l.exerciseId);
            return { id: l.id, exercise_id: l.exerciseId, is_required: l.isRequired, suggested_time: l.suggestedTime, title: e?.title ?? "", duration_minutes: e?.durationMinutes ?? null, exercise_type: e?.exerciseType ?? "reflection" };
          }),
        })),
        viewer_is_admin: Boolean(ctx.actor.role),
      };
    },

    /** شروع برنامه از مسیر منتشرشده — Snapshot گرفتن از تمرین‌ها (اتمیک) */
    async start_improvement_plan(args, ctx) {
      requireUsable(ctx.actor);
      const pathId = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, pathId)).limit(1);
      if (!path || path.status !== "published") throw notFound("این مسیر در دسترس نیست.");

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
        const exIds = [...new Set(links.map((l) => l.exerciseId))];
        const exercises = exIds.length ? await tx.select().from(S.improvementExercises).where(inArray(S.improvementExercises.id, exIds)) : [];
        const exById = new Map(exercises.map((e) => [e.id, e]));

        const plannedEnd = new Date(Date.now() + path.durationDays * 86400_000).toISOString().slice(0, 10);
        const [plan] = await tx.insert(S.userImprovementPlans).values({
          userId: ctx.actor.id, pathId, pathVersion: path.version, pathTitle: path.title, pathGoal: path.goal,
          sourceAttemptId: optStr(args.p_attempt_id), status: "active", plannedEndDate: plannedEnd,
        }).$returningId();

        for (const s of steps) {
          const [step] = await tx.insert(S.userPlanSteps).values({ planId: plan.id, dayNumber: s.dayNumber, title: s.title, description: s.description, sortOrder: s.sortOrder }).$returningId();
          for (const l of links.filter((x) => x.stepId === s.id)) {
            const e = exById.get(l.exerciseId);
            if (!e) continue;
            await tx.insert(S.userPlanActivities).values({
              planId: plan.id, planStepId: step.id, exerciseId: e.id, exerciseVersion: e.version,
              title: e.title, goal: e.goal, instructions: e.instructions, durationMinutes: e.durationMinutes,
              exerciseType: e.exerciseType, content: e.content, responseRequired: e.responseRequired,
              isRequired: l.isRequired, suggestedTime: l.suggestedTime, sortOrder: l.sortOrder, status: "not_started",
            });
          }
        }
        if (optStr(args.p_recommendation_id)) {
          await tx.update(S.improvementRecommendations).set({ status: "accepted" }).where(eq(S.improvementRecommendations.id, optStr(args.p_recommendation_id)!));
        }
        return plan.id;
      });
    },

    async begin_plan_activity(args, ctx) {
      const id = uuidOf(args.p_activity_id);
      const [a] = await db.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.id, id)).limit(1);
      if (!a) throw notFound("فعالیت یافت نشد.");
      const [plan] = await db.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, a.planId)).limit(1);
      if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
      if (a.status === "pending" || a.status === "not_started") {
        await db.update(S.userPlanActivities).set({ status: "in_progress", startedAt: new Date() }).where(eq(S.userPlanActivities.id, id));
      }
      return true;
    },

    /** ثبت انجام فعالیت + پیشروی مرحله + تکمیل خودکار برنامه — خروجی: متریک‌های کامل برنامه */
    async complete_plan_activity(args, ctx) {
      requireUsable(ctx.actor);
      const id = uuidOf(args.p_activity_id);
      if (args.p_response !== undefined && args.p_response !== null && (typeof args.p_response !== "object" || Array.isArray(args.p_response))) {
        throw badRequest("پاسخ نامعتبر است");
      }
      const response = obj(args.p_response);
      const noteText = args.p_note === undefined || args.p_note === null ? "" : String(args.p_note).trim();
      if (noteText.length > 2000) throw badRequest("یادداشت بیش از حد طولانی است");
      const userNote = noteText.length ? noteText : null;

      const result = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.id, id)).limit(1).for("update");
        const activity = rows[0];
        if (!activity) throw notFound("فعالیت یافت نشد");
        const [plan] = await tx.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, activity.planId)).limit(1).for("update");
        if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
        // ثبت تکراری اثری ندارد (idempotent)
        if (activity.status === "completed") return { planId: plan.id, changed: false };
        if (plan.status !== "active") throw conflict("این برنامه فعال نیست؛ ابتدا آن را از سر بگیرید");
        if (activity.status === "skipped") throw conflict("این فعالیت رد شده است");

        const content = obj(activity.content);
        let clean: Record<string, unknown>;
        if (activity.exerciseType === "reflection") {
          const text = str(response.text).trim();
          if (text.length > 5000) throw badRequest("متن بیش از ۵۰۰۰ کاراکتر است");
          if (activity.responseRequired && text.length < 10) throw badRequest("برای ثبت این تمرین، پاسخ خود را (حداقل ۱۰ کاراکتر) بنویسید");
          clean = { text };
        } else if (activity.exerciseType === "checklist") {
          const items = Array.isArray(content.items) ? content.items : [];
          const checked = Array.isArray(response.checked) ? (response.checked as unknown[]) : null;
          if (!checked) throw badRequest("پاسخ چک‌لیست نامعتبر است");
          for (const item of checked) {
            if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item >= items.length) throw badRequest("مورد چک‌لیست نامعتبر است");
          }
          const unique = [...new Set(checked as number[])].sort((a, b) => a - b);
          if (unique.length < items.length) throw badRequest("همه‌ی موارد چک‌لیست باید انجام شده باشند");
          clean = { checked: unique };
        } else if (activity.exerciseType === "rating") {
          const min = Number(content.min ?? 1), max = Number(content.max ?? 5);
          const rating = response.rating;
          if (typeof rating !== "number" || !Number.isInteger(rating)) throw badRequest("یک امتیاز انتخاب کنید");
          if (rating < min || rating > max) throw badRequest(`امتیاز باید بین ${min} و ${max} باشد`);
          clean = { rating };
        } else {
          throw badRequest("نوع تمرین پشتیبانی نمی‌شود");
        }

        const now = new Date();
        await tx.update(S.userPlanActivities).set({
          status: "completed", response: clean, userNote,
          startedAt: activity.startedAt ?? now, completedAt: now, updatedAt: now,
        }).where(eq(S.userPlanActivities.id, id));

        const all = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.planId, plan.id));
        const pendingRequired = all.some((a) => a.isRequired && a.status !== "completed" && a.status !== "skipped");
        if (!pendingRequired) {
          await tx.update(S.userImprovementPlans).set({ status: "completed", completedAt: now })
            .where(and(eq(S.userImprovementPlans.id, plan.id), eq(S.userImprovementPlans.status, "active")));
          await tx.insert(S.notifications).values({
            userId: ctx.actor.id, kind: "plan_completed", title: "برنامه‌ی شما کامل شد",
            body: `همه‌ی تمرین‌های الزامی «${plan.pathTitle}» انجام شد. برای ارزیابی مجدد می‌توانید آزمون را تکرار کنید.`,
            link: "/account/progress", relatedId: plan.id,
          });
        }
        return { planId: plan.id, changed: true };
      });

      if (result.changed) publishToUser(ctx.actor.id, "plan_activity", { plan_id: result.planId });
      return await planMetricsFor(result.planId);
    },

    /** رد کردن فعالیت اختیاری — معادل skip_plan_activity */
    async skip_plan_activity(args, ctx) {
      requireUsable(ctx.actor);
      const id = uuidOf(args.p_activity_id);
      const result = await withTransaction(async (tx) => {
        const [activity] = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.id, id)).limit(1).for("update");
        if (!activity) throw notFound("فعالیت یافت نشد یا برنامه فعال نیست");
        const [plan] = await tx.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, activity.planId)).limit(1).for("update");
        if (!plan || plan.userId !== ctx.actor.id || plan.status !== "active") throw notFound("فعالیت یافت نشد یا برنامه فعال نیست");
        if (activity.isRequired) throw conflict("فعالیت الزامی قابل رد کردن نیست");
        if (activity.status === "completed" || activity.status === "skipped") return { planId: plan.id, changed: false };
        const now = new Date();
        await tx.update(S.userPlanActivities).set({ status: "skipped", updatedAt: now }).where(eq(S.userPlanActivities.id, id));
        const all = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.planId, plan.id));
        const pendingRequired = all.some((a) => a.isRequired && a.status !== "completed" && a.status !== "skipped");
        if (!pendingRequired) {
          await tx.update(S.userImprovementPlans).set({ status: "completed", completedAt: now })
            .where(and(eq(S.userImprovementPlans.id, plan.id), eq(S.userImprovementPlans.status, "active")));
        }
        return { planId: plan.id, changed: true };
      });
      if (result.changed) publishToUser(ctx.actor.id, "plan_activity", { plan_id: result.planId });
      return await planMetricsFor(result.planId);
    },

    /** پیشنهاد مسیر برای یک نتیجه‌ی آزمون — معادل result_path_recommendations */
    async result_path_recommendations(args, ctx) {
      requireUsable(ctx.actor);
      const attemptId = uuidOf(args.p_attempt_id);
      const [result] = await db.select({ testId: S.testResults.testId }).from(S.testResults)
        .where(and(eq(S.testResults.attemptId, attemptId), eq(S.testResults.userId, ctx.actor.id))).limit(1);
      if (!result) throw forbidden("نتیجه‌ی آزمون یافت نشد");
      // بر اساس قواعد فعالِ همین لحظه و به‌صورت idempotent
      await generateRecommendations(attemptId, ctx.actor.id);
      const rows = await db.select({
        recId: S.improvementRecommendations.id, recAttemptId: S.improvementRecommendations.attemptId,
        recRank: S.improvementRecommendations.rank, recStrength: S.improvementRecommendations.strength,
        recReason: S.improvementRecommendations.reason, recStatus: S.improvementRecommendations.status,
        pathId: S.improvementPaths.id, pathTitle: S.improvementPaths.title, pathDescription: S.improvementPaths.description,
        pathUserDescription: S.improvementPaths.userDescription, pathGoal: S.improvementPaths.goal, pathDuration: S.improvementPaths.durationDays,
      }).from(S.improvementRecommendations)
        .innerJoin(S.improvementPaths, eq(S.improvementPaths.id, S.improvementRecommendations.pathId))
        .where(and(eq(S.improvementRecommendations.attemptId, attemptId), eq(S.improvementRecommendations.userId, ctx.actor.id), eq(S.improvementPaths.status, "published")))
        .orderBy(asc(S.improvementRecommendations.rank));
      const plans = await db.select().from(S.userImprovementPlans)
        .where(and(eq(S.userImprovementPlans.userId, ctx.actor.id), inArray(S.userImprovementPlans.status, ["active", "paused", "pending"])));
      return rows.map((r) => ({
        id: r.recId, attempt_id: r.recAttemptId, test_id: result.testId, path_id: r.pathId, title: r.pathTitle,
        description: r.pathUserDescription ?? r.pathDescription, goal: r.pathGoal, duration_days: r.pathDuration,
        reason: r.recReason, strength: r.recStrength, rank: r.recRank, status: r.recStatus,
        plan_id: plans.find((pl) => pl.pathId === r.pathId)?.id ?? null,
      }));
    },

    /** انتشار/بازگشت به پیش‌نویس/آرشیو مسیر — معادل set_improvement_path_status در مهاجرت Supabase */
    async set_improvement_path_status(args, ctx) {
      requirePermission(ctx.actor, "paths", "publish");
      const pathId = uuidOf(args.p_path_id);
      const status = str(args.p_status).trim();
      if (!["draft", "published", "archived"].includes(status)) throw badRequest("وضعیت نامعتبر است");
      const changed = await withTransaction(async (tx) => {
        const [path] = await tx.select().from(S.improvementPaths).where(eq(S.improvementPaths.id, pathId)).limit(1).for("update");
        if (!path) throw notFound("مسیر یافت نشد");
        if (status === "published") {
          if (path.status === "published") return false;
          const steps = await tx.select().from(S.improvementPathSteps).where(eq(S.improvementPathSteps.pathId, pathId));
          if (steps.length === 0) throw conflict("مسیر باید حداقل یک مرحله داشته باشد");
          const stepIds = steps.map((s) => s.id);
          const acts = stepIds.length ? await tx.select().from(S.improvementPathActivities).where(inArray(S.improvementPathActivities.stepId, stepIds)) : [];
          const withActs = new Set(acts.map((a) => a.stepId));
          const emptySteps = steps.filter((s) => !withActs.has(s.id)).length;
          if (emptySteps > 0) throw conflict(`${emptySteps} مرحله بدون فعالیت وجود دارد`);
          if (!acts.some((a) => a.isRequired)) throw conflict("حداقل یک فعالیت الزامی لازم است");
          const exIds = [...new Set(acts.map((a) => a.exerciseId))];
          const exercises = exIds.length
            ? await tx.select({ id: S.improvementExercises.id, status: S.improvementExercises.status }).from(S.improvementExercises).where(inArray(S.improvementExercises.id, exIds))
            : [];
          const published = new Set(exercises.filter((e) => e.status === "published").map((e) => e.id));
          const unpublished = acts.filter((a) => !published.has(a.exerciseId)).length;
          if (unpublished > 0) throw conflict(`${unpublished} فعالیت به تمرین منتشرنشده وصل است`);
        }
        await tx.update(S.improvementPaths).set({
          status,
          ...(status === "published" ? { version: path.version + 1, publishedAt: new Date() } : {}),
          updatedAt: new Date(),
        }).where(eq(S.improvementPaths.id, pathId));
        return true;
      });
      if (changed) await writeAudit(ctx.actor, "set_path_status", "improvement_paths", { metadata: { status } });
      return null;
    },

    async generate_improvement_recommendations(args, ctx) {
      requireUsable(ctx.actor);
      return await generateRecommendations(uuidOf(args.p_attempt_id), ctx.actor.id);
    },

    async admin_improvement_overview(args, ctx) {
      if (!ctx.actor.role) throw forbidden();
      const days = Math.min(Math.max(num(args.p_days, 30), 1), 365);
      const since = new Date(Date.now() - days * 86400_000);
      const [plans] = await db.select({ n: sql<number>`count(*)` }).from(S.userImprovementPlans).where(sql`${S.userImprovementPlans.createdAt} >= ${since}`);
      const [completed] = await db.select({ n: sql<number>`count(*)` }).from(S.userPlanActivities).where(and(eq(S.userPlanActivities.status, "completed"), sql`${S.userPlanActivities.updatedAt} >= ${since}`));
      const [paths] = await db.select({ n: sql<number>`count(*)` }).from(S.improvementPaths).where(eq(S.improvementPaths.status, "published"));
      const [exercises] = await db.select({ n: sql<number>`count(*)` }).from(S.improvementExercises).where(eq(S.improvementExercises.status, "published"));
      return { plans_started: Number(plans?.n ?? 0), activities_completed: Number(completed?.n ?? 0), published_paths: Number(paths?.n ?? 0), published_exercises: Number(exercises?.n ?? 0) };
    },
  });
}
