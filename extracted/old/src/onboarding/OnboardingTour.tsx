import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Sparkles, X } from "lucide-react";
import { backend } from "../lib/backend";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import type { MsgKey } from "../lib/locales";
import { useAssistant } from "../assistant/AssistantProvider";
import { cn } from "../utils/cn";

const LS_KEY = "aria.ui.onboarding";
const TOUR_EVENT = "aria:start-tour";

export type TourFlowId = "main" | "dashboard" | "tests" | "pro" | "admin";

interface TourState {
  completed?: boolean;
  skipped?: boolean;
  last_step?: number;
  flow?: TourFlowId;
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

export function startOnboardingTour(flow: TourFlowId = "main") {
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: { flow } }));
}

export async function resetOnboarding(): Promise<void> {
  writeLocal({});
  if (!backend) return;
  try {
    const { data } = await backend.auth.getSession();
    const uid = data.session?.user.id;
    if (uid) await backend.from("profiles").update({ onboarding_state: {} }).eq("id", uid);
  } catch {
    /* ستون هنوز در دیتابیس نیست */
  }
}

interface TourStep {
  route: string;
  titleKey?: MsgKey;
  bodyKey?: MsgKey;
  titleFa?: string;
  bodyFa?: string;
  targets: string[];
  action?: "assistant";
}

/**
 * رجیستری توسعه‌پذیر راهنماهای تعاملی بخش‌های مختلف سایت:
 * • جریان اصلی (main): ۶ مرحله با هدایت واقعی بین صفحات لندینگ، آزمون‌ها، کتابخانه، مقالات و همراه هوشمند.
 * • جریان‌های اختصاصی (dashboard, tests, pro, admin): قابل اجرا در بخش‌های تخصصی و قابل گسترش در آینده.
 */
export const TOUR_FLOWS: Record<TourFlowId, TourStep[]> = {
  main: [
    {
      route: "/",
      titleKey: "onboarding.s1t",
      bodyKey: "onboarding.s1b",
      targets: ['[data-tour="start"]', 'main a[href="/tests"]', 'main a[href="/register"]'],
    },
    {
      route: "/",
      titleKey: "onboarding.s2t",
      bodyKey: "onboarding.s2b",
      targets: [".ds-fab", '[data-assistant-trigger="1"]', '[data-tour="assistant"]'],
      action: "assistant",
    },
    {
      route: "/tests",
      titleKey: "onboarding.s3t",
      bodyKey: "onboarding.s3b",
      targets: ['[data-tour="tests"]', ".search", "main h1", "main"],
    },
    {
      route: "/library",
      titleKey: "onboarding.s4t",
      bodyKey: "onboarding.s4b",
      targets: ['[data-tour="library"]', ".search", "main h1", "main"],
    },
    {
      route: "/articles",
      titleKey: "onboarding.s5t",
      bodyKey: "onboarding.s5b",
      targets: ['[data-tour="articles"]', ".search", "main h1", "main"],
    },
    {
      route: "/ai",
      titleKey: "onboarding.s6t",
      bodyKey: "onboarding.s6b",
      targets: ["#video", '[data-tour="ai-companion"]', "main h1", "main"],
    },
  ],
  dashboard: [
    {
      route: "/account",
      titleFa: "داشبورد شخصی",
      bodyFa: "در این صفحه خلاصه آزمون‌ها، جلسات آینده، پیام‌ها و مسیر بهبود شما به‌صورت واقعی از حساب شما نمایش داده می‌شود.",
      targets: [".ds-content h1", ".ds-content"],
    },
    {
      route: "/account/growth",
      titleFa: "مسیر بهبود من",
      bodyFa: "مسیر مرحله‌بندی‌شده‌ی شما اینجاست؛ می‌توانید مشارکت خود را ببینید یا مسیر جدید بسازید.",
      targets: [".ds-timeline", ".ds-content h1"],
    },
  ],
  tests: [
    {
      route: "/tests",
      titleFa: "کتابخانه‌ی آزمون‌ها",
      bodyFa: "آزمون متناسب با خود را جست‌وجو کنید؛ پیش از شروع می‌توانید بین تفسیر آماده و تفسیر اختصاصی هوش مصنوعی انتخاب کنید.",
      targets: [".search", "main h1"],
    },
  ],
  pro: [
    {
      route: "/pro",
      titleFa: "پنل حرفه‌ای روان‌شناس",
      bodyFa: "خلاصه مراجعان، جلسات پیش‌رو، پیام‌ها و ابزار دستیار طراحی برنامه از نوار کناری یا نوار پایین موبایل در دسترس است.",
      targets: [".ds-sidebar", ".ds-bottomnav", ".ds-content h1"],
    },
  ],
  admin: [
    {
      route: "/admin",
      titleFa: "پنل مدیریت یکپارچه",
      bodyFa: "مدیریت محتوا، آزمون‌ها و ابزار طراحی تفسیر آماده/AI، کاربران، ظاهر و تنظیمات API از این پنل انجام می‌شود.",
      targets: [".ds-sidebar", ".ds-bottomnav", ".ds-content h1"],
    },
  ],
};

