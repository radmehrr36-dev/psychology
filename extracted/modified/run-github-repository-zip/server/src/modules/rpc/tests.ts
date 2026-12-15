import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { isAdmin, requirePermission, requireUsable, writeAudit } from "../../core/permissions.js";
import { publishToUser } from "../../core/realtime.js";
import { defineRpcGroup, num, optStr, str, uuidOf, type RpcContext } from "./types.js";
import { generateRecommendations, evaluateLeaf, runRecommendationEngine, type EnginePath, type RuleNode } from "./improvement.js";

/** بسته‌ی snapshot نسخه‌ی منتشرشده — منبع یگانه‌ی اجرای آزمون */
interface Snapshot {
  questions: Array<{ id: string; prompt: string; help_text: string | null; type: string; is_required: boolean; reverse_scored?: boolean; dimension: string | null; sort_order: number; options: Array<{ id: string; label: string; value: string | null; score: number; sort_order: number }> }>;
  interpretations: Array<{ id: string; dimension: string; min_score: number; max_score: number; label: string; description: string }>;
  scoring_rules: { method?: string; subscales?: Array<{ id: string; name: string; formula?: string; dimensions?: string[] }> };
}

export async function buildSnapshot(versionId: string): Promise<Snapshot> {
  const [version] = await db.select().from(S.testVersions).where(eq(S.testVersions.id, versionId)).limit(1);
  if (!version) throw notFound("نسخه‌ی آزمون یافت نشد.");
  const questions = await db.select().from(S.testQuestions).where(eq(S.testQuestions.versionId, versionId)).orderBy(asc(S.testQuestions.sortOrder));
  const qIds = questions.map((q) => q.id);
  const options = qIds.length
    ? await db.select().from(S.testQuestionOptions).where(inArray(S.testQuestionOptions.questionId, qIds)).orderBy(asc(S.testQuestionOptions.sortOrder))
    : [];
  const interpretations = await db.select().from(S.testInterpretations).where(eq(S.testInterpretations.versionId, versionId)).orderBy(asc(S.testInterpretations.sortOrder));
  const byQuestion = new Map<string, typeof options>();
  for (const o of options) {
    const list = byQuestion.get(o.questionId) ?? [];
    list.push(o);
    byQuestion.set(o.questionId, list);
  }
  return {
    questions: questions.map((q) => ({
      id: q.id, prompt: q.prompt, help_text: q.helpText, type: q.type, is_required: q.isRequired,
      reverse_scored: q.reverseScored, dimension: q.dimension, sort_order: q.sortOrder,
      options: (byQuestion.get(q.id) ?? []).map((o) => ({ id: o.id, label: o.label, value: o.value, score: Number(o.score), sort_order: o.sortOrder })),
    })),
    interpretations: interpretations.map((i) => ({ id: i.id, dimension: i.dimension, min_score: Number(i.minScore), max_score: Number(i.maxScore), label: i.label, description: i.description })),
    scoring_rules: (version.scoringRules ?? { method: "sum" }) as Snapshot["scoring_rules"],
  };
}

