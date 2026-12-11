import { useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { cn } from "../utils/cn";

/* ───────────────────────── فیلد متنی ───────────────────────── */
export function AuthTextField({
  label, icon: Icon, error, hint, className, inputClassName, ...rest
}: {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  error?: string;
  hint?: string;
  inputClassName?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[13.5px] font-bold text-ink">{label}</span>
      <span className="relative block">
        {Icon && <Icon className="pointer-events-none absolute start-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-fog" />}
        <input
          {...rest}
          aria-invalid={error ? true : undefined}
          className={cn("input !rounded-full !py-3", Icon && "ps-11", error && "!border-[#c9605a]", inputClassName)}
        />
      </span>
      {error ? (
        <span className="mt-1.5 block text-[12.5px] font-semibold text-[#a33a34]">{error}</span>
      ) : hint ? (
        <span className="mt-1.5 block text-[12.5px] text-body">{hint}</span>
      ) : null}
    </label>
  );
}

/* ───────────────────────── رمز عبور: فضای مستقل و ثابت برای دکمه‌ی چشم ───────────────────────── */
export function AuthPasswordField({
  label, value, onChange, autoComplete, error, showStrength = false, placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  error?: string;
  showStrength?: boolean;
  placeholder?: string;
}) {
  const [show, setShow] = useSafeShow();
  const ref = useRef<HTMLInputElement>(null);
  const toggle = () => {
    // حفظ موقعیت تایپ هنگام تعویض type
    const el = ref.current;
    const pos = el?.selectionStart ?? null;
    setShow(!show);
    requestAnimationFrame(() => {
      if (el && pos !== null) {
        try {
          el.focus({ preventScroll: true });
          el.setSelectionRange(pos, pos);
        } catch {
          /* نادیده */
        }
      }
    });
  };
  const score = strengthOf(value);
  return (
    <div>
      <label className="block">
        <span className="mb-1.5 block text-[13.5px] font-bold text-ink">{label}</span>
        <span className="relative block">
          <LockKeyhole className="pointer-events-none absolute start-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-fog" />
          <input
            ref={ref}
            type={show ? "text" : "password"}
            dir="ltr"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            autoComplete={autoComplete}
            aria-invalid={error ? true : undefined}
            className={cn("input !rounded-full py-3 pe-14 ps-11 text-left", error && "!border-[#c9605a]")}
            placeholder={placeholder ?? "••••••••"}
          />
          {/* فضای مستقل ۳.۵rem در انتهای فیلد؛ متن هرگز زیر دکمه نمی‌رود */}
          <button
            type="button"
            onClick={toggle}
            aria-label={show ? "پنهان‌کردن رمز" : "نمایش رمز"}
            aria-pressed={show}
            title={show ? "پنهان‌کردن رمز" : "نمایش رمز"}
            className="absolute end-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-fog transition-colors hover:bg-[var(--c-soft)] hover:text-ink focus-visible:outline-2 focus-visible:outline-steel"
          >
            {show ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
          </button>
        </span>
      </label>
      {showStrength && value && (
        <div className="mt-2 flex items-center gap-2" aria-live="polite">
          <div className="flex flex-1 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors", i < score ? (score <= 1 ? "bg-[#d9776f]" : score === 2 ? "bg-[#e0a458]" : "bg-[#5aa78f]") : "bg-ink/10")} />
            ))}
          </div>
          <span className="text-[12px] font-semibold text-body">{score <= 1 ? "ضعیف" : score === 2 ? "متوسط" : "قوی"}</span>
        </div>
      )}
      {error && <span className="mt-1.5 block text-[12.5px] font-semibold text-[#a33a34]">{error}</span>}
    </div>
  );
}

function strengthOf(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/\p{L}/u.test(pw) && /[0-9۰-۹٠-٩]/.test(pw)) score++;
  if (/[^A-Za-z0-9\u0600-\u06FF۰-۹]/.test(pw)) score++;
  return score;
}

import { useState } from "react";
function useSafeShow(): [boolean, (v: boolean) => void] {
  return useState(false);
}

/* ───────────────────────── انتخاب روش (Segmented) ───────────────────────── */
export function SegmentedControl<T extends string>({
  value, options, onChange, label,
}: {
  value: T;
  options: Array<{ value: T; label: string; icon: ReactNode }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-1 rounded-full border border-[var(--c-line)] bg-white/80 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex min-h-11 items-center justify-center gap-2 rounded-full text-[14px] font-extrabold transition-all",
            value === o.value ? "bg-gradient-to-l from-[var(--c-primary)] to-[var(--c-primary-deep)] text-white shadow-[var(--shadow-btn)]" : "text-body hover:text-ink"
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────── دکمه‌ی استاندارد گوگل ───────────────────────── */
export function GoogleGlyph({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

export function GoogleButton({ busy, label }: { busy: boolean; label: string }) {
  return (
    <span className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-[var(--c-line-strong)] bg-white px-5 text-[14.5px] font-extrabold text-ink shadow-[var(--ds-shadow-sm)] transition-colors group-hover:bg-[var(--c-soft)]">
      {busy ? (
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--c-primary)] border-t-transparent" aria-hidden="true" />
      ) : (
        <GoogleGlyph />
      )}
      {label}
    </span>
  );
}

export function AuthAlert({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  const style = tone === "error" ? "bg-[#fbeceb] text-[#8f322d]" : tone === "success" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-steel/8 text-steel-deep";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cn("rounded-2xl px-4 py-3 text-[13.5px] font-semibold leading-7", style)}>
      {children}
    </p>
  );
}
