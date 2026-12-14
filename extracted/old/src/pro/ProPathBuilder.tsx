import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Clock3,
  History,
  Lock,
  MessageCircle,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { backend } from "../lib/backend";
import { cn } from "../utils/cn";
import { useConfirm } from "../improvement/useConfirm";
import {
  ENTRY_CONDITION_LABEL,
  EX_STATUS_LABEL,
  EX_TYPE_LABEL,
  PATH_STATUS_LABEL,
  RECURRENCE_LABEL,
  dateFa,
  dateTimeFa,
  faNum,
  proRpc,
  type CounselorExerciseStatus,
  type CounselorExerciseType,
  type CounselorPathEvent,
  type CounselorPathStep,
  type CounselorPathSummary,
  type EntryConditionType,
  type RecurrenceType,
} from "./api";
import { ExerciseChip, PathChip, ProBar, ProCard, ProNotice, ProSpinner, StepChip, proInput } from "./ui";

interface PathDetailResponse {
  path: CounselorPathSummary & { relationship_id: string };
  steps: CounselorPathStep[];
  events: CounselorPathEvent[];
}

interface TemplateExercise {
  id: string;
  title: string;
  description: string | null;
  instructions: string;
  exercise_type: "reflection" | "checklist" | "rating";
  duration_minutes: number | null;
  content: Record<string, unknown>;
  response_required: boolean;
}

interface LibraryOption {
  type: "article" | "book" | "magazine";
  slug: string;
  title: string;
}

interface StepFormState {
  id: string | null;
  title: string;
  goal: string;
  description: string;
  entry_condition_type: EntryConditionType;
  entry_condition_note: string;
  unlock_date: string;
  status: string;
}

const emptyStepForm: StepFormState = {
  id: null,
  title: "",
  goal: "",
  description: "",
  entry_condition_type: "none",
  entry_condition_note: "",
  unlock_date: "",
  status: "available",
};

interface ExFormState {
  stepId: string;
  id: string | null;
  template_exercise_id: string;
  title: string;
  description: string;
  instructions: string;
  exercise_type: CounselorExerciseType;
  duration_minutes: string;
  start_date: string;
  due_date: string;
  recurrence: RecurrenceType;
  is_required: boolean;
  status: CounselorExerciseStatus;
  counselor_note: string;
  attachment_title: string;
  attachment_url: string;
  library_item_type: "" | "article" | "book" | "magazine" | "external";
  library_item_slug: string;
  prompt: string;
  response_required: boolean;
  itemsText: string;
  min: string;
  max: string;
  low_label: string;
  high_label: string;
}

function emptyExForm(stepId: string): ExFormState {
  return {
    stepId,
    id: null,
    template_exercise_id: "",
    title: "",
    description: "",
    instructions: "",
    exercise_type: "reflection",
    duration_minutes: "10",
    start_date: "",
    due_date: "",
    recurrence: "none",
    is_required: true,
    status: "pending",
    counselor_note: "",
    attachment_title: "",
    attachment_url: "",
    library_item_type: "",
    library_item_slug: "",
    prompt: "",
    response_required: false,
    itemsText: "",
    min: "1",
    max: "5",
    low_label: "خیلی کم",
    high_label: "خیلی زیاد",
  };
}

