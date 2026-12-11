import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Bot, CheckCircle2, LockKeyhole, LogIn, MessageSquarePlus, Radio, ShieldAlert, Sparkles, Trash2, UserPlus } from "lucide-react";
import { useAssistant } from "./AssistantProvider";
import { useI18n } from "../lib/i18n";
import type { LiveStatus } from "./liveSession";
import type { Card } from "./tools";
import { Composer, JumpToLatest, useStickToBottom } from "../design/Composer";
import { InlineLoader, Sheet } from "../design/ui";
import { cn } from "../utils/cn";

const QUICK = ["آزمون‌های استرس را نشان بده", "نتایج آزمون‌های من", "تمرین‌های امروز من", "جلسات من", "متخصصان اضطراب", "مقاله درباره‌ی خواب"];

/** دکمه‌های آماده‌ی مهمان: فقط ابزارهای عمومی، بدون پیام آزاد */
const GUEST_QUICK: Array<{ label: string; tool: string; args: Record<string, unknown> }> = [
  { label: "آزمون‌های استرس", tool: "search_tests", args: { query: "استرس" } },
  { label: "متخصصان", tool: "search_psychologists", args: { query: "" } },
  { label: "مقاله درباره‌ی خواب", tool: "search_articles", args: { query: "خواب" } },
  { label: "کتاب‌های روان‌شناسی", tool: "search_books", args: { query: "" } },
  { label: "مجلات", tool: "search_magazines", args: { query: "" } },
  { label: "رفتن به آزمون‌ها", tool: "open_page", args: { page: "tests" } },
];

const STATUS_FA: Record<LiveStatus, string> = {
  idle: "آماده",
  connecting: "در حال ایجاد جلسه‌ی امن…",
  connected: "اتصال زنده برقرار است",
  reconnecting: "بازیابی اتصال…",
  closed: "آماده (جلسه‌ی زنده با پیام بعدی آغاز می‌شود)",
  queued: "ظرفیت تکمیل است؛ در صف",
  error: "اتصال زنده برقرار نیست",
};

export function assistantStatusText(status: LiveStatus, msg: string | null): string {
  return status === "error" || status === "queued" ? msg ?? STATUS_FA[status] : STATUS_FA[status];
}

