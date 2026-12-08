import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Bot, CheckCircle2, Loader2, Radio, Send, ShieldAlert, Sparkles, Square, Volume2, VolumeX } from "lucide-react";
import { LiveAssistant, type LiveStatus, type LiveToolCall } from "./liveSession";
import { PAGE_ROUTES, SENSITIVE_TOOLS, describeSensitive, runTool, type Card } from "./tools";
import { cn } from "../utils/cn";

interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  card?: Card;
  confirm?: { tool: string; args: Record<string, unknown>; lines: string[]; state: "pending" | "done" | "rejected" | "error"; fromModel: boolean; error?: string };
}

const QUICK = ["آزمون‌های استرس را نشان بده", "نتایج آزمون‌های من", "متخصصان اضطراب", "جلسات من", "تمرین‌های امروز من", "مقاله درباره‌ی خواب"];

/** مسیرهای قطعی (بدون مدل) — ابتدا اجرا می‌شوند */
function deterministicIntent(q: string): { tool: string; args: Record<string, unknown> } | null {
  const t = q.trim();
  const strip = (re: RegExp) => t.replace(re, " ").replace(/\s+/g, " ").trim();
  if (/^(باز ?کن|برو به|صفحه‌ی?)\s/.test(t)) {
    const map: Array<[RegExp, string]> = [[/آزمون/, "tests"], [/کتابخانه/, "library"], [/مقاله/, "articles"], [/کتاب/, "books"], [/متخصص|مشاور/, "psychologists"], [/جلسه/, "sessions"], [/پیام/, "messages"], [/پرونده/, "dossier"], [/مسیر|رشد/, "growth"], [/پروفایل|تنظیمات|حساب/, "profile"], [/پشتیبانی/, "support"], [/داشبورد/, "dashboard"]];
    const hit = map.find(([re]) => re.test(t));
    if (hit) return { tool: "open_page", args: { page: hit[1] } };
  }
  if (/نتایج? (آزمون|تست)(‌|\s)?(های)? ?من|نتیجه‌ی? من/.test(t)) return { tool: "my_test_results", args: {} };
  if (/جلسات? من|جلسه‌های من|نوبت‌های من/.test(t)) return { tool: "my_sessions", args: {} };
  if (/زمان(‌|\s)?(های)? ?(آزاد|خالی)/.test(t)) return { tool: "available_slots", args: {} };
  if (/تمرین(‌|\s)?(های)? ?(امروز|فعال)|فعالیت(‌|\s)?(های)? ?امروز/.test(t)) return { tool: "active_exercises", args: {} };
  if (/مسیر رشد|پیشرفت من|برنامه‌ی? (فعال|من)/.test(t)) return { tool: "growth_overview", args: {} };
  if (/^(آزمون|تست)|آزمون(‌|\s)?(های)?\s.*(نشان|بیاور|معرفی|پیدا)/.test(t)) return { tool: "search_tests", args: { query: strip(/آزمون(‌|\s)?(های)?|تست|را|نشان بده|معرفی کن|پیدا کن|بیاور/g) } };
  if (/^(متخصص|روان‌?شناس|مشاور)(ان|ین|‌ها)?\s?/.test(t)) return { tool: "search_psychologists", args: { query: strip(/متخصص(ان)?|روان‌?شناس(ان)?|مشاور(ان|ین)?|را|نشان بده|پیدا کن|معرفی کن/g) } };
  if (/^مقاله/.test(t)) return { tool: "search_articles", args: { query: strip(/مقاله(‌|\s)?(های)?|درباره‌ی?|را|نشان بده|پیدا کن/g) } };
  if (/^کتاب/.test(t)) return { tool: "search_books", args: { query: strip(/کتاب(‌|\s)?(های)?|درباره‌ی?|را|نشان بده|پیدا کن/g) } };
  return null;
}

const STATUS_FA: Record<LiveStatus, string> = {
  idle: "آماده — جلسه‌ی زنده با اولین پرسش آزاد آغاز می‌شود",
  connecting: "در حال ایجاد جلسه‌ی امن Gemini Live…",
  connected: "اتصال زنده به Gemini Live برقرار است",
  reconnecting: "بازیابی اتصال…",
  closed: "جلسه بسته شد",
  queued: "ظرفیت دستیار تکمیل است؛ درخواست در صف قرار گرفت",
  error: "خطا در اتصال",
};

