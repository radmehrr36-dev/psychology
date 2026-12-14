import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Bot, CheckCircle2, Eye, Loader2, Pencil, Plus, Save, Send, Trash2 } from "lucide-react";
import { faNum, type CounselorExerciseType } from "../pro/api";
import {
  EX_SHORT_LABEL,
  EX_TYPES,
  addDraftExercise,
  addDraftStep,
  countDraftExercises,
  moveDraftExercise,
  moveDraftStep,
  removeDraftExercise,
  removeDraftStep,
  updateDraftExercise,
  updateDraftStep,
} from "./planDraft";
import type { DraftPlan, PathDraftState } from "./types";
import { cn } from "../utils/cn";

interface Props {
  draft: PathDraftState;
  /** آیا این کارت به پیش‌نویس فعال متصل است (قابل ویرایش)؟ */
  editable: boolean;
  compact?: boolean;
  onChange: (next: DraftPlan) => void;
  onSaveDraft: () => void;
  onRequestPublish: () => void;
  onNavigate?: () => void;
}

const STATUS_BADGE: Record<PathDraftState["status"], { label: string; cls: string }> = {
  unsaved: { label: "پیش‌نویس محلی · ذخیره‌نشده", cls: "bg-[#fdf3e0] text-[#8a5a14]" },
  saving: { label: "در حال ذخیره…", cls: "bg-[#e9edff] text-[#3b478c]" },
  saved_draft: { label: "ذخیره‌شده (پیش‌نویس · منتشر نشده)", cls: "bg-sky-50 text-[#0369a1]" },
  published: { label: "منتشرشده برای مراجع", cls: "bg-[#e7f5f0] text-[#256b5e]" },
  error: { label: "خطا در ذخیره‌سازی", cls: "bg-[#fbeceb] text-[#a33a34]" },
};

/**
 * کارت قابل ویرایش و پیش‌نمایش مسیر بهبود مراجع — مشترک بین چت شناور و صفحه‌ی ProAssistant.
 * هرگز به‌صورت خودکار منتشر نمی‌کند؛ انتشار فقط از طریق onRequestPublish (با کارت تأیید صریح) انجام می‌شود.
 */
