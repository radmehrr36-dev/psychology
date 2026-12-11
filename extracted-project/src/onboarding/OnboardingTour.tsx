import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Sparkles, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useAssistant } from "../assistant/AssistantProvider";
import { cn } from "../utils/cn";

const LS_KEY = "aria.ui.onboarding";
const STEP_COUNT = 6;

interface TourState {
  completed?: boolean;
  skipped?: boolean;
  last_step?: number;
}
function readLocal(): TourState {
  try {
    return JSON.parse(window.localStorage.getItem(LS_KEY) ?? "{}") as TourState;
  } catch {
    return {};
  }
}
function writeLocal(s: TourState) {
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch {
    /* نادیده */
  }
}
export async function resetOnboarding(): Promise<void> {
  writeLocal({});
  if (!supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (uid) await supabase.from("profiles").update({ onboarding_state: {} }).eq("id", uid);
  } catch {
    /* ستون هنوز در دیتابیس نیست؛ فقط حافظه‌ی محلی (migration پیشنهادی) */
  }
}

interface Step {
  titleKey: "onboarding.s1t" | "onboarding.s2t" | "onboarding.s3t" | "onboarding.s4t" | "onboarding.s5t" | "onboarding.s6t";
  bodyKey: "onboarding.s1b" | "onboarding.s2b" | "onboarding.s3b" | "onboarding.s4b" | "onboarding.s5b" | "onboarding.s6b";
  /** کاندیداهای عنصر هدف به ترتیب اولویت؛ اگر هیچ‌کدام نبود، مرحله رد می‌شود */
  targets: string[];
  action?: "assistant";
}

/**
 * تور ۶ مرحله‌ای لندینگ. فقط در صفحه‌ی اصلی اجرا می‌شود (مراحل به عناصر لندینگ اشاره می‌کنند).
 * وضعیت در profiles.onboarding_state ذخیره می‌شود (با fallback به localStorage تا اجرای migration).
 */
const STEPS: Step[] = [
  { titleKey: "onboarding.s1t", bodyKey: "onboarding.s1b", targets: ['[data-tour="start"]'] },
  { titleKey: "onboarding.s2t", bodyKey: "onboarding.s2b", targets: [".ds-fab", '[data-tour="assistant"]'], action: "assistant" },
  { titleKey: "onboarding.s3t", bodyKey: "onboarding.s3b", targets: ['[data-tour="tests"]', 'header nav a[href="/tests"]'] },
  { titleKey: "onboarding.s4t", bodyKey: "onboarding.s4b", targets: ['[data-tour="library"]', 'header nav a[href="/library"]'] },
  { titleKey: "onboarding.s5t", bodyKey: "onboarding.s5b", targets: ['[data-tour="articles"]', 'header nav a[href="/articles"]'] },
  { titleKey: "onboarding.s6t", bodyKey: "onboarding.s6b", targets: ['[data-tour="ai-companion"]', 'header nav a[href="/ai"]'] },
];

function findTarget(step: Step): HTMLElement | null {
  for (const sel of step.targets) {
    try {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el && el.getClientRects().length > 0) return el;
    } catch {
      /* selector نامعتبر؛ کاندید بعدی */
    }
  }
  return null;
}

