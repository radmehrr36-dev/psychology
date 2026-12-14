import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

/**
 * ثبت Service Worker (فقط در نسخه‌ی production). به‌روزرسانی نسخه هرگز بدون اطلاع کاربر اعمال نمی‌شود:
 * وقتی نسخه‌ی جدید sw.js نصب شد، اعلان «نسخه‌ی جدید آماده است» نمایش داده می‌شود و با تأیید کاربر فعال می‌شود.
 */
let waitingWorker: ServiceWorker | null = null;
let accepted = false;
const EVENT = "aria:update-ready";

export function registerServiceWorker() {
  if (!import.meta.env.PROD || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        const announce = (w: ServiceWorker | null) => {
          if (!w) return;
          waitingWorker = w;
          window.dispatchEvent(new CustomEvent(EVENT));
        };
        if (reg.waiting && navigator.serviceWorker.controller) announce(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          installing?.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) announce(installing);
          });
        });
      })
      .catch(() => undefined); // در محیط‌های بدون پشتیبانی (پیش‌نمایش، iframe) بی‌صدا نادیده گرفته می‌شود
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (accepted) window.location.reload();
    });
  });
}

export function UpdatePrompt() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  if (!ready) return null;
  return (
    <div className="ds-anim-rise ds-glass fixed left-1/2 top-[calc(0.75rem+var(--ds-safe-t))] z-[95] flex w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-2 rounded-full px-3 py-2" role="status">
      <RefreshCw className="h-4 w-4 shrink-0 text-steel-deep" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate text-[13px] font-bold text-ink">نسخه‌ی جدید آریاسازه آماده است.</p>
      <button
        type="button"
        className="ds-btn ds-btn--primary ds-btn--sm"
        onClick={() => {
          accepted = true;
          waitingWorker?.postMessage({ type: "SKIP_WAITING" });
        }}
      >
        به‌روزرسانی
      </button>
      <button type="button" className="ds-icon-btn !h-8 !w-8" onClick={() => setReady(false)} aria-label="بعداً">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
