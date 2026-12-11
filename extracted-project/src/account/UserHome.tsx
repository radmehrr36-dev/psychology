import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Bell, BookOpen, CalendarClock, CheckCircle2, ClipboardList, FileText, MessageSquare, PlayCircle, Route, Sparkles, TrendingUp, UserRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import { useNotifications } from "../lib/notify";
import { useAssistant } from "../assistant/AssistantProvider";
import { proRpc, dateFa, dateTimeFa, faNum, type ClientCareOverview } from "../pro/api";
import { cn } from "../utils/cn";
import { SkeletonCards, SkeletonList } from "../design/ui";

interface HistoryRow { attempt_id: string; test_id: string; total_score: number; computed_at: string; interpretation: { label?: string } | null }

export function UserHomePage() {
  const { profile, session } = useAuth();
  const { tests } = useSiteData();
  const { notifications, unread } = useNotifications();
  const assistant = useAssistant();
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [open, setOpen] = useState<Array<{ id: string; test_id: string; started_at: string }>>([]);
  const [care, setCare] = useState<ClientCareOverview | null>(null);
  const [planInfo, setPlanInfo] = useState<{ title: string; id: string; percent: number } | null>(null);
  const [recoCount, setRecoCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase || !session) return;
    setLoading(true);
    const [res, att, careRes, ovRes, recoRes] = await Promise.all([
      supabase.from("test_results").select("attempt_id,test_id,total_score,computed_at,interpretation").order("computed_at", { ascending: false }).limit(8),
      supabase.from("test_attempts").select("id,test_id,started_at").eq("status", "started").order("started_at", { ascending: false }).limit(5),
      proRpc<ClientCareOverview>("client_care_overview"),
      supabase.rpc("my_improvement_overview"),
      supabase.rpc("my_path_recommendations"),
    ]);
    if (res.error) setError("دریافت اطلاعات داشبورد ناموفق بود.");
    else {
      setError(null);
      setHistory((res.data ?? []) as HistoryRow[]);
    }
    if (!att.error) setOpen((att.data ?? []) as Array<{ id: string; test_id: string; started_at: string }>);
    if (!careRes.error) setCare(careRes.data);
    const ov = (ovRes.data ?? null) as { active_plan?: { id: string; title: string; metrics?: { percent?: number } } | null } | null;
    setPlanInfo(ov?.active_plan ? { id: ov.active_plan.id, title: ov.active_plan.title, percent: Math.round(ov.active_plan.metrics?.percent ?? 0) } : null);
    const recos = (recoRes.data ?? []) as Array<{ plan_id?: string | null }>;
    setRecoCount(recos.filter((r) => !r.plan_id).length);
    setLoading(false);
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  const titleOf = (id: string) => tests.find((t) => t.id === id)?.title ?? "آزمون";
  const slugOf = (id: string) => tests.find((t) => t.id === id)?.slug ?? null;
  const name = profile?.full_name || session?.user.email || "";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "صبح بخیر" : hour < 18 ? "ظهر بخیر" : "عصر بخیر";

  const upcomingSessions = (care?.sessions ?? []).filter((s) => ["requested", "confirmed"].includes(s.status)).slice(0, 3);
  const unreadMsgs = (care?.relationships ?? []).reduce((s, r) => s + (r.unread_messages ?? 0), 0);
  const activePaths = (care?.paths ?? []).filter((p) => p.status === "active");

  const stats = [
    { label: "آزمون‌های تکمیل‌شده", value: faNum(history.length), icon: CheckCircle2, to: "/account#history" },
    { label: "نیمه‌کاره", value: faNum(open.length), icon: PlayCircle, to: "/account#history" },
    { label: "جلسات آینده", value: faNum(upcomingSessions.length), icon: CalendarClock, to: "/account/sessions" },
    { label: "پیام‌های خوانده‌نشده", value: faNum(unreadMsgs), icon: MessageSquare, to: "/account/messages" },
  ];

  return (
    <div className="space-y-5">
      {/* خوشامد شخصی */}
      <header className="card-glass flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="flex items-center gap-3.5">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-xl font-black text-white">
            {profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (name || "؟").slice(0, 1).toUpperCase()}
          </span>
          <div>
            <p className="text-[13px] font-bold text-steel">{greeting}{name ? `، ${name}` : ""}</p>
            <h1 className="text-xl font-extrabold text-ink">داشبورد من</h1>
            <p className="mt-0.5 text-[13px] text-body">
              {planInfo ? <>مسیر فعال: <strong className="text-ink">{planInfo.title}</strong> · {planInfo.percent.toLocaleString("fa-IR")}٪ فعالیت‌ها انجام شده</> : "هنوز مسیر فعالی ندارید؛ با یک آزمون شروع کنید."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => assistant.setOpen(true)} className="btn-primary min-h-11 px-5 text-[14px]"><Sparkles className="h-4 w-4" />دستیار هوشمند</button>
          <Link to="/account/profile" className="btn-secondary min-h-11 px-4 text-[14px]"><UserRound className="h-4 w-4" />حساب من</Link>
        </div>
      </header>

      {loading ? (
        <div className="space-y-4"><SkeletonCards /><SkeletonList rows={3} /></div>
      ) : error ? (
        <div className="card-glass p-6 text-center">
          <p className="text-[14px] text-body">{error}</p>
          <button type="button" onClick={() => void load()} className="btn-secondary mt-3 min-h-10 px-5 text-[13.5px]">تلاش مجدد</button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-3.5">
            {stats.map((c) => (
              <Link key={c.label} to={c.to} className="card-glass p-4 sm:p-5">
                <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 text-steel"><c.icon className="h-5 w-5" /></span>
                <p className="text-[13.5px] font-semibold text-body">{c.label}</p>
                <p className="mt-1 text-2xl font-black text-ink">{c.value}</p>
              </Link>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* جلسات آینده */}
            <section className="card-glass p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-ink"><CalendarClock className="h-5 w-5 text-steel" />جلسات آینده</h2>
                <Link to="/account/sessions" className="text-[13px] font-bold text-steel">همه‌ی جلسات</Link>
              </div>
              {upcomingSessions.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-5 text-center text-[13.5px] text-body">جلسه‌ی آینده‌ای ندارید.</p>
              ) : (
                <ul className="space-y-2">
                  {upcomingSessions.map((s) => (
                    <li key={s.id} className="rounded-2xl bg-cream px-4 py-2.5 text-[13.5px]"><strong className="text-ink">{s.title}</strong><span className="block text-[12.5px] text-body">{dateTimeFa(s.scheduled_at)} · {s.status === "confirmed" ? "تأییدشده" : "در انتظار تأیید"}</span></li>
                  ))}
                </ul>
              )}
            </section>

            {/* اعلان‌های مهم */}
            <section className="card-glass p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-ink"><Bell className="h-5 w-5 text-steel" />اعلان‌های مهم{unread > 0 ? ` (${faNum(unread)} خوانده‌نشده)` : ""}</h2>
                <Link to="/account/messages" className="text-[13px] font-bold text-steel">پیام‌ها</Link>
              </div>
              {notifications.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-5 text-center text-[13.5px] text-body">اعلان جدیدی ندارید.</p>
              ) : (
                <ul className="space-y-2">
                  {notifications.slice(0, 4).map((n) => (
                    <li key={n.id} className={cn("rounded-2xl px-4 py-2.5 text-[13.5px]", n.is_read ? "bg-cream/70" : "border border-steel/20 bg-[#eef4fb]")}>
                      <strong className="text-ink">{n.title}</strong>
                      <span className="line-clamp-1 block text-[12.5px] text-body">{n.body}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* مسیر رشد */}
            <section className="card-glass p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-ink"><Route className="h-5 w-5 text-steel" />مسیر بهبود من</h2>
                <Link to="/account/growth" className="text-[13px] font-bold text-steel">نمای کامل مسیر</Link>
              </div>
              {planInfo ? (
                <div>
                  <p className="text-[14px] font-bold text-ink">{planInfo.title}</p>
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-steel/10"><div className="h-full rounded-full bg-steel" style={{ width: `${planInfo.percent}%` }} /></div>
                  <p className="mt-1.5 text-[12.5px] text-body">{planInfo.percent.toLocaleString("fa-IR")}٪ فعالیت‌های برنامه انجام شده · {faNum(activePaths.length)} مسیر اختصاصی مشاور فعال</p>
                  <p className="mt-1 text-[11.5px] text-fog">انجام تمرین به‌تنهایی معیار پیشرفت روان‌شناختی نیست؛ برای ارزیابی تغییرات، آزمون را مجدداً انجام دهید.</p>
                  <Link to={`/account/plans/${planInfo.id}`} className="btn-primary mt-3 min-h-10 w-full text-[13.5px]">ادامه‌ی مسیر <ArrowLeft className="h-4 w-4" /></Link>
                </div>
              ) : (
                <div className="rounded-2xl bg-cream px-4 py-5 text-center">
                  <p className="text-[13.5px] text-body">هنوز مسیر فعالی ندارید{recoCount > 0 ? ` · ${faNum(recoCount)} پیشنهاد آماده است` : ""}.</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2"><Link to="/account/growth/builder" className="btn-primary min-h-10 px-5 text-[13.5px]">ساخت مسیر با گفت‌وگو</Link><Link to="/account/growth" className="btn-secondary min-h-10 px-5 text-[13.5px]">مسیر بهبود من</Link></div>
                </div>
              )}
            </section>

            {/* آزمون‌ها */}
            <section className="card-glass p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-ink"><ClipboardList className="h-5 w-5 text-steel" />آزمون‌ها</h2>
                <Link to="/tests" className="text-[13px] font-bold text-steel">همه‌ی آزمون‌ها</Link>
              </div>
              {open.length > 0 && (
                <div className="mb-2 space-y-2">
                  {open.slice(0, 2).map((a) => {
                    const slug = slugOf(a.test_id);
                    return slug ? (
                      <Link key={a.id} to={`/tests/${slug}/take`} className="flex items-center justify-between gap-2 rounded-2xl bg-[#eef4fb] px-4 py-2.5 text-[13.5px] font-bold text-ink">
                        ادامه‌ی {titleOf(a.test_id)}<ArrowLeft className="h-4 w-4 text-steel" />
                      </Link>
                    ) : null;
                  })}
                </div>
              )}
              {history.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-4 text-center text-[13.5px] text-body">هنوز آزمونی کامل نکرده‌اید.</p>
              ) : (
                <ul className="divide-y divide-ink/5">
                  {history.slice(0, 3).map((h) => (
                    <li key={h.attempt_id} className="flex items-center justify-between gap-2 py-2 text-[13.5px]">
                      <span className="font-bold text-ink">{titleOf(h.test_id)} <span className="font-normal text-body">· {dateFa(h.computed_at)}</span></span>
                      {slugOf(h.test_id) && <Link to={`/tests/${slugOf(h.test_id)}/result/${h.attempt_id}`} className="shrink-0 text-[12.5px] font-bold text-steel">گزارش</Link>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* دسترسی سریع */}
          <section className="card-glass p-5">
            <h2 className="mb-3 text-[16px] font-extrabold text-ink">دسترسی سریع</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { to: "/account/dossier", label: "پرونده‌ی من", icon: FileText },
                { to: "/account/growth", label: "مسیر بهبود", icon: TrendingUp },
                { to: "/account/sessions", label: "جلسات", icon: CalendarClock },
                { to: "/account/messages", label: "پیام‌ها", icon: MessageSquare },
                { to: "/account/growth/builder", label: "مسیر شخصی", icon: Sparkles },
                { to: "/library", label: "کتابخانه", icon: BookOpen },
              ].map((l) => (
                <Link key={l.to} to={l.to} className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl bg-cream text-[13px] font-bold text-ink transition-colors hover:bg-cream-alt">
                  <l.icon className="h-5 w-5 text-steel" />{l.label}
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
