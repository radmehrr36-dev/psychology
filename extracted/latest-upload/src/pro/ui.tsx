import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../utils/cn";
import {
  EX_STATUS_LABEL,
  PATH_STATUS_LABEL,
  REL_STATUS_LABEL,
  SESSION_STATUS_LABEL,
  STEP_STATUS_LABEL,
  type CounselorExerciseStatus,
  type CounselorPathStatus,
  type CounselorStepStatus,
  type RelationshipStatus,
  type SessionStatus,
} from "./api";

export const proInput =
  "w-full min-h-11 rounded-xl border border-sky-200/70 bg-white/95 px-3.5 text-[14.5px] text-ink placeholder:text-fog focus:border-[#0284c7] focus:outline-none focus:ring-2 focus:ring-sky-200";

export function ProCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("card-glass p-5 sm:p-6", className)}>{children}</div>;
}

export function ProNotice({ tone, children }: { tone: "error" | "ok" | "info"; children: ReactNode }) {
  const cls =
    tone === "error"
      ? "bg-[#fbeceb] text-[#8f322d] border border-rose-200/60"
      : tone === "ok"
        ? "bg-[#e7f5f0] text-[#256b5e] border border-emerald-200/60"
        : "bg-sky-50 text-[#0369a1] border border-sky-200/60";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cn("rounded-2xl px-4 py-3 text-[14px] font-semibold leading-7 shadow-xs", cls)}>
      {children}
    </p>
  );
}

export function ProSpinner({ label = "در حال دریافت…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-[14.5px] text-body" role="status">
      <Loader2 className="h-4 w-4 animate-spin text-[#0284c7]" />
      {label}
    </div>
  );
}

export function ProBar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-sky-100" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "پیشرفت"}>
      <div className="h-full rounded-full bg-gradient-to-l from-[#0284c7] to-[#38bdf8] transition-all duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

function toneFor(status: string): string {
  if (status === "active" || status === "completed" || status === "confirmed") return "bg-[#e7f5f0] text-[#256b5e]";
  if (status === "invited" || status === "requested_by_client" || status === "requested" || status === "in_progress" || status === "available") {
    return "bg-[#e9edff] text-[#3b478c]";
  }
  if (status === "paused" || status === "needs_revision" || status === "pending") return "bg-[#fdf3e0] text-[#8a5a14]";
  if (status === "revoked" || status === "disconnected" || status === "cancelled" || status === "rejected" || status === "no_show") {
    return "bg-[#fbeceb] text-[#a33a34]";
  }
  return "bg-ink/8 text-body";
}

export function RelChip({ status }: { status: RelationshipStatus }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12.5px] font-bold", toneFor(status))}>{REL_STATUS_LABEL[status] ?? status}</span>;
}

export function PathChip({ status }: { status: CounselorPathStatus }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12.5px] font-bold", toneFor(status))}>{PATH_STATUS_LABEL[status] ?? status}</span>;
}

export function StepChip({ status }: { status: CounselorStepStatus }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold", toneFor(status))}>{STEP_STATUS_LABEL[status] ?? status}</span>;
}

export function ExerciseChip({ status }: { status: CounselorExerciseStatus }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold", toneFor(status))}>{EX_STATUS_LABEL[status] ?? status}</span>;
}

export function SessionChip({ status }: { status: SessionStatus }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12.5px] font-bold", toneFor(status))}>{SESSION_STATUS_LABEL[status] ?? status}</span>;
}

export function ScoreSparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${34 - ((v - min) / span) * 28}`).join(" ");
  return (
    <svg viewBox="0 0 100 40" className="h-14 w-full text-[#0284c7]" preserveAspectRatio="none" role="img" aria-label="روند نمره‌ها در طول زمان">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {values.map((v, i) => (
        <circle key={i} cx={(i / (values.length - 1)) * 100} cy={34 - ((v - min) / span) * 28} r="2.5" fill="#0284c7" />
      ))}
    </svg>
  );
}
