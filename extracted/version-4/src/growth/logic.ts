/**
 * منطق خالص مسیر بهبود (بدون وابستگی به شبکه یا React) — قابل‌آزمون در tests/frontend-logic.test.ts
 * اصل مهم: «انجام تمرین» با «تغییر نتایج آزمون» یکی نیست و هرگز درصد بهبود روان‌شناختی ساخته نمی‌شود.
 */

/* ───────── تغییر واقعی نتایج آزمون ───────── */
export interface ResultRow {
  attempt_id: string;
  test_id: string;
  total_score: number;
  min_score: number | null;
  max_score: number | null;
  interpretation: { label?: string } | null;
  computed_at: string;
}

export interface TestChange {
  test_id: string;
  count: number;
  first: ResultRow;
  latest: ResultRow;
  /** فقط وقتی بازه‌ی نمره‌ی دو نوبت یکسان است مقدار دارد؛ در غیر این صورت مقایسه معتبر نیست */
  delta: number | null;
  comparable: boolean;
  days: number;
}

/** مقایسه‌ی اولین و آخرین نوبت هر آزمون؛ آزمون‌هایی با کمتر از دو نتیجه گزارش نمی‌شوند */
export function compareResults(rows: ResultRow[]): TestChange[] {
  const by = new Map<string, ResultRow[]>();
  for (const r of rows) {
    const list = by.get(r.test_id) ?? [];
    list.push(r);
    by.set(r.test_id, list);
  }
  const out: TestChange[] = [];
  for (const [test_id, list] of by) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.computed_at.localeCompare(b.computed_at));
    const first = sorted[0];
    const latest = sorted[sorted.length - 1];
    const comparable = first.min_score === latest.min_score && first.max_score === latest.max_score;
    out.push({
      test_id,
      count: sorted.length,
      first,
      latest,
      comparable,
      delta: comparable ? Math.round((latest.total_score - first.total_score) * 100) / 100 : null,
      days: Math.max(0, Math.round((Date.parse(latest.computed_at) - Date.parse(first.computed_at)) / 86400000)),
    });
  }
  return out.sort((a, b) => b.latest.computed_at.localeCompare(a.latest.computed_at));
}

/* ───────── پیش‌نویس مسیر شخصی ───────── */
export type Frequency = "daily" | "every_other_day" | "weekly";
export const FREQUENCY_LABEL: Record<Frequency, string> = { daily: "هر روز", every_other_day: "یک روز در میان", weekly: "هفته‌ای یک‌بار" };

export interface DraftExercise {
  id: string;
  title: string;
  instructions: string;
  minutes: number;
  frequency: Frequency;
  done_count: number;
  last_done_at: string | null;
}
export interface DraftStep {
  id: string;
  title: string;
  goal: string;
  duration_days: number;
  status: "pending" | "active" | "done";
  exercises: DraftExercise[];
}
export interface PathDraft {
  title: string;
  goal: string;
  reason: string;
  minutes_per_day: number;
  review_after_days: number;
  steps: DraftStep[];
}

const rid = () => Math.random().toString(36).slice(2, 10);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown, d: number, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
};

/** استخراج اولین شیء JSON از متن مدل (با یا بدون code fence) */
export function extractJsonObject(text: string): unknown | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function newExercise(minutes = 10): DraftExercise {
  return { id: rid(), title: "", instructions: "", minutes, frequency: "daily", done_count: 0, last_done_at: null };
}
export function newStep(minutes = 10): DraftStep {
  return { id: rid(), title: "", goal: "", duration_days: 7, status: "pending", exercises: [newExercise(minutes)] };
}
export function emptyDraft(minutes = 10): PathDraft {
  return { title: "", goal: "", reason: "", minutes_per_day: minutes, review_after_days: 14, steps: [newStep(minutes)] };
}

/** تبدیل پاسخ مدل به پیش‌نویس معتبر و محدودشده؛ اگر ساختار قابل‌قبول نباشد null */
export function parsePathDraft(text: string): PathDraft | null {
  const o = extractJsonObject(text) as Record<string, unknown> | null;
  if (!o || !Array.isArray(o.steps) || o.steps.length === 0) return null;
  const minutes = int(o.minutes_per_day, 10, 3, 60);
  const steps: DraftStep[] = (o.steps as unknown[]).slice(0, 8).map((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    const exs = (Array.isArray(s.exercises) ? s.exercises : []).slice(0, 5).map((e) => {
      const x = (e ?? {}) as Record<string, unknown>;
      const f = x.frequency === "weekly" ? "weekly" : x.frequency === "every_other_day" ? "every_other_day" : "daily";
      return { id: rid(), title: str(x.title, 120), instructions: str(x.instructions, 1200), minutes: int(x.minutes, minutes, 2, 60), frequency: f as Frequency, done_count: 0, last_done_at: null };
    });
    return { id: rid(), title: str(s.title, 120), goal: str(s.goal, 400), duration_days: int(s.duration_days, 7, 1, 60), status: "pending" as const, exercises: exs.filter((e) => e.title) };
  });
  const valid = steps.filter((s) => s.title && s.exercises.length > 0);
  const title = str(o.title, 120);
  if (!title || valid.length === 0) return null;
  return { title, goal: str(o.goal, 500), reason: str(o.reason, 800), minutes_per_day: minutes, review_after_days: int(o.review_after_days, 14, 7, 90), steps: valid };
}

