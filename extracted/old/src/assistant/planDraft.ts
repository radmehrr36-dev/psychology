import { faNum, proRpc, type CounselorExerciseType, type CounselorPathStep, type CounselorPathSummary } from "../pro/api";
import type { DraftExercise, DraftPlan, DraftStep, RpcFn } from "./types";

/**
 * منطق مشترک پیش‌نویس مسیر بهبود مشاور — هم در چت شناور و هم در صفحه‌ی ProAssistant استفاده می‌شود
 * تا هیچ کد تکراری برای استخراج JSON، اعتبارسنجی، ویرایش یا ذخیره/انتشار وجود نداشته باشد.
 */
export const EX_TYPES: CounselorExerciseType[] = ["reflection", "checklist", "rating", "practice", "reading"];

export const EX_SHORT_LABEL: Record<CounselorExerciseType, string> = {
  reflection: "نوشتاری",
  checklist: "چک‌لیست",
  rating: "خودارزیابی",
  practice: "عملی",
  reading: "مطالعه",
};

export function extractPlanDraft(text: string): DraftPlan | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o = JSON.parse(text.slice(start, end + 1)) as Partial<DraftPlan>;
    if (!o || typeof o.title !== "string" || !Array.isArray(o.steps) || o.steps.length === 0) return null;
    const title = String(o.title).trim().slice(0, 120);
    if (title.length < 2) return null;
    return {
      title,
      goal: String(o.goal ?? "").trim().slice(0, 500),
      description: String(o.description ?? "").trim().slice(0, 1000),
      duration_days: Math.min(Math.max(Math.round(Number(o.duration_days) || 10), 3), 60),
      tracking_indicators: (Array.isArray(o.tracking_indicators) ? o.tracking_indicators : [])
        .map((x) => String(x).trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 8),
      steps: o.steps.slice(0, 8).map((s, si) => ({
        title: String(s?.title ?? `مرحله‌ی ${faNum(si + 1)}`).trim().slice(0, 120) || `مرحله‌ی ${faNum(si + 1)}`,
        goal: String(s?.goal ?? "").trim().slice(0, 400),
        description: String(s?.description ?? "").trim().slice(0, 600),
        exercises: (Array.isArray(s?.exercises) ? s.exercises : []).slice(0, 6).map((e) => {
          const raw = (e ?? {}) as Partial<DraftExercise>;
          const exType = EX_TYPES.includes(raw.exercise_type as CounselorExerciseType)
            ? (raw.exercise_type as CounselorExerciseType)
            : "practice";
          const mins = Number(raw.duration_minutes);
          return {
            title: String(raw.title ?? "تمرین").trim().slice(0, 120) || "تمرین",
            instructions: String(raw.instructions ?? raw.title ?? "").trim().slice(0, 1500),
            rationale: String(raw.rationale ?? "").trim().slice(0, 600),
            exercise_type: exType,
            duration_minutes: Number.isFinite(mins) && mins > 0 ? Math.min(Math.max(Math.round(mins), 3), 60) : 15,
            is_required: raw.is_required !== false,
          };
        }),
      })),
    };
  } catch {
    return null;
  }
}

export function validatePlanDraft(draft: DraftPlan): string | null {
  if (draft.title.trim().length < 2) return "عنوان برنامه حداقل ۲ کاراکتر است.";
  if (draft.steps.length === 0) return "حداقل یک مرحله برای برنامه لازم است.";
  for (let i = 0; i < draft.steps.length; i++) {
    const st = draft.steps[i];
    if (st.title.trim().length < 2) return `عنوان مرحله‌ی ${faNum(i + 1)} حداقل ۲ کاراکتر است.`;
    for (let j = 0; j < st.exercises.length; j++) {
      const ex = st.exercises[j];
      if (ex.title.trim().length < 2) return `عنوان تمرین ${faNum(j + 1)} در مرحله‌ی ${faNum(i + 1)} حداقل ۲ کاراکتر است.`;
      if ((ex.instructions.trim() || ex.title.trim()).length < 2) {
        return `دستورالعمل تمرین ${faNum(j + 1)} در مرحله‌ی ${faNum(i + 1)} را بنویسید.`;
      }
    }
  }
  return null;
}

export function countDraftExercises(draft: DraftPlan): number {
  return draft.steps.reduce((acc, s) => acc + s.exercises.length, 0);
}

export function updateDraftStep(draft: DraftPlan, index: number, patch: Partial<DraftStep>): DraftPlan {
  if (index < 0 || index >= draft.steps.length) return draft;
  return { ...draft, steps: draft.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)) };
}

