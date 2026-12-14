import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import type { PublishedVersion } from "../site/publishedVersion";
import { cn } from "../utils/cn";

const fa = (n: number) => n.toLocaleString("fa-IR");

export interface TestRunnerProps {
  testTitle: string;
  version: PublishedVersion;
  answers: Record<string, string[]>;
  initialIndex?: number;
  busy?: "save" | "finish" | null;
  error?: string | null;
  onChoose: (questionId: string, nextOptionIds: string[]) => void;
  onFinish: () => void;
  onLeave: () => void;
}

/**
 * موتور مشترک نمایش و اجرای آزمون.
 * هر آزمون از روی ساختار استاندارد `PublishedVersion` (مبتنی بر Schema معتبر) اجرا می‌شود
 * و هیچ کد یا HTML دلخواهی اجرا نمی‌کند.
 */
export function TestRunner({
  testTitle,
  version,
  answers,
  initialIndex = 0,
  busy = null,
  error = null,
  onChoose,
  onFinish,
  onLeave,
}: TestRunnerProps) {
  const total = version.questions.length;
  const [index, setIndex] = useState(() => Math.min(Math.max(initialIndex, 0), Math.max(total - 1, 0)));
  const q = version.questions[index];

  const answeredCount = version.questions.filter((x) => answers[x.id]?.length).length;
  const canFinish = version.questions.every((x) => x.is_required === false || answers[x.id]?.length);

  if (!q) return null;

  const selected = answers[q.id] ?? [];
  const progress = Math.round((answeredCount / Math.max(total, 1)) * 100);

  const handlePick = (optionId: string) => {
    const next =
      q.type === "multi_choice"
        ? selected.includes(optionId)
          ? selected.filter((o) => o !== optionId)
          : [...selected, optionId]
        : [optionId];
    onChoose(q.id, next);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between text-[14px] text-body">
        <button type="button" onClick={onLeave} className="inline-flex items-center gap-1.5 font-bold text-steel hover:text-ink">
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          خروج
        </button>
        <span>
          سؤال {fa(index + 1)} از {fa(total)} · {fa(answeredCount)} پاسخ داده‌شده
        </span>
      </div>
      <div className="mb-6 h-2.5 overflow-hidden rounded-full bg-sky-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="پیشرفت آزمون">
        <div className="h-full rounded-full bg-gradient-to-l from-[#0284c7] to-[#38bdf8] transition-[width] duration-300" style={{ width: `${progress}%` }} />
      </div>

      <div className="card-glass p-6 sm:p-8">
        <p className="mb-1 text-[14px] font-semibold text-body">
          {testTitle}
          {q.dimension ? ` · ${q.dimension}` : ""}
        </p>
        <h1 className="text-xl font-semibold leading-relaxed text-ink">{q.prompt}</h1>
        {q.help_text && <p className="mt-2 text-[14px] leading-7 text-body">{q.help_text}</p>}
        {q.type === "multi_choice" && <p className="mt-2 text-[13px] text-body">می‌توانید چند گزینه انتخاب کنید.</p>}

        <div role={q.type === "multi_choice" ? "group" : "radiogroup"} aria-label="گزینه‌ها" className="mt-6 space-y-2.5">
          {q.options.map((o) => {
            const on = selected.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role={q.type === "multi_choice" ? "checkbox" : "radio"}
                aria-checked={on}
                onClick={() => handlePick(o.id)}
                className={cn(
                  "flex min-h-12 w-full items-center gap-3.5 rounded-2xl border px-4 py-3 text-right text-base transition-all duration-200",
                  on
                    ? "border-[#0284c7] bg-sky-50 font-bold text-ink shadow-xs"
                    : "border-sky-100 bg-white/90 text-ink hover:border-sky-300 hover:bg-sky-50/50"
                )}
              >
                <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors", on ? "border-[#0284c7] bg-[#0284c7] text-white" : "border-sky-200 bg-white")} aria-hidden="true">
                  {on && <CheckCircle2 className="h-4 w-4" />}
                </span>
                {o.label}
              </button>
            );
          })}
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-[#fbeceb] px-4 py-2.5 text-[14px] font-semibold leading-6 text-[#8f322d]">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 pt-4">
          <button type="button" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0} className="ds-btn ds-btn--secondary ds-btn--sm disabled:opacity-40">
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            قبلی
          </button>
          <span className="text-[13px] text-body">{busy === "save" ? "در حال ذخیره…" : "پاسخ‌ها به‌صورت خودکار ذخیره می‌شوند"}</span>
          {index < total - 1 ? (
            <button
              type="button"
              onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
              disabled={q.is_required !== false && selected.length === 0}
              className="ds-btn ds-btn--primary ds-btn--sm disabled:opacity-40"
            >
              بعدی
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={onFinish} disabled={!canFinish || busy === "finish"} className="ds-btn ds-btn--primary ds-btn--sm disabled:opacity-50">
              {busy === "finish" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              پایان و مشاهده‌ی نتیجه
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