/** محاسبه‌ی نمره سمت سرور (منطق scoring_rules + نسخه‌ی snapshot) */
export function scoreSnapshot(snap: Snapshot, answers: Record<string, string[]>) {
  const dimensionScores: Record<string, number> = {};
  let total = 0;
  let minTotal = 0;
  let maxTotal = 0;

  for (const q of snap.questions) {
    const chosen = answers[q.id] ?? [];
    const scores = q.options.map((o) => Number(o.score));
    const lo = scores.length ? Math.min(...scores) : 0;
    const hi = scores.length ? Math.max(...scores) : 0;
    const picked = q.options.filter((o) => chosen.includes(o.id));
    let value = 0;
    if (q.type === "multi_choice") value = picked.reduce((a, o) => a + Number(o.score), 0);
    else value = picked.length ? Number(picked[0].score) : 0;
    if (q.reverse_scored && picked.length) value = hi + lo - value;

    const dim = q.dimension || "total";
    dimensionScores[dim] = (dimensionScores[dim] ?? 0) + value;
    total += value;
    if (q.type === "multi_choice") {
      minTotal += scores.filter((s) => s < 0).reduce((a, b) => a + b, 0);
      maxTotal += scores.filter((s) => s > 0).reduce((a, b) => a + b, 0);
    } else {
      minTotal += lo;
      maxTotal += hi;
    }
  }
  dimensionScores.total = total;

  const findRange = (dim: string, score: number) =>
    snap.interpretations.find((i) => i.dimension === dim && score >= Number(i.min_score) && score <= Number(i.max_score)) ?? null;

  const totalRange = findRange("total", total);
  const subscales = Object.entries(dimensionScores)
    .filter(([dim]) => dim !== "total")
    .map(([dim, score]) => {
      const r = findRange(dim, score);
      return { dimension: dim, score, label: r?.label ?? null, description: r?.description ?? null };
    });

  return {
    total_score: total,
    min_score: minTotal,
    max_score: maxTotal,
    dimension_scores: dimensionScores,
    interpretation: totalRange ? { label: totalRange.label, description: totalRange.description, dimension: "total" } : {},
    subscale_interpretations: subscales,
  };
}

async function publishedVersionOf(testId: string) {
  const rows = await db.select().from(S.testVersions)
    .where(and(eq(S.testVersions.testId, testId), eq(S.testVersions.status, "published")))
    .orderBy(sql`${S.testVersions.publishedAt} desc`).limit(1);
  return rows[0] ?? null;
}

function serializeTestResult(row: typeof S.testResults.$inferSelect) {
  return {
    attempt_id: row.attemptId,
    test_id: row.testId,
    version_id: row.versionId,
    total_score: Number(row.totalScore),
    min_score: row.minScore === null ? null : Number(row.minScore),
    max_score: row.maxScore === null ? null : Number(row.maxScore),
    dimension_scores: (row.dimensionScores ?? {}) as Record<string, number>,
    interpretation: (row.interpretation ?? {}) as { label?: string; description?: string; dimension?: string },
    subscale_interpretations: row.subscaleInterpretations ?? [],
    computed_at: row.computedAt.toISOString(),
  };
}

