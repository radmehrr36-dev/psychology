import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { requireUsable } from "../../core/permissions.js";
import { publishToUser } from "../../core/realtime.js";
import { defineRpcGroup, num, obj, optStr, str, uuidOf, tehranToday } from "./types.js";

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

function planMetrics(activities: Array<{ status: string; isRequired: boolean }>) {
  const total = activities.length;
  const completed = activities.filter((a) => a.status === "completed").length;
  const required = activities.filter((a) => a.isRequired);
  return {
    total,
    completed,
    remaining: total - completed,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    required_total: required.length,
    required_completed: required.filter((a) => a.status === "completed").length,
  };
}

export function registerImprovementRpcs(): void {
  defineRpcGroup({
    async my_improvement_overview(_args, ctx) {
      requireUsable(ctx.actor);
      const plans = await db.select().from(S.userImprovementPlans)
        .where(eq(S.userImprovementPlans.userId, ctx.actor.id)).orderBy(desc(S.userImprovementPlans.startedAt)).limit(5);
      const active = plans.find((p) => p.status === "active") ?? null;
      if (!active) return { active_plan: null, plans: plans.map((p) => ({ id: p.id, title: p.pathTitle, status: p.status })) };

      const activities = await db.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.planId, active.id)).orderBy(asc(S.userPlanActivities.sortOrder));
      const steps = await db.select().from(S.userPlanSteps).where(eq(S.userPlanSteps.planId, active.id)).orderBy(asc(S.userPlanSteps.sortOrder));
      const metrics = planMetrics(activities);
      const today = tehranToday();
      const dayNumber = Math.max(1, Math.floor((Date.now() - active.startedAt.getTime()) / 86400_000) + 1);
      const todayStepIds = steps.filter((s) => s.dayNumber <= dayNumber).map((s) => s.id);
      const mapActivity = (a: typeof activities[number]) => ({
        id: a.id, title: a.title, status: a.status, duration_minutes: a.durationMinutes,
        exercise_type: a.exerciseType, step_id: a.planStepId, due: a.status !== "completed",
      });
      return {
        active_plan: {
          id: active.id, title: active.pathTitle, goal: active.pathGoal, status: active.status,
          started_at: active.startedAt.toISOString(), planned_end_date: active.plannedEndDate,
          day_number: dayNumber, metrics,
          today: activities.filter((a) => todayStepIds.includes(a.planStepId) && a.status !== "completed").slice(0, 6).map(mapActivity),
          overdue: activities.filter((a) => a.status !== "completed" && !todayStepIds.includes(a.planStepId)).slice(0, 6).map(mapActivity),
          steps: steps.map((s) => ({ id: s.id, day_number: s.dayNumber, title: s.title, activities: activities.filter((a) => a.planStepId === s.id).length })),
        },
        today,
        plans: plans.map((p) => ({ id: p.id, title: p.pathTitle, status: p.status })),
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
          id: r.id, path_id: r.pathId, title: p?.title ?? "", topic: p?.topic ?? "", goal: p?.goal ?? null,
          user_description: p?.userDescription ?? null, duration_days: p?.durationDays ?? 0,
          strength: r.strength, reason: r.reason, explanation: r.explanation, rank: r.rank, status: r.status,
          plan_id: plans.find((pl) => pl.pathId === r.pathId && pl.status === "active")?.id ?? null,
        };
      }).filter((r) => r.title);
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
              isRequired: l.isRequired, suggestedTime: l.suggestedTime, sortOrder: l.sortOrder, status: "pending",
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
      if (a.status === "pending") {
        await db.update(S.userPlanActivities).set({ status: "in_progress", startedAt: new Date() }).where(eq(S.userPlanActivities.id, id));
      }
      return true;
    },

    /** ثبت انجام فعالیت + پیشروی مرحله + تکمیل خودکار برنامه */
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
        if (activity.responseRequired && Object.keys(response).length === 0 && !note) {
          throw badRequest("برای این تمرین ثبت پاسخ یا یادداشت الزامی است.");
        }
        await tx.update(S.userPlanActivities).set({
          status: "completed", response, userNote: note,
          startedAt: activity.startedAt ?? new Date(), completedAt: new Date(), updatedAt: new Date(),
        }).where(eq(S.userPlanActivities.id, id));

        const all = await tx.select().from(S.userPlanActivities).where(eq(S.userPlanActivities.planId, plan.id));
        const required = all.filter((a) => a.isRequired);
        const done = required.every((a) => a.status === "completed" || a.id === id);
        if (done && required.length > 0) {
          await tx.update(S.userImprovementPlans).set({ status: "completed", completedAt: new Date() }).where(eq(S.userImprovementPlans.id, plan.id));
          await tx.insert(S.notifications).values({
            userId: ctx.actor.id, kind: "plan_completed", title: "برنامه‌ی شما کامل شد",
            body: `همه‌ی تمرین‌های الزامی «${plan.pathTitle}» انجام شد. برای ارزیابی مجدد می‌توانید آزمون را تکرار کنید.`,
            link: "/account/progress", relatedId: plan.id,
          });
          return { completed: true, plan_id: plan.id };
        }
        return { completed: false, plan_id: plan.id };
      });
      publishToUser(ctx.actor.id, "plan_activity", { plan_id: result.plan_id });
      return true;
    },

    async set_plan_status(args, ctx) {
      const id = uuidOf(args.p_plan_id);
      const status = str(args.p_status);
      if (!["active", "paused", "cancelled"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
      const [plan] = await db.select().from(S.userImprovementPlans).where(eq(S.userImprovementPlans.id, id)).limit(1);
      if (!plan || plan.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
      await db.update(S.userImprovementPlans).set({
        status, pausedAt: status === "paused" ? new Date() : null, cancelledAt: status === "cancelled" ? new Date() : null,
      }).where(eq(S.userImprovementPlans.id, id));
      return true;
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