function findTarget(step: TourStep): HTMLElement | null {
  for (const sel of step.targets) {
    try {
      const els = document.querySelectorAll(sel);
      for (const node of els) {
        const el = node as HTMLElement;
        const r = el.getBoundingClientRect();
        if (el.getClientRects().length > 0 && r.width > 4 && r.height > 4) return el;
      }
    } catch {
      /* نادیده */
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

  const [flow, setFlow] = useState<TourFlowId>("main");
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [ready, setReady] = useState(false);
  const stepRef = useRef<number | null>(null);
  stepRef.current = step;
  const navigatingForStep = useRef(false);

  const steps = TOUR_FLOWS[flow];

  const persist = useCallback(async (patch: TourState) => {
    const next = { ...readLocal(), ...patch };
    writeLocal(next);
    if (!backend) return;
    try {
      const { data } = await backend.auth.getSession();
      const uid = data.session?.user.id;
      if (uid) {
        const { data: row } = await backend.from("profiles").select("onboarding_state").eq("id", uid).maybeSingle();
        const cur = ((row as { onboarding_state?: unknown } | null)?.onboarding_state ?? {}) as Record<string, unknown>;
        await backend.from("profiles").update({ onboarding_state: { ...cur, ...patch, updated_at: new Date().toISOString() } }).eq("id", uid);
      }
    } catch {
      /* ستون هنوز نیست؛ حافظه‌ی محلی کافی است */
    }
  }, []);

  // شنود رویداد شروع دستی تور از بخش‌های مختلف سایت (پروفایل/راهنما)
  useEffect(() => {
    const onStart = (ev: Event) => {
      const f = ((ev as CustomEvent<{ flow?: TourFlowId }>).detail?.flow ?? "main") as TourFlowId;
      setFlow(f);
      setReady(false);
      setFallbackMode(false);
      setStep(0);
    };
    window.addEventListener(TOUR_EVENT, onStart);
    return () => window.removeEventListener(TOUR_EVENT, onStart);
  }, []);

  // شروع خودکار برای کاربر تازه‌وارد (فقط بار اول و در صفحه اصلی)
  useEffect(() => {
    if (loading || location.pathname !== "/") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      let state = readLocal();
      if (session?.user.id && backend) {
        try {
          const { data } = await backend.from("profiles").select("onboarding_state").eq("id", session.user.id).maybeSingle();
          const remote = ((data as { onboarding_state?: unknown } | null)?.onboarding_state ?? {}) as TourState;
          if (remote.completed || remote.skipped) state = { ...state, ...remote };
          else if (typeof remote.last_step === "number") state = { ...state, last_step: remote.last_step };
        } catch {
          /* نادیده */
        }
      }
      if (cancelled || state.completed || state.skipped) return;
      const from = typeof state.last_step === "number" ? Math.min(state.last_step, TOUR_FLOWS.main.length - 1) : 0;
      setFlow("main");
      setStep(from);
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loading, location.pathname, session?.user.id]);

  // هدایت به صفحه‌ی هدف + یافتن عنصر هدف با ردیابی و مدیریت Fallback
  useEffect(() => {
    if (step === null) {
      setRect(null);
      setReady(false);
      setFallbackMode(false);
      return;
    }
    const def = steps[step];
    if (!def) return;

    let cancelled = false;
    setReady(false);
    setFallbackMode(false);

    if (location.pathname !== def.route) {
      navigatingForStep.current = true;
      navigate(def.route);
    }

    if (def.action === "assistant") {
      assistant.setOpen(true);
    } else if (assistant.open && flow === "main" && step !== 1) {
      assistant.setOpen(false);
    }

    let tries = 0;
    let pollTimer = 0;
    let settleTimer = 0;

    const locate = () => {
      if (cancelled) return;
      const el = findTarget(def);
      if (el) {
        navigatingForStep.current = false;
        el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
        settleTimer = window.setTimeout(() => {
          if (cancelled) return;
          const r = el.getBoundingClientRect();
          setRect(r);
          setFallbackMode(false);
          setReady(true);
        }, 380);
        return;
      }
      if (tries++ < 20) {
        pollTimer = window.setTimeout(locate, 70);
      } else {
        // اگر عنصر هدف در صفحه نبود، راهنما هرگز خراب نمی‌شود و کادر جایگزین نمایش می‌دهد
        navigatingForStep.current = false;
        setRect(null);
        setFallbackMode(true);
        setReady(true);
      }
    };

    pollTimer = window.setTimeout(locate, 120);

    const onMove = () => {
      const el = findTarget(def);
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener("scroll", onMove, { passive: true });
    window.addEventListener("resize", onMove);

    return () => {
      cancelled = true;
      window.clearTimeout(pollTimer);
      window.clearTimeout(settleTimer);
      window.removeEventListener("scroll", onMove);
      window.removeEventListener("resize", onMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, flow, location.pathname]);

  const close = useCallback(
    (done: boolean) => {
      if (step !== null) {
        void persist(done ? { completed: true, flow } : { skipped: true, last_step: step, flow });
      }
      if (step !== null && steps[step]?.action === "assistant") assistant.setOpen(false);
      setStep(null);
      setReady(false);
    },
    [step, steps, flow, persist, assistant]
  );

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, close]);

  if (step === null || !ready) return null;
  const def = steps[step];
  if (!def) return null;

  const title = def.titleKey ? t(def.titleKey) : def.titleFa ?? "";
  const body = fallbackMode ? `${def.bodyKey ? t(def.bodyKey) : def.bodyFa ?? ""}\n${t("onboarding.missingTarget")}` : def.bodyKey ? t(def.bodyKey) : def.bodyFa ?? "";

  const pad = 10;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const r = rect
    ? {
        x: Math.max(8, Math.min(vw - 24, rect.x - pad)),
        y: Math.max(8, Math.min(vh - 24, rect.y - pad)),
        w: Math.min(vw - 16, rect.width + pad * 2),
        h: Math.min(vh - 16, rect.height + pad * 2),
      }
    : null;

  const below = r ? vh - (r.y + r.h) > 230 : false;
  const cardStyle: React.CSSProperties = !r
    ? { bottom: "max(5.5rem, calc(var(--ds-bottomnav-h, 4.25rem) + 1.5rem))", top: "auto" }
    : below
      ? { top: Math.min(r.y + r.h + 12, vh - 230), bottom: "auto" }
      : { bottom: Math.max(vh - r.y + 12, 84), top: "auto" };

  const NextIcon = dir === "rtl" ? ArrowLeft : ArrowRight;
  const PrevIcon = dir === "rtl" ? ArrowRight : ArrowLeft;

  return (
    <div className="fixed inset-0 z-[95]" role="dialog" aria-modal="true" aria-label={title}>
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <mask id="tour-cut">
            <rect width="100%" height="100%" fill="white" />
            {r && <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="20" fill="black" />}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(10,25,45,0.62)" mask="url(#tour-cut)" style={{ transition: "all .3s ease" }} />
      </svg>

      {r && (
        <div
          className="pointer-events-none absolute rounded-[20px] ring-[3px] ring-white/90"
          style={{
            left: r.x,
            top: r.y,
            width: r.w,
            height: r.h,
            transition: "all .35s cubic-bezier(.22,1,.36,1)",
            boxShadow: "0 0 0 6px rgba(79,179,246,.35), 0 18px 50px -12px rgba(0,0,0,.5)",
          }}
          aria-hidden="true"
        />
      )}

      <div className="absolute inset-x-0 mx-auto w-[min(24.5rem,calc(100vw-2rem))]" style={cardStyle}>
        <div className="ds-glass rounded-3xl p-5" style={{ animation: "ds-dock-in .3s cubic-bezier(.22,1,.36,1) both" }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-steel-deep">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {title} ({(step + 1).toLocaleString("fa-IR")}/{steps.length.toLocaleString("fa-IR")})
            </p>
            <button type="button" onClick={() => close(false)} className="ds-icon-btn !h-8 !w-8" aria-label={t("onboarding.skip")}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="whitespace-pre-line text-[13.5px] leading-7 text-ink">{body}</p>
          <div className="mt-3.5 flex items-center justify-between gap-2">
            <div className="flex gap-1" aria-hidden="true">
              {steps.map((_, i) => (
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
              {step + 1 < steps.length ? (
                <button
                  type="button"
                  onClick={() => {
                    void persist({ last_step: step + 1, flow });
                    setStep(step + 1);
                  }}
                  className="ds-btn ds-btn--primary ds-btn--sm"
                >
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