export function registerTestRpcs(): void {
  defineRpcGroup({
    /** شروع آزمون — قفل روی نسخه‌ی منتشرشده و جلوگیری از Attempt موازی */
    async start_test_attempt(args, ctx: RpcContext) {
      requireUsable(ctx.actor);
      const testId = uuidOf(args.p_test_id);
      const [test] = await db.select().from(S.tests).where(eq(S.tests.id, testId)).limit(1);
      if (!test || test.status !== "published") throw notFound("این آزمون در دسترس نیست.");
      const version = await publishedVersionOf(testId);
      if (!version) throw conflict("هنوز نسخه‌ی منتشرشده‌ای برای این آزمون وجود ندارد.");

      return await withTransaction(async (tx) => {
        const open = await tx.select().from(S.testAttempts)
          .where(and(eq(S.testAttempts.userId, ctx.actor.id), eq(S.testAttempts.testId, testId), eq(S.testAttempts.status, "started")))
          .limit(1).for("update");
        if (open[0]) return open[0].id;
        const [created] = await tx.insert(S.testAttempts).values({ testId, versionId: version.id, userId: ctx.actor.id, status: "started" }).$returningId();
        return created.id;
      });
    },

    async save_test_answer(args, ctx) {
      requireUsable(ctx.actor);
      const attemptId = uuidOf(args.p_attempt_id);
      const questionId = uuidOf(args.p_question_id);
      const optionIds = (Array.isArray(args.p_option_ids) ? args.p_option_ids : []).map(String);
      const [attempt] = await db.select().from(S.testAttempts).where(eq(S.testAttempts.id, attemptId)).limit(1);
      if (!attempt || attempt.userId !== ctx.actor.id) throw forbidden("دسترسی به این آزمون مجاز نیست.");
      if (attempt.status !== "started") throw conflict("این آزمون قبلاً پایان یافته است.");
      const [question] = await db.select().from(S.testQuestions).where(eq(S.testQuestions.id, questionId)).limit(1);
      if (!question || question.versionId !== attempt.versionId) throw badRequest("سؤال به این نسخه تعلق ندارد.");
      const valid = await db.select({ id: S.testQuestionOptions.id }).from(S.testQuestionOptions).where(eq(S.testQuestionOptions.questionId, questionId));
      const validIds = new Set(valid.map((v) => v.id));
      if (optionIds.some((o) => !validIds.has(o))) throw badRequest("گزینه‌ی انتخابی معتبر نیست.");
      if (question.type !== "multi_choice" && optionIds.length > 1) throw badRequest("این سؤال تک‌گزینه‌ای است.");
      await db.insert(S.testAnswers).values({ attemptId, questionId, optionIds })
        .onDuplicateKeyUpdate({ set: { optionIds, answeredAt: new Date() } });
      return true;
    },

    /** تکمیل آزمون — اتمیک: اعتبارسنجی، محاسبه، ذخیره‌ی نتیجه، پیشنهاد مسیر، اعلان
     *  قرارداد واحد: خروجی همیشه شیء TestResult است و هرگز رشته‌ی خالی/شناسه‌ی تنها برنمی‌گردد.
     */
    async complete_test_attempt(args, ctx) {
      requireUsable(ctx.actor);
      const attemptId = uuidOf(args.p_attempt_id);
      const out = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.testAttempts).where(eq(S.testAttempts.id, attemptId)).limit(1).for("update");
        const attempt = rows[0];
        if (!attempt || attempt.userId !== ctx.actor.id) throw forbidden("دسترسی به این آزمون مجاز نیست.");
        const existing = await tx.select().from(S.testResults).where(eq(S.testResults.attemptId, attemptId)).limit(1);
        if (existing[0]) return { attemptId, row: existing[0] };
        if (attempt.status !== "started") throw conflict("این آزمون قبلاً پایان یافته است.");
        if (!attempt.versionId) throw conflict("نسخه‌ی آزمون مشخص نیست.");

        const [version] = await tx.select().from(S.testVersions).where(eq(S.testVersions.id, attempt.versionId)).limit(1);
        const snap = (version?.snapshot as Snapshot | null) ?? (await buildSnapshot(attempt.versionId));
        const answers = await tx.select().from(S.testAnswers).where(eq(S.testAnswers.attemptId, attemptId));
        const map: Record<string, string[]> = {};
        for (const a of answers) map[a.questionId] = a.optionIds ?? [];

        const missing = snap.questions.filter((q) => q.is_required && !(map[q.id]?.length));
        if (missing.length > 0) throw badRequest(`به ${missing.length} سؤال الزامی پاسخ نداده‌اید.`);

        const scored = scoreSnapshot(snap, map);
        await tx.insert(S.testResults).values({
          attemptId, userId: ctx.actor.id, testId: attempt.testId, versionId: attempt.versionId,
          totalScore: scored.total_score, minScore: scored.min_score, maxScore: scored.max_score,
          dimensionScores: scored.dimension_scores, interpretation: scored.interpretation,
          subscaleInterpretations: scored.subscale_interpretations,
        });
        await tx.update(S.testAttempts).set({ status: "completed", completedAt: new Date() }).where(eq(S.testAttempts.id, attemptId));

        await tx.update(S.counselorTestAssignments)
          .set({ status: "completed", attemptId, completedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(S.counselorTestAssignments.clientUserId, ctx.actor.id), eq(S.counselorTestAssignments.testId, attempt.testId), inArray(S.counselorTestAssignments.status, ["assigned", "started"])));

        await tx.insert(S.notifications).values({
          userId: ctx.actor.id, kind: "test_result", title: "نتیجه‌ی آزمون آماده است",
          body: "گزارش استاندارد آزمون شما محاسبه شد و در پرونده‌تان قابل مشاهده است.",
          link: `/tests/result/${attemptId}`, relatedId: attemptId,
        });
        const [row] = await tx.select().from(S.testResults).where(eq(S.testResults.attemptId, attemptId)).limit(1);
        if (!row) throw conflict("ثبت نتیجه ناموفق بود؛ دوباره تلاش کنید.");
        return { attemptId, row };
      });
      await generateRecommendations(out.attemptId, ctx.actor.id);
      publishToUser(ctx.actor.id, "test_result", { attempt_id: out.attemptId });
      return serializeTestResult(out.row);
    },

    async abandon_test_attempt(args, ctx) {
      const attemptId = uuidOf(args.p_attempt_id);
      const [attempt] = await db.select().from(S.testAttempts).where(eq(S.testAttempts.id, attemptId)).limit(1);
      if (!attempt || attempt.userId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
      if (attempt.status !== "started") return true;
      await db.update(S.testAttempts).set({ status: "abandoned" }).where(eq(S.testAttempts.id, attemptId));
      return true;
    },

    /** تأیید علمی نسخه */
    async approve_test_version(args, ctx) {
      requirePermission(ctx.actor, "tests", "review");
      const versionId = uuidOf(args.p_version_id);
      const [v] = await db.select().from(S.testVersions).where(eq(S.testVersions.id, versionId)).limit(1);
      if (!v) throw notFound("نسخه یافت نشد.");
      if (v.status === "published") throw conflict("نسخه‌ی منتشرشده قابل تغییر نیست.");
      await withTransaction(async (tx) => {
        await tx.update(S.testVersions).set({ status: "approved", approvedBy: ctx.actor.id, approvedAt: new Date(), reviewNote: optStr(args.p_note) }).where(eq(S.testVersions.id, versionId));
        await tx.update(S.tests).set({ reviewStatus: "approved" }).where(eq(S.tests.id, v.testId));
      });
      await writeAudit(ctx.actor, "tests.version.approve", "test_versions", { resourceId: versionId });
      return true;
    },

    /** انتشار نسخه + ساخت Snapshot + قفل نسخه‌های قبلی (اتمیک) */
    async publish_test_version(args, ctx) {
      requirePermission(ctx.actor, "tests", "publish");
      const versionId = uuidOf(args.p_version_id);
      const snapshot = await buildSnapshot(versionId);
      if (snapshot.questions.length === 0) throw badRequest("برای انتشار، حداقل یک سؤال لازم است.");

      await withTransaction(async (tx) => {
        const [v] = await tx.select().from(S.testVersions).where(eq(S.testVersions.id, versionId)).limit(1).for("update");
        if (!v) throw notFound("نسخه یافت نشد.");
        if (v.status !== "approved" && !isAdmin(ctx.actor)) throw forbidden("انتشار فقط پس از تأیید علمی ممکن است.");
        await tx.update(S.testVersions).set({ status: "archived" })
          .where(and(eq(S.testVersions.testId, v.testId), eq(S.testVersions.status, "published")));
        await tx.update(S.testVersions).set({ status: "published", publishedAt: new Date(), snapshot: snapshot as unknown as Record<string, unknown> })
          .where(eq(S.testVersions.id, versionId));
        const [test] = await tx.select().from(S.tests).where(eq(S.tests.id, v.testId)).limit(1);
        await tx.update(S.tests).set({ status: "published", publishedAt: new Date(), version: (test?.version ?? 1) + 1 })
          .where(eq(S.tests.id, v.testId));
      });
      await writeAudit(ctx.actor, "tests.version.publish", "test_versions", { resourceId: versionId });
      return true;
    },

    /** خروجی عمومی نسخه‌ی منتشرشده برای Runtime (بدون نمره‌ی خام گزینه‌ها در حالت آزمون) */
    async public_test_version(args) {
      const testId = uuidOf(args.p_test_id);
      const version = await publishedVersionOf(testId);
      if (!version) return null;
      const snap = (version.snapshot as Snapshot | null) ?? (await buildSnapshot(version.id));
      return {
        version_id: version.id,
        version_label: version.versionLabel,
        scoring_method: snap.scoring_rules?.method ?? "sum",
        questions: snap.questions.map((q) => ({
          id: q.id, prompt: q.prompt, help_text: q.help_text, type: q.type, is_required: q.is_required,
          dimension: q.dimension, sort_order: q.sort_order,
          options: q.options.map((o) => ({ id: o.id, label: o.label, sort_order: o.sort_order })),
        })),
      };
    },

    /** اجرای موتور واقعی پیشنهاد بدون ذخیره؛ خروجی برای ابزار آزمایش مدیر */
    async admin_test_recommendation_rules(args, ctx) {
      requirePermission(ctx.actor, "tests", "read");
      const testId = uuidOf(args.p_test_id);
      const total = num(args.p_total, 0);
      const dimsRaw = (args.p_dims ?? {}) as Record<string, unknown>;
      const dims: Record<string, number> = {};
      for (const [k, v] of Object.entries(dimsRaw)) {
        const n = Number(v);
        if (Number.isFinite(n)) dims[k] = n;
      }
      const versionId = optStr(args.p_version_id);
      const includeInactive = args.p_include_inactive === true;
      const allRules = await db.select().from(S.improvementRecommendationRules)
        .where(eq(S.improvementRecommendationRules.testId, testId))
        .orderBy(desc(S.improvementRecommendationRules.priority));
      const rules = includeInactive ? allRules : allRules.filter((r) => r.isActive);
      const pathIds = [...new Set(rules.map((r) => r.pathId))];
      const pathRows = pathIds.length ? await db.select().from(S.improvementPaths).where(inArray(S.improvementPaths.id, pathIds)) : [];
      const paths = new Map<string, EnginePath>(pathRows.map((p) => [p.id, { id: p.id, title: p.title, exclusiveGroup: p.exclusiveGroup, status: p.status, durationDays: p.durationDays }]));
      const engine = runRecommendationEngine({
        rules: rules.map((r) => ({
          id: r.id, title: r.title, testId: r.testId, versionId: r.versionId, conditionMode: r.conditionMode,
          conditions: (r.conditions ?? []) as unknown[], pathId: r.pathId, priority: r.priority,
          strength: r.strength, isActive: r.isActive, userNote: r.userNote,
        })),
        paths, dims, total, versionId,
      });
      const OUTCOME: Record<string, string> = {
        suggested: "suggested", not_matched: "not_matched", inactive: "inactive_rule",
        version_mismatch: "not_matched", path_unavailable: "path_not_published",
        duplicate_path: "duplicate_path", exclusive_group: "conflict_group",
        cap_reached: "limit_reached", stopped_by_definite: "skipped_after_definite",
      };
      const ruleById = new Map(rules.map((r) => [r.id, r]));
      const detailOf = (node: RuleNode): Record<string, unknown> => {
        if (node && typeof node === "object" && Array.isArray((node as { conditions?: unknown[] }).conditions)) {
          const g = node as { mode?: string; conditions: RuleNode[] };
          const items = g.conditions.map(detailOf);
          return { type: "group", mode: g.mode === "any" ? "any" : "all", passed: g.mode === "any" ? items.some((i) => i.passed) : items.every((i) => i.passed), items };
        }
        const t = evaluateLeaf(node as never, dims, total);
        return {
          passed: t.matched, type: "leaf", label: t.metric === "total" ? "نمره‌ی کل" : `بُعد «${t.metric}»`,
          op: t.op, expected: t.expected, expected2: t.expected_to, actual: t.actual,
        };
      };
      return {
        entries: engine.entries.map((e) => {
          const rule = ruleById.get(e.rule_id);
          return {
            rule_id: e.rule_id, rule_title: e.rule_title, priority: e.priority, strength: e.strength,
            path_title: e.path_title ?? "—", matched: e.matched,
            outcome: OUTCOME[e.result] ?? e.result,
            message: e.message,
            details: (rule?.conditions ?? []).map((c) => detailOf(c as RuleNode)),
          };
        }),
        suggested: engine.suggested.map((s) => ({ path_id: s.path_id, path_title: s.path_title, rank: s.rank, rule_id: s.rule_id })),
      };
    },

    async admin_test_activity(args, ctx) {
      requirePermission(ctx.actor, "tests", "read");
      const days = Math.min(Math.max(num(args.p_days, 30), 1), 365);
      const since = new Date(Date.now() - days * 86400_000);
      const series = await db.select({
        day: sql<string>`date(${S.testAttempts.startedAt})`,
        started: sql<number>`count(*)`,
        completed: sql<number>`sum(case when ${S.testAttempts.status} = 'completed' then 1 else 0 end)`,
      }).from(S.testAttempts)
        .where(sql`${S.testAttempts.startedAt} >= ${since}`)
        .groupBy(sql`date(${S.testAttempts.startedAt})`)
        .orderBy(sql`date(${S.testAttempts.startedAt})`);

      const popularRows = await db.select({
        test_id: S.testAttempts.testId,
        title: S.tests.titleFa,
        attempts: sql<number>`count(*)`,
        completed: sql<number>`sum(case when ${S.testAttempts.status} = 'completed' then 1 else 0 end)`,
      }).from(S.testAttempts)
        .innerJoin(S.tests, eq(S.tests.id, S.testAttempts.testId))
        .where(sql`${S.testAttempts.startedAt} >= ${since}`)
        .groupBy(S.testAttempts.testId, S.tests.titleFa)
        .orderBy(desc(sql`count(*)`)).limit(8);

      const popular = popularRows.map((r) => ({
        test_id: r.test_id, title: r.title, attempts: Number(r.attempts), completed: Number(r.completed),
      }));
      const abandonment = popular
        .filter((p) => p.attempts > p.completed)
        .map((p) => ({
          test_id: p.test_id, title: p.title, started: p.attempts, completed: p.completed,
          abandoned: p.attempts - p.completed,
          abandonment_rate: p.attempts > 0 ? Math.round(((p.attempts - p.completed) / p.attempts) * 100) : null,
        }))
        .sort((a, b) => (b.abandonment_rate ?? 0) - (a.abandonment_rate ?? 0));

      return {
        series: series.map((r) => ({ day: r.day, started: Number(r.started), completed: Number(r.completed) })),
        popular,
        abandonment,
        total_started: series.reduce((sum, r) => sum + Number(r.started), 0),
        period_days: days,
      };
    },

    async admin_test_quality(_args, ctx) {
      requirePermission(ctx.actor, "tests", "read");
      const rows = await db.select().from(S.tests);
      const versions = await db.select().from(S.testVersions).orderBy(desc(S.testVersions.createdAt));
      const reviewerIds = [...new Set(versions.map((v) => v.approvedBy).filter((v): v is string => Boolean(v)))];
      const reviewers = reviewerIds.length ? await db.select({ id: S.users.id, fullName: S.users.fullName }).from(S.users).where(inArray(S.users.id, reviewerIds)) : [];
      const reviewerById = new Map(reviewers.map((u) => [u.id, u.fullName]));
      const latestByTest = new Map<string, typeof versions[number]>();
      for (const v of versions) if (!latestByTest.has(v.testId)) latestByTest.set(v.testId, v);
      return rows.map((t) => {
        const version = latestByTest.get(t.id);
        const approved = Boolean(version?.approvedBy && version?.approvedAt);
        const reviewStatus = approved && t.reviewStatus === "approved" ? "approved"
          : t.reviewStatus === "rejected" ? "rejected"
          : t.reviewStatus === "not_required" ? "not_required" : "pending";
        return {
          test_id: t.id, slug: t.slug, title: t.titleFa, status: t.status,
          review_status: reviewStatus,
          scientific_lead: t.scientificLead ?? null,
          source_reference: t.sourceReference ?? null,
          license_info: t.licenseInfo ?? null,
          review_due_at: t.reviewDueAt?.toISOString() ?? null,
          last_review_at: approved ? version!.approvedAt!.toISOString() : null,
          version_label: version?.versionLabel ?? null,
          reviewer_name: version?.approvedBy ? (reviewerById.get(version.approvedBy) ?? null) : null,
        };
      });
    },
  });
}

export { str };