export function addDraftStep(draft: DraftPlan, step?: Partial<DraftStep>): DraftPlan {
  if (draft.steps.length >= 12) return draft;
  const next: DraftStep = {
    title: step?.title?.trim() || `مرحله‌ی ${faNum(draft.steps.length + 1)}`,
    goal: step?.goal ?? "",
    description: step?.description ?? "",
    exercises: step?.exercises ?? [],
  };
  return { ...draft, steps: [...draft.steps, next] };
}

export function removeDraftStep(draft: DraftPlan, index: number): DraftPlan {
  if (index < 0 || index >= draft.steps.length) return draft;
  return { ...draft, steps: draft.steps.filter((_, i) => i !== index) };
}

export function moveDraftStep(draft: DraftPlan, index: number, dir: -1 | 1): DraftPlan {
  const target = index + dir;
  if (index < 0 || index >= draft.steps.length || target < 0 || target >= draft.steps.length) return draft;
  const steps = [...draft.steps];
  const [item] = steps.splice(index, 1);
  steps.splice(target, 0, item);
  return { ...draft, steps };
}

export function emptyDraftExercise(seed?: Partial<DraftExercise>): DraftExercise {
  return {
    title: seed?.title ?? "",
    instructions: seed?.instructions ?? "",
    rationale: seed?.rationale ?? "",
    exercise_type: seed?.exercise_type && EX_TYPES.includes(seed.exercise_type) ? seed.exercise_type : "practice",
    duration_minutes: seed?.duration_minutes ?? 15,
    is_required: seed?.is_required !== false,
  };
}

export function updateDraftExercise(draft: DraftPlan, stepIdx: number, exIdx: number, patch: Partial<DraftExercise>): DraftPlan {
  const st = draft.steps[stepIdx];
  if (!st || exIdx < 0 || exIdx >= st.exercises.length) return draft;
  return updateDraftStep(draft, stepIdx, {
    exercises: st.exercises.map((e, k) => (k === exIdx ? { ...e, ...patch } : e)),
  });
}

export function addDraftExercise(draft: DraftPlan, stepIdx: number, ex?: Partial<DraftExercise>): DraftPlan {
  const st = draft.steps[stepIdx];
  if (!st || st.exercises.length >= 12) return draft;
  return updateDraftStep(draft, stepIdx, { exercises: [...st.exercises, emptyDraftExercise(ex)] });
}

export function removeDraftExercise(draft: DraftPlan, stepIdx: number, exIdx: number): DraftPlan {
  const st = draft.steps[stepIdx];
  if (!st || exIdx < 0 || exIdx >= st.exercises.length) return draft;
  return updateDraftStep(draft, stepIdx, { exercises: st.exercises.filter((_, k) => k !== exIdx) });
}

export function moveDraftExercise(draft: DraftPlan, stepIdx: number, exIdx: number, dir: -1 | 1): DraftPlan {
  const st = draft.steps[stepIdx];
  const target = exIdx + dir;
  if (!st || exIdx < 0 || exIdx >= st.exercises.length || target < 0 || target >= st.exercises.length) return draft;
  const exercises = [...st.exercises];
  const [item] = exercises.splice(exIdx, 1);
  exercises.splice(target, 0, item);
  return updateDraftStep(draft, stepIdx, { exercises });
}

export interface DraftPatchInput {
  title?: string;
  goal?: string;
  description?: string;
  duration_days?: number;
  step_index?: number;
  step_title?: string;
  step_goal?: string;
  step_description?: string;
  add_step?: { title: string; goal?: string; description?: string };
  remove_step_index?: number;
  move_step?: { from: number; dir: -1 | 1 };
  add_exercise?: { step_index: number; title: string; instructions?: string; rationale?: string; exercise_type?: CounselorExerciseType; duration_minutes?: number; is_required?: boolean };
  remove_exercise?: { step_index: number; exercise_index: number };
}

