import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { publish } from "../../core/realtime.js";
import { arr, bool, defineRpcGroup, num, obj, optStr, str, uuidOf, tehranToday } from "./types.js";
import { canReadHistory, getRelationship, hasScope, pathMetrics, recomputeSteps, requirePsychologist, requireScope, scopesOf, activeConsent } from "./counselor.js";

const EX_TYPES = ["reflection", "checklist", "rating", "practice", "reading"];
const ENTRY_TYPES = ["none", "previous_step_completed", "required_exercises_completed", "counselor_approval", "date_reached"];

async function pathEvent(pathId: string, actorId: string | null, kind: string, type: string, summary: string, exec = db) {
  await exec.insert(S.counselorPathEvents).values({ pathId, actorUserId: actorId, actorKind: kind, eventType: type, summary: summary.slice(0, 500) });
}

export function registerCounselorPathRpcs(): void {
  defineRpcGroup({
    async pro_save_counselor_path(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await requireScope(relId, "paths", ctx.actor);
      if (!rel.clientUserId) throw conflict("مراجع هنوز دعوت را نپذیرفته است");
      const payload = obj(args.p_payload);
      const title = str(payload.title).trim();
      if (title.length < 2 || title.length > 180) throw badRequest("عنوان مسیر باید بین ۲ تا ۱۸۰ کاراکتر باشد");
      const pathId = optStr(args.p_path_id);
      const status = str(payload.status) || "draft";
      if (!["draft", "active", "paused", "completed", "archived"].includes(status)) throw badRequest("وضعیت مسیر نامعتبر است");

      const result = await withTransaction(async (tx) => {
        const base = {
          title, description: optStr(payload.description), goal: optStr(payload.goal),
          plannedStepsCount: payload.planned_steps_count == null ? null : num(payload.planned_steps_count),
          updatedAt: new Date(),
        };
        if (!pathId) {
          const [row] = await tx.insert(S.counselorPaths).values({
            relationshipId: relId, psychologistUserId: ctx.actor.id, clientUserId: rel.clientUserId!, centerId: rel.centerId,
            ...base, status, startedAt: status === "active" ? new Date() : null,
          }).$returningId();
          await pathEvent(row.id, ctx.actor.id, "psychologist", "path_created", `ساخت مسیر اختصاصی «${title}»`, tx);
          return row.id;
        }
        const rows = await tx.select().from(S.counselorPaths)
          .where(and(eq(S.counselorPaths.id, pathId), eq(S.counselorPaths.relationshipId, relId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id)))
          .limit(1).for("update");
        if (!rows[0]) throw notFound("مسیر یافت نشد");
        await tx.update(S.counselorPaths).set(base).where(eq(S.counselorPaths.id, pathId));
        await pathEvent(pathId, ctx.actor.id, "psychologist", "path_updated", `ویرایش مشخصات مسیر «${title}»`, tx);
        return pathId;
      });
      publish({ kind: "counselor", id: relId }, "counselor_path", { id: result, relationship_id: relId });
      return result;
    },

    async pro_set_counselor_path_status(args, ctx) {
      const pathId = uuidOf(args.p_path_id);
      const status = optStr(args.p_status);
      const activeStepId = optStr(args.p_active_step_id);
      await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.counselorPaths)
          .where(and(eq(S.counselorPaths.id, pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1).for("update");
        const path = rows[0];
        if (!path) throw notFound("مسیر یافت نشد");
        if (!(await hasScope(path.relationshipId, "paths", ctx.actor))) throw forbidden("اجازه‌ی تغییر مسیر برای این مراجع وجود ندارد");
        if (status) {
          if (!["draft", "active", "paused", "completed", "archived"].includes(status)) throw badRequest("وضعیت مسیر نامعتبر است");
          if (status === "active") {
            const steps = await tx.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.pathId, pathId));
            if (!steps.some((s) => s.status !== "archived")) throw conflict("برای فعال‌سازی مسیر، ابتدا حداقل یک مرحله تعریف کنید");
          }
          await tx.update(S.counselorPaths).set({
            status, startedAt: status === "active" ? (path.startedAt ?? new Date()) : path.startedAt,
            pausedAt: status === "paused" ? new Date() : null,
            completedAt: status === "completed" ? new Date() : path.completedAt,
            archivedAt: status === "archived" ? new Date() : path.archivedAt, updatedAt: new Date(),
          }).where(eq(S.counselorPaths.id, pathId));
          const labels: Record<string, string> = { active: "فعال‌سازی مسیر", paused: "توقف موقت مسیر", completed: "ثبت تکمیل مسیر توسط مشاور", archived: "بایگانی مسیر", draft: "بازگشت مسیر به پیش‌نویس" };
          await pathEvent(pathId, ctx.actor.id, "psychologist", "status_changed", labels[status] ?? "تغییر وضعیت", tx);
          if (status === "active") {
            const rel = await getRelationship(path.relationshipId, ctx.actor, tx);
            if (rel.clientUserId) {
              await tx.insert(S.notifications).values({ userId: rel.clientUserId, kind: "counselor_path", title: "مسیر بهبود جدید", body: `مسیر «${path.title}» برای شما فعال شد.`, link: `/account/counselor/paths/${pathId}`, relatedId: pathId });
            }
          }
        }
        if (activeStepId) {
          const [step] = await tx.select().from(S.counselorPathSteps)
            .where(and(eq(S.counselorPathSteps.id, activeStepId), eq(S.counselorPathSteps.pathId, pathId))).limit(1);
          if (!step || step.status === "archived") throw badRequest("مرحله‌ی انتخاب‌شده معتبر نیست");
          await tx.update(S.counselorPathSteps).set({ status: "available", updatedAt: new Date() })
            .where(and(eq(S.counselorPathSteps.pathId, pathId), eq(S.counselorPathSteps.status, "active"), sql`${S.counselorPathSteps.id} <> ${activeStepId}`));
          await tx.update(S.counselorPathSteps).set({ status: "active", unlockedAt: step.unlockedAt ?? new Date(), updatedAt: new Date() }).where(eq(S.counselorPathSteps.id, activeStepId));
          await tx.update(S.counselorPaths).set({ activeStepId, updatedAt: new Date() }).where(eq(S.counselorPaths.id, pathId));
          await pathEvent(pathId, ctx.actor.id, "psychologist", "active_step_changed", `تغییر مرحله‌ی فعال به «${step.title}»`, tx);
        }
        await recomputeSteps(pathId, tx);
      });
      return true;
    },

    async pro_save_path_step(args, ctx) {
      const pathId = uuidOf(args.p_path_id);
      const stepId = optStr(args.p_step_id);
      const payload = obj(args.p_payload);
      const title = str(payload.title).trim();
      if (title.length < 2 || title.length > 180) throw badRequest("عنوان مرحله باید بین ۲ تا ۱۸۰ کاراکتر باشد");
      const entry = str(payload.entry_condition_type) || "none";
      if (!ENTRY_TYPES.includes(entry)) throw badRequest("شرط ورود نامعتبر است");
      const [path] = await db.select().from(S.counselorPaths)
        .where(and(eq(S.counselorPaths.id, pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw notFound("مسیر یافت نشد");
      if (!(await hasScope(path.relationshipId, "paths", ctx.actor))) throw forbidden("دسترسی مجاز نیست");

      const base = {
        title, description: optStr(payload.description), goal: optStr(payload.goal),
        entryConditionType: entry, entryConditionNote: optStr(payload.entry_condition_note),
        unlockDate: optStr(payload.unlock_date), updatedAt: new Date(),
      };
      const id = await withTransaction(async (tx) => {
        if (!stepId) {
          const [max] = await tx.select({ v: sql<number>`coalesce(max(${S.counselorPathSteps.stepOrder}), -1)` }).from(S.counselorPathSteps).where(eq(S.counselorPathSteps.pathId, pathId));
          const [row] = await tx.insert(S.counselorPathSteps).values({ pathId, stepOrder: Number(max?.v ?? -1) + 1, status: "available", ...base }).$returningId();
          await pathEvent(pathId, ctx.actor.id, "psychologist", "step_added", `افزودن مرحله‌ی «${title}»`, tx);
          return row.id;
        }
        const [existing] = await tx.select().from(S.counselorPathSteps).where(and(eq(S.counselorPathSteps.id, stepId), eq(S.counselorPathSteps.pathId, pathId))).limit(1);
        if (!existing) throw notFound("مرحله یافت نشد");
        const status = str(payload.status);
        await tx.update(S.counselorPathSteps).set({ ...base, ...(status && status !== existing.status ? { status } : {}) }).where(eq(S.counselorPathSteps.id, stepId));
        await pathEvent(pathId, ctx.actor.id, "psychologist", "step_updated", `ویرایش مرحله‌ی «${title}»`, tx);
        return stepId;
      });
      await recomputeSteps(pathId, db);
      publish({ kind: "counselor", id: path.relationshipId }, "counselor_path", { id: pathId, relationship_id: path.relationshipId });
      return id;
    },

    async pro_reorder_path_steps(args, ctx) {
      const pathId = uuidOf(args.p_path_id);
      const ids = arr(args.p_step_ids).map(String);
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw notFound("مسیر یافت نشد");
      if (!(await hasScope(path.relationshipId, "paths", ctx.actor))) throw forbidden("دسترسی مجاز نیست");
      await withTransaction(async (tx) => {
        for (const [i, id] of ids.entries()) {
          await tx.update(S.counselorPathSteps).set({ stepOrder: i, updatedAt: new Date() }).where(and(eq(S.counselorPathSteps.id, id), eq(S.counselorPathSteps.pathId, pathId)));
        }
        await recomputeSteps(pathId, tx);
      });
      return true;
    },

    async pro_archive_or_delete_step(args, ctx) {
      const stepId = uuidOf(args.p_step_id);
      const [step] = await db.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.id, stepId)).limit(1);
      if (!step) throw notFound("مرحله یافت نشد");
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, step.pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw forbidden("دسترسی مجاز نیست");
      if (!(await hasScope(path.relationshipId, "paths", ctx.actor))) throw forbidden("دسترسی مجاز نیست");
      const subs = await db.select({ id: S.counselorExerciseSubmissions.id }).from(S.counselorExerciseSubmissions)
        .innerJoin(S.counselorPathExercises, eq(S.counselorPathExercises.id, S.counselorExerciseSubmissions.exerciseId))
        .where(eq(S.counselorPathExercises.stepId, stepId)).limit(1);
      if (path.status === "draft" && subs.length === 0) {
        await db.delete(S.counselorPathSteps).where(eq(S.counselorPathSteps.id, stepId));
        await pathEvent(path.id, ctx.actor.id, "psychologist", "step_deleted", `حذف مرحله‌ی پیش‌نویس «${step.title}»`);
        return "deleted";
      }
      await withTransaction(async (tx) => {
        await tx.update(S.counselorPathSteps).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() }).where(eq(S.counselorPathSteps.id, stepId));
        await tx.update(S.counselorPathExercises).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(S.counselorPathExercises.stepId, stepId), sql`${S.counselorPathExercises.status} <> 'archived'`));
        await pathEvent(path.id, ctx.actor.id, "psychologist", "step_archived", `بایگانی مرحله‌ی «${step.title}» با حفظ سوابق`, tx);
      });
      return "archived";
    },

    async pro_save_path_exercise(args, ctx) {
      const stepId = uuidOf(args.p_step_id);
      const exId = optStr(args.p_exercise_id);
      const payload = obj(args.p_payload);
      const [step] = await db.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.id, stepId)).limit(1);
      if (!step) throw notFound("مرحله یافت نشد");
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, step.pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw forbidden("دسترسی مجاز نیست");
      if (!(await hasScope(path.relationshipId, "paths", ctx.actor))) throw forbidden("دسترسی مجاز نیست");

      const title = str(payload.title).trim();
      const instructions = str(payload.instructions).trim();
      if (title.length < 2 || title.length > 180) throw badRequest("عنوان تمرین نامعتبر است");
      if (instructions.length < 2) throw badRequest("دستورالعمل انجام تمرین را بنویسید");
      const type = str(payload.exercise_type) || "reflection";
      if (!EX_TYPES.includes(type)) throw badRequest("نوع تمرین نامعتبر است");
      const rec = str(payload.recurrence) || "none";
      if (!["none", "daily", "weekly"].includes(rec)) throw badRequest("الگوی تکرار نامعتبر است");
      const attachment = optStr(payload.attachment_url);
      if (attachment && !/^(https:\/\/|\/)/.test(attachment)) throw badRequest("آدرس فایل یا لینک آموزشی باید با https:// یا / شروع شود");
      const status = str(payload.status) || "pending";

      const base = {
        title, description: optStr(payload.description), instructions, exerciseType: type,
        content: obj(payload.content), durationMinutes: payload.duration_minutes == null || payload.duration_minutes === "" ? null : num(payload.duration_minutes),
        startDate: optStr(payload.start_date), dueDate: optStr(payload.due_date), recurrence: rec,
        attachmentTitle: optStr(payload.attachment_title), attachmentUrl: attachment,
        libraryItemType: optStr(payload.library_item_type), libraryItemSlug: optStr(payload.library_item_slug),
        counselorNote: optStr(payload.counselor_note), isRequired: bool(payload.is_required, true),
        templateExerciseId: optStr(payload.template_exercise_id), updatedAt: new Date(),
      };

      const id = await withTransaction(async (tx) => {
        if (!exId) {
          const [max] = await tx.select({ v: sql<number>`coalesce(max(${S.counselorPathExercises.sortOrder}), -1)` }).from(S.counselorPathExercises).where(eq(S.counselorPathExercises.stepId, stepId));
          const [row] = await tx.insert(S.counselorPathExercises).values({
            pathId: path.id, stepId, sortOrder: Number(max?.v ?? -1) + 1,
            status: ["pending", "in_progress", "completed", "needs_revision", "skipped"].includes(status) ? status : "pending", ...base,
          }).$returningId();
          await pathEvent(path.id, ctx.actor.id, "psychologist", "exercise_added", `افزودن تمرین «${title}» به مرحله‌ی «${step.title}»`, tx);
          return row.id;
        }
        const [existing] = await tx.select().from(S.counselorPathExercises).where(and(eq(S.counselorPathExercises.id, exId), eq(S.counselorPathExercises.pathId, path.id))).limit(1);
        if (!existing) throw notFound("تمرین یافت نشد");
        if (!["pending", "in_progress", "completed", "needs_revision", "skipped", "archived"].includes(status)) throw badRequest("وضعیت تمرین نامعتبر است");
        await tx.update(S.counselorPathExercises).set({ ...base, status, archivedAt: status === "archived" ? new Date() : null }).where(eq(S.counselorPathExercises.id, exId));
        await pathEvent(path.id, ctx.actor.id, "psychologist", "exercise_updated", `ویرایش تمرین «${title}»`, tx);
        return exId;
      });
      await recomputeSteps(path.id, db);
      publish({ kind: "counselor", id: path.relationshipId }, "counselor_path", { id: path.id, relationship_id: path.relationshipId });
      return id;
    },

    async pro_reorder_path_exercises(args, ctx) {
      const stepId = uuidOf(args.p_step_id);
      const ids = arr(args.p_exercise_ids).map(String);
      const [step] = await db.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.id, stepId)).limit(1);
      if (!step) throw notFound("مرحله یافت نشد");
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, step.pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw forbidden("دسترسی مجاز نیست");
      for (const [i, id] of ids.entries()) {
        await db.update(S.counselorPathExercises).set({ sortOrder: i, updatedAt: new Date() }).where(and(eq(S.counselorPathExercises.id, id), eq(S.counselorPathExercises.stepId, stepId)));
      }
      return true;
    },

    async pro_archive_or_delete_exercise(args, ctx) {
      const exId = uuidOf(args.p_exercise_id);
      const [ex] = await db.select().from(S.counselorPathExercises).where(eq(S.counselorPathExercises.id, exId)).limit(1);
      if (!ex) throw notFound("تمرین یافت نشد");
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, ex.pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw forbidden("دسترسی مجاز نیست");
      const subs = await db.select({ id: S.counselorExerciseSubmissions.id }).from(S.counselorExerciseSubmissions).where(eq(S.counselorExerciseSubmissions.exerciseId, exId)).limit(1);
      if (path.status === "draft" && subs.length === 0) {
        await db.delete(S.counselorPathExercises).where(eq(S.counselorPathExercises.id, exId));
        await pathEvent(path.id, ctx.actor.id, "psychologist", "exercise_deleted", `حذف تمرین «${ex.title}»`);
        return "deleted";
      }
      await db.update(S.counselorPathExercises).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() }).where(eq(S.counselorPathExercises.id, exId));
      await pathEvent(path.id, ctx.actor.id, "psychologist", "exercise_archived", `بایگانی تمرین «${ex.title}» با حفظ گزارش‌ها`);
      await recomputeSteps(path.id, db);
      return "archived";
    },

    async pro_review_exercise_submission(args, ctx) {
      const exId = uuidOf(args.p_exercise_id);
      const [ex] = await db.select().from(S.counselorPathExercises).where(eq(S.counselorPathExercises.id, exId)).limit(1);
      if (!ex) throw notFound("تمرین یافت نشد");
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, ex.pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw forbidden("دسترسی مجاز نیست");
      if (!(await hasScope(path.relationshipId, "paths", ctx.actor))) throw forbidden("دسترسی مجاز نیست");
      const feedback = str(args.p_feedback).trim();
      if (!feedback) throw badRequest("متن بازخورد را بنویسید.");
      const subId = optStr(args.p_submission_id);
      const newStatus = optStr(args.p_new_status);
      await withTransaction(async (tx) => {
        await tx.update(S.counselorPathExercises).set({ counselorFeedback: feedback, counselorFeedbackAt: new Date(), updatedAt: new Date(), ...(newStatus ? { status: newStatus } : {}) }).where(eq(S.counselorPathExercises.id, exId));
        const target = subId
          ? and(eq(S.counselorExerciseSubmissions.id, subId), eq(S.counselorExerciseSubmissions.exerciseId, exId))
          : eq(S.counselorExerciseSubmissions.exerciseId, exId);
        await tx.update(S.counselorExerciseSubmissions).set({ counselorFeedback: feedback, counselorFeedbackAt: new Date(), counselorFeedbackBy: ctx.actor.id, updatedAt: new Date() }).where(target);
        await pathEvent(path.id, ctx.actor.id, "psychologist", "submission_reviewed", `ثبت بازخورد برای «${ex.title}»`, tx);
        const rel = await getRelationship(path.relationshipId, ctx.actor, tx);
        if (rel.clientUserId) await tx.insert(S.notifications).values({ userId: rel.clientUserId, kind: "exercise_feedback", title: "بازخورد مشاور", body: `برای تمرین «${ex.title}» بازخورد ثبت شد.`, link: `/account/counselor/paths/${path.id}`, relatedId: exId });
        await recomputeSteps(path.id, tx);
      });
      publish({ kind: "counselor", id: path.relationshipId }, "counselor_path", { id: path.id, relationship_id: path.relationshipId });
      return true;
    },

    async pro_path_detail(args, ctx) {
      await requirePsychologist(ctx.actor);
      const pathId = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, pathId), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
      if (!path) throw forbidden("مسیر یافت نشد یا مجوز دسترسی ندارید");
      const rel = await getRelationship(path.relationshipId, ctx.actor);
      if (!(await canReadHistory(rel, ctx.actor))) throw forbidden("مسیر یافت نشد یا مجوز دسترسی ندارید");
      const steps = await db.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.pathId, pathId)).orderBy(asc(S.counselorPathSteps.stepOrder));
      const exercises = await db.select().from(S.counselorPathExercises).where(eq(S.counselorPathExercises.pathId, pathId)).orderBy(asc(S.counselorPathExercises.sortOrder));
      const exIds = exercises.map((e) => e.id);
      const subs = exIds.length ? await db.select().from(S.counselorExerciseSubmissions).where(inArray(S.counselorExerciseSubmissions.exerciseId, exIds)).orderBy(desc(S.counselorExerciseSubmissions.createdAt)) : [];
      const events = await db.select().from(S.counselorPathEvents).where(eq(S.counselorPathEvents.pathId, pathId)).orderBy(desc(S.counselorPathEvents.createdAt)).limit(40);
      const metrics = await pathMetrics(pathId);
      return {
        path: {
          id: path.id, relationship_id: path.relationshipId, title: path.title, description: path.description, goal: path.goal,
          planned_steps_count: path.plannedStepsCount, active_step_id: path.activeStepId, status: path.status,
          started_at: path.startedAt?.toISOString() ?? null, paused_at: path.pausedAt?.toISOString() ?? null,
          completed_at: path.completedAt?.toISOString() ?? null, updated_at: path.updatedAt.toISOString(), metrics,
        },
        steps: steps.map((s) => ({
          id: s.id, step_order: s.stepOrder, title: s.title, description: s.description, goal: s.goal,
          entry_condition_type: s.entryConditionType, entry_condition_note: s.entryConditionNote, unlock_date: s.unlockDate,
          status: s.status, unlocked_at: s.unlockedAt?.toISOString() ?? null, completed_at: s.completedAt?.toISOString() ?? null,
          exercises: exercises.filter((e) => e.stepId === s.id).map((e) => ({
            id: e.id, template_exercise_id: e.templateExerciseId, title: e.title, description: e.description,
            instructions: e.instructions, exercise_type: e.exerciseType, content: e.content, duration_minutes: e.durationMinutes,
            start_date: e.startDate, due_date: e.dueDate, recurrence: e.recurrence, attachment_title: e.attachmentTitle,
            attachment_url: e.attachmentUrl, library_item_type: e.libraryItemType, library_item_slug: e.libraryItemSlug,
            counselor_note: e.counselorNote, counselor_feedback: e.counselorFeedback,
            counselor_feedback_at: e.counselorFeedbackAt?.toISOString() ?? null, is_required: e.isRequired,
            status: e.status, sort_order: e.sortOrder,
            submissions: subs.filter((x) => x.exerciseId === e.id).map((x) => ({
              id: x.id, submission_date: x.submissionDate, status: x.status, response: x.response,
              client_feedback: x.clientFeedback, counselor_feedback: x.counselorFeedback,
              counselor_feedback_at: x.counselorFeedbackAt?.toISOString() ?? null, created_at: x.createdAt.toISOString(),
            })),
          })),
        })),
        events: events.map((e) => ({ id: e.id, actor_kind: e.actorKind, event_type: e.eventType, summary: e.summary, created_at: e.createdAt.toISOString() })),
      };
    },

    /** ذخیره‌ی اتمیک کل پیش‌نویس مسیر (مسیر + مراحل + تمرین‌ها) */
    async pro_save_full_path_draft(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const payload = obj(args.p_payload);
      const steps = arr(payload.steps) as Array<Record<string, unknown>>;
      if (steps.length === 0) throw badRequest("حداقل یک مرحله برای ذخیره‌ی مسیر لازم است");
      const existingId = optStr(args.p_path_id);
      const pathId = (await db.transaction(async (tx) => {
        const relRows = await tx.select().from(S.psychologistClients).where(eq(S.psychologistClients.id, relId)).limit(1).for("update");
        const rel = relRows[0];
        if (!rel || rel.psychologistUserId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست");
        const consent = await activeConsent(relId, tx);
        if (rel.status !== "active" || !consent?.scopeManagePaths) throw forbidden("اجازه‌ی طراحی یا ویرایش مسیر برای این مراجع وجود ندارد");
        const title = str(payload.title).trim();
        if (title.length < 2) throw badRequest("عنوان مسیر باید حداقل ۲ کاراکتر باشد");
        let id = existingId;
        if (id) {
          const [p] = await tx.select().from(S.counselorPaths).where(and(eq(S.counselorPaths.id, id), eq(S.counselorPaths.psychologistUserId, ctx.actor.id))).limit(1);
          if (!p) throw notFound("مسیر یافت نشد");
          if (p.status !== "draft") throw conflict("فقط مسیرهای پیش‌نویس به‌صورت کامل بازنویسی می‌شوند");
          await tx.update(S.counselorPaths).set({ title, goal: optStr(payload.goal), description: optStr(payload.description), plannedStepsCount: steps.length, updatedAt: new Date() }).where(eq(S.counselorPaths.id, id));
          await tx.delete(S.counselorPathSteps).where(eq(S.counselorPathSteps.pathId, id));
        } else {
          const [row] = await tx.insert(S.counselorPaths).values({
            relationshipId: relId, psychologistUserId: ctx.actor.id, clientUserId: rel.clientUserId!,
            title, goal: optStr(payload.goal), description: optStr(payload.description), plannedStepsCount: steps.length, status: "draft",
          }).$returningId();
          id = row.id;
        }
        for (const [si, st] of steps.entries()) {
          const [step] = await tx.insert(S.counselorPathSteps).values({
            pathId: id!, stepOrder: si, title: str(st.title).trim() || `مرحله ${si + 1}`,
            goal: optStr(st.goal), description: optStr(st.description),
            entryConditionType: si === 0 ? "none" : "previous_step_completed", status: "available",
          }).$returningId();
          for (const [ei, exRaw] of (arr(st.exercises) as Array<Record<string, unknown>>).entries()) {
            const exType = EX_TYPES.includes(str(exRaw.exercise_type)) ? str(exRaw.exercise_type) : "practice";
            await tx.insert(S.counselorPathExercises).values({
              pathId: id!, stepId: step.id, sortOrder: ei,
              title: str(exRaw.title).trim() || "تمرین",
              description: optStr(exRaw.rationale) ? `هدف علمی: ${str(exRaw.rationale)}` : optStr(exRaw.description),
              instructions: str(exRaw.instructions).trim() || str(exRaw.title).trim() || "تمرین",
              exerciseType: exType, content: obj(exRaw.content),
              durationMinutes: exRaw.duration_minutes == null ? 15 : num(exRaw.duration_minutes, 15),
              recurrence: "daily", isRequired: bool(exRaw.is_required, true), status: "pending",
            });
          }
        }
        await tx.insert(S.counselorPathEvents).values({ pathId: id!, actorUserId: ctx.actor.id, actorKind: "psychologist", eventType: "draft_saved", summary: `ذخیره‌ی پیش‌نویس «${title}» با ${steps.length} مرحله` });
        return id!;
      }));
      return pathId;
    },

    /* ─────────── سمت مراجع ─────────── */
    async client_care_overview(_args, ctx) {
      const rels = await db.select().from(S.psychologistClients).where(eq(S.psychologistClients.clientUserId, ctx.actor.id)).orderBy(desc(S.psychologistClients.updatedAt));
      const relIds = rels.map((r) => r.id);
      const psychIds = [...new Set(rels.map((r) => r.psychologistId))];
      const psychs = psychIds.length ? await db.select().from(S.psychologists).where(inArray(S.psychologists.id, psychIds)) : [];
      const pById = new Map(psychs.map((p) => [p.id, p]));
      const consents = relIds.length ? await db.select().from(S.clientConsents).where(and(inArray(S.clientConsents.relationshipId, relIds), eq(S.clientConsents.status, "granted"))) : [];
      const cByRel = new Map(consents.map((c) => [c.relationshipId, c]));
      const paths = relIds.length ? await db.select().from(S.counselorPaths).where(and(inArray(S.counselorPaths.relationshipId, relIds), inArray(S.counselorPaths.status, ["active", "paused", "completed"]))) : [];
      const metrics = await Promise.all(paths.map((p) => pathMetrics(p.id)));
      const assignments = relIds.length ? await db.select().from(S.counselorTestAssignments).where(inArray(S.counselorTestAssignments.relationshipId, relIds)).orderBy(desc(S.counselorTestAssignments.assignedAt)) : [];
      const testIds = [...new Set(assignments.map((a) => a.testId))];
      const tRows = testIds.length ? await db.select().from(S.tests).where(inArray(S.tests.id, testIds)) : [];
      const tById = new Map(tRows.map((t) => [t.id, t]));
      const sessions = relIds.length ? await db.select().from(S.counselorSessions).where(inArray(S.counselorSessions.relationshipId, relIds)).orderBy(desc(S.counselorSessions.scheduledAt)) : [];
      const reminders = await db.select().from(S.counselorSessionReminders).where(eq(S.counselorSessionReminders.clientUserId, ctx.actor.id)).orderBy(desc(S.counselorSessionReminders.createdAt)).limit(20);
      const logs = relIds.length ? await db.select().from(S.counselorAccessLogs).where(inArray(S.counselorAccessLogs.relationshipId, relIds)).orderBy(desc(S.counselorAccessLogs.createdAt)).limit(20) : [];
      const nameOf = (r: typeof rels[number]) => pById.get(r.psychologistId)?.displayName ?? "مشاور";

      return {
        invitations: rels.filter((r) => r.status === "invited").map((r) => ({
          id: r.id, invite_code: r.inviteCode, psychologist_id: r.psychologistId, counselor_name: nameOf(r),
          counselor_title: pById.get(r.psychologistId)?.title ?? null, counselor_avatar: pById.get(r.psychologistId)?.avatarUrl ?? null,
          invite_message: r.inviteMessage, requested_scopes: r.requestedScopes, created_at: r.createdAt.toISOString(),
        })),
        relationships: rels.filter((r) => r.status !== "invited").map((r) => ({
          id: r.id, status: r.status, psychologist_id: r.psychologistId, counselor_name: nameOf(r),
          counselor_title: pById.get(r.psychologistId)?.title ?? null, counselor_avatar: pById.get(r.psychologistId)?.avatarUrl ?? null,
          specialties: pById.get(r.psychologistId)?.specialties ?? [],
          connected_at: r.connectedAt?.toISOString() ?? null, disconnected_at: r.disconnectedAt?.toISOString() ?? null,
          created_at: r.createdAt.toISOString(),
          consent: cByRel.get(r.id) ? { id: cByRel.get(r.id)!.id, granted_at: cByRel.get(r.id)!.grantedAt.toISOString(), scopes: scopesOf(cByRel.get(r.id)!) } : null,
          unread_messages: 0,
        })),
        paths: paths.map((p, i) => ({
          id: p.id, relationship_id: p.relationshipId, counselor_name: nameOf(rels.find((r) => r.id === p.relationshipId)!),
          title: p.title, description: p.description, goal: p.goal, active_step_id: p.activeStepId, status: p.status,
          started_at: p.startedAt?.toISOString() ?? null, completed_at: p.completedAt?.toISOString() ?? null, metrics: metrics[i],
        })),
        assigned_tests: assignments.map((a) => ({
          id: a.id, relationship_id: a.relationshipId, counselor_name: nameOf(rels.find((r) => r.id === a.relationshipId)!),
          test_id: a.testId, slug: tById.get(a.testId)?.slug ?? "", title: tById.get(a.testId)?.titleFa ?? "",
          duration_minutes: tById.get(a.testId)?.durationMinutes ?? null, note_for_client: a.noteForClient,
          due_date: a.dueDate, status: a.status, attempt_id: a.attemptId,
          assigned_at: a.assignedAt.toISOString(), completed_at: a.completedAt?.toISOString() ?? null,
        })),
        sessions: sessions.map((s) => ({
          id: s.id, relationship_id: s.relationshipId, counselor_name: nameOf(rels.find((r) => r.id === s.relationshipId)!),
          title: s.title, session_mode: s.sessionMode, scheduled_at: s.scheduledAt.toISOString(), duration_minutes: s.durationMinutes,
          status: s.status, meeting_url: s.meetingUrl, location_note: s.locationNote, client_note: s.clientNote,
          cancel_reason: s.cancelReason, reminder_sent_at: s.reminderSentAt?.toISOString() ?? null,
          proposed_alternative_at: s.proposedAlternativeAt?.toISOString() ?? null, proposed_alternative_note: s.proposedAlternativeNote,
        })),
        reminders: reminders.map((r) => ({ id: r.id, session_id: r.sessionId, message: r.message, created_at: r.createdAt.toISOString(), read_at: r.readAt?.toISOString() ?? null })),
        access_logs: logs.map((l) => ({ id: l.id, counselor_name: nameOf(rels.find((r) => r.id === l.relationshipId) ?? rels[0]), action: l.action, resource_type: l.resourceType, created_at: l.createdAt.toISOString() })),
      };
    },

    async client_request_counselor(args, ctx) {
      const psychId = uuidOf(args.p_psychologist_id);
      const [psych] = await db.select().from(S.psychologists)
        .where(and(eq(S.psychologists.id, psychId), eq(S.psychologists.verificationStatus, "verified"), eq(S.psychologists.isActive, true))).limit(1);
      if (!psych || !psych.userId) throw notFound("متخصص یافت نشد.");
      if (psych.userId === ctx.actor.id) throw badRequest("ارتباط با خودتان ممکن نیست.");
      const existing = await db.select().from(S.psychologistClients)
        .where(and(eq(S.psychologistClients.psychologistId, psychId), eq(S.psychologistClients.clientUserId, ctx.actor.id), inArray(S.psychologistClients.status, ["active", "requested_by_client", "invited"]))).limit(1);
      if (existing[0]) throw conflict("درخواست یا ارتباط فعالی با این متخصص دارید.");
      const scopes = { ...Object.fromEntries(["view_profile", "view_tests", "assign_tests", "manage_paths", "messaging", "sessions"].map((k) => [k, true])), ai_summary: false, ...obj(args.p_scopes) };
      const [row] = await db.insert(S.psychologistClients).values({
        psychologistId: psychId, psychologistUserId: psych.userId, clientUserId: ctx.actor.id,
        displayLabel: ctx.actor.fullName ?? "مراجع", inviteMessage: optStr(args.p_message),
        initiatedBy: "client", status: "requested_by_client", requestedScopes: scopes as Record<string, boolean>,
      }).$returningId();
      await db.insert(S.notifications).values({ userId: psych.userId, kind: "client_request", title: "درخواست ارتباط جدید", body: `${ctx.actor.fullName ?? "یک کاربر"} درخواست ارتباط مشاوره داده است.`, link: "/pro/clients", relatedId: row.id });
      return { id: row.id, status: "requested_by_client" };
    },

    async client_respond_invitation(args, ctx) {
      const relId = optStr(args.p_relationship_id);
      const code = optStr(args.p_invite_code);
      const accept = bool(args.p_accept);
      const rows = await db.select().from(S.psychologistClients)
        .where(relId ? eq(S.psychologistClients.id, relId) : eq(S.psychologistClients.inviteCode, code ?? "")).limit(1);
      const rel = rows[0];
      if (!rel) throw notFound("دعوت‌نامه یافت نشد.");
      if (rel.clientUserId && rel.clientUserId !== ctx.actor.id) throw forbidden("این دعوت‌نامه برای شما نیست.");
      if (rel.status !== "invited") throw conflict("این دعوت‌نامه دیگر فعال نیست.");
      await withTransaction(async (tx) => {
        if (!accept) {
          await tx.update(S.psychologistClients).set({ status: "declined", clientUserId: ctx.actor.id, updatedAt: new Date() }).where(eq(S.psychologistClients.id, rel.id));
          return;
        }
        const sc = { ...obj(rel.requestedScopes), ...obj(args.p_scopes) } as Record<string, boolean>;
        await tx.update(S.clientConsents).set({ status: "revoked", revokedAt: new Date(), revokeReason: "جایگزینی" })
          .where(and(eq(S.clientConsents.relationshipId, rel.id), eq(S.clientConsents.status, "granted")));
        await tx.insert(S.clientConsents).values({
          relationshipId: rel.id, clientUserId: ctx.actor.id, psychologistUserId: rel.psychologistUserId, status: "granted",
          scopeViewProfile: sc.view_profile ?? true, scopeViewTests: sc.view_tests ?? false, scopeAssignTests: sc.assign_tests ?? true,
          scopeManagePaths: sc.manage_paths ?? true, scopeMessaging: sc.messaging ?? true, scopeSessions: sc.sessions ?? true, scopeAiSummary: sc.ai_summary ?? false,
        });
        await tx.update(S.psychologistClients).set({ status: "active", clientUserId: ctx.actor.id, connectedAt: new Date(), lastInteractionAt: new Date(), updatedAt: new Date() }).where(eq(S.psychologistClients.id, rel.id));
        await tx.insert(S.notifications).values({ userId: rel.psychologistUserId, kind: "client_accepted", title: "دعوت پذیرفته شد", body: "مراجع دعوت شما را پذیرفت و ارتباط فعال شد.", link: `/pro/clients/${rel.id}`, relatedId: rel.id });
      });
      publish({ kind: "counselor", id: rel.id }, "relationship", { id: rel.id });
      return true;
    },

    async client_update_consent(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.clientUserId !== ctx.actor.id) throw forbidden("فقط مراجع می‌تواند رضایت را تغییر دهد.");
      const sc = obj(args.p_scopes);
      await withTransaction(async (tx) => {
        await tx.update(S.clientConsents).set({ status: "revoked", revokedAt: new Date(), revokeReason: "به‌روزرسانی توسط مراجع" })
          .where(and(eq(S.clientConsents.relationshipId, relId), eq(S.clientConsents.status, "granted")));
        await tx.insert(S.clientConsents).values({
          relationshipId: relId, clientUserId: ctx.actor.id, psychologistUserId: rel.psychologistUserId, status: "granted",
          scopeViewProfile: bool(sc.view_profile, true), scopeViewTests: bool(sc.view_tests, false), scopeAssignTests: bool(sc.assign_tests, true),
          scopeManagePaths: bool(sc.manage_paths, true), scopeMessaging: bool(sc.messaging, true), scopeSessions: bool(sc.sessions, true), scopeAiSummary: bool(sc.ai_summary, false),
        });
      });
      return true;
    },

    async client_revoke_consent(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.clientUserId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست");
      await withTransaction(async (tx) => {
        await tx.update(S.clientConsents).set({ status: "revoked", revokedAt: new Date(), revokeReason: optStr(args.p_reason) ?? "لغو رضایت توسط مراجع" })
          .where(and(eq(S.clientConsents.relationshipId, relId), eq(S.clientConsents.status, "granted")));
        await tx.update(S.psychologistClients).set({ status: "revoked", disconnectedAt: new Date(), disconnectedBy: ctx.actor.id, updatedAt: new Date() }).where(eq(S.psychologistClients.id, relId));
      });
      publish({ kind: "counselor", id: relId }, "relationship", { id: relId });
      return true;
    },

    async client_counselor_path_detail(args, ctx) {
      const pathId = uuidOf(args.p_path_id);
      const [path] = await db.select().from(S.counselorPaths).where(eq(S.counselorPaths.id, pathId)).limit(1);
      if (!path || path.clientUserId !== ctx.actor.id) throw forbidden("دسترسی به این مسیر مجاز نیست.");
      if (path.status === "draft") throw notFound("این مسیر هنوز منتشر نشده است.");
      const steps = await db.select().from(S.counselorPathSteps).where(and(eq(S.counselorPathSteps.pathId, pathId), sql`${S.counselorPathSteps.status} <> 'archived'`)).orderBy(asc(S.counselorPathSteps.stepOrder));
      const exercises = await db.select().from(S.counselorPathExercises).where(and(eq(S.counselorPathExercises.pathId, pathId), sql`${S.counselorPathExercises.status} <> 'archived'`)).orderBy(asc(S.counselorPathExercises.sortOrder));
      const subs = exercises.length ? await db.select().from(S.counselorExerciseSubmissions).where(inArray(S.counselorExerciseSubmissions.exerciseId, exercises.map((e) => e.id))).orderBy(desc(S.counselorExerciseSubmissions.createdAt)) : [];
      const [psych] = await db.select().from(S.psychologists).where(eq(S.psychologists.userId, path.psychologistUserId)).limit(1);
      const metrics = await pathMetrics(pathId);
      return {
        path: { id: path.id, title: path.title, description: path.description, goal: path.goal, status: path.status, counselor_name: psych?.displayName ?? "مشاور", active_step_id: path.activeStepId, started_at: path.startedAt?.toISOString() ?? null, metrics },
        steps: steps.map((s) => ({
          id: s.id, step_order: s.stepOrder, title: s.title, description: s.description, goal: s.goal, status: s.status,
          entry_condition_type: s.entryConditionType, unlock_date: s.unlockDate,
          exercises: exercises.filter((e) => e.stepId === s.id).map((e) => ({
            id: e.id, title: e.title, description: e.description, instructions: e.instructions, exercise_type: e.exerciseType,
            content: e.content, duration_minutes: e.durationMinutes, start_date: e.startDate, due_date: e.dueDate,
            recurrence: e.recurrence, attachment_title: e.attachmentTitle, attachment_url: e.attachmentUrl,
            is_required: e.isRequired, status: e.status, counselor_feedback: e.counselorFeedback,
            submissions: subs.filter((x) => x.exerciseId === e.id).map((x) => ({ id: x.id, submission_date: x.submissionDate, status: x.status, response: x.response, client_feedback: x.clientFeedback, counselor_feedback: x.counselorFeedback, created_at: x.createdAt.toISOString() })),
          })),
        })),
      };
    },

    async client_submit_exercise(args, ctx) {
      const exId = uuidOf(args.p_exercise_id);
      const [ex] = await db.select().from(S.counselorPathExercises).where(eq(S.counselorPathExercises.id, exId)).limit(1);
      if (!ex) throw notFound("تمرین یافت نشد.");
      const [path] = await db.select().from(S.counselorPaths).where(eq(S.counselorPaths.id, ex.pathId)).limit(1);
      if (!path || path.clientUserId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
      if (path.status !== "active") throw conflict("این مسیر فعال نیست.");
      const [step] = await db.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.id, ex.stepId)).limit(1);
      if (step && step.status === "locked") throw conflict("این مرحله هنوز باز نشده است.");
      const today = tehranToday();
      const response = obj(args.p_response);
      const feedback = optStr(args.p_feedback);

      await withTransaction(async (tx) => {
        const existing = await tx.select().from(S.counselorExerciseSubmissions)
          .where(and(eq(S.counselorExerciseSubmissions.exerciseId, exId), eq(S.counselorExerciseSubmissions.submissionDate, today))).limit(1).for("update");
        if (existing[0]) {
          await tx.update(S.counselorExerciseSubmissions).set({ response, clientFeedback: feedback, status: "submitted", updatedAt: new Date() }).where(eq(S.counselorExerciseSubmissions.id, existing[0].id));
        } else {
          await tx.insert(S.counselorExerciseSubmissions).values({
            exerciseId: exId, pathId: path.id, relationshipId: path.relationshipId, clientUserId: ctx.actor.id,
            submissionDate: today, status: "submitted", response, clientFeedback: feedback,
          });
        }
        if (ex.recurrence === "none") {
          await tx.update(S.counselorPathExercises).set({ status: "completed", updatedAt: new Date() }).where(eq(S.counselorPathExercises.id, exId));
        } else {
          await tx.update(S.counselorPathExercises).set({ status: "in_progress", updatedAt: new Date() }).where(eq(S.counselorPathExercises.id, exId));
        }
        await tx.insert(S.counselorPathEvents).values({ pathId: path.id, actorUserId: ctx.actor.id, actorKind: "client", eventType: "exercise_submitted", summary: `ثبت پاسخ تمرین «${ex.title}»` });
        await tx.update(S.psychologistClients).set({ lastInteractionAt: new Date() }).where(eq(S.psychologistClients.id, path.relationshipId));
        await recomputeSteps(path.id, tx);
      });
      publish({ kind: "counselor", id: path.relationshipId }, "counselor_path", { id: path.id, relationship_id: path.relationshipId });
      return true;
    },

    async psychologist_public_rating(args) {
      const psychId = uuidOf(args.p_psychologist_id);
      const [psych] = await db.select().from(S.psychologists).where(eq(S.psychologists.id, psychId)).limit(1);
      if (!psych?.userId) return { avg: 0, count: 0 };
      const [row] = await db.select({ avg: sql<number>`coalesce(avg(${S.sessionRatings.rating}), 0)`, count: sql<number>`count(*)` })
        .from(S.sessionRatings).where(and(eq(S.sessionRatings.psychologistUserId, psych.userId), eq(S.sessionRatings.isVisible, true)));
      return { avg: Number(row?.avg ?? 0), count: Number(row?.count ?? 0) };
    },

    async review_psychologist_application(args, ctx) {
      if (!ctx.actor.role) throw forbidden();
      const appId = uuidOf(args.p_application_id);
      const decision = str(args.p_decision);
      const [app] = await db.select().from(S.psychologistApplications).where(eq(S.psychologistApplications.id, appId)).limit(1);
      if (!app) throw notFound("درخواست یافت نشد.");
      await withTransaction(async (tx) => {
        await tx.update(S.psychologistApplications).set({ status: decision === "approve" ? "verified" : "rejected", reviewNote: optStr(args.p_note), reviewedBy: ctx.actor.id, reviewedAt: new Date(), updatedAt: new Date() }).where(eq(S.psychologistApplications.id, appId));
        const existing = await tx.select().from(S.psychologists).where(eq(S.psychologists.userId, app.userId)).limit(1);
        if (decision === "approve") {
          if (existing[0]) {
            await tx.update(S.psychologists).set({ verificationStatus: "verified", isActive: true, displayName: app.fullName, title: app.title, bio: app.bio, specialties: app.specialties, yearsExperience: app.yearsExperience, updatedAt: new Date() }).where(eq(S.psychologists.id, existing[0].id));
          } else {
            await tx.insert(S.psychologists).values({ userId: app.userId, displayName: app.fullName, title: app.title, bio: app.bio, specialties: app.specialties, yearsExperience: app.yearsExperience, verificationStatus: "verified", isActive: true, createdBy: ctx.actor.id });
          }
          await tx.update(S.users).set({ accountKind: "psychologist" }).where(eq(S.users.id, app.userId));
        } else if (existing[0]) {
          await tx.update(S.psychologists).set({ verificationStatus: "rejected", isActive: false, updatedAt: new Date() }).where(eq(S.psychologists.id, existing[0].id));
        }
        await tx.insert(S.notifications).values({
          userId: app.userId, kind: "application_review",
          title: decision === "approve" ? "درخواست همکاری تأیید شد" : "نتیجه‌ی بررسی درخواست همکاری",
          body: decision === "approve" ? "پنل تخصصی شما فعال شد." : (optStr(args.p_note) ?? "درخواست شما در این مرحله پذیرفته نشد."),
          link: "/pro/apply", relatedId: appId,
        });
      });
      return true;
    },
  });
}

export { isNull };
