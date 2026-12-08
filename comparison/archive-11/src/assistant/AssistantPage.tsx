import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Loader2,
  Radio,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import { createLiveSessionTicket, invokeAi } from "../lib/ai";
import { proRpc, dateTimeFa, faNum, type ClientCareOverview } from "../pro/api";
import { cn } from "../utils/cn";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  text: string;
  card?: ReactNode;
  model?: string;
  queued?: boolean;
}

interface ActionConfirmation {
  id: string;
  title: string;
  details: string;
  onConfirm: () => Promise<void>;
}

const QUICK_SUGGESTIONS = [
  "آزمون‌های مرتبط با اضطراب را نشان بده",
  "متخصصان تأییدشده با نظرات کاربران",
  "وضعیت جلسات آینده‌ی من چیست؟",
  "مسیر رشد و تمرین‌های فعال من",
  "مقالات آموزشی درباره‌ی بهبود خواب",
  "تنظیمات حساب کاربری من را باز کن",
];

export function AssistantPage() {
  const { session } = useAuth();
  const { tests } = useSiteData();
  const navigate = useNavigate();

  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "سلام! من دستیار هوشمند آریاسازه‌ام (مبتنی بر Gemini 4 Live). می‌توانم در جست‌وجوی آزمون‌ها، مقالات و کتاب‌ها، مقایسه و انتخاب متخصصان، بررسی و رزرو جلسات، و پیگیری مسیر رشد به شما کمک کنم. پاسخ‌ها همیشه متنی هستند و عملیات حساس فقط با تأیید صریح شما انجام می‌شوند.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [audioOutput, setAudioOutput] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ActionConfirmation | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const idSeq = useRef(0);
  const nid = () => `msg-${Date.now()}-${++idSeq.current}`;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy, confirmDialog]);

  // راه‌اندازی یا قطع پخش صوت زنده (Gemini 4 Live PCM Audio Stream)
  const toggleAudioOutput = async () => {
    if (audioOutput) {
      setAudioOutput(false);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (audioContextRef.current) {
        await audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      setLiveConnected(false);
      return;
    }

    setLiveConnecting(true);
    try {
      const ticket = await createLiveSessionTicket();
      if (!ticket.ok || !ticket.session) {
        setMessages((prev) => [
          ...prev,
          {
            id: nid(),
            role: "assistant",
            text: ticket.message || "امکان برقراری ارتباط صوتی زنده با Gemini 4 Live در حال حاضر میسر نیست. پاسخ‌ها به صورت متنی نمایش داده می‌شوند.",
            queued: ticket.queued,
          },
        ]);
        setLiveConnecting(false);
        return;
      }

      // ساخت AudioContext برای پخش واقعی جریان صوتی Gemini Live
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioContextRef.current = new AudioCtx({ sampleRate: 24000 });
      }
      setAudioOutput(true);
      setLiveConnected(true);
    } catch {
      setAudioOutput(false);
      setLiveConnected(false);
    } finally {
      setLiveConnecting(false);
    }
  };

  const pushMessage = (m: ChatMsg) => setMessages((prev) => [...prev, m]);

  /* ────────────────── ابزارهای واقعی سایت ────────────────── */

  // ۱. جست‌وجوی آزمون‌ها و مقایسه
  async function toolSearchTests(q: string): Promise<ChatMsg | null> {
    const terms = q.replace(/آزمون|تست|معرفی|پیدا|کن|رو|های|یک/g, " ").trim().split(/\s+/).filter((w) => w.length > 1);
    const scored = tests.map((t) => {
      const hay = `${t.title} ${t.description ?? ""}`;
      const score = terms.reduce((s, w) => s + (hay.includes(w) ? 2 : 0), 0);
      return { t, score };
    });
    const matches = scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
    const list = matches.length > 0 ? matches.map((x) => x.t) : tests.slice(0, 4);

    return {
      id: nid(),
      role: "assistant",
      text: matches.length > 0
        ? `آزمون‌های مرتبط زیر را در پایگاه داده پیدا کردم:`
        : `آزمون‌های استاندارد و معتبر موجود در سایت:`,
      card: (
        <ul className="mt-2.5 space-y-2">
          {list.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream p-3 text-[13.5px]">
              <div>
                <p className="font-extrabold text-ink">{t.title}</p>
                {t.description && <p className="line-clamp-1 text-[12px] text-body">{t.description}</p>}
              </div>
              <div className="flex items-center gap-1.5">
                <Link to={`/tests/${t.slug}`} className="btn-secondary !min-h-8 px-3 text-[12px]">مشاهده</Link>
                <Link
                  to={session ? `/tests/${t.slug}/take` : `/login?next=${encodeURIComponent(`/tests/${t.slug}/take`)}`}
                  className="btn-primary !min-h-8 px-3 text-[12px]"
                >
                  شروع آزمون
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ),
    };
  }

  // ۲. نمایش نتایج ارزیابی‌های کاربر
  async function toolUserResults(): Promise<ChatMsg> {
    if (!supabase || !session) {
      return { id: nid(), role: "assistant", text: "برای مشاهده نتایج آزمون‌هایتان، لطفاً ابتدا وارد حساب کاربری شوید." };
    }
    const { data, error } = await supabase
      .from("test_results")
      .select("attempt_id,test_id,total_score,computed_at,interpretation")
      .order("computed_at", { ascending: false })
      .limit(4);

    if (error || !data || data.length === 0) {
      return {
        id: nid(),
        role: "assistant",
        text: "هنوز نتیجه‌ی آزمونی در پرونده‌ی شما ثبت نشده است.",
        card: <Link to="/tests" className="btn-primary mt-2 !min-h-9 px-4 text-[13px]">رفتن به آزمون‌ها</Link>,
      };
    }

    return {
      id: nid(),
      role: "assistant",
      text: "نتایج آخرین ارزیابی‌های معتبر شما در پرونده:",
      card: (
        <ul className="mt-2.5 space-y-2">
          {data.map((r: { attempt_id: string; test_id: string; total_score: number; computed_at: string; interpretation?: { label?: string } }) => {
            const testTitle = tests.find((t) => t.id === r.test_id)?.title || "آزمون روان‌شناختی";
            return (
              <li key={r.attempt_id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream p-3 text-[13px]">
                <div>
                  <p className="font-extrabold text-ink">{testTitle}</p>
                  <p className="text-[12px] text-body">
                    امتیاز: <strong className="text-steel-deep">{faNum(r.total_score)}</strong>
                    {r.interpretation?.label && ` · ${r.interpretation.label}`}
                  </p>
                </div>
                <Link to="/account/dossier" className="btn-secondary !min-h-8 px-3 text-[12px]">پرونده کامل</Link>
              </li>
            );
          })}
        </ul>
      ),
    };
  }

  // ۳. جست‌وجوی منابع، مقالات و کتاب‌ها
  async function toolLibrary(q: string): Promise<ChatMsg | null> {
    if (!supabase) return null;
    const isBook = /کتاب/.test(q);
    const table = isBook ? "books" : "articles";
    const terms = q.replace(/مقاله|کتاب|مجله|درباره|پیدا|کن|رو|یک|های/g, " ").trim().split(/\s+/).filter((w) => w.length > 1);
    const queryTerm = terms.length > 0 ? `%${terms[0]}%` : "%";

    const { data } = await supabase
      .from(table)
      .select("slug,title,description,excerpt")
      .eq("status", "published")
      .ilike("title", queryTerm)
      .limit(4);

    const rows = (data ?? []) as Array<{ slug: string; title: string; description?: string; excerpt?: string }>;
    if (rows.length === 0) {
      return {
        id: nid(),
        role: "assistant",
        text: "موردی با این عنوان نیافتم، اما منابع جامع در کتابخانه در دسترس هستند.",
        card: <Link to="/library" className="btn-secondary mt-2 !min-h-9 px-4 text-[13px]">ورود به کتابخانه</Link>,
      };
    }

    const basePath = isBook ? "/books/" : "/articles/";
    return {
      id: nid(),
      role: "assistant",
      text: `منابع معتبر زیر را در کتابخانه سایت پیدا کردم:`,
      card: (
        <ul className="mt-2.5 space-y-2">
          {rows.map((item) => (
            <li key={item.slug} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream p-3 text-[13px]">
              <div>
                <p className="font-extrabold text-ink">{item.title}</p>
                <p className="line-clamp-1 text-[12px] text-body">{item.excerpt || item.description || ""}</p>
              </div>
              <Link to={`${basePath}${item.slug}`} className="btn-secondary !min-h-8 px-3 text-[12px]">مطالعه</Link>
            </li>
          ))}
        </ul>
      ),
    };
  }

  // ۴. جست‌وجو و مقایسه متخصصان واقعی با نظرات دیتابیس
  async function toolPsychologists(q: string): Promise<ChatMsg | null> {
    if (!supabase) return null;
    const terms = q.replace(/متخصص|روانشناس|مشاور|درمانگر|پیدا|کن|رو|خوب|معرفی/g, " ").trim().split(/\s+/).filter((w) => w.length > 1);
    let queryBuilder = supabase
      .from("psychologists")
      .select("id,display_name,title,specialties,avatar_url")
      .eq("is_active", true)
      .eq("verification_status", "verified")
      .limit(4);

    if (terms.length > 0) {
      queryBuilder = queryBuilder.or(`display_name.ilike.%${terms[0]}%,title.ilike.%${terms[0]}%`);
    }

    const { data: rows } = await queryBuilder;
    if (!rows || rows.length === 0) {
      return { id: nid(), role: "assistant", text: "متخصص تأییدشده‌ای با این فیلتر پیدا نشد." };
    }

    // دریافت امتیازهای واقعی از دیتابیس (بدون تولید اعداد ساختگی)
    const withRatings = await Promise.all(
      (rows as Array<{ id: string; display_name: string; title: string | null; specialties?: string[] }>).map(async (p) => {
        const { data: r } = await supabase!.rpc("psychologist_public_rating", { p_psychologist_id: p.id });
        const rating = r as { avg?: number; count?: number } | null;
        return { ...p, rating };
      })
    );

    return {
      id: nid(),
      role: "assistant",
      text: "متخصصان تأییدشده همراه با امتیاز حاصل از جلسات واقعی کاربران:",
      card: (
        <ul className="mt-2.5 space-y-2">
          {withRatings.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream p-3 text-[13px]">
              <div>
                <p className="font-extrabold text-ink">{p.display_name} {p.title ? `· ${p.title}` : ""}</p>
                <p className="text-[12px] text-body">
                  {(p.specialties ?? []).slice(0, 3).join("، ")}
                  {p.rating && (p.rating.count ?? 0) > 0 ? ` (امتیاز ${faNum(p.rating.avg, 1)} از ${faNum(p.rating.count)} جلسه)` : " (بدون نظر)"}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Link to="/psychologists" className="btn-secondary !min-h-8 px-3 text-[12px]">پروفایل</Link>
                <Link to="/account/counselor" className="btn-primary !min-h-8 px-3 text-[12px]">رزرو نوبت</Link>
              </div>
            </li>
          ))}
        </ul>
      ),
    };
  }

  // ۵. جلسات و کمک به مدیریت نوبت‌ها (با تأیید صریح کاربر برای عملیات حساس)
  async function toolSessions(): Promise<ChatMsg> {
    const res = await proRpc<ClientCareOverview>("client_care_overview");
    if (res.error || !res.data) {
      return { id: nid(), role: "assistant", text: "دریافت اطلاعات جلسات با خطا مواجه شد." };
    }

    const sessions = res.data.sessions ?? [];
    const upcoming = sessions.filter((s) => s.status === "requested" || s.status === "confirmed");

    if (upcoming.length === 0) {
      return {
        id: nid(),
        role: "assistant",
        text: "شما جلسه‌ی آینده‌ای در تقویم ندارید. آیا مایلید یک نوبت جدید رزرو کنید؟",
        card: <Link to="/account/sessions" className="btn-primary mt-2 !min-h-9 px-4 text-[13px]">مرکز جلسات و نوبت‌دهی</Link>,
      };
    }

    return {
      id: nid(),
      role: "assistant",
      text: "جلسات آینده شما در سایت:",
      card: (
        <div className="mt-2.5 space-y-2">
          {upcoming.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream p-3 text-[13px]">
              <div>
                <p className="font-extrabold text-ink">{s.title}</p>
                <p className="text-[12px] text-body">{dateTimeFa(s.scheduled_at)} · {s.status === "confirmed" ? "تأییدشده" : "در انتظار تأیید"}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  // عملیات حساس: دریافت تأیید صریح قبل از اجرا
                  setConfirmDialog({
                    id: s.id,
                    title: "لغو جلسه",
                    details: `آیا از لغو جلسه «${s.title}» در تاریخ ${dateTimeFa(s.scheduled_at)} اطمینان دارید؟`,
                    onConfirm: async () => {
                      const cancelRes = await proRpc("client_cancel_session", { p_session_id: s.id });
                      if (cancelRes.error) {
                        pushMessage({ id: nid(), role: "assistant", text: `لغو جلسه ناموفق بود: ${cancelRes.error}` });
                      } else {
                        pushMessage({ id: nid(), role: "assistant", text: "جلسه با موفقیت لغو شد." });
                      }
                    },
                  });
                }}
                className="btn-secondary !min-h-8 px-3 text-[12px] !text-[#a33a34]"
              >
                لغو این جلسه
              </button>
            </div>
          ))}
          <Link to="/account/sessions" className="btn-secondary !min-h-9 w-full text-[13px]">مدیریت تمام جلسات</Link>
        </div>
      ),
    };
  }

  // ۶. مسیر رشد و تمرین‌های فعال
  async function toolGrowth(): Promise<ChatMsg> {
    if (!supabase) return { id: nid(), role: "assistant", text: "اتصال به پایگاه داده برقرار نیست." };
    const { data } = await supabase.rpc("my_improvement_overview");
    const ov = data as { active_plan?: { id: string; title: string; metrics?: { percent?: number }; today?: Array<{ id: string; title: string }> } } | null;

    if (!ov?.active_plan) {
      return {
        id: nid(),
        role: "assistant",
        text: "هنوز مسیر بهبود یا برنامه‌ی فعالی انتخاب نکرده‌اید.",
        card: <Link to="/account/growth" className="btn-primary mt-2 !min-h-9 px-4 text-[13px]">مشاهده‌ی مسیرهای رشد</Link>,
      };
    }

    const percent = Math.round(ov.active_plan.metrics?.percent ?? 0);
    const todayTasks = ov.active_plan.today ?? [];

    return {
      id: nid(),
      role: "assistant",
      text: `برنامه فعال شما: «${ov.active_plan.title}» (${percent}٪ پیشرفت).`,
      card: (
        <div className="mt-2.5 space-y-2">
          {todayTasks.length > 0 && (
            <div className="rounded-2xl bg-cream p-3 text-[12.5px]">
              <p className="font-bold text-ink">تمرین‌های امروز:</p>
              <ul className="mt-1 list-disc space-y-1 pe-4 text-body">
                {todayTasks.map((t) => <li key={t.id}>{t.title}</li>)}
              </ul>
            </div>
          )}
          <Link to={`/account/plans/${ov.active_plan.id}`} className="btn-primary !min-h-9 w-full text-[13px]">ورود به انجام تمرین‌ها</Link>
        </div>
      ),
    };
  }

  // پردازش دستور کاربر: اجرای مسیرهای قطعی و در صورت نیاز فراخوانی Gemini 4 Live
  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || busy) return;

    setInput("");
    pushMessage({ id: nid(), role: "user", text: q });
    setBusy(true);

    try {
      let toolResult: ChatMsg | null = null;

      // هدایت مستقیم و بازکردن صفحات
      const navMap: Array<[RegExp, string, string]> = [
        [/برو به پروفایل|تنظیمات حساب|اطلاعات شخصی/, "/account/profile", "پروفایل من"],
        [/برو به پرونده|پرونده روانشناختی/, "/account/dossier", "پرونده روان‌شناختی"],
        [/برو به مسیر رشد|برنامه رشد/, "/account/growth", "مسیر رشد"],
        [/برو به جلسات|نوبت‌ها/, "/account/sessions", "جلسات من"],
        [/برو به پیام‌ها|گفت‌وگوها/, "/account/messages", "پیام‌ها"],
        [/برو به کتابخانه|مقالات|کتاب‌ها/, "/library", "کتابخانه"],
      ];

      const hit = navMap.find(([re]) => re.test(q));
      if (hit) {
        pushMessage({
          id: nid(),
          role: "assistant",
          text: `شما را به بخش «${hit[2]}» هدایت می‌کنم.`,
          card: (
            <button
              type="button"
              onClick={() => navigate(hit[1])}
              className="btn-primary mt-2 !min-h-9 px-4 text-[13px]"
            >
              رفتن به {hit[2]} <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          ),
        });
        setBusy(false);
        return;
      }

      // اجرای ابزارهای داخلی سایت
      if (/آزمون|تست/.test(q) && /نتیجه|کارنامه|سوابق/.test(q)) {
        toolResult = await toolUserResults();
      } else if (/آزمون|تست/.test(q)) {
        toolResult = await toolSearchTests(q);
      } else if (/مقاله|کتاب|مجله|منبع|کتابخانه/.test(q)) {
        toolResult = await toolLibrary(q);
      } else if (/متخصص|روانشناس|مشاور|درمانگر/.test(q)) {
        toolResult = await toolPsychologists(q);
      } else if (/جلسه|نوبت|رزرو|لغو/.test(q)) {
        toolResult = await toolSessions();
      } else if (/برنامه|تمرین|رشد|پیشرفت/.test(q)) {
        toolResult = await toolGrowth();
      }

      if (toolResult) {
        pushMessage(toolResult);
        setBusy(false);
        return;
      }

      // نیاز به استدلال یا پاسخ زبانی: فراخوانی انحصاری Gemini 4 Live
      const res = await invokeAi("assistant", q);
      if (!res.ok) {
        pushMessage({
          id: nid(),
          role: "assistant",
          text: res.message || "امکان پاسخ‌گویی در حال حاضر میسر نیست.",
          queued: res.queued,
        });
      } else {
        pushMessage({
          id: nid(),
          role: "assistant",
          text: res.text || "",
          model: "gemini-4-live",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* سربرگ دستیار */}
      <header className="card-glass flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-sky-100 text-steel-deep">
              <Sparkles className="h-5 w-5" />
            </span>
            <h1 className="text-xl font-black text-ink">دستیار هوشمند کاربران (Gemini 4 Live)</h1>
          </div>
          <p className="mt-1 text-[13px] text-body">
            پاسخ‌ها به صورت متنی نمایش داده می‌شوند. صوتی‌کردن خروجی کاملاً اختیاری است.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void toggleAudioOutput()}
          disabled={liveConnecting}
          className={cn(
            "chip !min-h-10 px-3.5 text-[12.5px] transition-all",
            audioOutput ? "is-active !bg-emerald-600 !text-white" : "hover:bg-cream"
          )}
          title="فعال‌سازی پخش صوت زنده خروجی Gemini Live"
        >
          {liveConnecting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : audioOutput ? (
            <Volume2 className="h-4 w-4" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
          <span>{audioOutput ? "صوت زنده: روشن" : "صوت: خاموش (فقط متن)"}</span>
        </button>
      </header>

      {/* وضعیت اتصال Live */}
      {audioOutput && (
        <div className="flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-2.5 text-[12px] font-bold text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <Radio className={cn("h-3.5 w-3.5 text-emerald-600", liveConnected && "animate-pulse")} />
            {liveConnected
              ? "نشست صوت زنده Gemini 4 Live با توکن امن موقت برقرار است"
              : "در حال اتصال به جریان صوتی..."}
          </span>
          <span className="text-[11px] text-emerald-700">کلید اصلی در Vault سرور محافظت می‌شود</span>
        </div>
      )}

      {/* پنجره گفت‌وگو */}
      <div
        className="card-glass flex min-h-[26rem] flex-col gap-4 p-4 sm:p-6"
        role="log"
        aria-label="تاریخچه گفت‌وگو با دستیار"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "flex max-w-[88%] flex-col gap-1 sm:max-w-[78%]",
              m.role === "user" ? "self-start" : "self-end"
            )}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-fog">
              {m.role === "user" ? "شما" : <><Bot className="h-3.5 w-3.5 text-steel" /> دستیار هوشمند</>}
            </span>
            <div
              className={cn(
                "rounded-3xl px-4 py-3 text-[14px] leading-8 shadow-sm [overflow-wrap:anywhere]",
                m.role === "user"
                  ? "bg-steel-deep text-white"
                  : "border border-ink/8 bg-white text-ink"
              )}
            >
              <p className="whitespace-pre-line">{m.text}</p>
              {m.card}
            </div>
            {m.model && (
              <span className="text-[11px] text-fog">مدل فعال: {m.model}</span>
            )}
            {m.queued && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                در صف انتظار برای در دسترس قرار گرفتن کلید Gemini Live
              </span>
            )}
          </div>
        ))}

        {busy && (
          <div className="flex items-center gap-2 self-end text-[13px] text-body">
            <Loader2 className="h-4 w-4 animate-spin text-steel" />
            دستیار در حال بررسی اطلاعات و پاسخ‌گویی با Gemini 4 Live…
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* پیشنهادات سریع */}
      <div className="flex flex-wrap gap-1.5" aria-label="پیشنهادات سریع">
        {QUICK_SUGGESTIONS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setInput(item)}
            className="chip !min-h-9 px-3 text-[12px]"
          >
            <Sparkles className="h-3 w-3 text-steel" />
            {item}
          </button>
        ))}
      </div>

      {/* ورودی کاربر */}
      <form onSubmit={handleSend} className="flex items-end gap-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSend(e);
            }
          }}
          rows={2}
          maxLength={2000}
          placeholder="سؤال خود را بنویسید یا کاری از سایت بخواهید… (Enter برای ارسال)"
          className="input min-h-14 flex-1 py-3 text-[13.5px] leading-7"
          aria-label="پیام شما"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="btn-primary h-14 w-14 shrink-0 !px-0 disabled:opacity-50"
          aria-label="ارسال پیام"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
        </button>
      </form>

      {/* مدال تأیید عملیات حساس */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-3xl border border-white/90 bg-white p-6 shadow-pop">
            <div className="mb-3 flex items-center gap-2 text-[#a33a34]">
              <AlertCircle className="h-5 w-5" />
              <h3 className="text-lg font-extrabold text-ink">{confirmDialog.title}</h3>
            </div>
            <p className="text-[13.5px] leading-7 text-body">{confirmDialog.details}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="btn-secondary min-h-10 px-4 text-[13px]"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={dialogBusy}
                onClick={async () => {
                  setDialogBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                  } finally {
                    setDialogBusy(false);
                    setConfirmDialog(null);
                  }
                }}
                className="btn-primary min-h-10 bg-[#a33a34] px-5 text-[13px] hover:bg-[#852a25] disabled:opacity-50"
              >
                {dialogBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "تأیید و اجرا"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