/** اعمال تغییرات قطعی و بدون AI روی پیش‌نویس فعال */
export function applyDraftPatch(draft: DraftPlan, patch: DraftPatchInput): { plan: DraftPlan; summary: string } {
  let next: DraftPlan = { ...draft };
  const notes: string[] = [];

  if (typeof patch.title === "string" && patch.title.trim().length >= 2) {
    next.title = patch.title.trim().slice(0, 120);
    notes.push("عنوان برنامه به‌روزرسانی شد");
  }
  if (typeof patch.goal === "string") {
    next.goal = patch.goal.trim().slice(0, 500);
    notes.push("هدف برنامه ویرایش شد");
  }
  if (typeof patch.description === "string") {
    next.description = patch.description.trim().slice(0, 1000);
    notes.push("توضیح برنامه ویرایش شد");
  }
  if (typeof patch.duration_days === "number" && Number.isFinite(patch.duration_days)) {
    next.duration_days = Math.min(Math.max(Math.round(patch.duration_days), 3), 60);
    notes.push(`مدت برنامه به ${faNum(next.duration_days)} روز تغییر کرد`);
  }
  if (typeof patch.step_index === "number" && patch.step_index >= 0 && patch.step_index < next.steps.length) {
    const sp: Partial<DraftStep> = {};
    if (typeof patch.step_title === "string" && patch.step_title.trim()) sp.title = patch.step_title.trim().slice(0, 120);
    if (typeof patch.step_goal === "string") sp.goal = patch.step_goal.trim().slice(0, 400);
    if (typeof patch.step_description === "string") sp.description = patch.step_description.trim().slice(0, 600);
    if (Object.keys(sp).length > 0) {
      next = updateDraftStep(next, patch.step_index, sp);
      notes.push(`مرحله‌ی ${faNum(patch.step_index + 1)} ویرایش شد`);
    }
  }
  if (patch.add_step && patch.add_step.title.trim().length >= 2) {
    next = addDraftStep(next, patch.add_step);
    notes.push(`مرحله‌ی «${patch.add_step.title.trim()}» اضافه شد`);
  }
  if (typeof patch.remove_step_index === "number" && patch.remove_step_index >= 0 && patch.remove_step_index < next.steps.length) {
    next = removeDraftStep(next, patch.remove_step_index);
    notes.push(`مرحله‌ی ${faNum(patch.remove_step_index + 1)} حذف شد`);
  }
  if (patch.move_step) {
    const moved = moveDraftStep(next, patch.move_step.from, patch.move_step.dir);
    if (moved !== next) {
      next = moved;
      notes.push("ترتیب مراحل تغییر کرد");
    }
  }
  if (patch.add_exercise && patch.add_exercise.title.trim().length >= 2) {
    const si = Math.min(Math.max(patch.add_exercise.step_index, 0), Math.max(next.steps.length - 1, 0));
    if (next.steps[si]) {
      next = addDraftExercise(next, si, {
        title: patch.add_exercise.title.trim().slice(0, 120),
        instructions: (patch.add_exercise.instructions ?? patch.add_exercise.title).trim().slice(0, 1500),
        rationale: (patch.add_exercise.rationale ?? "").trim().slice(0, 600),
        exercise_type: patch.add_exercise.exercise_type,
        duration_minutes: patch.add_exercise.duration_minutes ?? 15,
        is_required: patch.add_exercise.is_required !== false,
      });
      notes.push(`تمرین «${patch.add_exercise.title.trim()}» به مرحله‌ی ${faNum(si + 1)} اضافه شد`);
    }
  }
  if (patch.remove_exercise) {
    const { step_index, exercise_index } = patch.remove_exercise;
    const updated = removeDraftExercise(next, step_index, exercise_index);
    if (updated !== next) {
      next = updated;
      notes.push(`تمرین ${faNum(exercise_index + 1)} از مرحله‌ی ${faNum(step_index + 1)} حذف شد`);
    }
  }

  return { plan: next, summary: notes.length > 0 ? notes.join("؛ ") : "تغییری اعمال نشد." };
}

/** ساخت متن پرامپت بازبینی پیش‌نویس برای invokeAi("pro_plan", ...) */
export function buildDraftRevisionPrompt(current: DraftPlan, instruction: string): string {
  const compact = JSON.stringify(current).slice(0, 5000);
  return [
    "پیش‌نویس فعلی برنامه بهبود (JSON):",
    compact,
    "",
    `درخواست ویرایش مشاور: ${instruction.trim().slice(0, 1800)}`,
    "همه‌ی بخش‌های دیگر برنامه را تا حد امکان حفظ کن و فقط تغییرات خواسته‌شده را اعمال کن. کل برنامه را دوباره در همان قالب JSON معتبر برگردان.",
  ].join("\n");
}

interface PathDetailLite {
  path: CounselorPathSummary;
  steps: CounselorPathStep[];
}

/**
 * ذخیره یا به‌روزرسانی پیش‌نویس در دیتابیس — همیشه با وضعیت draft (هرگز خودکار منتشر نمی‌شود).
 * اگر existingPathId داده شود و هنوز draft باشد، همان مسیر به‌روزرسانی می‌شود تا مسیر تکراری ساخته نشود.
 */
