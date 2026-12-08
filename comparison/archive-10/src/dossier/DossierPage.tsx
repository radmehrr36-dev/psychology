import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Award, CalendarClock, ClipboardList, FileText, Loader2, Route, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import { proRpc, dateFa, dateTimeFa, faNum, type AuthorizedTestResult } from "../pro/api";
import { invokeAi } from "../lib/ai";
import { cn } from "../utils/cn";

interface HistoryRow {
  attempt_id: string;
  test_id: string;
  total_score: number;
  min_score: number | null;
  max_score: number | null;
  dimension_scores: Record<string, number> | null;
  interpretation: { label?: string; description?: string } | null;
  computed_at: string;
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn("card-glass p-6", className)}>{children}</section>;
}

export function DossierPage() {
  const { session } = useAuth();
  const { tests } = useSiteData();
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [plans, setPlans] = useState<Array<{ id: string; title: string; status: string; progress: number; updated_at: string }>>([]);
  const [sessions, setSessions] = useState<Array<{ id: string; title: string; status: string; scheduled_at: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiMsg, setAiMsg] = useState<string | null>(null);

  const titleOf = (id: string) => tests.find((t) => t.id === id)?.title ?? "آزمون";

  const load = useCallback(async () => {
    if (!supabase || !session) return;
    setLoading(true);
    const [res, ov] = await Promise.all([
      supabase.from("test_results").select("attempt_id,test_id,total_score,min_score,max_score,dimension_scores,interpretation,computed_at").order("computed_at", { ascending: false }).limit(60),
      proRpc<{ paths: Array<{ id: string; title: string; status: string }>; sessions: Array<{ id: string; title: string; status: string; scheduled_at: string }> }>("client_care_overview"),
    ]);
    if (res.error) setError("دریافت پرونده ناموفق بود. اتصال را بررسی کنید.");
    else {
      setError(null);
      setHistory((res.data ?? []) as HistoryRow[]);
    }
    // مسیرهای بهبود کاربر (نمای شخصی) — در صورت نبود بک‌اند، خالی می‌ماند
    try {
      const r = await supabase.rpc("my_improvement_overview");
      const pl = (r.data ?? null) as { plans?: Array<{ id: string; title: string; status: string }> } | null;
      setPlans(((pl?.plans ?? []).map((p) => ({ ...p, progress: 0, updated_at: "" }))));
    } catch {
      setPlans([]);
    }
    if (!ov.error && ov.data) setSessions(ov.data.sessions ?? []);
    setLoading(false);
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  const completed = history.length;
  const firstDate = history.length > 0 ? history[history.length - 1].computed_at : null;
  const lastDate = history.length > 0 ? history[0].computed_at : null;

  const summarize = async () => {
    if (history.length === 0) return setAiMsg("هنوز نتیجه‌ای برای جمع‌بندی وجود ندارد.");
    setAiBusy(true);
    setAiMsg(null);
    const lines = history.slice(0, 8).map((h) => `• ${titleOf(h.test_id)} — امتیاز ${h.total_score}${h.max_score ? ` از ${h.max_score}` : ""} — تفسیر: ${h.interpretation?.label ?? "—"} (${dateFa(h.computed_at)})`);
    const r = await invokeAi("dossier_summary", `نتایج آزمون‌های ثبت‌شده‌ی من (آموزشی، نه تشخیصی):\n${lines.join("\n")}\n\nنقاط قوت، زمینه‌های قابل بهبود و روند تغییرات را در ۶–۱۰ جمله‌ی حمایتی و بدون برچسب تشخیصی جمع‌بندی کن.`);
    setAiBusy(false);
    if (!r.ok) return setAiMsg(r.queued ? `${r.message ?? "درخواست در صف قرار گرفت."} پس از پردازش، اعلان دریافت می‌کنید.` : r.message ?? "تولید جمع‌بندی ناموفق بود.");
    setAiText(r.text ?? null);
  };

  return (
    <div className="space-y-5">
      <header>
        <p className="section-label mb-2">پرونده‌ی روان‌شناختی من</p>
        <h1 className="section-title">مشاهده‌ی ارزیابی‌ها و سوابق معتبر</h1>
        <p className="section-lead mt-2">این اطلاعات فقط برای شما قابل مشاهده است. هر مورد همراه با تاریخ، منبع و وضعیت اعتبار نمایش داده می‌شود. نتایج آزمون به‌معنای تشخیص قطعی نیستند.</p>
      </header>

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت پرونده…</p>
      ) : error ? (
        <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{error}</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "ارزیابی‌های تکمیل‌شده", value: faNum(completed), icon: ClipboardList },
              { label: "اولین ارزیابی", value: firstDate ? dateFa(firstDate) : "—", icon: CalendarClock },
              { label: "آخرین ارزیابی", value: lastDate ? dateFa(lastDate) : "—", icon: TrendingUp },
              { label: "جلسات ثبت‌شده", value: faNum(sessions.length), icon: FileText },
            ].map((c) => (
              <div key={c.label} className="card-glass p-5">
                <span className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 text-steel"><c.icon className="h-5 w-5" /></span>
                <p className="text-[13.5px] font-semibold text-body">{c.label}</p>
                <p className="mt-1 text-xl font-black text-ink">{c.value}</p>
              </div>
            ))}
          </div>

          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink"><Sparkles className="h-5 w-5 text-steel" />جمع‌بندی هوشمند پرونده</h2>
              <button type="button" onClick={() => void summarize()} disabled={aiBusy || history.length === 0} className="btn-primary min-h-10 px-5 text-[13.5px] disabled:opacity-60">
                {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} تولید جمع‌بندی آموزشی
              </button>
            </div>
            {aiMsg && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-2.5 text-[13.5px] font-semibold text-[#8f322d]">{aiMsg}</p>}
            {aiText ? (
              <p className="whitespace-pre-wrap rounded-2xl bg-cream px-4 py-3 text-[14.5px] leading-8 text-ink">{aiText}</p>
            ) : (
              <p className="text-[13.5px] leading-7 text-body">جمع‌بندی، آموزشی است و جایگزین نظر متخصص نیست. برای تحلیل روند، حداقل یک ارزیابی تکمیل‌شده لازم است.</p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink"><ClipboardList className="h-5 w-5 text-steel" />نتایج آزمون‌های تکمیل‌شده</h2>
            {history.length === 0 ? (
              <div className="rounded-2xl bg-cream px-5 py-8 text-center">
                <p className="font-bold text-ink">هنوز ارزیابی ثبت نشده است</p>
                <Link to="/tests" className="btn-primary mt-3 min-h-10 px-5 text-[13.5px]">مشاهده‌ی آزمون‌ها</Link>
              </div>
            ) : (
              <ul className="divide-y divide-ink/5">
                {history.map((h) => (
                  <li key={h.attempt_id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1 basis-52">
                      <p className="truncate text-[15px] font-bold text-ink">{titleOf(h.test_id)}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12.5px] text-body">
                        <span>{dateTimeFa(h.computed_at)}</span>
                        <span>منبع: آزمون استاندارد سایت</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#e9f4f2] px-2 py-0.5 font-bold text-[#256b5e]"><ShieldCheck className="h-3 w-3" />ثبت‌شده</span>
                      </p>
                      {h.interpretation?.label && <p className="mt-1 text-[13.5px] text-body">تفسیر: <strong className="text-ink">{h.interpretation.label}</strong>{h.interpretation.description ? ` — ${h.interpretation.description.slice(0, 140)}` : ""}</p>}
                    </div>
                    <span className="rounded-2xl bg-steel/10 px-3 py-1.5 text-[14px] font-black text-steel-deep">امتیاز {faNum(h.total_score)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink"><Route className="h-5 w-5 text-steel" />برنامه‌ها و مسیرهای من</h2>
              {plans.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-5 text-[13.5px] text-body">هنوز برنامه‌ی فعالی ندارید. از بخش «مسیر رشد» می‌توانید مسیر مناسب را شروع کنید.</p>
              ) : (
                <ul className="space-y-2">
                  {plans.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5 text-[14px]">
                      <span className="font-bold text-ink">{p.title}</span>
                      <span className="text-[12.5px] text-body">{p.status}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/account/growth" className="btn-secondary mt-4 min-h-10 px-5 text-[13.5px]">مشاهده‌ی مسیر رشد</Link>
            </Card>
            <Card>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink"><Award className="h-5 w-5 text-steel" />سوابق جلسات و بازخوردها</h2>
              {sessions.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-5 text-[13.5px] text-body">هنوز جلسه‌ای ثبت نشده است.</p>
              ) : (
                <ul className="space-y-2">
                  {sessions.slice(0, 6).map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5 text-[14px]">
                      <span className="font-bold text-ink">{s.title}</span>
                      <span className="text-[12.5px] text-body">{dateFa(s.scheduled_at)} · {s.status}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/account/sessions" className="btn-secondary mt-4 min-h-10 px-5 text-[13.5px]">مدیریت جلسات</Link>
            </Card>
          </div>

          <p className="rounded-2xl border border-ink/8 bg-white/70 px-4 py-3 text-[12.5px] leading-7 text-body">
            نکته‌ی مهم: این پرونده جنبه‌ی آموزشی و خودشناسی دارد و هیچ نتیجه‌ای در آن به‌معنای تشخیص قطعی بیماری یا اختلال نیست. برای تصمیم‌های درمانی حتماً با متخصص مشورت کنید.
          </p>
        </>
      )}
    </div>
  );
}

export function useAuthorizedResults(): { results: AuthorizedTestResult[]; loading: boolean } {
  const { session } = useAuth();
  const [results, setResults] = useState<AuthorizedTestResult[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!supabase || !session) {
      setLoading(false);
      return;
    }
    supabase
      .from("test_results")
      .select("attempt_id,test_id,total_score,min_score,max_score,dimension_scores,interpretation,computed_at")
      .order("computed_at", { ascending: false })
      .limit(30)
      .then(({ data }) => {
        setResults(((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
          attempt_id: String(r.attempt_id),
          test_id: String(r.test_id),
          test_title: String(r.test_id),
          version_id: null,
          version_label: "",
          total_score: Number(r.total_score ?? 0),
          min_score: (r.min_score as number | null) ?? null,
          max_score: (r.max_score as number | null) ?? null,
          dimension_scores: (r.dimension_scores as Record<string, number>) ?? {},
          interpretation: (r.interpretation as { label?: string; description?: string }) ?? {},
          computed_at: String(r.computed_at),
        })));
        setLoading(false);
      });
  }, [session]);
  return { results, loading };
}
