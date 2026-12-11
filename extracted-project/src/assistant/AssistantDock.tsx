import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { History, Maximize2, MessageSquarePlus, Minimize2, Sparkles, Square, Volume2, VolumeX, X } from "lucide-react";
import { useAssistant } from "./AssistantProvider";
import { useI18n } from "../lib/i18n";
import { AssistantChat, AssistantHistory, assistantStatusText } from "./AssistantChat";
import { useLockBodyScroll, useMediaQuery } from "../design/ui";
import { cn } from "../utils/cn";

/** صفحاتی که دستیار شناور در آن‌ها نمایش داده نمی‌شود */
const HIDDEN: RegExp[] = [
  /^\/admin(\/|$)/,
  /^\/tests\/[^/]+\/take$/, // حین انجام آزمون، تمرکز کاربر حفظ می‌شود
  /^\/account\/assistant$/, // در صفحه‌ی اختصاصی، همان گفت‌وگو به‌صورت تمام‌صفحه نمایش داده می‌شود
  /^\/pro(\/|$)/,
  /^\/desk(\/|$)/,
];

/**
 * دکمه و پنجره‌ی شناور دستیار. یک‌بار و بیرون از Routes رندر می‌شود؛ با تغییر صفحه Unmount نمی‌شود.
 * دسکتاپ: پنجره‌ی گوشه با دو اندازه (کوچک/بزرگ) · موبایل: تمام‌صفحه با رعایت Safe Area.
 */
export function AssistantDock() {
  const a = useAssistant();
  const { t } = useI18n();
  const { pathname } = useLocation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  // مهمان‌ها هم دستیار را می‌بینند (با دسترسی محدود)؛ کاربران واردشده‌ی غیر-user (مدیر/متخصص/پشتیبان) نه
  const hidden = (!a.available && !a.isGuest) || HIDDEN.some((r) => r.test(pathname));
  const shown = a.open && !hidden;
  useLockBodyScroll(shown && !isDesktop);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") a.setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, a]);

  if (hidden) return null;

  if (!a.open) {
    return (
      <button type="button" className="ds-fab" data-busy={a.busy ? "true" : "false"} data-attn={a.busy || a.unseen ? "true" : "false"} onClick={() => a.setOpen(true)} aria-label={a.unseen ? "بازکردن دستیار هوشمند (پیام جدید)" : "بازکردن دستیار هوشمند"}>
        <span className="ds-fab__orb">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          {a.unseen && <span className="ds-fab__dot" aria-hidden="true" />}
        </span>
        <span className="ds-fab__label">{a.busy ? t("assistant.answering") : a.unseen ? t("assistant.newReply") : t("assistant.name")}</span>
      </button>
    );
  }

  const twoPane = isDesktop && a.size === "large";
  return (
    <section className="ds-dock" data-size={a.size} role="dialog" aria-label="دستیار هوشمند آریاسازه">
      <header className="ds-dock__head">
        <div className="flex min-w-0 items-center gap-2.5 ps-1">
          <span className="ds-fab__orb !h-9 !w-9 shrink-0" aria-hidden="true">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14.5px] font-extrabold leading-5 text-ink">{t("assistant.name")}</p>
            <p className="truncate text-[11px] font-semibold leading-4 text-body">{a.busy ? "در حال پاسخ…" : assistantStatusText(a.status, a.statusMsg)}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center">
          {!twoPane && !a.isGuest && (
            <button type="button" className={cn("ds-icon-btn", a.view === "history" && "bg-white")} onClick={() => a.setView(a.view === "history" ? "chat" : "history")} aria-label="تاریخچه‌ی مکالمات" aria-pressed={a.view === "history"} title="تاریخچه‌ی مکالمات">
              <History className="h-4.5 w-4.5" />
            </button>
          )}
          <button type="button" className="ds-icon-btn" onClick={a.newConversation} aria-label="گفت‌وگوی جدید" title="گفت‌وگوی جدید">
            <MessageSquarePlus className="h-4.5 w-4.5" />
          </button>
          {!a.isGuest && (
          <button type="button" className="ds-icon-btn" onClick={() => a.setVoice(!a.voice)} aria-pressed={a.voice} aria-label={a.voice ? "خاموش‌کردن صدای پاسخ" : "روشن‌کردن صدای پاسخ"} title="پخش صدای واقعی Gemini (اختیاری)">
            {a.voice ? <Volume2 className="h-4.5 w-4.5 text-steel-deep" /> : <VolumeX className="h-4.5 w-4.5" />}
          </button>
          )}
          {a.voice && (
            <button type="button" className="ds-icon-btn" onClick={a.stopAudio} aria-label="توقف پخش صدا" title="توقف پخش">
              <Square className="h-4 w-4" />
            </button>
          )}
          {isDesktop && (
            <button type="button" className="ds-icon-btn" onClick={() => a.setSize(a.size === "large" ? "compact" : "large")} aria-label={a.size === "large" ? "کوچک‌کردن پنجره" : "بزرگ‌کردن پنجره"} title={a.size === "large" ? "کوچک‌کردن" : "بزرگ‌کردن"}>
              {a.size === "large" ? <Minimize2 className="h-4.5 w-4.5" /> : <Maximize2 className="h-4.5 w-4.5" />}
            </button>
          )}
          <button type="button" className="ds-icon-btn" onClick={() => a.setOpen(false)} aria-label="بستن پنجره (مکالمه حفظ می‌شود)" title="بستن — مکالمه و اتصال حفظ می‌شود">
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>
      <div className="ds-dock__body">
        {twoPane && (
          <aside className="w-64 shrink-0 overflow-y-auto border-e border-[var(--c-line)] p-2.5" aria-label="تاریخچه‌ی مکالمات">
            <AssistantHistory />
          </aside>
        )}
        {a.view === "history" && !twoPane ? (
          <div className="min-w-0 flex-1 overflow-y-auto p-3">
            <AssistantHistory onPicked={() => a.setView("chat")} />
          </div>
        ) : (
          <AssistantChat compact />
        )}
      </div>
    </section>
  );
}
