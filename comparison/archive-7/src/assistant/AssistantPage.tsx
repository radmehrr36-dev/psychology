import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Bot, Loader2, Send, Sparkles, Volume2, VolumeX } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import { invokeAi } from "../lib/ai";
import { proRpc, type ClientCareOverview } from "../pro/api";
import { cn } from "../utils/cn";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  text: string;
  card?: ReactNode;
  model?: string;
  queued?: boolean;
}

const QUICK = ["یک آزمون استرس معرفی کن", "متخصص اضطراب پیدا کن", "جلسات آینده‌ی من", "برنامه‌های فعال من", "مقاله درباره‌ی خواب", "چطور نوبت رزرو کنم؟"];

export function AssistantPage() {
  const { session } = useAuth();
  const { tests } = useSiteData();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMsg[]>([
    { id: "welcome", role: "assistant", text: "سلام! من دستیار هوشمند آریاسازه‌ام (Gemini Live). می‌توانم آزمون پیدا کنم، مقاله و کتاب معرفی کنم، متخصص مناسب را جست‌وجو کنم، وضعیت جلسات و برنامه‌هایتان را بررسی کنم و شما را در سایت راهنمایی کنم. هر عملی را با دکمه‌ی مشخص انجام می‌دهم و برای کارهای حساس ابتدا تأیید می‌گیرم." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const idSeq = useRef(0);
  const nid = () => `m-${Date.now()}-${++idSeq.current}`;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  const speak = (text: string) => {
    if (!voice || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 600));
      u.lang = "fa-IR";
      window.speechSynthesis.speak(u);
    } catch {
      /* نادیده */
    }
  };

  const push = (m: ChatMsg) => setMessages((prev) => [...prev, m]);

  async function toolSearchTests(q: string): Promise<ChatMsg | null> {
    const words = q.replace(/آزمون|تست|معرفی|پیدا|کن|را|یک/g, " ").trim().split(/\s+/).filter((w) => w.length > 1);
    const scored = tests.map((t) => {
      const hay = `${t.title} ${t.description ?? ""}`;
      const score = words.reduce((s, w) => s + (hay.includes(w) ? 2 : 0), 0);
      return { t, score };
    });
    const hits = scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
    const list = (hits.length > 0 ? hits.map((x) => x.t) : tests.slice(0, 5)).slice(0, 5);
    if (list.length === 0) return null;
    return {
      id: nid(),
      role: "assistant",
      text: hits.length > 0 ? `این آزمون‌ها با درخواست شما مرتبط‌اند:` : `این آزمون‌های فعال سایت هستند:`,
      card: (
        <ul className="mt-2 space-y-2">
          {list.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5">
              <span className="text-[14px] font-bold text-ink">{t.title}</span>
              <span className="flex gap-1.5">
                <Link to={`/tests/${t.slug}`} className="btn-secondary min-h-9 px-3.5 text-[12.5px]">جزئیات</Link>
                <Link to={session ? `/tests/${t.slug}/take` : `/login?next=${encodeURIComponent(`/tests/${t.slug}/take`)}`} className="btn-primary min-h-9 px-3.5 text-[12.5px]">شروع آزمون</Link>
              </span>
            </li>
          ))}
        </ul>
      ),
    };
  }

  async function toolLibrary(q: string): Promise<ChatMsg | null> {
    if (!supabase) return null;
    const isBook = /کتاب/.test(q);
    const isMag = /مجله/.test(q);
    const kw = q.replace(/مقاله|کتاب|مجله|درباره|معرفی|پیدا|کن|را|یک|های/g, " ").trim().split(/\s+/).filter((w) => w.length > 1).slice(0, 3);
    const like = kw.length > 0 ? `%${kw[0]}%` : "%";
    const table = isBook ? "books" : isMag ? "magazines" : "articles";
    const base = `/\/${table}/`;
    void base;
    const { data } = await supabase.from(table).select("slug,title,excerpt,description").eq("status", "published").ilike("title", like).limit(5);
    const rows = ((data ?? []) as Array<{ slug: string; title: string; excerpt?: string | null; description?: string | null }>);
    if (rows.length === 0) {
      return { id: nid(), role: "assistant", text: "مورد دقیقی با این عنوان پیدا نکردم؛ از کتابخانه می‌توانید همه‌ی منابع را جست‌وجو کنید.", card: <Link to="/library" className="btn-secondary mt-2 min-h-10 px-5 text-[13.5px]">بازکردن کتابخانه <ArrowLeft className="h-4 w-4" /></Link> };
    }
    const prefix = isBook ? "/books/" : isMag ? "/magazines/" : "/articles/";
    return {
      id: nid(),
      role: "assistant",
      text: "این منابع مرتبط را پیدا کردم:",
      card: (
        <ul className="mt-2 space-y-2">
          {rows.map((r) => (
            <li key={r.slug} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5">
              <span className="min-w-0"><span className="block truncate text-[14px] font-bold text-ink">{r.title}</span><span className="line-clamp-1 block text-[12.5px] text-body">{r.excerpt ?? r.description ?? ""}</span></span>
              <Link to={`${prefix}${r.slug}`} className="btn-secondary min-h-9 shrink-0 px-3.5 text-[12.5px]">مشاهده</Link>
            </li>
          ))}
        </ul>
      ),
    };
  }

  async function toolPsychologists(q: string): Promise<ChatMsg | null> {
    if (!supabase) return null;
    const kw = q.replace(/متخصص|روانشناس|روان‌شناس|مشاور|اضطراب|افسردگی|پیدا|معرفی|کن|را|یک|خوب|بهترین/g, " ").trim().split(/\s+/).filter((w) => w.length > 1).slice(0, 2);
    let query = supabase.from("psychologists").select("id,display_name,title,specialties,avatar_url").eq("is_active", true).eq("verification_status", "verified").limit(6);
    if (kw.length > 0) query = query.or(`display_name.ilike.%${kw[0]}%,title.ilike.%${kw[0]}%`);
    const { data } = await query;
    const rows = (data ?? []) as Array<{ id: string; display_name: string; title: string | null; specialties?: string[] | null; avatar_url: string | null }>;
    // امتیاز میانگین هر متخصص (معتبر و واقعی)
    const withRating = await Promise.all(
      rows.map(async (r) => {
        const { data: rating } = await supabase!.rpc("psychologist_public_rating", { p_psychologist_id: r.id });
        return { ...r, rating: (rating as { avg?: number; count?: number } | null) ?? null };
      })
    );
    if (withRating.length === 0) return { id: nid(), role: "assistant", text: "در حال حاضر متخصص تأییدشده‌ای یافت نشد." };
    return {
      id: nid(),
      role: "assistant",
      text: "این متخصصان تأییدشده را بررسی کردم (امتیازها از جلسات واقعی محاسبه می‌شوند):",
      card: (
        <ul className="mt-2 space-y-2">
          {withRating.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5">
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-bold text-ink">{r.display_name}{r.title ? ` · ${r.title}` : ""}</span>
                <span className="block text-[12.5px] text-body">
                  {(r.specialties ?? []).slice(0, 3).join("، ")}{r.rating && Number(r.rating.count ?? 0) > 0 ? ` · امتیاز ${Number(r.rating.avg).toLocaleString("fa-IR")} از ${Number(r.rating.count).toLocaleString("fa-IR")} نظر` : " · بدون نظر ثبت‌شده"}
                </span>
              </span>
              <span className="flex shrink-0 gap-1.5">
                <Link to="/psychologists" className="btn-secondary min-h-9 px-3.5 text-[12.5px]">پروفایل</Link>
                <Link to="/account/counselor" className="btn-primary min-h-9 px-3.5 text-[12.5px]">رزرو جلسه</Link>
              </span>
            </li>
          ))}
        </ul>
      ),
    };
  }

  async function toolSessions(): Promise<ChatMsg> {
    const res = await proRpc<ClientCareOverview>("client_care_overview");
    if (res.error || !res.data) return { id: nid(), role: "assistant", text: `بررسی جلسات ناموفق بود: ${res.error ?? "خطای اتصال"}` };
    const upcoming = res.data.sessions.filter((s) => ["requested", "confirmed"].includes(s.status)).slice(0, 5);
    if (upcoming.length === 0) {
      return { id: nid(), role: "assistant", text: "جلسه‌ی آینده‌ای ندارید. می‌خواهید نوبت جدید رزرو کنید؟", card: <Link to="/account/sessions" className="btn-primary mt-2 min-h-10 px-5 text-[13.5px]">رفتن به بخش جلسات <ArrowLeft className="h-4 w-4" /></Link> };
    }
    return {
      id: nid(),
      role: "assistant",
      text: "جلسات آینده‌ی شما:",
      card: (
        <ul className="mt-2 space-y-2">
          {upcoming.map((s) => (
            <li key={s.id} className="rounded-2xl bg-cream px-4 py-2.5 text-[13.5px]"><strong className="text-ink">{s.title}</strong> — {new Date(s.scheduled_at).toLocaleString("fa-IR")} · {s.status === "confirmed" ? "تأییدشده" : "در انتظار تأیید"}</li>
          ))}
          <li><Link to="/account/sessions" className="btn-secondary min-h-10 w-full text-[13.5px]">مدیریت جلسات <ArrowLeft className="h-4 w-4" /></Link></li>
        </ul>
      ),
    };
  }

  async function toolPlans(): Promise<ChatMsg> {
    if (!supabase) return { id: nid(), role: "assistant", text: "اتصال برقرار نیست." };
    const { data, error } = await supabase.rpc("my_improvement_overview");
    if (error) return { id: nid(), role: "assistant", text: "بررسی برنامه‌ها ناموفق بود." };
    const ov = data as { active_plan?: { id: string; title: string; metrics?: { percent?: number } } | null } | null;
    if (!ov?.active_plan) {
      return { id: nid(), role: "assistant", text: "برنامه‌ی فعالی ندارید. از مسیر رشد می‌توانید شروع کنید.", card: <Link to="/account/growth" className="btn-primary mt-2 min-h-10 px-5 text-[13.5px]">مشاهده‌ی مسیر رشد <ArrowLeft className="h-4 w-4" /></Link> };
    }
    const p = Math.round(ov.active_plan.metrics?.percent ?? 0);
    return { id: nid(), role: "assistant", text: `برنامه‌ی فعال شما «${ov.active_plan.title}» با ${p.toLocaleString("fa-IR")}٪ پیشرفت در حال اجراست.`, card: <Link to={`/account/plans/${ov.active_plan.id}`} className="btn-primary mt-2 min-h-10 px-5 text-[13.5px]">ادامه‌ی برنامه <ArrowLeft className="h-4 w-4" /></Link> };
  }

  const handle = async (e: FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || busy) return;
    setInput("");
    push({ id: nid(), role: "user", text: q });
    setBusy(true);
    try {
      let toolMsg: ChatMsg | null = null;
      if (/آزمون|تست/.test(q)) toolMsg = await toolSearchTests(q);
      else if (/مقاله|کتاب|مجله|منبع|مطلب/.test(q)) toolMsg = await toolLibrary(q);
      else if (/متخصص|روانشناس|روان‌شناس|مشاور|درمانگر/.test(q)) toolMsg = await toolPsychologists(q);
      else if (/جلسه|نوبت|رزرو/.test(q)) toolMsg = await toolSessions();
      else if (/برنامه|تمرین|پیشرفت|مسیر رشد/.test(q)) toolMsg = await toolPlans();
      else if (/باز کن|برو به|صفحه/.test(q)) {
        const map: Array<[RegExp, string, string]> = [
          [/آزمون/, "/tests", "آزمون‌ها"], [/کتابخانه|کتاب/, "/library", "کتابخانه"], [/متخصص|مشاور/, "/psychologists", "متخصصان"],
          [/جلسه/, "/account/sessions", "جلسات من"], [/پیام/, "/account/messages", "پیام‌ها"], [/پرونده/, "/account/dossier", "پرونده‌ی من"],
          [/مسیر|رشد/, "/account/growth", "مسیر رشد"], [/پشتیبانی/, "/support", "پشتیبانی"],
        ];
        const hit = map.find(([re]) => re.test(q));
        if (hit) {
          push({ id: nid(), role: "assistant", text: `بخش «${hit[2]}» را برایتان باز می‌کنم.`, card: <button type="button" onClick={() => navigate(hit[1])} className="btn-primary mt-2 min-h-10 px-5 text-[13.5px]">رفتن به {hit[2]} <ArrowLeft className="h-4 w-4" /></button> });
          setBusy(false);
          return;
        }
      }
      if (toolMsg) {
        push(toolMsg);
        speak(toolMsg.text);
        setBusy(false);
        return;
      }
      const r = await invokeAi("assistant", q);
      if (!r.ok) {
        push({ id: nid(), role: "assistant", text: r.message ?? "پاسخ‌گویی ناموفق بود.", queued: r.queued });
      } else {
        push({ id: nid(), role: "assistant", text: r.text ?? "", model: r.model, queued: r.fallback });
        speak(r.text ?? "");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">دستیار هوشمند آریاسازه</p>
          <h1 className="section-title">گفت‌وگو و انجام کارهای واقعی سایت</h1>
          <p className="mt-1 text-[13.5px] leading-7 text-body">پاسخ همیشه متنی است؛ پخش صوت اختیاری و تحت کنترل شماست. این دستیار تشخیص یا درمان ارائه نمی‌دهد.</p>
        </div>
        <button type="button" onClick={() => setVoice((v) => !v)} aria-pressed={voice} className="btn-secondary min-h-10 px-4 text-[13px]" title="پخش صوتی پاسخ‌ها">
          {voice ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{voice ? "صوت روشن" : "صوت خاموش"}
        </button>
      </header>

      <div className="card-glass flex min-h-[26rem] flex-col gap-4 p-4 sm:p-5" role="log" aria-label="گفت‌وگو با دستیار هوشمند">
        {messages.map((m) => (
          <div key={m.id} className={cn("flex max-w-[90%] flex-col gap-1.5", m.role === "user" ? "self-start" : "self-end")}>
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-body">
              {m.role === "user" ? "شما" : <><Bot className="h-3.5 w-3.5 text-steel" />دستیار هوشمند</>}
            </span>
            <div className={cn("whitespace-pre-wrap rounded-3xl px-4 py-3 text-[14.5px] leading-8 [overflow-wrap:anywhere]", m.role === "user" ? "bg-ink text-white shadow-soft" : "border border-ink/8 bg-white text-ink shadow-chip")}>
              {m.text}
              {m.card}
            </div>
            {m.role === "assistant" && (m.model || m.queued) && (
              <span className="text-[11px] text-fog">{m.queued ? "پاسخ در صف / جایگزین موقت" : `مدل: ${m.model}`}</span>
            )}
          </div>
        ))}
        {busy && <p className="flex items-center gap-2 self-end text-[14px] text-body" role="status"><Loader2 className="h-4 w-4 animate-spin" />دستیار در حال بررسی سایت و نوشتن پاسخ…</p>}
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
          placeholder="بپرسید… مثلاً: یک آزمون استرس معرفی کن"
          className="input min-h-14 flex-1 py-3 leading-7"
          aria-label="پیام به دستیار هوشمند"
        />
        <button type="submit" disabled={busy || !input.trim()} className="btn-primary h-14 w-14 shrink-0 !px-0 disabled:opacity-60" aria-label="ارسال">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
        </button>
      </form>
      <p className="text-[12px] leading-6 text-fog">در شرایط اضطراری با اورژانس ۱۱۵ یا اورژانس اجتماعی ۱۲۳ تماس بگیرید. عملیات حساس (رزرو نهایی، تغییر اطلاعات) فقط با تأیید شما و از مسیر امن سایت انجام می‌شود.</p>
    </div>
  );
}
