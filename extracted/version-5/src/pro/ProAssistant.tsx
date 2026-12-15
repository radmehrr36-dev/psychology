import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { History, Loader2, MessageSquareText, Sparkles, Square, Volume2, VolumeX, Wand2 } from "lucide-react";
import { AssistantChat, AssistantHistory } from "../assistant/AssistantChat";
import { useAssistant } from "../assistant/AssistantProvider";
import { PathDraftCard } from "../assistant/PathDraftCard";
import { proRpc, type ClientSummary } from "./api";
import { ProCard, ProNotice, ProSpinner } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";
import { cn } from "../utils/cn";

/**
 * صفحه‌ی اختصاصی دستیار مشاور — رابط تمام‌صفحه روی همان AssistantProvider واحد (بدون Session یا منطق تکراری).
 * شامل دو نما:
 *  ۱) گفت‌وگوی هوشمند (همان مکالمه، تاریخچه، مراجع فعال و پیش‌نویس دستیار شناور)
 *  ۲) طراح مستقیم برنامه (حفظ فرم ساختاریافته‌ی قبلی، متصل به همان ابزار generate_improvement_path و PathDraftCard)
 */
export function ProAssistantPage() {
  const { row, loading: gateLoading } = usePsychologistProfile();
  const a = useAssistant();
  const verified = row?.verification_status === "verified";

  const [mode, setMode] = useState<"chat" | "planner">("chat");
  const [showHistory, setShowHistory] = useState(false);

  // وضعیت فرم طراح مستقیم (فقط وقتی تب planner باز است مراجعان را می‌خواند)
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [relId, setRelId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [consent, setConsent] = useState<{ status: string; scopes: Record<string, boolean> | null } | null>(null);
  const [consentLoading, setConsentLoading] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [plannerMsgCount, setPlannerMsgCount] = useState<number | null>(null);

  const plannerFeedback =
    plannerMsgCount !== null && a.messages.length > plannerMsgCount
      ? [...a.messages.slice(plannerMsgCount)].reverse().find((m) => m.card?.kind === "info")?.card
      : null;

  // همگام‌سازی مراجع انتخاب‌شده‌ی دستیار با فرم طراح مستقیم
  useEffect(() => {
    if (a.selectedClient?.relationshipId) {
      setRelId(a.selectedClient.relationshipId);
    }
  }, [a.selectedClient?.relationshipId]);

  const loadClients = useCallback(async () => {
    if (!verified || clientsLoaded) return;
    const res = await proRpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "active" });
    if (!res.error) {
      setClients(res.data ?? []);
      setRelId((cur) => cur || a.selectedClient?.relationshipId || res.data?.[0]?.id || "");
    }
    setClientsLoaded(true);
  }, [verified, clientsLoaded, a.selectedClient?.relationshipId]);

  useEffect(() => {
    if (!gateLoading && mode === "planner") void loadClients();
  }, [gateLoading, mode, loadClients]);

  useEffect(() => {
    if (mode !== "planner" || !relId) return;
    let cancelled = false;
    setConsentLoading(true);
    void proRpc<{ relationship: { status: string }; consent: { scopes: Record<string, boolean> } | null }>("pro_client_dossier", { p_relationship_id: relId }).then((r) => {
      if (cancelled) return;
      setConsentLoading(false);
      if (r.error || !r.data) return setConsent(null);
      setConsent({ status: r.data.relationship.status, scopes: r.data.consent?.scopes ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [mode, relId]);

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!relId) return setFormErr("ابتدا مراجع را انتخاب کنید.");
    if (prompt.trim().length < 10) return setFormErr("درخواست را کامل‌تر بنویسید (حداقل ۱۰ حرف).");
    setPlannerMsgCount(a.messages.length);
    await a.runAction("generate_improvement_path", { relationship_id: relId, prompt: prompt.trim() });
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">دستیار هوشمند مشاور</p>
          <h1 className="text-[1.6rem] font-extrabold leading-tight text-ink">گفت‌وگوی یکپارچه و طراحی برنامه بهبود</h1>
          <p className="mt-1 max-w-3xl text-[13.5px] leading-7 text-body">
            این صفحه همان نشست دستیار شناور شما در تمام صفحات پنل است؛ مدیریت مراجعان، جلسات، پرونده، تمرین‌ها و طراحی پیش‌نویس برنامه در یک فضا انجام می‌شود و هیچ برنامه‌ای بدون تأیید صریح شما منتشر نمی‌شود.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-full border border-[var(--c-line)] bg-white/80 p-1" role="tablist" aria-label="حالت دستیار مشاور">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "chat"}
              onClick={() => setMode("chat")}
              className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition-colors", mode === "chat" ? "bg-steel-deep text-white" : "text-body hover:text-ink")}
            >
              <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              گفت‌وگو
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "planner"}
              onClick={() => setMode("planner")}
              className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition-colors", mode === "planner" ? "bg-steel-deep text-white" : "text-body hover:text-ink")}
            >
              <Wand2 className="h-4 w-4" aria-hidden="true" />
              طراح مستقیم برنامه
            </button>
          </div>
          {mode === "chat" && (
            <>
              <button type="button" onClick={() => setShowHistory((v) => !v)} aria-pressed={showHistory} className="ds-btn ds-btn--secondary ds-btn--sm lg:hidden">
                <History className="h-4 w-4" aria-hidden="true" />
                تاریخچه
              </button>
              <button type="button" onClick={() => a.setVoice(!a.voice)} aria-pressed={a.voice} className="ds-btn ds-btn--secondary ds-btn--sm" title="پخش صدای واقعی Gemini">
                {a.voice ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
                {a.voice ? "صدا روشن" : "صدا خاموش"}
              </button>
              {a.voice && (
                <button type="button" onClick={a.stopAudio} className="ds-btn ds-btn--secondary ds-btn--sm ds-btn--icon" aria-label="توقف پخش صدا">
                  <Square className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {mode === "chat" ? (
        <div className="grid gap-4 lg:grid-cols-12" data-assistant-section="pro.assistant.chat">
          <aside className={cn("ds-card max-h-[60dvh] overflow-y-auto p-3 lg:col-span-4 lg:block lg:max-h-[min(46rem,calc(100dvh-13rem))] xl:col-span-3", showHistory ? "block" : "hidden")} aria-label="تاریخچه‌ی مکالمات">
            <AssistantHistory onPicked={() => setShowHistory(false)} />
          </aside>
          <section className="ds-card flex h-[min(46rem,calc(100dvh-15rem))] min-h-[26rem] flex-col overflow-hidden lg:col-span-8 lg:h-[min(46rem,calc(100dvh-13rem))] xl:col-span-9" aria-label="گفت‌وگوی دستیار مشاور">
            <AssistantChat />
          </section>
        </div>
      ) : (
        <div className="space-y-5" data-assistant-section="pro.assistant.planner">
          {formErr && <ProNotice tone="error">{formErr}</ProNotice>}
          {plannerFeedback && plannerFeedback.kind === "info" && (
            <ProNotice tone={plannerFeedback.tone === "ok" ? "ok" : plannerFeedback.tone === "error" ? "error" : "info"}>
              {plannerFeedback.text}
            </ProNotice>
          )}
          {!clientsLoaded ? (
            <ProSpinner label="دریافت مراجعان فعال…" />
          ) : clients.length === 0 ? (
            <ProCard className="py-10 text-center">
              <p className="font-bold text-ink">مراجع فعالی ندارید</p>
              <Link to="/pro/clients" className="btn-secondary mt-3 min-h-10 px-5 text-[13.5px]">مدیریت مراجعان</Link>
            </ProCard>
          ) : (
            <ProCard>
              <form onSubmit={generate} className="space-y-3">
                <label className="block max-w-md">
                  <span className="mb-1 block text-[13px] font-bold text-ink">مراجع *</span>
                  <select value={relId} onChange={(e) => setRelId(e.target.value)} className="input-field w-full">
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.client_name}</option>)}
                  </select>
                </label>
                <div className="rounded-2xl bg-cream px-4 py-3 text-[13px] leading-7 text-body" aria-live="polite">
                  {consentLoading ? "بررسی ارتباط و رضایت مراجع…" : !consent ? (
                    <span className="font-bold text-[#a33a34]">دسترسی به پرونده‌ی این مراجع ممکن نیست؛ ارتباط یا رضایت معتبر وجود ندارد.</span>
                  ) : (
                    <>
                      <span className="font-bold text-ink">وضعیت ارتباط: </span>{consent.status === "active" ? "فعال" : consent.status}
                      {" · "}<span className="font-bold text-ink">طراحی مسیر: </span>{consent.scopes?.manage_paths ? "مجاز" : "غیرمجاز"}
                      {" · "}<span className="font-bold text-ink">استفاده‌ی AI از نتایج آزمون: </span>
                      {consent.scopes?.ai_summary && consent.scopes?.view_tests ? "مجاز (فقط نتایج مجاز و بدون نام)" : "غیرمجاز — فقط متن درخواست شما برای AI ارسال می‌شود"}
                    </>
                  )}
                </div>
                <label className="block">
                  <span className="mb-1 block text-[13px] font-bold text-ink">درخواست شما به زبان طبیعی *</span>
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    rows={4}
                    maxLength={2000}
                    placeholder="مثلاً: برای این مراجع یک برنامه ده‌روزه طراحی کن که روی مدیریت استرس و بهبود کیفیت خواب تمرکز داشته باشد؛ تمرین‌ها کوتاه باشند و هر روز بیشتر از پانزده دقیقه زمان نگیرند."
                    className="input-field w-full py-3 leading-7"
                  />
                </label>
                <button
                  type="submit"
                  disabled={a.busy || !consent || consent.status !== "active" || !consent.scopes?.manage_paths}
                  className="btn-primary min-h-11 bg-steel-deep px-6 text-[14px] hover:bg-steel disabled:opacity-60"
                >
                  {a.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  تولید پیش‌نویس برنامه
                </button>
              </form>
            </ProCard>
          )}

          {a.activeDraft && (
            <ProCard>
              <PathDraftCard
                draft={a.activeDraft}
                editable={true}
                onChange={a.updateActiveDraftPlan}
                onSaveDraft={() => void a.saveActiveDraft()}
                onRequestPublish={() => {
                  setMode("chat");
                  void a.requestPublishActiveDraft();
                }}
              />
            </ProCard>
          )}
        </div>
      )}
    </div>
  );
}
