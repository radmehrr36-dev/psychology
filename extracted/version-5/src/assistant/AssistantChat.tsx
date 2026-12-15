import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  Bot,
  CalendarClock,
  CheckCircle2,
  Loader2,
  LockKeyhole,
  LogIn,
  MessageSquarePlus,
  Radio,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { useAssistant } from "./AssistantProvider";
import { useI18n } from "../lib/i18n";
import { PATH_STATUS_LABEL, REL_STATUS_LABEL, SESSION_MODE_LABEL, dateFa, dateTimeFa, faNum, proRpc, type ClientSummary } from "../pro/api";
import type { LiveStatus } from "./liveSession";
import { PathDraftCard } from "./PathDraftCard";
import { SessionAltCard } from "./SessionAltCard";
import type { Card, CardAction, CardItem, DossierSummaryCard } from "./types";
import { Composer, JumpToLatest, useStickToBottom } from "../design/Composer";
import { InlineLoader, Sheet } from "../design/ui";
import { cn } from "../utils/cn";

const USER_QUICK = ["آزمون‌های استرس را نشان بده", "نتایج آزمون‌های من", "تمرین‌های امروز من", "جلسات من", "متخصصان اضطراب", "مقاله درباره‌ی خواب"];

const PRO_QUICK = [
  "مراجعان من را نشان بده",
  "درخواست‌های ارتباط جدید",
  "جلسات امروز من",
  "جلسات در انتظار تأیید",
  "خلاصه داشبورد",
  "مقاله درباره‌ی اضطراب",
];

const PRO_CLIENT_QUICK = [
  "خلاصه پرونده این مراجع",
  "نتایج آزمون این مراجع",
  "تمرین‌های این مراجع",
  "تمرین‌های عقب‌افتاده",
  "جلسات این مراجع",
  "برای این مراجع یک مسیر سه‌مرحله‌ای پیشنهاد بده",
];

const PRO_UNVERIFIED_QUICK = ["برو به درخواست همکاری", "برو به پروفایل حرفه‌ای", "مقاله درباره‌ی خواب", "آزمون‌های استرس را نشان بده"];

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

const BADGE_CLS: Record<NonNullable<CardItem["badgeTone"]>, string> = {
  ok: "bg-[#e7f5f0] text-[#256b5e]",
  info: "bg-[#e9edff] text-[#3b478c]",
  warn: "bg-[#fdf3e0] text-[#8a5a14]",
  danger: "bg-[#fbeceb] text-[#a33a34]",
  neutral: "bg-ink/8 text-body",
};

const INFO_CLS: Record<"neutral" | "ok" | "warn" | "error", string> = {
  neutral: "bg-[var(--c-soft)] text-ink",
  ok: "bg-[#e7f5f0] text-[#256b5e]",
  warn: "bg-[#fdf6e8] text-[#8a5a14]",
  error: "bg-[#fbeceb] text-[#8f322d]",
};

function actionBtnCls(variant?: CardAction["variant"]): string {
  if (variant === "secondary") return "ds-btn ds-btn--secondary ds-btn--sm";
  if (variant === "danger") return "ds-btn ds-btn--secondary ds-btn--sm !text-[#a33a34] !border-rose-200";
  return "ds-btn ds-btn--primary ds-btn--sm";
}