/** پنجره‌ی گفت‌وگو — در Dock شناور و در صفحه‌ی اختصاصی دستیار به‌صورت مشترک استفاده می‌شود */
export function AssistantChat(_props?: { compact?: boolean }) {
  const a = useAssistant();
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const { ref: logRef, showJump, jump } = useStickToBottom([a.messages.length, a.busy, a.loadingConversation]);

  useEffect(() => {
    if (!a.open) setInput("");
  }, [a.open]);

  const submitText = () => {
    const q = input.trim();
    if (!q || a.busy) return;
    setInput("");
    void a.send(q);
  };

  const renderCard = (card: Card, msgId: string) => {
    if (card.kind === "info") return <p className="rounded-2xl bg-[var(--c-soft)] px-3.5 py-2.5 text-[13.5px] font-semibold text-ink">{card.text}</p>;
    return (
      <div className="w-full">
        <p className="mb-2 text-[12.5px] font-extrabold text-steel-deep">{card.title}</p>
        {card.items.length === 0 ? (
          <p className="rounded-2xl bg-[var(--c-soft)] px-3.5 py-2.5 text-[13px] text-body">{card.empty ?? "موردی یافت نشد."}</p>
        ) : (
          <ul className="space-y-1.5">
            {card.items.map((it, i) => (
              <li key={`${msgId}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--c-soft)] px-3.5 py-2.5">
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block truncate text-[13.5px] font-bold text-ink">{it.title}</span>
                  {it.subtitle && <span className="line-clamp-1 block text-[12px] text-body">{it.subtitle}</span>}
                </span>
                <span className="flex shrink-0 flex-wrap gap-1.5">
                  {it.to && (
                    <Link to={it.to} onClick={a.closeOnMobile} className="ds-btn ds-btn--secondary ds-btn--sm">
                      بازکردن
                    </Link>
                  )}
                  {(it.actions ?? []).map((act) => (
                    <button key={act.label} type="button" onClick={() => void a.runAction(act.tool, act.args)} className="ds-btn ds-btn--primary ds-btn--sm">
                      {act.label}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <div className="ds-chat">
      <div ref={logRef} className="ds-chat__log" role="log" aria-label="گفت‌وگو با دستیار هوشمند" aria-live="polite">
        {a.loadingConversation ? (
          <InlineLoader label="دریافت مکالمه…" />
        ) : (
          a.messages.map((m) => (
            <div key={m.id} className={cn("flex min-w-0 flex-col gap-1.5", m.role === "user" ? "items-start" : "items-end")}>
              {m.text && (
                <div className={cn("ds-bubble", m.role === "user" ? "ds-bubble--user" : "ds-bubble--assistant")}>
                  {m.role !== "user" && <Bot className="mb-0.5 inline h-3.5 w-3.5 text-steel" aria-hidden="true" />} {m.text}
                </div>
              )}
              {m.confirm && (
                <div className="w-full max-w-[94%] self-end rounded-3xl border border-amber-200 bg-[#fffaf0] p-3.5">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-extrabold text-[#8a5a14]">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    تأیید عملیات حساس
                  </p>
                  <ul className="mb-3 space-y-0.5 text-[13px] text-ink">
                    {m.confirm.lines.map((l, i) => (
                      <li key={i}>• {l}</li>
                    ))}
                  </ul>
                  {m.confirm.state === "pending" ? (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => void a.confirmAction(m.id, true)} className="ds-btn ds-btn--primary ds-btn--sm">
                        تأیید و انجام
                      </button>
                      <button type="button" onClick={() => void a.confirmAction(m.id, false)} className="ds-btn ds-btn--secondary ds-btn--sm">
                        انصراف
                      </button>
                    </div>
                  ) : (
                    <p className={cn("flex items-center gap-1.5 text-[12.5px] font-bold", m.confirm.state === "done" ? "text-[#256b5e]" : m.confirm.state === "error" ? "text-[#a33a34]" : "text-body")}>
                      {m.confirm.state === "done" ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          انجام شد
                        </>
                      ) : m.confirm.state === "error" ? (
                        m.confirm.error
                      ) : (
                        "لغو شد"
                      )}
                    </p>
                  )}
                </div>
              )}
              {m.card && <div className="ds-anim-rise w-full max-w-[94%] self-end rounded-3xl border border-[var(--c-line)] bg-white p-3 shadow-[var(--ds-shadow-sm)]">{renderCard(m.card, m.id)}</div>}
            </div>
          ))
        )}
        {a.busy && (
          <div className="ds-bubble ds-bubble--assistant" role="status" aria-label="دستیار در حال پاسخ">
            <span className="ds-typing">
              <i />
              <i />
              <i />
            </span>
          </div>
        )}
        <JumpToLatest visible={showJump} onJump={jump} />
      </div>

      <div className="ds-chat__composer">
        {a.isGuest ? (
          <>
            <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto pb-0.5" aria-label="دکمه‌های آماده‌ی مهمان">
              {GUEST_QUICK.map((q) => (
                <button key={q.label} type="button" onClick={() => void a.runAction(q.tool, q.args)} disabled={a.busy} className="chip !min-h-9 shrink-0 text-[12px] disabled:opacity-60">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {q.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => a.setAuthRequired(true)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[var(--c-line-strong)] bg-white/85 px-4 text-[13.5px] font-bold text-steel-deep"
              aria-label={t("assistant.loginPrompt")}
            >
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />
              {t("assistant.loginPrompt")}
            </button>
          </>
        ) : (
          <>
            {a.messages.length <= 1 && !a.loadingConversation && (
              <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto pb-0.5" aria-label="پیشنهادهای سریع">
                {QUICK.map((q) => (
                  <button key={q} type="button" onClick={() => void a.send(q)} className="chip !min-h-9 shrink-0 text-[12px]">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {q}
                  </button>
                ))}
              </div>
            )}
            <Composer
              value={input}
              onChange={setInput}
              onSubmit={submitText}
              sendingLabel={t("composer.sending")}
              placeholder={t("assistant.placeholder")}
              busy={a.busy}
              ariaLabel={t("assistant.send")}
            />
          </>
        )}
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] leading-5 text-fog">
          <Radio className={cn("h-3 w-3 shrink-0", a.status === "connected" ? "text-[#2f8d7c]" : "text-fog")} aria-hidden="true" />
          <span className="truncate">{a.isGuest ? "حالت مهمان · دستیار تشخیص یا درمان ارائه نمی‌دهد" : `${assistantStatusText(a.status, a.statusMsg)} · دستیار تشخیص یا درمان ارائه نمی‌دهد · اورژانس ۱۱۵ و ۱۲۳`}</span>
        </p>
      </div>

      {/* پنجره‌ی ورود برای مهمان */}
      <Sheet open={a.authRequired} onClose={() => a.setAuthRequired(false)} title={t("assistant.guestTitle")}>
        <div className="space-y-3 text-center">
          <span className="ds-fab__orb mx-auto !h-12 !w-12" aria-hidden="true">
            <LockKeyhole className="h-5 w-5" />
          </span>
          <p className="text-[14px] leading-7 text-body">{t("assistant.guestBody")}</p>
          <div className="grid gap-2">
            <Link to="/login" onClick={() => a.setAuthRequired(false)} className="ds-btn ds-btn--primary ds-btn--block">
              <LogIn className="h-4 w-4" aria-hidden="true" />
              {t("assistant.login")}
            </Link>
            <Link to="/register" onClick={() => a.setAuthRequired(false)} className="ds-btn ds-btn--secondary ds-btn--block">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {t("assistant.register")}
            </Link>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

/** فهرست مکالمات: ادامه، آرشیو و حذف */
export function AssistantHistory({ onPicked }: { onPicked?: () => void }) {
  const a = useAssistant();
  const rel = (v: string) => (v ? new Date(v).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <button
        type="button"
        onClick={() => {
          a.newConversation();
          onPicked?.();
        }}
        className="ds-btn ds-btn--secondary ds-btn--sm ds-btn--block"
      >
        <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
        گفت‌وگوی جدید
      </button>
      {a.persistence === "memory" && (
        <p className="rounded-2xl bg-[#fdf6e8] px-3 py-2 text-[11.5px] leading-6 text-[#8a5a14]" role="status">
          ذخیره‌ی دائمی مکالمات هنوز در پایگاه داده فعال نشده است؛ این مکالمه‌ها فقط تا پایان همین نشست در دسترس‌اند.
        </p>
      )}
      {a.conversations.length === 0 ? (
        <p className="px-2 py-6 text-center text-[12.5px] text-body">هنوز مکالمه‌ای ندارید.</p>
      ) : (
        <ul className="space-y-1">
          {a.conversations.map((c) => (
            <li key={c.id} className={cn("group flex items-center gap-1 rounded-2xl pe-1 transition-colors", c.id === a.activeId ? "bg-[var(--c-soft)] ring-1 ring-[var(--c-line-strong)]" : "hover:bg-white/80")}>
              <button
                type="button"
                onClick={() => {
                  void a.selectConversation(c.id);
                  onPicked?.();
                }}
                className="min-w-0 flex-1 px-3 py-2 text-right"
                aria-current={c.id === a.activeId}
              >
                <span className="block truncate text-[13px] font-bold text-ink">{c.title}</span>
                <span className="block text-[11px] text-fog">{rel(c.last_message_at)}</span>
              </button>
              <button type="button" onClick={() => void a.archiveConversation(c.id)} className="ds-icon-btn !h-8 !w-8 text-body" aria-label={`آرشیو مکالمه‌ی ${c.title}`} title="آرشیو">
                <Archive className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("این مکالمه برای همیشه حذف شود؟")) void a.deleteConversation(c.id);
                }}
                className="ds-icon-btn !h-8 !w-8 text-[#a33a34]"
                aria-label={`حذف مکالمه‌ی ${c.title}`}
                title="حذف"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