export function validateDraft(d: PathDraft): string | null {
  if (d.title.trim().length < 2) return "عنوان مسیر را بنویسید (حداقل ۲ حرف).";
  if (d.steps.length === 0) return "مسیر حداقل یک مرحله لازم دارد.";
  for (const [i, s] of d.steps.entries()) {
    if (s.title.trim().length < 2) return `عنوان مرحله‌ی ${i + 1} را بنویسید.`;
    if (s.exercises.length === 0) return `مرحله‌ی ${i + 1} حداقل یک تمرین لازم دارد.`;
    if (s.exercises.some((e) => e.title.trim().length < 2)) return `عنوان تمرین‌های مرحله‌ی ${i + 1} را کامل کنید.`;
  }
  return null;
}

export function moveStep(d: PathDraft, index: number, dir: -1 | 1): PathDraft {
  const j = index + dir;
  if (j < 0 || j >= d.steps.length) return d;
  const steps = [...d.steps];
  [steps[index], steps[j]] = [steps[j], steps[index]];
  return { ...d, steps };
}
export const removeStep = (d: PathDraft, index: number): PathDraft => ({ ...d, steps: d.steps.filter((_, i) => i !== index) });
export const addStep = (d: PathDraft): PathDraft => ({ ...d, steps: [...d.steps, newStep(d.minutes_per_day)] });
export const patchStep = (d: PathDraft, index: number, patch: Partial<DraftStep>): PathDraft => ({ ...d, steps: d.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
export const addExercise = (d: PathDraft, stepIndex: number): PathDraft => patchStep(d, stepIndex, { exercises: [...d.steps[stepIndex].exercises, newExercise(d.minutes_per_day)] });
export const removeExercise = (d: PathDraft, stepIndex: number, exIndex: number): PathDraft => patchStep(d, stepIndex, { exercises: d.steps[stepIndex].exercises.filter((_, i) => i !== exIndex) });
export const patchExercise = (d: PathDraft, stepIndex: number, exIndex: number, patch: Partial<DraftExercise>): PathDraft =>
  patchStep(d, stepIndex, { exercises: d.steps[stepIndex].exercises.map((e, i) => (i === exIndex ? { ...e, ...patch } : e)) });

export const draftDays = (steps: DraftStep[]): number => steps.reduce((s, x) => s + x.duration_days, 0);

/** هنگام تأیید: اولین مرحله‌ی انجام‌نشده فعال می‌شود */
export function activateFirstStep(steps: DraftStep[]): DraftStep[] {
  let activated = false;
  return steps.map((s) => {
    if (s.status === "done") return s;
    if (!activated) {
      activated = true;
      return { ...s, status: "active" as const };
    }
    return { ...s, status: "pending" as const };
  });
}

export function completeStep(steps: DraftStep[], index: number): DraftStep[] {
  return activateFirstStep(steps.map((s, i) => (i === index ? { ...s, status: "done" as const } : s)));
}

/** ثبت یک نوبت انجام تمرین؛ در یک روز تقویمی فقط یک‌بار شمرده می‌شود */
export function markExerciseDone(steps: DraftStep[], stepIndex: number, exIndex: number, nowIso: string): DraftStep[] {
  return steps.map((s, i) =>
    i !== stepIndex
      ? s
      : {
          ...s,
          exercises: s.exercises.map((e, j) => (j !== exIndex || (e.last_done_at ?? "").slice(0, 10) === nowIso.slice(0, 10) ? e : { ...e, done_count: e.done_count + 1, last_done_at: nowIso })),
        }
  );
}

/** شاخص مشارکت (نه بهبود): تعداد نوبت‌های ثبت‌شده و مراحل تکمیل‌شده */
export function participation(steps: DraftStep[]): { stepsDone: number; stepsTotal: number; sessions: number } {
  return {
    stepsDone: steps.filter((s) => s.status === "done").length,
    stepsTotal: steps.length,
    sessions: steps.reduce((sum, s) => sum + s.exercises.reduce((x, e) => x + e.done_count, 0), 0),
  };
}