export function OnboardingTour() {
  const { session, loading } = useAuth();
  const { t, dir } = useI18n();
  const assistant = useAssistant();
  const location = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [ready, setReady] = useState(false);
  const stepRef = useRef<number | null>(null);
  stepRef.current = step;

  const persist = useCallback(async (patch: TourState) => {
    const next = { ...readLocal(), ...patch };
    writeLocal(next);
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (uid) {
        const { data: row } = await supabase.from("profiles").select("onboarding_state").eq("id", uid).maybeSingle();
        const cur = ((row as { onboarding_state?: unknown } | null)?.onboarding_state ?? {}) as Record<string, unknown>;
        await supabase.from("profiles").update({ onboarding_state: { ...cur, ...patch, updated_at: new Date().toISOString() } }).eq("id", uid);
      }
    } catch {
      /* ستون هنوز نیست؛ حافظه‌ی محلی کافی است */
    }
  }, []);

  // شروع خودکار: فقط لندینگ، فقط وقتی تور قبلاً کامل/رد نشده، با تأخیر کوتاه
  useEffect(() => {
    if (loading || location.pathname !== "/") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      let state = readLocal();
      if (session?.user.id && supabase) {
        try {
          const { data } = await supabase.from("profiles").select("onboarding_state").eq("id", session.user.id).maybeSingle();
          const remote = ((data as { onboarding_state?: unknown } | null)?.onboarding_state ?? {}) as TourState;
          if (remote.completed || remote.skipped) state = { ...state, ...remote };
          else if (typeof remote.last_step === "number") state = { ...state, last_step: remote.last_step };
        } catch {
          /* نادیده */
        }
      }
      if (cancelled || state.completed || state.skipped) return;
      const from = typeof state.last_step === "number" ? Math.min(state.last_step + 1, STEP_COUNT - 1) : 0;
      setStep(from);
    }, 1600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loading, location.pathname, session?.user.id]);

  // ردیابی موقعیت عنصر هدف (اسکرول/تغییر اندازه) + اسکرول به دید
  useEffect(() => {
    if (step === null) {
      setRect(null);
      setReady(false);
      return;
    }
    const def = STEPS[step];
    let cancelled = false;
    const place = () => {
      const el = findTarget(def);
      if (!el) {
        // عنصر در این صفحه نیست: بدون خطا به مرحله‌ی بعد برو
        const next = stepRef.current;
        if (next !== null) {
          if (next + 1 >= STEP_COUNT) {
            setStep(null);
            void persist({ completed: true });
          } else {
            setStep(next + 1);
          }
        }
        return;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      window.setTimeout(() => {
        if (cancelled) return;
        setRect(el.getBoundingClientRect());
        setReady(true);
      }, 450);
    };
    place();
    const onMove = () => {
      const el = findTarget(def);
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener("scroll", onMove, { passive: true });
    window.addEventListener("resize", onMove);
    return () => {
      cancelled = true;
      window.removeEventListener("scroll", onMove);
      window.removeEventListener("resize", onMove);
    };
  }, [step, persist]);

  // مرحله‌ی دستیار: بازکردن واقعی پنجره
  useEffect(() => {
    if (step === null || STEPS[step].action !== "assistant") return;
    assistant.setOpen(true);
  }, [step, assistant]);

  const close = useCallback(
    (done: boolean) => {
      if (step !== null) void persist(done ? { completed: true } : { skipped: true, last_step: step });
      if (step !== null && STEPS[step].action === "assistant") assistant.setOpen(false);
      setStep(null);
      setReady(false);
    },
    [step, persist, assistant]
  );

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, close]);

  // خروج از لندینگ وسط تور: ذخیره‌ی مرحله برای ادامه‌ی بعدی
  useEffect(() => {
    if (step !== null && location.pathname !== "/") {
      void persist({ last_step: step });
      setStep(null);
      setReady(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  if (step === null || !ready || !rect) return null;
  const def = STEPS[step];
  const pad = 10;
  const r = { x: Math.max(8, rect.x - pad), y: Math.max(8, rect.y - pad), w: rect.width + pad * 2, h: rect.height + pad * 2 };
  const below = window.innerHeight - (r.y + r.h) > 230;
  const cardStyle: React.CSSProperties = below
    ? { top: Math.min(r.y + r.h + 12, window.innerHeight - 200), bottom: "auto" }
    : { bottom: Math.max(window.innerHeight - r.y + 12, 12), top: "auto" };
  const NextIcon = dir === "rtl" ? ArrowLeft : ArrowRight;
  const PrevIcon = dir === "rtl" ? ArrowRight : ArrowLeft;

  return (
    <div className="fixed inset-0 z-[95]" role="dialog" aria-modal="true" aria-label={t(def.titleKey)}>
      {/* overlay با برش spotlight — کلیک روی overlay مرحله را رد نمی‌کند */}
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <mask id="tour-cut">
            <rect width="100%" height="100%" fill="white" />
            <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="20" fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(10,25,45,0.62)" mask="url(#tour-cut)" style={{ transition: "all .3s ease" }} />
      </svg>
      <div
        className="pointer-events-none absolute rounded-[20px] ring-[3px] ring-white/90"
        style={{ left: r.x, top: r.y, width: r.w, height: r.h, transition: "all .35s cubic-bezier(.22,1,.36,1)", boxShadow: "0 0 0 6px rgba(79,179,246,.35), 0 18px 50px -12px rgba(0,0,0,.5)" }}
        aria-hidden="true"
      />
      {/* کادر راهنما */}
      <div className="absolute inset-x-0 mx-auto w-[min(24rem,calc(100vw-2rem))]" style={cardStyle}>
        <div className="ds-glass rounded-3xl p-5" style={{ animation: "ds-dock-in .3s cubic-bezier(.22,1,.36,1) both" }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-steel-deep">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t(def.titleKey)}
            </p>
            <button type="button" onClick={() => close(false)} className="ds-icon-btn !h-8 !w-8" aria-label={t("onboarding.skip")}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-[13.5px] leading-7 text-ink">{t(def.bodyKey)}</p>
          {step === 1 && (
            <button
              type="button"
              onClick={() => {
                assistant.setOpen(true);
                navigate("/account/assistant");
              }}
              className="ds-btn ds-btn--secondary ds-btn--sm mt-2"
            >
              {t("nav.assistant")}
            </button>
          )}
          <div className="mt-3 flex items-center justify-between gap-2">
            <div className="flex gap-1" aria-hidden="true">
              {STEPS.map((_, i) => (
                <span key={i} className={cn("h-1.5 rounded-full transition-all", i === step ? "w-5 bg-[var(--c-primary)]" : "w-1.5 bg-ink/15")} />
              ))}
            </div>
            <div className="flex gap-1.5">
              {step > 0 && (
                <button type="button" onClick={() => setStep(step - 1)} className="ds-btn ds-btn--ghost ds-btn--sm">
                  <PrevIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("onboarding.prev")}
                </button>
              )}
              {step + 1 < STEP_COUNT ? (
                <button type="button" onClick={() => { setReady(false); setStep(step + 1); }} className="ds-btn ds-btn--primary ds-btn--sm">
                  {t("onboarding.next")}
                  <NextIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button type="button" onClick={() => close(true)} className="ds-btn ds-btn--primary ds-btn--sm">
                  {t("onboarding.finish")}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