export function ProPathBuilderPage() {
  const { relationshipId = "", pathId = "" } = useParams();
  const { ask, dialog } = useConfirm();
  const [detail, setDetail] = useState<PathDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [metaOpen, setMetaOpen] = useState(false);
  const [metaForm, setMetaForm] = useState({ title: "", goal: "", description: "", planned_steps_count: "" });

  const [stepModal, setStepModal] = useState<StepFormState | null>(null);
  const [exModal, setExModal] = useState<ExFormState | null>(null);
  const [templates, setTemplates] = useState<TemplateExercise[]>([]);
  const [libraryItems, setLibraryItems] = useState<LibraryOption[]>([]);

  const [feedbackDraft, setFeedbackDraft] = useState<{
    exerciseId: string;
    submissionId: string | null;
    text: string;
    status: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await proRpc<PathDetailResponse>("pro_path_detail", { p_path_id: pathId });
    if (res.error || !res.data) {
      setError(res.error ?? "مسیر یافت نشد.");
      setLoading(false);
      return;
    }
    setError(null);
    setDetail(res.data);
    setMetaForm({
      title: res.data.path.title,
      goal: res.data.path.goal ?? "",
      description: res.data.path.description ?? "",
      planned_steps_count: res.data.path.planned_steps_count ? String(res.data.path.planned_steps_count) : "",
    });
    setLoading(false);
  }, [pathId]);

  useEffect(() => {
    void load();
  }, [load]);

  // بارگذاری بانک تمرین‌ها و محتوای کتابخانه‌ی منتشرشده برای انتخاب اختیاری
  useEffect(() => {
    if (!backend) return;
    void (async () => {
      const [ex, art, bk, mg] = await Promise.all([
        backend.from("improvement_exercises").select("id,title,description,instructions,exercise_type,duration_minutes,content,response_required").eq("status", "published").order("title").limit(100),
        backend.from("articles").select("slug,title").eq("status", "published").order("title").limit(50),
        backend.from("books").select("slug,title").eq("status", "published").order("title").limit(50),
        backend.from("magazines").select("slug,title").eq("status", "published").order("title").limit(30),
      ]);
      if (!ex.error) setTemplates((ex.data ?? []) as TemplateExercise[]);
      const libs: LibraryOption[] = [
        ...((art.data ?? []) as Array<{ slug: string; title: string }>).map((a) => ({ type: "article" as const, ...a })),
        ...((bk.data ?? []) as Array<{ slug: string; title: string }>).map((b) => ({ type: "book" as const, ...b })),
        ...((mg.data ?? []) as Array<{ slug: string; title: string }>).map((m) => ({ type: "magazine" as const, ...m })),
      ];
      setLibraryItems(libs);
    })();
  }, []);

  const saveMeta = async () => {
    if (!detail) return;
    setMsg(null);
    if (metaForm.title.trim().length < 2) return setMsg({ kind: "err", text: "عنوان مسیر حداقل ۲ کاراکتر است." });
    setBusy(true);
    const res = await proRpc("pro_save_counselor_path", {
      p_relationship_id: detail.path.relationship_id,
      p_path_id: detail.path.id,
      p_payload: {
        title: metaForm.title.trim(),
        goal: metaForm.goal.trim(),
        description: metaForm.description.trim(),
        planned_steps_count: metaForm.planned_steps_count ? Number(metaForm.planned_steps_count) : null,
      },
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMetaOpen(false);
    setMsg({ kind: "ok", text: "مشخصات مسیر ذخیره شد." });
    await load();
  };

  const setPathStatus = async (status: string, activeStepId?: string) => {
    if (!detail) return;
    if (status === "archived" && !(await ask({ title: "بایگانی مسیر", description: "این مسیر بایگانی می‌شود و همه‌ی سوابق آن حفظ خواهند شد. ادامه می‌دهید؟", confirmLabel: "بایگانی" }))) {
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await proRpc("pro_set_counselor_path_status", {
      p_path_id: detail.path.id,
      p_status: status || null,
      p_active_step_id: activeStepId ?? null,
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: activeStepId ? "مرحله‌ی فعال به‌روزرسانی شد." : `وضعیت مسیر به «${PATH_STATUS_LABEL[status as keyof typeof PATH_STATUS_LABEL] ?? status}» تغییر کرد.` });
    await load();
  };

  const saveStep = async () => {
    if (!detail || !stepModal) return;
    if (stepModal.title.trim().length < 2) return setMsg({ kind: "err", text: "عنوان مرحله حداقل ۲ کاراکتر است." });
    setBusy(true);
    setMsg(null);
    const res = await proRpc("pro_save_path_step", {
      p_path_id: detail.path.id,
      p_step_id: stepModal.id,
      p_payload: {
        title: stepModal.title.trim(),
        goal: stepModal.goal.trim(),
        description: stepModal.description.trim(),
        entry_condition_type: stepModal.entry_condition_type,
        entry_condition_note: stepModal.entry_condition_note.trim(),
        unlock_date: stepModal.unlock_date || null,
        ...(stepModal.id ? { status: stepModal.status } : {}),
      },
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setStepModal(null);
    setMsg({ kind: "ok", text: stepModal.id ? "مرحله ویرایش شد." : "مرحله اضافه شد." });
    await load();
  };

  const moveStep = async (index: number, dir: -1 | 1) => {
    if (!detail) return;
    const arr = [...detail.steps];
    const target = index + dir;
    if (target < 0 || target >= arr.length) return;
    const [item] = arr.splice(index, 1);
    arr.splice(target, 0, item);
    setBusy(true);
    const res = await proRpc("pro_reorder_path_steps", { p_path_id: detail.path.id, p_step_ids: arr.map((s) => s.id) });
    setBusy(false);
    if (res.error) setMsg({ kind: "err", text: res.error });
    else await load();
  };

  const deleteOrArchiveStep = async (s: CounselorPathStep) => {
    if (!(await ask({
      title: "حذف یا بایگانی مرحله",
      description: `مرحله‌ی «${s.title}» حذف/بایگانی شود؟ اگر مراجع قبلاً گزارشی ثبت کرده باشد یا مسیر فعال باشد، با حفظ سوابق بایگانی می‌شود.`,
      confirmLabel: "تأیید",
      dangerous: true,
    }))) return;
    setBusy(true);
    const res = await proRpc<string>("pro_archive_or_delete_step", { p_step_id: s.id });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: res.data === "archived" ? "مرحله با حفظ سوابق بایگانی شد." : "مرحله حذف شد." });
    await load();
  };

  const applyTemplate = (tid: string) => {
    if (!exModal) return;
    const t = templates.find((x) => x.id === tid);
    if (!t) {
      setExModal({ ...exModal, template_exercise_id: "" });
      return;
    }
    const items = Array.isArray(t.content?.items) ? (t.content.items as string[]).join("\n") : "";
    setExModal({
      ...exModal,
      template_exercise_id: t.id,
      title: t.title,
      description: t.description ?? "",
      instructions: t.instructions,
      exercise_type: t.exercise_type,
      duration_minutes: t.duration_minutes ? String(t.duration_minutes) : "",
      prompt: typeof t.content?.prompt === "string" ? t.content.prompt : "",
      response_required: Boolean(t.response_required),
      itemsText: items,
      min: t.content?.min ? String(t.content.min) : "1",
      max: t.content?.max ? String(t.content.max) : "5",
      low_label: typeof t.content?.low_label === "string" ? t.content.low_label : "",
      high_label: typeof t.content?.high_label === "string" ? t.content.high_label : "",
    });
  };

  const saveExercise = async () => {
    if (!exModal) return;
    setMsg(null);
    if (exModal.title.trim().length < 2) return setMsg({ kind: "err", text: "عنوان تمرین حداقل ۲ کاراکتر است." });
    if (exModal.instructions.trim().length < 2) return setMsg({ kind: "err", text: "دستورالعمل انجام تمرین را بنویسید." });
    const content =
      exModal.exercise_type === "checklist"
        ? { items: exModal.itemsText.split("\n").map((s) => s.trim()).filter(Boolean) }
        : exModal.exercise_type === "rating"
          ? {
              min: Number(exModal.min) || 1,
              max: Number(exModal.max) || 5,
              low_label: exModal.low_label.trim(),
              high_label: exModal.high_label.trim(),
              prompt: exModal.prompt.trim(),
            }
          : { prompt: exModal.prompt.trim(), response_required: exModal.response_required };

    if (exModal.exercise_type === "checklist" && (!Array.isArray(content.items) || content.items.length === 0)) {
      return setMsg({ kind: "err", text: "برای چک‌لیست حداقل یک مورد بنویسید (هر مورد در یک خط)." });
    }

    let attachmentUrl = exModal.attachment_url.trim();
    let attachmentTitle = exModal.attachment_title.trim();
    if (exModal.library_item_type && exModal.library_item_type !== "external" && exModal.library_item_slug) {
      const prefix = exModal.library_item_type === "article" ? "/articles/" : exModal.library_item_type === "book" ? "/books/" : "/magazines/";
      attachmentUrl = prefix + exModal.library_item_slug;
      const lib = libraryItems.find((x) => x.type === exModal.library_item_type && x.slug === exModal.library_item_slug);
      if (lib && !attachmentTitle) attachmentTitle = lib.title;
    }

    setBusy(true);
    const res = await proRpc("pro_save_path_exercise", {
      p_step_id: exModal.stepId,
      p_exercise_id: exModal.id,
      p_payload: {
        template_exercise_id: exModal.template_exercise_id || null,
        title: exModal.title.trim(),
        description: exModal.description.trim(),
        instructions: exModal.instructions.trim(),
        exercise_type: exModal.exercise_type,
        content,
        duration_minutes: exModal.duration_minutes ? Number(exModal.duration_minutes) : null,
        start_date: exModal.start_date || null,
        due_date: exModal.due_date || null,
        recurrence: exModal.recurrence,
        attachment_title: attachmentTitle,
        attachment_url: attachmentUrl,
        library_item_type: exModal.library_item_type || null,
        library_item_slug: exModal.library_item_slug || null,
        counselor_note: exModal.counselor_note.trim(),
        is_required: exModal.is_required,
        status: exModal.status,
      },
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setExModal(null);
    setMsg({ kind: "ok", text: exModal.id ? "تمرین به‌روزرسانی شد." : "تمرین به مرحله اضافه شد." });
    await load();
  };

  const openEditEx = (stepId: string, ex: CounselorPathStep["exercises"][number]) => {
    setExModal({
      stepId,
      id: ex.id,
      template_exercise_id: ex.template_exercise_id ?? "",
      title: ex.title,
      description: ex.description ?? "",
      instructions: ex.instructions,
      exercise_type: ex.exercise_type,
      duration_minutes: ex.duration_minutes ? String(ex.duration_minutes) : "",
      start_date: ex.start_date ?? "",
      due_date: ex.due_date ?? "",
      recurrence: ex.recurrence,
      is_required: ex.is_required,
      status: ex.status,
      counselor_note: ex.counselor_note ?? "",
      attachment_title: ex.attachment_title ?? "",
      attachment_url: ex.attachment_url ?? "",
      library_item_type: ex.library_item_type ?? "",
      library_item_slug: ex.library_item_slug ?? "",
      prompt: ex.content?.prompt ?? "",
      response_required: Boolean(ex.content?.response_required),
      itemsText: (ex.content?.items ?? []).join("\n"),
      min: String(ex.content?.min ?? 1),
      max: String(ex.content?.max ?? 5),
      low_label: ex.content?.low_label ?? "",
      high_label: ex.content?.high_label ?? "",
    });
  };

  const moveExercise = async (step: CounselorPathStep, index: number, dir: -1 | 1) => {
    const arr = [...step.exercises];
    const target = index + dir;
    if (target < 0 || target >= arr.length) return;
    const [item] = arr.splice(index, 1);
    arr.splice(target, 0, item);
    setBusy(true);
    const res = await proRpc("pro_reorder_path_exercises", { p_step_id: step.id, p_exercise_ids: arr.map((e) => e.id) });
    setBusy(false);
    if (res.error) setMsg({ kind: "err", text: res.error });
    else await load();
  };

  const deleteOrArchiveEx = async (exTitle: string, exId: string) => {
    if (!(await ask({
      title: "حذف یا بایگانی تمرین",
      description: `تمرین «${exTitle}» حذف/بایگانی شود؟ اگر مراجع قبلاً پاسخی ثبت کرده باشد، برای حفظ سابقه بایگانی می‌شود.`,
      confirmLabel: "تأیید",
      dangerous: true,
    }))) return;
    setBusy(true);
    const res = await proRpc<string>("pro_archive_or_delete_exercise", { p_exercise_id: exId });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: res.data === "archived" ? "تمرین با حفظ گزارش‌های مراجع بایگانی شد." : "تمرین حذف شد." });
    await load();
  };

  const sendFeedback = async () => {
    if (!feedbackDraft) return;
    if (!feedbackDraft.text.trim()) return setMsg({ kind: "err", text: "متن بازخورد را بنویسید." });
    setBusy(true);
    const res = await proRpc("pro_review_exercise_submission", {
      p_exercise_id: feedbackDraft.exerciseId,
      p_submission_id: feedbackDraft.submissionId,
      p_feedback: feedbackDraft.text.trim(),
      p_new_status: feedbackDraft.status || null,
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setFeedbackDraft(null);
    setMsg({ kind: "ok", text: "بازخورد مشاور ثبت شد." });
    await load();
  };

  if (loading) return <ProSpinner label="دریافت ساختار مسیر بهبود…" />;
  if (error || !detail) {
    return (
      <ProCard className="space-y-3 text-center">
        <ProNotice tone="error">{error ?? "مسیر یافت نشد."}</ProNotice>
        <Link to={relationshipId ? `/pro/clients/${relationshipId}` : "/pro/clients"} className="btn-secondary inline-flex">بازگشت</Link>
      </ProCard>
    );
  }

  const p = detail.path;
  const m = p.metrics;

  return (
    <div className="space-y-5">
      <Link to={`/pro/clients/${p.relationship_id}?tab=paths`} className="inline-flex items-center gap-1.5 text-[14px] font-bold text-steel-deep">
        <ArrowRight className="h-4 w-4" />
        بازگشت به پرونده‌ی مراجع
      </Link>

      <ProCard data-assistant-section="pro.path_builder.meta">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <PathChip status={p.status} />
              <span className="text-[13px] text-body">
                {faNum(m.steps_completed)} از {faNum(m.steps_total)} مرحله · {faNum(m.exercises_completed)} از {faNum(m.exercises_total - m.exercises_skipped)} تمرین
              </span>
            </div>
            <h1 className="text-2xl font-semibold text-ink">{p.title}</h1>
            {p.goal && <p className="mt-1 text-[14.5px] leading-7 text-body"><strong className="text-ink">هدف کلی:</strong> {p.goal}</p>}
            {p.description && <p className="mt-1 whitespace-pre-line text-[14px] leading-7 text-body">{p.description}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setMetaOpen((v) => !v)} className="btn-secondary min-h-10 px-4 text-[13.5px]"><Pencil className="h-3.5 w-3.5" />ویرایش مشخصات</button>
            {p.status === "draft" && (
              <button type="button" disabled={busy} onClick={() => void setPathStatus("active")} className="btn-primary min-h-10 bg-steel-deep px-4 text-[13.5px] hover:bg-steel"><PlayCircle className="h-4 w-4" />فعال‌سازی برای مراجع</button>
            )}
            {p.status === "active" && (
              <button type="button" disabled={busy} onClick={() => void setPathStatus("paused")} className="btn-secondary min-h-10 px-4 text-[13.5px]"><PauseCircle className="h-4 w-4" />توقف موقت</button>
            )}
            {p.status === "paused" && (
              <button type="button" disabled={busy} onClick={() => void setPathStatus("active")} className="btn-primary min-h-10 bg-steel-deep px-4 text-[13.5px] hover:bg-steel"><PlayCircle className="h-4 w-4" />ادامه مسیر</button>
            )}
            {(p.status === "active" || p.status === "paused") && (
              <button type="button" disabled={busy} onClick={() => void setPathStatus("completed")} className="btn-secondary min-h-10 px-4 text-[13.5px]"><CheckCircle2 className="h-4 w-4" />ثبت تکمیل</button>
            )}
            {p.status !== "archived" && (
              <button type="button" disabled={busy} onClick={() => void setPathStatus("archived")} className="btn-secondary min-h-10 px-4 text-[13.5px]">بایگانی</button>
            )}
          </div>
        </div>
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-[13px] font-bold"><span>پیشرفت واقعی مسیر</span><span>{faNum(m.percent)}٪</span></div>
          <ProBar value={m.percent} label="پیشرفت مسیر" />
        </div>

        {metaOpen && (
          <div className="mt-5 grid gap-3 border-t border-ink/8 pt-4 sm:grid-cols-2">
            <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان مسیر</span><input value={metaForm.title} onChange={(e) => setMetaForm({ ...metaForm, title: e.target.value })} className={proInput} /></label>
            <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">هدف کلی</span><input value={metaForm.goal} onChange={(e) => setMetaForm({ ...metaForm, goal: e.target.value })} className={proInput} /></label>
            <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تعداد مراحل برنامه‌ریزی‌شده</span><input type="number" min={1} max={100} value={metaForm.planned_steps_count} onChange={(e) => setMetaForm({ ...metaForm, planned_steps_count: e.target.value })} className={proInput} /></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">توضیحات</span><textarea rows={3} value={metaForm.description} onChange={(e) => setMetaForm({ ...metaForm, description: e.target.value })} className={`${proInput} py-2`} /></label>
            <div className="sm:col-span-2 flex gap-2">
              <button type="button" disabled={busy} onClick={() => void saveMeta()} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]"><Save className="h-4 w-4" />ذخیره</button>
              <button type="button" onClick={() => setMetaOpen(false)} className="btn-secondary min-h-10 px-4 text-[13.5px]">بستن</button>
            </div>
          </div>
        )}
      </ProCard>

      {msg && <ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">مراحل و تمرین‌های مسیر ({faNum(detail.steps.length)} مرحله)</h2>
        <button type="button" onClick={() => setStepModal({ ...emptyStepForm })} className="btn-primary min-h-11 bg-steel-deep px-5 text-[14px] hover:bg-steel">
          <Plus className="h-4 w-4" />افزودن مرحله‌ی جدید
        </button>
      </div>

      {detail.steps.length === 0 ? (
        <ProCard className="py-10 text-center">
          <p className="font-bold text-ink">هنوز مرحله‌ای برای این مسیر تعریف نشده است</p>
          <p className="mt-1 text-[13.5px] text-body">مراحل را یکی‌یکی اضافه کنید و برای هر مرحله تمرین‌های اختصاصی تعریف کنید.</p>
        </ProCard>
      ) : (
        <div className="space-y-4">
          {detail.steps.map((st, sIdx) => {
            const isActive = p.active_step_id === st.id || st.status === "active";
            return (
              <ProCard key={st.id} className={cn(isActive && "ring-2 ring-steel-deep/45")}>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/8 pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-cream px-3 py-0.5 text-[12.5px] font-bold text-ink">مرحله‌ی {faNum(sIdx + 1)}</span>
                      <StepChip status={st.status} />
                      <span className="inline-flex items-center gap-1 text-[12.5px] text-body">
                        {st.status === "locked" && <Lock className="h-3.5 w-3.5" />}
                        شرط ورود: {ENTRY_CONDITION_LABEL[st.entry_condition_type]}
                        {st.unlock_date ? ` (${dateFa(st.unlock_date)})` : ""}
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-ink">{st.title}</h3>
                    {st.goal && <p className="mt-1 text-[13.5px] text-body"><strong className="text-ink">هدف مرحله:</strong> {st.goal}</p>}
                    {st.description && <p className="mt-1 text-[13.5px] leading-7 text-body">{st.description}</p>}
                    {st.entry_condition_note && <p className="mt-1 text-[12.5px] text-fog">توضیح شرط ورود: {st.entry_condition_note}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" disabled={busy || sIdx === 0} onClick={() => void moveStep(sIdx, -1)} className="flex h-9 w-9 items-center justify-center rounded-xl border border-ink/12 bg-white text-ink disabled:opacity-40" aria-label="انتقال مرحله به بالا"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" disabled={busy || sIdx === detail.steps.length - 1} onClick={() => void moveStep(sIdx, 1)} className="flex h-9 w-9 items-center justify-center rounded-xl border border-ink/12 bg-white text-ink disabled:opacity-40" aria-label="انتقال مرحله به پایین"><ArrowDown className="h-4 w-4" /></button>
                    {!isActive && st.status !== "completed" && (
                      <button type="button" disabled={busy} onClick={() => void setPathStatus("", st.id)} className="btn-secondary min-h-9 px-3 text-[12.5px]">تنظیم به‌عنوان مرحله‌ی فعلی</button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setStepModal({
                          id: st.id,
                          title: st.title,
                          goal: st.goal ?? "",
                          description: st.description ?? "",
                          entry_condition_type: st.entry_condition_type,
                          entry_condition_note: st.entry_condition_note ?? "",
                          unlock_date: st.unlock_date ?? "",
                          status: st.status,
                        })
                      }
                      className="btn-secondary min-h-9 px-3 text-[12.5px]"
                    >
                      <Pencil className="h-3.5 w-3.5" />ویرایش
                    </button>
                    <button type="button" disabled={busy} onClick={() => void deleteOrArchiveStep(st)} className="flex h-9 w-9 items-center justify-center rounded-xl border border-ink/12 bg-white text-[#a33a34] hover:bg-[#fbeceb]" aria-label="حذف یا بایگانی مرحله"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>

                {/* تمرین‌های مرحله */}
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px] font-bold text-ink">تمرین‌ها و فعالیت‌های این مرحله ({faNum(st.exercises.length)})</p>
                    <button type="button" onClick={() => setExModal(emptyExForm(st.id))} className="btn-secondary min-h-9 px-3.5 text-[13px]">
                      <Plus className="h-3.5 w-3.5" />افزودن تمرین به این مرحله
                    </button>
                  </div>

                  {st.exercises.length === 0 ? (
                    <p className="rounded-2xl bg-cream px-4 py-4 text-[13.5px] text-body">هنوز تمرینی برای این مرحله ثبت نشده است.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {st.exercises.map((ex, eIdx) => (
                        <div key={ex.id} className="rounded-2xl border border-ink/8 bg-white/80 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="mb-1 flex flex-wrap items-center gap-2">
                                <ExerciseChip status={ex.status} />
                                <span className="rounded-full bg-mist px-2.5 py-0.5 text-[12px] font-bold text-steel">{EX_TYPE_LABEL[ex.exercise_type]}</span>
                                {ex.recurrence !== "none" && <span className="rounded-full bg-[#e9f4f2] px-2.5 py-0.5 text-[12px] font-bold text-[#256b5e]">تکرار {RECURRENCE_LABEL[ex.recurrence]}</span>}
                                {!ex.is_required && <span className="text-[12px] text-fog">(اختیاری)</span>}
                              </div>
                              <h4 className="font-bold text-ink">{ex.title}</h4>
                              <p className="mt-1 whitespace-pre-line text-[13.5px] leading-6 text-body">{ex.instructions}</p>
                              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-fog">
                                {ex.duration_minutes && <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{faNum(ex.duration_minutes)} دقیقه</span>}
                                {ex.start_date && <span>شروع: {dateFa(ex.start_date)}</span>}
                                {ex.due_date && <span>مهلت: {dateFa(ex.due_date)}</span>}
                                {ex.attachment_url && (
                                  <a href={ex.attachment_url} target={ex.attachment_url.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-steel hover:underline">
                                    <BookOpen className="h-3.5 w-3.5" />{ex.attachment_title || "محتوای آموزشی مرتبط"}
                                  </a>
                                )}
                              </p>
                              {ex.counselor_note && <p className="mt-2 rounded-xl bg-cream px-3 py-2 text-[13px] text-body"><strong className="text-ink">توضیح مشاور:</strong> {ex.counselor_note}</p>}
                            </div>

                            <div className="flex items-center gap-1">
                              <button type="button" disabled={busy || eIdx === 0} onClick={() => void moveExercise(st, eIdx, -1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink/10 bg-white text-ink disabled:opacity-40" aria-label="انتقال تمرین به بالا"><ArrowUp className="h-3.5 w-3.5" /></button>
                              <button type="button" disabled={busy || eIdx === st.exercises.length - 1} onClick={() => void moveExercise(st, eIdx, 1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink/10 bg-white text-ink disabled:opacity-40" aria-label="انتقال تمرین به پایین"><ArrowDown className="h-3.5 w-3.5" /></button>
                              <button type="button" onClick={() => openEditEx(st.id, ex)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink/10 bg-white text-steel" aria-label="ویرایش تمرین"><Pencil className="h-3.5 w-3.5" /></button>
                              <button type="button" disabled={busy} onClick={() => void deleteOrArchiveEx(ex.title, ex.id)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink/10 bg-white text-[#a33a34]" aria-label="حذف یا بایگانی تمرین"><Trash2 className="h-3.5 w-3.5" /></button>
                            </div>
                          </div>

                          {/* گزارش‌ها و بازخورد مراجع + ثبت بازخورد مشاور */}
                          {ex.submissions.length > 0 && (
                            <div className="mt-3 space-y-2 border-t border-ink/8 pt-3">
                              <p className="text-[12.5px] font-bold text-ink">گزارش‌های ثبت‌شده توسط مراجع ({faNum(ex.submissions.length)}):</p>
                              {ex.submissions.map((sub) => (
                                <div key={sub.id} className="rounded-xl bg-cream p-3 text-[13px]">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-body">
                                    <span>تاریخ ثبت: {dateTimeFa(sub.created_at)}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setFeedbackDraft({
                                          exerciseId: ex.id,
                                          submissionId: sub.id,
                                          text: sub.counselor_feedback ?? ex.counselor_feedback ?? "",
                                          status: ex.status,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 font-bold text-steel-deep hover:underline"
                                    >
                                      <MessageCircle className="h-3.5 w-3.5" />
                                      {sub.counselor_feedback ? "ویرایش بازخورد مشاور" : "ثبت بازخورد مشاور"}
                                    </button>
                                  </div>
                                  {sub.response?.text && <p className="mt-1.5 whitespace-pre-line text-ink">{sub.response.text}</p>}
                                  {typeof sub.response?.rating === "number" && <p className="mt-1 font-bold text-ink">امتیاز خودارزیابی: {faNum(sub.response.rating)}</p>}
                                  {Array.isArray(sub.response?.checked) && <p className="mt-1 text-body">موارد انجام‌شده در چک‌لیست: {faNum(sub.response.checked.length)} مورد</p>}
                                  {sub.client_feedback && <p className="mt-1.5 text-body"><strong className="text-ink">بازخورد مراجع:</strong> {sub.client_feedback}</p>}
                                  {sub.counselor_feedback && (
                                    <p className="mt-1.5 rounded-lg bg-[#e7f5f0] px-2.5 py-1.5 text-[#256b5e]">
                                      <strong>بازخورد مشاور:</strong> {sub.counselor_feedback}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {ex.submissions.length === 0 && (
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                              {ex.counselor_feedback && (
                                <p className="rounded-lg bg-[#e7f5f0] px-2.5 py-1 text-[12.5px] text-[#256b5e]"><strong>بازخورد مشاور:</strong> {ex.counselor_feedback}</p>
                              )}
                              <button
                                type="button"
                                onClick={() => setFeedbackDraft({ exerciseId: ex.id, submissionId: null, text: ex.counselor_feedback ?? "", status: ex.status })}
                                className="ms-auto text-[12.5px] font-bold text-steel-deep hover:underline"
                              >
                                ثبت توضیح/بازخورد مشاور
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </ProCard>
            );
          })}
        </div>
      )}

      {/* تاریخچه تغییرات مسیر */}
      <ProCard>
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
          <History className="h-5 w-5 text-steel-deep" />
          تاریخچه‌ی تغییرات مسیر و تمرین‌ها
        </h2>
        {detail.events.length === 0 ? (
          <p className="text-[13.5px] text-body">هنوز رویدادی ثبت نشده است.</p>
        ) : (
          <ul className="divide-y divide-ink/6 text-[13.5px]">
            {detail.events.map((ev) => (
              <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-semibold text-ink">{ev.summary}</span>
                <span className="text-[12px] text-fog">{ev.actor_kind === "psychologist" ? "مشاور" : ev.actor_kind === "client" ? "مراجع" : "سیستم"} · {dateTimeFa(ev.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </ProCard>

      {/* مودال مرحله */}
      {stepModal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/35 p-4 py-10" onClick={() => !busy && setStepModal(null)}>
          <div role="dialog" aria-modal="true" aria-label="فرم مرحله" className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-4 text-lg font-semibold text-ink">{stepModal.id ? "ویرایش مرحله" : "افزودن مرحله‌ی جدید"}</h2>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان مرحله *</span><input value={stepModal.title} onChange={(e) => setStepModal({ ...stepModal, title: e.target.value })} className={proInput} /></label>
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">هدف مرحله</span><input value={stepModal.goal} onChange={(e) => setStepModal({ ...stepModal, goal: e.target.value })} className={proInput} /></label>
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">توضیحات مرحله</span><textarea rows={3} value={stepModal.description} onChange={(e) => setStepModal({ ...stepModal, description: e.target.value })} className={`${proInput} py-2`} /></label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">شرط ورود به مرحله</span>
                <select value={stepModal.entry_condition_type} onChange={(e) => setStepModal({ ...stepModal, entry_condition_type: e.target.value as EntryConditionType })} className={proInput}>
                  {Object.entries(ENTRY_CONDITION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {stepModal.entry_condition_type === "date_reached" && (
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تاریخ باز شدن</span><input type="date" value={stepModal.unlock_date} onChange={(e) => setStepModal({ ...stepModal, unlock_date: e.target.value })} className={proInput} /></label>
              )}
              {stepModal.id && (
                <label className="block">
                  <span className="mb-1 block text-[13px] font-bold text-ink">وضعیت مرحله</span>
                  <select value={stepModal.status} onChange={(e) => setStepModal({ ...stepModal, status: e.target.value })} className={proInput}>
                    <option value="available">در دسترس</option>
                    <option value="active">مرحله‌ی فعلی</option>
                    <option value="locked">قفل‌شده</option>
                    <option value="completed">تکمیل‌شده</option>
                  </select>
                </label>
              )}
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">توضیح شرط ورود (اختیاری)</span><input value={stepModal.entry_condition_note} onChange={(e) => setStepModal({ ...stepModal, entry_condition_note: e.target.value })} className={proInput} /></label>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-ink/8 pt-4">
              <button type="button" onClick={() => setStepModal(null)} className="btn-secondary min-h-10 px-4 text-[13.5px]">انصراف</button>
              <button type="button" disabled={busy} onClick={() => void saveStep()} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ذخیره</button>
            </div>
          </div>
        </div>
      )}

      {/* مودال تمرین */}
      {exModal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/35 p-4 py-8" onClick={() => !busy && setExModal(null)}>
          <div role="dialog" aria-modal="true" aria-label="فرم تمرین" className="w-full max-w-2xl rounded-3xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-4 text-lg font-semibold text-ink">{exModal.id ? "ویرایش تمرین" : "افزودن تمرین اختصاصی"}</h2>

            {!exModal.id && templates.length > 0 && (
              <label className="mb-4 block rounded-2xl bg-cream p-3.5">
                <span className="mb-1 flex items-center gap-1.5 text-[13px] font-bold text-steel"><Sparkles className="h-3.5 w-3.5" />انتخاب الگو از بانک تمرین‌ها (اختیاری)</span>
                <select value={exModal.template_exercise_id} onChange={(e) => applyTemplate(e.target.value)} className={proInput}>
                  <option value="">طراحی تمرین کاملاً جدید</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.title} ({EX_TYPE_LABEL[t.exercise_type]})</option>)}
                </select>
              </label>
            )}

            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان تمرین *</span><input value={exModal.title} onChange={(e) => setExModal({ ...exModal, title: e.target.value })} className={proInput} /></label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">نوع تمرین</span>
                <select value={exModal.exercise_type} onChange={(e) => setExModal({ ...exModal, exercise_type: e.target.value as CounselorExerciseType })} className={proInput}>
                  {Object.entries(EX_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">مدت زمان موردنیاز (دقیقه)</span><input type="number" min={1} max={240} value={exModal.duration_minutes} onChange={(e) => setExModal({ ...exModal, duration_minutes: e.target.value })} className={proInput} /></label>
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">توضیحات کامل</span><textarea rows={2} value={exModal.description} onChange={(e) => setExModal({ ...exModal, description: e.target.value })} className={`${proInput} py-2`} /></label>
              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">دستورالعمل انجام *</span><textarea rows={3} value={exModal.instructions} onChange={(e) => setExModal({ ...exModal, instructions: e.target.value })} className={`${proInput} py-2`} /></label>

              {exModal.exercise_type === "checklist" && (
                <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">موارد چک‌لیست (هر مورد در یک خط) *</span><textarea rows={4} value={exModal.itemsText} onChange={(e) => setExModal({ ...exModal, itemsText: e.target.value })} className={`${proInput} py-2`} /></label>
              )}
              {exModal.exercise_type === "rating" && (
                <>
                  <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">کمینه امتیاز</span><input type="number" value={exModal.min} onChange={(e) => setExModal({ ...exModal, min: e.target.value })} className={proInput} /></label>
                  <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">بیشینه امتیاز</span><input type="number" value={exModal.max} onChange={(e) => setExModal({ ...exModal, max: e.target.value })} className={proInput} /></label>
                  <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">برچسب کمترین</span><input value={exModal.low_label} onChange={(e) => setExModal({ ...exModal, low_label: e.target.value })} className={proInput} /></label>
                  <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">برچسب بیشترین</span><input value={exModal.high_label} onChange={(e) => setExModal({ ...exModal, high_label: e.target.value })} className={proInput} /></label>
                </>
              )}
              {(exModal.exercise_type === "reflection" || exModal.exercise_type === "rating") && (
                <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">پرسش یا راهنمای کادر پاسخ</span><input value={exModal.prompt} onChange={(e) => setExModal({ ...exModal, prompt: e.target.value })} className={proInput} /></label>
              )}

              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تاریخ شروع</span><input type="date" value={exModal.start_date} onChange={(e) => setExModal({ ...exModal, start_date: e.target.value })} className={proInput} /></label>
              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">مهلت انجام</span><input type="date" value={exModal.due_date} onChange={(e) => setExModal({ ...exModal, due_date: e.target.value })} className={proInput} /></label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">تکرار</span>
                <select value={exModal.recurrence} onChange={(e) => setExModal({ ...exModal, recurrence: e.target.value as RecurrenceType })} className={proInput}>
                  {Object.entries(RECURRENCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">وضعیت تمرین</span>
                <select value={exModal.status} onChange={(e) => setExModal({ ...exModal, status: e.target.value as CounselorExerciseStatus })} className={proInput}>
                  {(["pending", "in_progress", "completed", "needs_revision", "skipped"] as CounselorExerciseStatus[]).map((k) => (
                    <option key={k} value={k}>{EX_STATUS_LABEL[k]}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">محتوای آموزشی مرتبط</span>
                <select
                  value={exModal.library_item_type}
                  onChange={(e) => setExModal({ ...exModal, library_item_type: e.target.value as ExFormState["library_item_type"], library_item_slug: "" })}
                  className={proInput}
                >
                  <option value="">بدون محتوای پیوست</option>
                  <option value="article">مقاله از کتابخانه</option>
                  <option value="book">کتاب از کتابخانه</option>
                  <option value="magazine">مجله از کتابخانه</option>
                  <option value="external">لینک فایل / منبع خارجی (HTTPS)</option>
                </select>
              </label>

              {exModal.library_item_type && exModal.library_item_type !== "external" && (
                <label className="block">
                  <span className="mb-1 block text-[13px] font-bold text-ink">انتخاب مورد</span>
                  <select value={exModal.library_item_slug} onChange={(e) => setExModal({ ...exModal, library_item_slug: e.target.value })} className={proInput}>
                    <option value="">انتخاب کنید…</option>
                    {libraryItems.filter((l) => l.type === exModal.library_item_type).map((l) => (
                      <option key={l.slug} value={l.slug}>{l.title}</option>
                    ))}
                  </select>
                </label>
              )}

              {exModal.library_item_type === "external" && (
                <>
                  <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان فایل یا لینک</span><input value={exModal.attachment_title} onChange={(e) => setExModal({ ...exModal, attachment_title: e.target.value })} className={proInput} /></label>
                  <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">آدرس فایل یا منبع (https://)</span><input dir="ltr" value={exModal.attachment_url} onChange={(e) => setExModal({ ...exModal, attachment_url: e.target.value })} className={`${proInput} text-left`} placeholder="https://..." /></label>
                </>
              )}

              <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">توضیحات اختصاصی مشاور برای این تمرین</span><textarea rows={2} value={exModal.counselor_note} onChange={(e) => setExModal({ ...exModal, counselor_note: e.target.value })} className={`${proInput} py-2`} /></label>
              <label className="flex items-center gap-2 text-[13.5px] font-semibold text-ink sm:col-span-2">
                <input type="checkbox" checked={exModal.is_required} onChange={(e) => setExModal({ ...exModal, is_required: e.target.checked })} className="h-4 w-4 accent-steel" />
                انجام این تمرین برای تکمیل مرحله الزامی است
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-ink/8 pt-4">
              <button type="button" onClick={() => setExModal(null)} className="btn-secondary min-h-10 px-4 text-[13.5px]">انصراف</button>
              <button type="button" disabled={busy} onClick={() => void saveExercise()} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ذخیره تمرین</button>
            </div>
          </div>
        </div>
      )}

      {/* مودال بازخورد مشاور */}
      {feedbackDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4" onClick={() => !busy && setFeedbackDraft(null)}>
          <div role="dialog" aria-modal="true" aria-label="ثبت بازخورد مشاور" className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-3 text-lg font-semibold text-ink">ثبت بازخورد و ارزیابی مشاور</h2>
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">تغییر وضعیت تمرین (اختیاری)</span>
                <select value={feedbackDraft.status} onChange={(e) => setFeedbackDraft({ ...feedbackDraft, status: e.target.value })} className={proInput}>
                  <option value="completed">تکمیل‌شده و تأییدشده</option>
                  <option value="needs_revision">نیازمند بازنگری / تکمیل بیشتر</option>
                  <option value="in_progress">در حال انجام</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-ink">بازخورد و راهنمایی مشاور برای مراجع</span>
                <textarea rows={4} value={feedbackDraft.text} onChange={(e) => setFeedbackDraft({ ...feedbackDraft, text: e.target.value })} className={`${proInput} py-2.5 leading-7`} />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setFeedbackDraft(null)} className="btn-secondary min-h-10 px-4 text-[13.5px]">انصراف</button>
              <button type="button" disabled={busy} onClick={() => void sendFeedback()} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ثبت بازخورد</button>
            </div>
          </div>
        </div>
      )}

      {dialog}
    </div>
  );
}