export function AssistantPage() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMsg[]>([
    { id: "welcome", role: "assistant", text: "سلام! من دستیار هوشمند آریاسازه‌ام. آزمون، مقاله، کتاب و متخصص واقعی را از سایت پیدا می‌کنم، نتایج، تمرین‌ها و جلساتتان را نشان می‌دهم و در رزرو یا لغو جلسه کمک می‌کنم. برای هر عملیات حساس، اول جزئیات را نشان می‌دهم و تأیید شما را می‌گیرم." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState(false);
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const liveRef = useRef<LiveAssistant | null>(null);
  const currentAssistant = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const nid = () => `m-${Date.now()}-${++seq.current}`;

  const push = useCallback((m: ChatMsg) => setMessages((prev) => [...prev, m]), []);
  const patch = useCallback((id: string, p: Partial<ChatMsg>) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...p } : m))), []);

  const handleToolCalls = useCallback(async (calls: LiveToolCall[]) => {
    const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
    for (const c of calls) {
      if (SENSITIVE_TOOLS.has(c.name)) {
        push({ id: nid(), role: "system", text: "", confirm: { tool: c.name, args: c.args, lines: describeSensitive(c.name, c.args), state: "pending", fromModel: true } });
        responses.push({ id: c.id, name: c.name, response: { status: "awaiting_user_confirmation", message: "کارت تأیید به کاربر نمایش داده شد؛ تا تأیید کاربر عملیات انجام نشده است." } });
        continue;
      }
      try {
        const out = await runTool(c.name, c.args);
        if (out.card) push({ id: nid(), role: "system", text: "", card: out.card });
        responses.push({ id: c.id, name: c.name, response: out.data });
        if (out.navigate) window.setTimeout(() => navigate(out.navigate!), 900);
      } catch (e) {
        responses.push({ id: c.id, name: c.name, response: { error: e instanceof Error ? e.message : "tool_failed" } });
      }
    }
    liveRef.current?.sendToolResponses(responses);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, push]);

  useEffect(() => {
    const live = new LiveAssistant({
      onStatus: (st, msg) => {
        setStatus(st);
        setStatusMsg(msg ?? null);
        if (st === "error" || st === "queued" || st === "closed") setBusy(false);
      },
      onTextDelta: (delta) => {
        setBusy(false);
        if (!currentAssistant.current) {
          const id = nid();
          currentAssistant.current = id;
          setMessages((prev) => [...prev, { id, role: "assistant", text: delta }]);
        } else {
          const id = currentAssistant.current;
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: m.text + delta } : m)));
        }
      },
      onTurnComplete: () => {
        currentAssistant.current = null;
        setBusy(false);
      },
      onInterrupted: () => {
        currentAssistant.current = null;
      },
      onToolCall: (calls) => void handleToolCalls(calls),
    });
    liveRef.current = live;
    return () => {
      void live.close();
      liveRef.current = null;
    };
  }, [handleToolCalls]);

  useEffect(() => {
    liveRef.current?.setVoice(voice);
  }, [voice]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  const runDeterministic = async (tool: string, args: Record<string, unknown>) => {
    if (SENSITIVE_TOOLS.has(tool)) {
      push({ id: nid(), role: "system", text: "", confirm: { tool, args, lines: describeSensitive(tool, args), state: "pending", fromModel: false } });
      return;
    }
    try {
      const out = await runTool(tool, args);
      if (out.navigate) {
        const label = tool === "open_page" ? PAGE_ROUTES[String(args.page)]?.label : "صفحه‌ی آزمون";
        push({ id: nid(), role: "assistant", text: `در حال بازکردن ${label ?? "صفحه"}…` });
        window.setTimeout(() => navigate(out.navigate!), 600);
        return;
      }
      push({ id: nid(), role: "system", text: "", card: out.card ?? { kind: "info", text: "نتیجه‌ای یافت نشد." } });
    } catch (e) {
      push({ id: nid(), role: "assistant", text: e instanceof Error ? e.message : "اجرای درخواست ناموفق بود." });
    }
  };

  const confirmAction = async (msgId: string, accept: boolean) => {
    const msg = messages.find((m) => m.id === msgId);
    if (!msg?.confirm) return;
    const c = msg.confirm;
    if (!accept) {
      patch(msgId, { confirm: { ...c, state: "rejected" } });
      if (c.fromModel) void liveRef.current?.sendText(`[پیام سیستمی] کاربر عملیات ${c.tool} را رد کرد؛ انجام نشد.`);
      return;
    }
    try {
      const out = await runTool(c.tool, c.args);
      patch(msgId, { confirm: { ...c, state: "done" }, card: out.card });
      if (c.fromModel) void liveRef.current?.sendText(`[پیام سیستمی] کاربر عملیات ${c.tool} را تأیید کرد و با موفقیت انجام شد.`);
    } catch (e) {
      const err = e instanceof Error ? e.message : "انجام عملیات ناموفق بود.";
      patch(msgId, { confirm: { ...c, state: "error", error: err } });
      if (c.fromModel) void liveRef.current?.sendText(`[پیام سیستمی] عملیات ${c.tool} پس از تأیید کاربر ناموفق بود: ${err}`);
    }
  };

  const handle = async (e: FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || busy) return;
    setInput("");
    push({ id: nid(), role: "user", text: q });
    const intent = deterministicIntent(q);
    if (intent) {
      await runDeterministic(intent.tool, intent.args);
      return;
    }
    setBusy(true);
    currentAssistant.current = null;
    const ok = await liveRef.current?.sendText(q);
    if (!ok) setBusy(false);
  };

  const renderCard = (card: Card, msgId: string) => {
    if (card.kind === "info") return <p className="rounded-2xl bg-cream px-4 py-2.5 text-[14px] font-semibold text-ink">{card.text}</p>;
    return (
      <div className="w-full">
        <p className="mb-2 text-[13px] font-extrabold text-steel-deep">{card.title}</p>
        {card.items.length === 0 ? (
          <p className="rounded-2xl bg-cream px-4 py-2.5 text-[13.5px] text-body">{card.empty ?? "موردی یافت نشد."}</p>
        ) : (
          <ul className="space-y-2">
            {card.items.map((it, i) => (
              <li key={`${msgId}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-bold text-ink">{it.title}</span>
                  {it.subtitle && <span className="line-clamp-1 block text-[12.5px] text-body">{it.subtitle}</span>}
                </span>
                <span className="flex shrink-0 flex-wrap gap-1.5">
                  {it.to && <Link to={it.to} className="btn-secondary min-h-9 px-3.5 text-[12.5px]">بازکردن</Link>}
                  {(it.actions ?? []).map((a) => (
                    <button key={a.label} type="button" onClick={() => void runDeterministic(a.tool, a.args)} className="btn-primary min-h-9 px-3.5 text-[12.5px]">{a.label}</button>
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
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">دستیار هوشمند آریاسازه · Gemini Live</p>
          <h1 className="section-title">گفت‌وگو و انجام کارهای واقعی سایت</h1>
          <p className="mt-1 text-[13.5px] leading-7 text-body">پاسخ همیشه متنی نمایش داده می‌شود؛ پخش صدای واقعی Gemini اختیاری است. این دستیار تشخیص یا درمان ارائه نمی‌دهد.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setVoice((v) => !v)} aria-pressed={voice} className="btn-secondary min-h-10 px-4 text-[13px]" title="پخش صدای پاسخ‌ها">
            {voice ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{voice ? "صدا روشن" : "صدا خاموش"}
          </button>
          {voice && (
            <button type="button" onClick={() => liveRef.current?.stopAudio()} className="btn-secondary min-h-10 px-3 text-[13px]" title="توقف پخش" aria-label="توقف پخش صدا">
              <Square className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      <p className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold", status === "connected" ? "bg-[#e7f5f0] text-[#256b5e]" : status === "error" || status === "queued" ? "bg-[#fdf3e0] text-[#8a5a14]" : "bg-white/80 text-body")} aria-live="polite">
        <Radio className="h-3.5 w-3.5" />{statusMsg ?? STATUS_FA[status]}
      </p>

      <div className="card-glass flex min-h-[26rem] flex-col gap-4 p-4 sm:p-5" role="log" aria-label="گفت‌وگو با دستیار هوشمند">
        {messages.map((m) => (
          <div key={m.id} className={cn("flex max-w-[92%] flex-col gap-1.5", m.role === "user" ? "self-start" : "self-end")}>
            {m.role !== "system" && (
              <span className="flex items-center gap-1.5 text-[12px] font-bold text-body">{m.role === "user" ? "شما" : <><Bot className="h-3.5 w-3.5 text-steel" />دستیار</>}</span>
            )}
            {m.text && (
              <div className={cn("whitespace-pre-wrap rounded-3xl px-4 py-3 text-[14.5px] leading-8 [overflow-wrap:anywhere]", m.role === "user" ? "bg-ink text-white shadow-soft" : "border border-ink/8 bg-white text-ink shadow-chip")}>{m.text}</div>
            )}
            {m.confirm && (
              <div className="rounded-3xl border border-amber-200 bg-[#fffaf0] p-4">
                <p className="mb-1.5 flex items-center gap-1.5 text-[13.5px] font-extrabold text-[#8a5a14]"><ShieldAlert className="h-4 w-4" />تأیید عملیات حساس</p>
                <ul className="mb-3 space-y-0.5 text-[13.5px] text-ink">{m.confirm.lines.map((l) => <li key={l}>• {l}</li>)}</ul>
                {m.confirm.state === "pending" ? (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void confirmAction(m.id, true)} className="btn-primary min-h-10 px-5 text-[13px]">تأیید و انجام</button>
                    <button type="button" onClick={() => void confirmAction(m.id, false)} className="btn-secondary min-h-10 px-4 text-[13px]">انصراف</button>
                  </div>
                ) : (
                  <p className={cn("flex items-center gap-1.5 text-[13px] font-bold", m.confirm.state === "done" ? "text-[#256b5e]" : m.confirm.state === "error" ? "text-[#a33a34]" : "text-body")}>
                    {m.confirm.state === "done" ? <><CheckCircle2 className="h-4 w-4" />انجام شد</> : m.confirm.state === "error" ? m.confirm.error : "لغو شد"}
                  </p>
                )}
              </div>
            )}
            {m.card && <div className="rounded-3xl border border-ink/8 bg-white p-3.5 shadow-chip">{renderCard(m.card, m.id)}</div>}
          </div>
        ))}
        {busy && <p className="flex items-center gap-2 self-end text-[14px] text-body" role="status"><Loader2 className="h-4 w-4 animate-spin" />دستیار در حال پاسخ…</p>}
        <div ref={endRef} />
      </div>

      <div className="flex flex-wrap gap-1.5" aria-label="پیشنهادهای سریع">
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => setInput(q)} className="chip !min-h-9 text-[12.5px]"><Sparkles className="h-3.5 w-3.5" />{q}</button>
        ))}
      </div>

      <form onSubmit={handle} className="flex items-end gap-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void handle(e); } }}
          rows={2}
          maxLength={2000}
          placeholder="بپرسید… مثلاً: متخصصان اضطراب"
          className="input min-h-14 flex-1 py-3 leading-7"
          aria-label="پیام به دستیار هوشمند"
        />
        <button type="submit" disabled={busy || !input.trim()} className="btn-primary h-14 w-14 shrink-0 !px-0 disabled:opacity-60" aria-label="ارسال">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
        </button>
      </form>
      <p className="flex flex-wrap items-center gap-1 text-[12px] leading-6 text-fog">
        در شرایط اضطراری با اورژانس ۱۱۵ یا اورژانس اجتماعی ۱۲۳ تماس بگیرید.
        <Link to="/account/sessions" className="inline-flex items-center gap-0.5 font-bold text-steel">مدیریت مستقیم جلسات <ArrowLeft className="h-3 w-3" /></Link>
      </p>
    </div>
  );
}
