import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { History, Maximize2, MessageSquarePlus, Minimize2, Sparkles, Square, Volume2, VolumeX, X } from "lucide-react";
import { useAssistant } from "./AssistantProvider";
import { useI18n } from "../lib/i18n";
import { AssistantChat, AssistantHistory, assistantStatusText } from "./AssistantChat";
import { isDockHidden } from "./registry";
import { useLockBodyScroll, useMediaQuery } from "../design/ui";
import { cn } from "../utils/cn";

/**
 * دکمه و پنجره‌ی شناور واحد دستیار (مهمان، کاربر عادی و مشاور).
 * یک‌بار و بیرون از Routes رندر می‌شود؛ با تغییر صفحه Unmount نمی‌شود.
 * سیاست نمایش از Semantic Registry (isDockHidden) خوانده می‌شود.
 */
export function AssistantDock() {
  const a = useAssistant();
  const { t } = useI18n();
  const { pathname } = useLocation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const dockRef = useRef<HTMLElement>(null);

  const hidden = isDockHidden(pathname, a.role, a.available, a.isGuest);
  const shown = a.open && !hidden;
  const isPro = a.role === "psychologist";
  const title = isPro ? t("assistant.proName") : t("assistant.name");
  useLockBodyScroll(shown && !isDesktop);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") a.setOpen(false);
    };
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (dockRef.current?.contains(target)) return;
      if (target.closest(".ds-fab, [data-assistant-trigger], .ds-sheet, .ds-sheet-backdrop")) return;
      a.setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside, true);
    };
  }, [shown, a]);

  if (hidden) return null;

  if (!a.open) {
    return (
      <button
        type="button"
        data-assistant-trigger="1"
        data-assistant-role={a.role}
        className="ds-fab"
        data-busy={a.busy ? "true" : "false"}
        data-attn={a.busy || a.unseen ? "true" : "false"}
        onClick={() => a.setOpen(true)}
        aria-label={a.unseen ? `بازکردن ${title} (پیام جدید)` : `بازکردن ${title}`}
      >
        <span className="ds-fab__orb">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          {a.unseen && <span className="ds-fab__dot" aria-hidden="true" />}
        </span>
        <span className="ds-fab__label">{a.busy ? t("assistant.answering") : a.unseen ? t("assistant.newReply") : title}</span>
      </button>
    );
  }

  const twoPane = isDesktop && a.size === "large";
  const subtitle = a.activeOperation
    ? a.activeOperation
    : a.busy
      ? "در حال پاسخ…"
      : isPro && a.selectedClient
        ? `مراجع: ${a.selectedClient.name}`
        : assistantStatusText(a.status, a.statusMsg);

  return (
    <section ref={dockRef} className="ds-dock" data-size={a.size} data-assistant-role={a.role} role="dialog" aria-label={title}>
      <header className="ds-dock__head">
        <div className="flex min-w-0 items-center gap-2.5 ps-1">
          <span className="ds-fab__orb !h-9 !w-9 shrink-0" aria-hidden="true">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-[14.5px] font-extrabold leading-5 text-ink">
              <span className="truncate">{title}</span>
              {isPro && (
                <span className="shrink-0 rounded-full bg-steel-deep/12 px-2 py-0.5 text-[10px] font-extrabold text-steel-deep">
                  {t("assistant.proBadge")}
                </span>
              )}
            </p>
            <p className="truncate text-[11px] font-semibold leading-4 text-body">{subtitle}</p>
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
        {twoPane && !a.isGuest && (
          <aside className="w-64 shrink-0 overflow-y-auto border-e border-[var(--c-line)] p-2.5" aria-label="تاریخچه‌ی مکالمات">
            <AssistantHistory />
          </aside>
        )}
        {a.view === "history" && !twoPane ? (
          <div className="min-w-0 flex-1 overflow-y-auto p-3">
            <AssistantHistory onPicked={() => a.setView("chat")} />
          </div>
        ) : (
          <AssistantChat compact={a.size === "compact"} />
        )}
      </div>
    </section>
  );
}