export function PathDraftCard({ draft, editable, compact = false, onChange, onSaveDraft, onRequestPublish, onNavigate }: Props) {
  const [mode, setMode] = useState<"edit" | "preview">(editable && draft.status !== "published" ? "edit" : "preview");
  const [openStep, setOpenStep] = useState<number>(0);
  const plan = draft.plan;
  const badge = STATUS_BADGE[draft.status];
  const canEdit = editable && draft.status !== "published" && draft.status !== "saving";
  const saving = draft.status === "saving";
  const exCount = countDraftExercises(plan);

  return (
    <div className="space-y-3" data-assistant-section="pro.assistant.draft_card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13.5px] font-extrabold text-ink">
            <Bot className="h-4 w-4 shrink-0 text-steel-deep" aria-hidden="true" />
            <span className="truncate">{plan.title || "پیش‌نویس برنامه بهبود"}</span>
          </p>
          <p className="mt-0.5 text-[11.5px] text-body">
            مراجع: <strong className="text-ink">{draft.clientName}</strong> · {faNum(plan.steps.length)} مرحله · {faNum(exCount)} تمرین · {faNum(plan.duration_days)} روز
          </p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold", badge.cls)}>{badge.label}</span>
      </div>

      {draft.aiUsedTests !== undefined && (
        <p className="rounded-xl bg-[var(--c-soft)] px-3 py-1.5 text-[11.5px] leading-5 text-body">
          {draft.aiUsedTests
            ? "بر پایه‌ی درخواست شما و نتایج آزمون‌های مجاز (با رضایت ai_summary و بدون نام) پیشنهاد شد."
            : "فقط بر پایه‌ی درخواست شما پیشنهاد شد (از نتایج آزمون مراجع در AI استفاده نشد)."}
        </p>
      )}

      {draft.error && (
        <p role="alert" className="rounded-xl bg-[#fbeceb] px-3 py-2 text-[12px] font-semibold text-[#8f322d]">
          {draft.error}
        </p>
      )}

      {canEdit && (
        <div className="flex gap-1.5" role="tablist" aria-label="حالت نمایش پیش‌نویس">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "edit"}
            onClick={() => setMode("edit")}
            className={cn("chip !min-h-8 text-[12px]", mode === "edit" && "is-active")}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            ویرایش
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "preview"}
            onClick={() => setMode("preview")}
            className={cn("chip !min-h-8 text-[12px]", mode === "preview" && "is-active")}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            پیش‌نمایش
          </button>
        </div>
      )}

      {mode === "preview" || !canEdit ? (
        <div className="space-y-2.5 rounded-2xl bg-[var(--c-soft)] p-3 text-[12.5px] leading-6">
          {plan.goal && (
            <p><strong className="text-ink">هدف: </strong><span className="text-body">{plan.goal}</span></p>
          )}
          {plan.description && (
            <p><strong className="text-ink">توضیح: </strong><span className="text-body">{plan.description}</span></p>
          )}
          {plan.tracking_indicators.length > 0 && (
            <div>
              <p className="font-bold text-ink">شاخص‌های پیگیری:</p>
              <ul className="mt-1 list-disc space-y-0.5 ps-5 text-body">
                {plan.tracking_indicators.map((ti, i) => <li key={i}>{ti}</li>)}
              </ul>
            </div>
          )}
          <ol className="space-y-2 pt-1">
            {plan.steps.map((st, si) => (
              <li key={si} className="rounded-xl bg-white/90 p-2.5">
                <p className="font-extrabold text-ink">{faNum(si + 1)}. {st.title}</p>
                {st.goal && <p className="text-[11.5px] text-steel-deep">هدف مرحله: {st.goal}</p>}
                {st.description && <p className="text-[11.5px] text-body">{st.description}</p>}
                {st.exercises.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {st.exercises.map((ex, ei) => (
                      <li key={ei} className="rounded-lg bg-cream px-2.5 py-1.5 text-[11.5px]">
                        <span className="font-bold text-ink">{ex.title}</span>
                        <span className="text-fog"> · {EX_SHORT_LABEL[ex.exercise_type]} · {faNum(ex.duration_minutes ?? 15)} دقیقه{ex.is_required ? " · الزامی" : ""}</span>
                        {ex.instructions && <p className="mt-0.5 text-body">{ex.instructions}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="space-y-3">
          <div className={cn("grid gap-2", compact ? "grid-cols-1" : "md:grid-cols-2")}>
            <label className="block">
              <span className="mb-0.5 block text-[11.5px] font-bold text-ink">عنوان برنامه *</span>
              <input value={plan.title} onChange={(e) => onChange({ ...plan, title: e.target.value })} className="input-field !min-h-9 w-full text-[13px]" maxLength={120} />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-[11.5px] font-bold text-ink">مدت (روز)</span>
              <input type="number" min={3} max={60} value={plan.duration_days} onChange={(e) => onChange({ ...plan, duration_days: Math.min(Math.max(Number(e.target.value) || 10, 3), 60) })} className="input-field !min-h-9 w-full text-[13px]" />
            </label>
            <label className={cn("block", !compact && "md:col-span-2")}>
              <span className="mb-0.5 block text-[11.5px] font-bold text-ink">هدف</span>
              <textarea value={plan.goal} onChange={(e) => onChange({ ...plan, goal: e.target.value })} rows={2} className="input-field w-full py-1.5 text-[12.5px]" maxLength={500} />
            </label>
            <label className={cn("block", !compact && "md:col-span-2")}>
              <span className="mb-0.5 block text-[11.5px] font-bold text-ink">توضیح</span>
              <textarea value={plan.description} onChange={(e) => onChange({ ...plan, description: e.target.value })} rows={2} className="input-field w-full py-1.5 text-[12.5px]" maxLength={1000} />
            </label>
            <label className={cn("block", !compact && "md:col-span-2")}>
              <span className="mb-0.5 block text-[11.5px] font-bold text-ink">شاخص‌های پیگیری (هر خط یک مورد)</span>
              <textarea
                value={plan.tracking_indicators.join("\n")}
                onChange={(e) => onChange({ ...plan, tracking_indicators: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 8) })}
                rows={2}
                className="input-field w-full py-1.5 text-[12.5px]"
              />
            </label>
          </div>

          <div className="space-y-2">
            {plan.steps.map((st, si) => {
              const expanded = !compact || openStep === si;
              return (
                <div key={si} className="rounded-2xl border border-ink/10 bg-[var(--c-soft)]/70 p-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOpenStep(expanded && compact ? -1 : si)}
                      className="min-w-0 flex-1 truncate text-right text-[12.5px] font-extrabold text-ink"
                    >
                      مرحله‌ی {faNum(si + 1)}: {st.title || "بدون عنوان"} <span className="font-normal text-fog">({faNum(st.exercises.length)} تمرین)</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button type="button" disabled={si === 0} onClick={() => onChange(moveDraftStep(plan, si, -1))} className="ds-icon-btn !h-7 !w-7 disabled:opacity-30" aria-label="انتقال مرحله به بالا" title="بالا">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" disabled={si === plan.steps.length - 1} onClick={() => onChange(moveDraftStep(plan, si, 1))} className="ds-icon-btn !h-7 !w-7 disabled:opacity-30" aria-label="انتقال مرحله به پایین" title="پایین">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => onChange(removeDraftStep(plan, si))} className="ds-icon-btn !h-7 !w-7 text-[#a33a34]" aria-label="حذف مرحله" title="حذف مرحله">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="mt-2 space-y-2">
                      <div className={cn("grid gap-1.5", compact ? "grid-cols-1" : "md:grid-cols-2")}>
                        <input value={st.title} onChange={(e) => onChange(updateDraftStep(plan, si, { title: e.target.value }))} placeholder="عنوان مرحله" className="input-field !min-h-9 w-full text-[12.5px]" maxLength={120} />
                        <input value={st.goal} onChange={(e) => onChange(updateDraftStep(plan, si, { goal: e.target.value }))} placeholder="هدف مرحله" className="input-field !min-h-9 w-full text-[12.5px]" maxLength={400} />
                      </div>
                      <textarea value={st.description} onChange={(e) => onChange(updateDraftStep(plan, si, { description: e.target.value }))} rows={1} placeholder="توضیح مرحله (اختیاری)" className="input-field w-full py-1.5 text-[12px]" maxLength={600} />

                      <div className="space-y-1.5">
                        {st.exercises.map((ex, ei) => (
                          <div key={ei} className="rounded-xl bg-white p-2.5">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[12px] font-bold text-ink">تمرین {faNum(ei + 1)}</span>
                              <div className="flex items-center gap-0.5">
                                <button type="button" disabled={ei === 0} onClick={() => onChange(moveDraftExercise(plan, si, ei, -1))} className="ds-icon-btn !h-6 !w-6 disabled:opacity-30" aria-label="انتقال تمرین به بالا">
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button type="button" disabled={ei === st.exercises.length - 1} onClick={() => onChange(moveDraftExercise(plan, si, ei, 1))} className="ds-icon-btn !h-6 !w-6 disabled:opacity-30" aria-label="انتقال تمرین به پایین">
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button type="button" onClick={() => onChange(removeDraftExercise(plan, si, ei))} className="px-1.5 text-[11px] font-bold text-[#a33a34]" aria-label="حذف تمرین">
                                  حذف
                                </button>
                              </div>
                            </div>
                            <div className={cn("mt-1.5 grid gap-1.5", compact ? "grid-cols-1" : "md:grid-cols-4")}>
                              <input value={ex.title} onChange={(e) => onChange(updateDraftExercise(plan, si, ei, { title: e.target.value }))} placeholder="عنوان تمرین" className={cn("input-field !min-h-8 w-full text-[12px]", !compact && "md:col-span-2")} maxLength={120} />
                              <select value={ex.exercise_type} onChange={(e) => onChange(updateDraftExercise(plan, si, ei, { exercise_type: e.target.value as CounselorExerciseType }))} className="input-field !min-h-8 w-full text-[12px]">
                                {EX_TYPES.map((t) => <option key={t} value={t}>{EX_SHORT_LABEL[t]}</option>)}
                              </select>
                              <input type="number" min={3} max={60} value={ex.duration_minutes ?? 15} onChange={(e) => onChange(updateDraftExercise(plan, si, ei, { duration_minutes: Number(e.target.value) || 15 }))} title="مدت (دقیقه)" className="input-field !min-h-8 w-full text-[12px]" />
                            </div>
                            <textarea value={ex.instructions} onChange={(e) => onChange(updateDraftExercise(plan, si, ei, { instructions: e.target.value }))} rows={2} placeholder="دستورالعمل اجرا" className="input-field mt-1.5 w-full py-1.5 text-[12px]" maxLength={1500} />
                            <textarea value={ex.rationale} onChange={(e) => onChange(updateDraftExercise(plan, si, ei, { rationale: e.target.value }))} rows={1} placeholder="هدف و توضیح علمی (اختیاری)" className="input-field mt-1 w-full py-1.5 text-[12px]" maxLength={600} />
                            <label className="mt-1 flex items-center gap-1.5 text-[11.5px] text-body">
                              <input type="checkbox" checked={ex.is_required} onChange={(e) => onChange(updateDraftExercise(plan, si, ei, { is_required: e.target.checked }))} className="h-3.5 w-3.5 accent-steel-deep" />
                              تمرین الزامی
                            </label>
                          </div>
                        ))}
                        <button type="button" onClick={() => onChange(addDraftExercise(plan, si))} className="ds-btn ds-btn--secondary ds-btn--sm !min-h-8 text-[11.5px]">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          افزودن تمرین
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                onChange(addDraftStep(plan));
                setOpenStep(plan.steps.length);
              }}
              className="ds-btn ds-btn--secondary ds-btn--sm !min-h-8 text-[12px]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              افزودن مرحله
            </button>
          </div>
        </div>
      )}

      <p className="text-[11px] leading-5 text-fog">دستیار تصمیم درمانی نمی‌گیرد؛ مسئولیت محتوای نهایی و انتشار با متخصص است.</p>

      <div className="flex flex-wrap gap-1.5 border-t border-[var(--c-line)] pt-2.5">
        {canEdit && (
          <>
            <button type="button" disabled={saving} onClick={onSaveDraft} className="ds-btn ds-btn--secondary ds-btn--sm disabled:opacity-60">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
              ذخیره پیش‌نویس
            </button>
            <button type="button" disabled={saving} onClick={onRequestPublish} className="ds-btn ds-btn--primary ds-btn--sm disabled:opacity-60">
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              انتشار برای مراجع…
            </button>
          </>
        )}
        {draft.status === "published" && (
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#256b5e]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            برای مراجع منتشر شد
          </span>
        )}
        {draft.savedPathId && (
          <Link
            to={`/pro/clients/${draft.relationshipId}/paths/${draft.savedPathId}`}
            onClick={onNavigate}
            className="ds-btn ds-btn--ghost ds-btn--sm"
          >
            سازنده مسیر <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
