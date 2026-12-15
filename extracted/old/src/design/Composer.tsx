import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, Loader2, SendHorizonal } from "lucide-react";
import { cn } from "../utils/cn";

/**
 * کامپوزر مشترک همه‌ی چت‌ها (دستیار، مشاور/مراجع، پیام‌رسان، تیکت، گفت‌وگوی نتیجه، سازنده‌ی مسیر).
 * رفتار یکسان: Enter ارسال · Shift+Enter خط جدید · افزایش خودکار ارتفاع · جلوگیری از ارسال تکراری.
 */
export function Composer({
  value,
  onChange,
  onSubmit,
  placeholder,
  busy = false,
  disabled = false,
  sendingLabel = "در حال ارسال…",
  ariaLabel,
  id,
  extra,
  minRows = 1,
  maxHeight = 160,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void | Promise<void>;
  placeholder: string;
  busy?: boolean;
  disabled?: boolean;
  sendingLabel?: string;
  ariaLabel: string;
  id?: string;
  extra?: ReactNode;
  minRows?: number;
  maxHeight?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const sending = useRef(false);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [maxHeight]);

  useEffect(() => {
    fit();
  }, [value, fit]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (sending.current || busy || disabled) return;
    const text = value.trim();
    if (!text) return;
    sending.current = true;
    void Promise.resolve(onSubmit()).finally(() => {
      sending.current = false;
      requestAnimationFrame(fit);
    });
  };

  const canSend = value.trim().length > 0 && !busy && !disabled;

  return (
    <form onSubmit={submit} className="ds-composer" aria-label={ariaLabel}>
      {extra}
      <div className="ds-composer__box">
        <textarea
          ref={ref}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          rows={minRows}
          placeholder={placeholder}
          disabled={busy || disabled}
          aria-label={ariaLabel}
          className="ds-composer__input"
        />
        <button type="submit" disabled={!canSend} className="ds-composer__send" aria-label={busy ? sendingLabel : ariaLabel}>
          {busy ? (
            <Loader2 className="block h-[18px] w-[18px] shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <SendHorizonal className="block h-[18px] w-[18px] shrink-0 rtl:rotate-180" aria-hidden="true" />
          )}
        </button>
      </div>
    </form>
  );
}

/**
 * اسکرول هوشمند تاریخچه: فقط اگر کاربر نزدیک انتها باشد، با پیام جدید به انتها می‌رود؛
 * در غیر این صورت دکمه‌ی «رفتن به آخرین پیام» نمایش داده می‌شود.
 */
export function useStickToBottom(deps: unknown[] = []) {
  const ref = useRef<HTMLDivElement>(null);
  const [showJump, setShowJump] = useState(false);
  const pinned = useRef(true);

  const jump = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    pinned.current = true;
    setShowJump(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
      pinned.current = near;
      setShowJump(!near);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (pinned.current) {
      const el = ref.current;
      if (el) el.scrollTo({ top: el.scrollHeight });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { ref, showJump, jump };
}

export function JumpToLatest({ visible, onJump, label = "رفتن به آخرین پیام" }: { visible: boolean; onJump: () => void; label?: string }) {
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={onJump}
      aria-label={label}
      className={cn("ds-jump")}
    >
      <ArrowDown className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
}