/** نوار انتخاب مراجع فعال در دستیار مشاور — هرگز بدون درخواست مشاور فهرست مراجعان را بارگذاری نمی‌کند */
function ProContextBar() {
  const a = useAssistant();
  const { t } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<ClientSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!pickerOpen || a.proVerified !== true) return;
    let cancelled = false;
    setLoading(true);
    setErr(null);
    const timer = window.setTimeout(() => {
      void proRpc<ClientSummary[]>("pro_list_clients", { p_search: query.trim(), p_status: "" }).then((r) => {
        if (cancelled) return;
        setLoading(false);
        if (r.error) setErr(r.error);
        else setRows(r.data ?? []);
      });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pickerOpen, query, a.proVerified]);

  if (a.role !== "psychologist") return null;

  if (a.proVerified === false) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--c-line)] bg-[#fdf6e8] px-3 py-2 text-[11.5px] text-[#8a5a14]">
        <span className="font-semibold">صلاحیت حرفه‌ای هنوز تأیید نشده؛ ابزارهای مراجعان غیرفعال‌اند.</span>
        <Link to="/pro/apply" onClick={a.closeOnMobile} className="font-extrabold underline">
          پیگیری مدارک
        </Link>
      </div>
    );
  }

  const sc = a.selectedClient;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--c-line)] bg-white/75 px-3 py-2 text-[12px]">
        <div className="flex min-w-0 items-center gap-1.5">
          {sc ? <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#256b5e]" aria-hidden="true" /> : <UserRound className="h-3.5 w-3.5 shrink-0 text-fog" aria-hidden="true" />}
          {sc ? (
            <span className="truncate">
              <span className="text-fog">{t("assistant.activeClient")}: </span>
              <strong className="text-ink">{sc.name}</strong>
              <span className="ms-1 rounded-full bg-steel-deep/10 px-1.5 py-0.5 text-[10px] font-bold text-steel-deep">
                {sc.source === "route" ? "از پرونده باز" : "انتخاب‌شده"}
              </span>
            </span>
          ) : (
            <span className="truncate text-body">{t("assistant.noClientSelected")}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {a.proVerified === true && (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="rounded-full border border-[var(--c-line-strong)] bg-white px-2.5 py-1 text-[11px] font-bold text-steel-deep hover:bg-[var(--c-soft)]"
            >
              {sc ? t("assistant.changeClient") : t("assistant.selectClient")}
            </button>
          )}
          {sc && sc.source === "manual" && (
            <button
              type="button"
              onClick={a.clearClient}
              className="ds-icon-btn !h-6 !w-6 text-body"
              aria-label={t("assistant.clearClient")}
              title={t("assistant.clearClient")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <Sheet open={pickerOpen} onClose={() => setPickerOpen(false)} title="انتخاب مراجع فعال">
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fog" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجوی نام مراجع…"
              className="input-field w-full pr-9 text-[13.5px]"
              autoFocus
            />
          </div>
          {err && <p role="alert" className="rounded-xl bg-[#fbeceb] px-3 py-2 text-[12.5px] text-[#8f322d]">{err}</p>}
          {loading ? (
            <InlineLoader label="دریافت مراجعان…" />
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-body">مراجعی یافت نشد.</p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto">
              {rows.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      void a.selectClient(c.id);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--c-line)] bg-white px-3.5 py-2.5 text-right transition-colors hover:bg-[var(--c-soft)]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-bold text-ink">{c.client_name}</span>
                      <span className="block text-[11.5px] text-body">
                        {c.connected_at ? `اتصال: ${dateFa(c.connected_at)}` : `ایجاد: ${dateFa(c.created_at)}`}
                      </span>
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold", BADGE_CLS[c.status === "active" ? "ok" : c.status === "requested_by_client" ? "info" : "neutral"])}>
                      {REL_STATUS_LABEL[c.status] ?? c.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Sheet>
    </>
  );
}

function DossierSummaryView({ card, onAction, onNavigate }: { card: DossierSummaryCard; onAction: (tool: string, args: Record<string, unknown>) => void; onNavigate: () => void }) {
  const sc = card.scopes;
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-extrabold text-ink">{card.clientName}</p>
          <p className="text-[11.5px] text-body">
            {card.connectedAt ? `اتصال: ${dateFa(card.connectedAt)}` : "هنوز متصل نشده"}
            {card.lastInteractionAt ? ` · آخرین تعامل: ${dateTimeFa(card.lastInteractionAt)}` : ""}
          </p>
        </div>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold", BADGE_CLS[card.status === "active" ? "ok" : card.status === "requested_by_client" ? "info" : "neutral"])}>
          {REL_STATUS_LABEL[card.status] ?? card.status}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--c-soft)] p-2.5 text-center text-[11.5px]">
        <div><p className="text-fog">مسیر فعال</p><p className="font-extrabold text-ink">{faNum(card.stats.activePaths)}</p></div>
        <div><p className="text-fog">جلسه پیش‌رو</p><p className="font-extrabold text-ink">{faNum(card.stats.upcomingSessions)}</p></div>
        <div><p className="text-fog">پیام جدید</p><p className="font-extrabold text-ink">{faNum(card.stats.unreadMessages)}</p></div>
      </div>

      <div className="rounded-xl bg-cream px-3 py-2 text-[11.5px] leading-6 text-body">
        <p className="flex items-center gap-1 font-bold text-ink">
          <ShieldCheck className="h-3.5 w-3.5 text-steel-deep" aria-hidden="true" />
          رضایت‌نامه: {card.consentGranted ? "فعال" : "غیرفعال / ثبت‌نشده"}
        </p>
        {sc && (
          <p className="mt-0.5">
            مسیرها: <strong>{sc.manage_paths ? "مجاز" : "غیرمجاز"}</strong>
            {" · "}آزمون‌ها: <strong>{sc.view_tests ? "مجاز" : "غیرمجاز"}</strong>
            {" · "}جلسات: <strong>{sc.sessions ? "مجاز" : "غیرمجاز"}</strong>
            {" · "}AI نتایج: <strong>{sc.ai_summary ? "مجاز" : "غیرمجاز"}</strong>
          </p>
        )}
      </div>

      {card.nextSession && (
        <p className="flex items-center gap-1.5 text-[12px] text-body">
          <CalendarClock className="h-3.5 w-3.5 shrink-0 text-steel-deep" aria-hidden="true" />
          جلسه بعدی: <strong className="text-ink">{dateTimeFa(card.nextSession.scheduledAt)}</strong> ({SESSION_MODE_LABEL[card.nextSession.mode]})
        </p>
      )}

      {card.paths.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11.5px] font-bold text-steel-deep">مسیرهای بهبود (آمار مشارکت، نه نتیجه بالینی):</p>
          {card.paths.map((p) => (
            <Link
              key={p.id}
              to={`/pro/clients/${card.relationshipId}/paths/${p.id}`}
              onClick={onNavigate}
              className="flex items-center justify-between gap-2 rounded-xl bg-[var(--c-soft)] px-2.5 py-1.5 text-[12px] hover:bg-cream"
            >
              <span className="truncate font-semibold text-ink">{p.title}</span>
              <span className="shrink-0 text-[11px] text-body">
                {PATH_STATUS_LABEL[p.status]} · {faNum(p.exercisesCompleted)}/{faNum(p.exercisesTotal)}
              </span>
            </Link>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 pt-1">
        <Link to={card.dossierUrl} onClick={onNavigate} className="ds-btn ds-btn--primary ds-btn--sm">
          بازکردن پرونده کامل <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
        {sc?.view_tests && (
          <button type="button" onClick={() => onAction("get_client_test_results", { relationship_id: card.relationshipId })} className="ds-btn ds-btn--secondary ds-btn--sm">
            نتایج آزمون
          </button>
        )}
        {sc?.manage_paths && (
          <button type="button" onClick={() => onAction("list_client_exercises", { relationship_id: card.relationshipId })} className="ds-btn ds-btn--secondary ds-btn--sm">
            تمرین‌ها
          </button>
        )}
        {sc?.sessions && (
          <button type="button" onClick={() => onAction("list_pro_sessions", { relationship_id: card.relationshipId })} className="ds-btn ds-btn--secondary ds-btn--sm">
            جلسات
          </button>
        )}
      </div>
    </div>
  );
}

/** پنجره‌ی گفت‌وگو — در Dock شناور و در صفحات اختصاصی دستیار (کاربر و مشاور) مشترک استفاده می‌شود */
export function AssistantChat({ compact = false }: { compact?: boolean }) {
  const a = useAssistant();
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const { ref: logRef, showJump, jump } = useStickToBottom([a.messages.length, a.busy, a.loadingConversation]);
  const isPro = a.role === "psychologist";

  useEffect(() => {
    if (!a.open && compact) setInput("");
  }, [a.open, compact]);

  const submitText = () => {
    const q = input.trim();
    if (!q || a.busy) return;
    setInput("");
    void a.send(q);
  };

  const quickList = isPro
    ? a.proVerified === false
      ? PRO_UNVERIFIED_QUICK
      : a.selectedClient
        ? PRO_CLIENT_QUICK
        : PRO_QUICK
    : USER_QUICK;

  const renderCard = (card: Card, msgId: string) => {
    if (card.kind === "info") {
      return (
        <div className={cn("space-y-2 rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold leading-6", INFO_CLS[card.tone ?? "neutral"])}>
          <p>{card.text}</p>
          {(card.to || (card.actions && card.actions.length > 0)) && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {card.to && (
                <Link to={card.to} onClick={a.closeOnMobile} className="ds-btn ds-btn--secondary ds-btn--sm">
                  {card.toLabel ?? "بازکردن"}
                </Link>
              )}
              {(card.actions ?? []).map((act) => (
                <button key={act.label} type="button" onClick={() => void a.runAction(act.tool, act.args)} className={actionBtnCls(act.variant)}>
                  {act.label}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (card.kind === "dossier_summary") {
      return <DossierSummaryView card={card} onAction={(tool, args) => void a.runAction(tool, args)} onNavigate={a.closeOnMobile} />;
    }

    if (card.kind === "client_picker") {
      return (
        <div className="space-y-2">
          <p className="text-[13px] font-extrabold text-steel-deep">{card.title}</p>
          <p className="text-[12px] text-body">{card.prompt}</p>
          <ul className="space-y-1.5">
            {card.items.map((it) => (
              <li key={it.relationshipId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--c-soft)] px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-ink">{it.name}</span>
                  {it.subtitle && <span className="block text-[11px] text-body">{it.subtitle}</span>}
                </span>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void a.runAction(card.followUpTool ?? "select_pro_client", { ...(card.followUpArgs ?? {}), relationship_id: it.relationshipId })}
                    className="ds-btn ds-btn--primary ds-btn--sm"
                  >
                    انتخاب
                  </button>
                  <Link to={`/pro/clients/${it.relationshipId}`} onClick={a.closeOnMobile} className="ds-btn ds-btn--secondary ds-btn--sm">
                    پرونده
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    if (card.kind === "path_draft") {
      const isLive = a.activeDraft?.draftId === card.draftId;
      const draft = isLive && a.activeDraft ? a.activeDraft : card.snapshot;
      return (
        <PathDraftCard
          draft={draft}
          editable={isLive}
          compact={compact}
          onChange={a.updateActiveDraftPlan}
          onSaveDraft={() => void a.saveActiveDraft()}
          onRequestPublish={() => void a.requestPublishActiveDraft()}
          onNavigate={a.closeOnMobile}
        />
      );
    }

    if (card.kind === "session_alt_form") {
      return <SessionAltCard card={card} onSubmit={(args) => void a.runAction("propose_alternative_session", args)} />;
    }

    // kind === "list"
    return (
      <div className="w-full">
        <p className="mb-2 text-[12.5px] font-extrabold text-steel-deep">{card.title}</p>
        {card.items.length === 0 ? (
          <p className="rounded-2xl bg-[var(--c-soft)] px-3.5 py-2.5 text-[13px] text-body">{card.empty ?? "موردی یافت نشد."}</p>
        ) : (
          <ul className="space-y-1.5">
            {card.items.map((it, i) => (
              <li key={`${msgId}-${i}`} className="flex flex-wrap items-start justify-between gap-2 rounded-2xl bg-[var(--c-soft)] px-3.5 py-2.5">
                <span className="min-w-0 flex-1 basis-40">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-bold text-ink">{it.title}</span>
                    {it.badge && (
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold", BADGE_CLS[it.badgeTone ?? "neutral"])}>
                        {it.badge}
                      </span>
                    )}
                  </span>
                  {it.subtitle && <span className="line-clamp-2 block text-[12px] text-body">{it.subtitle}</span>}
                  {it.meta && it.meta.length > 0 && (
                    <span className="mt-0.5 block text-[11px] text-fog">{it.meta.join(" · ")}</span>
                  )}
                </span>
                <span className="flex shrink-0 flex-wrap gap-1.5">
                  {it.to && (
                    <Link to={it.to} onClick={a.closeOnMobile} className="ds-btn ds-btn--secondary ds-btn--sm">
                      {it.toLabel ?? "بازکردن"}
                    </Link>
                  )}
                  {(it.actions ?? []).map((act) => (
                    <button key={act.label} type="button" onClick={() => void a.runAction(act.tool, act.args)} className={actionBtnCls(act.variant)}>
                      {act.label}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {card.footerNote && <p className="mt-2 text-[11px] leading-5 text-fog">{card.footerNote}</p>}
      </div>
    );
  };

  return (
    <div className="ds-chat">
      <ProContextBar />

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
                <div className={cn("w-full max-w-[96%] self-end rounded-3xl border p-3.5", m.confirm.danger ? "border-rose-200 bg-[#fff6f5]" : "border-amber-200 bg-[#fffaf0]")}>
                  <p className={cn("mb-1.5 flex items-center gap-1.5 text-[13px] font-extrabold", m.confirm.danger ? "text-[#a33a34]" : "text-[#8a5a14]")}>
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {m.confirm.title ?? "تأیید عملیات حساس"}
                  </p>
                  <ul className="mb-2 space-y-0.5 text-[12.5px] text-ink">
                    {m.confirm.lines.map((l, i) => (
                      <li key={i}>• {l}</li>
                    ))}
                  </ul>
                  {m.confirm.expectedOutcome && (
                    <p className="mb-3 rounded-xl bg-white/75 px-2.5 py-1.5 text-[11.5px] leading-5 text-body">
                      نتیجه مورد انتظار: {m.confirm.expectedOutcome}
                    </p>
                  )}
                  {m.confirm.state === "pending" ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={m.confirm.busy}
                        onClick={() => void a.confirmAction(m.id, true)}
                        className={cn("ds-btn ds-btn--sm disabled:opacity-60", m.confirm.danger ? "ds-btn--primary !bg-[#a33a34]" : "ds-btn--primary")}
                      >
                        {m.confirm.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                        {m.confirm.busy ? "در حال انجام…" : "تأیید و انجام"}
                      </button>
                      <button type="button" disabled={m.confirm.busy} onClick={() => void a.confirmAction(m.id, false)} className="ds-btn ds-btn--secondary ds-btn--sm disabled:opacity-60">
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
              {m.card && (
                <div className="ds-anim-rise w-full max-w-[96%] self-end rounded-3xl border border-[var(--c-line)] bg-white p-3 shadow-[var(--ds-shadow-sm)]">
                  {renderCard(m.card, m.id)}
                </div>
              )}
            </div>
          ))
        )}
        {a.busy && (
          <div className="ds-bubble ds-bubble--assistant flex items-center gap-2" role="status" aria-label={a.activeOperation ?? "دستیار در حال پاسخ"}>
            <span className="ds-typing">
              <i />
              <i />
              <i />
            </span>
            {a.activeOperation && <span className="text-[12px] text-body">{a.activeOperation}</span>}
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
            {(a.messages.length <= 1 || isPro) && !a.loadingConversation && (
              <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto pb-0.5" aria-label="پیشنهادهای سریع">
                {quickList.map((q) => (
                  <button key={q} type="button" disabled={a.busy} onClick={() => void a.send(q)} className="chip !min-h-8 shrink-0 text-[11.5px] disabled:opacity-60">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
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
              placeholder={isPro ? t("assistant.proPlaceholder") : t("assistant.placeholder")}
              busy={a.busy}
              ariaLabel={t("assistant.send")}
            />
          </>
        )}
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] leading-5 text-fog">
          <Radio className={cn("h-3 w-3 shrink-0", a.status === "connected" ? "text-[#2f8d7c]" : "text-fog")} aria-hidden="true" />
          <span className="truncate">
            {a.isGuest
              ? "حالت مهمان · دستیار تشخیص یا درمان ارائه نمی‌دهد"
              : isPro
                ? `${assistantStatusText(a.status, a.statusMsg)} · تصمیم درمانی و انتشار برنامه فقط با تأیید متخصص`
                : `${assistantStatusText(a.status, a.statusMsg)} · دستیار تشخیص یا درمان ارائه نمی‌دهد · اورژانس ۱۱۵ و ۱۲۳`}
          </span>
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