export async function savePlanDraftToDb(
  relationshipId: string,
  draft: DraftPlan,
  existingPathId: string | null = null,
  rpc: RpcFn = proRpc
): Promise<{ pathId: string; updated: boolean }> {
  const err = validatePlanDraft(draft);
  if (err) throw new Error(err);

  let targetPathId: string | null = existingPathId;
  let oldStepIds: string[] = [];

  if (targetPathId) {
    const detail = await rpc<PathDetailLite>("pro_path_detail", { p_path_id: targetPathId });
    if (detail.error || !detail.data) {
      throw new Error(detail.error ?? "مسیر پیش‌نویس قبلی یافت نشد.");
    }
    if (detail.data.path.status !== "draft") {
      throw new Error("این مسیر قبلاً از حالت پیش‌نویس خارج شده است؛ برای ویرایش ایمن از سازنده‌ی مسیر استفاده کنید.");
    }
    oldStepIds = (detail.data.steps ?? []).map((s) => s.id);
  }

  const description = [
    draft.description.trim(),
    draft.tracking_indicators.length ? `شاخص‌های پیگیری: ${draft.tracking_indicators.join("؛ ")}` : "",
    `مدت پیشنهادی: ${draft.duration_days} روز`,
  ]
    .filter(Boolean)
    .join("\n");

  const pathRes = await rpc<string>("pro_save_counselor_path", {
    p_relationship_id: relationshipId,
    p_path_id: targetPathId,
    p_payload: {
      title: draft.title.trim(),
      goal: draft.goal.trim(),
      description,
      planned_steps_count: draft.steps.length,
      status: "draft",
    },
  });
  if (pathRes.error || !pathRes.data) {
    throw new Error(pathRes.error ?? "ذخیره‌ی مسیر ناموفق بود.");
  }
  const pathId = pathRes.data;

  // حذف مراحل قدیمیِ پیش‌نویس پیش از درج نسخه‌ی جدید (فقط وقتی status === 'draft' تأیید شده است)
  for (const sid of oldStepIds) {
    const del = await rpc<string>("pro_archive_or_delete_step", { p_step_id: sid });
    if (del.error) throw new Error(`به‌روزرسانی مراحل پیش‌نویس ناموفق بود: ${del.error}`);
  }

  for (const [si, st] of draft.steps.entries()) {
    const stepRes = await rpc<string>("pro_save_path_step", {
      p_path_id: pathId,
      p_step_id: null,
      p_payload: {
        title: st.title.trim() || `مرحله‌ی ${faNum(si + 1)}`,
        goal: st.goal.trim(),
        description: st.description.trim(),
        entry_condition_type: si === 0 ? "none" : "previous_step_completed",
        entry_condition_note: "",
        unlock_date: null,
      },
    });
    if (stepRes.error || !stepRes.data) {
      throw new Error(stepRes.error ?? `ثبت مرحله‌ی ${faNum(si + 1)} ناموفق بود (شناسه‌ی مسیر ذخیره‌شده: ${pathId.slice(0, 8)}).`);
    }
    for (const ex of st.exercises) {
      const exRes = await rpc("pro_save_path_exercise", {
        p_step_id: stepRes.data,
        p_exercise_id: null,
        p_payload: {
          template_exercise_id: null,
          title: ex.title.trim() || "تمرین",
          description: ex.rationale.trim() ? `هدف علمی: ${ex.rationale.trim()}` : "",
          instructions: ex.instructions.trim() || ex.title.trim(),
          exercise_type: EX_TYPES.includes(ex.exercise_type) ? ex.exercise_type : "practice",
          content: {},
          duration_minutes: ex.duration_minutes,
          start_date: null,
          due_date: null,
          recurrence: "daily",
          attachment_title: "",
          attachment_url: "",
          library_item_type: null,
          library_item_slug: null,
          counselor_note: "",
          is_required: ex.is_required,
          status: "pending",
        },
      });
      if (exRes.error) {
        throw new Error(`ثبت تمرین «${ex.title}» ناموفق بود: ${exRes.error}`);
      }
    }
  }

  return { pathId, updated: Boolean(targetPathId) };
}

/** انتشار مسیر ذخیره‌شده — فقط باید پس از تأیید صریح مشاور فراخوانی شود. */
export async function publishPlanPath(pathId: string, rpc: RpcFn = proRpc): Promise<void> {
  const res = await rpc("pro_set_counselor_path_status", {
    p_path_id: pathId,
    p_status: "active",
    p_active_step_id: null,
  });
  if (res.error) throw new Error(res.error);
}
