import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CalendarCheck, CheckCircle2, Circle, Clock3, Loader2, Map, Sparkles } from "lucide-react";
import { useOverview } from "../improvement/UserImprovement";
import type { PlanActivityBrief } from "../improvement/api";
import { invokeAi } from "../lib/ai";
import { cn } from "../utils/cn";

export function GrowthPathPage() {
  const { data, loading, error, reload } = useOverview();
  const [aiBusy, setAiBusy] = useState(false);
  const [proposal, setProposal] = useState<string | null>(null);
  const [aiMsg, setAiMsg] = useState<string | null>(null);

  useEffect(() => {
    document.title = "مسیر رشد هوشمند من | آریاسازه";
  }, []);

  const active = data?.active_plan ?? null;
  const metrics = active?.metrics ?? null;
  const today: PlanActivityBrief[] = active?.today ?? [];
  const overdue: PlanActivityBrief[] = active?.overdue ?? [];
  const doneCount = metrics?.completed ?? 0;
  const totalCount = metrics?.total ?? 0;
  const percent = Math.round(metrics?.percent ?? 0);
  const dayIndex = metrics?.day_index ?? 0;
  const plannedDays = metrics?.planned_days ?? 0;

  const suggest = async () => {
    setAiBusy(true);
    setAiMsg(null);
    const ctx = active
      ? `کاربر اکنون در مسیر «${active.title}» است؛ ${doneCount} از ${totalCount} فعالیت کامل شده (روز ${dayIndex} از ${plannedDays}).`
      : "کاربر هنوز مسیر فعالی ندارد.";
    const r = await invokeAi("growth_suggestion", `${ctx}\nیک مسیر رشد ۷ روزه‌ی شخصی با ۳ گام کوچک پیشنهاد بده. برای هر گام: هدف، یک تمرین روزانه‌ی حداکثر ۱۵ دقیقه‌ای با توضیح و هدف علمی، و یک معیار ارزیابی ساده بنویس. لحن حمایتی و فارسی.`);
    setAiBusy(false);
    if (!r.ok) return setAiMsg(r.queued ? `${r.message ?? "درخواست در صف قرار گرفت."} پس از پردازش، اعلان دریافت می‌کنید.` : r.message ?? "پیشنهاد مسیر ناموفق بود.");
    setProposal(r.text ?? null);
  };

  const ActivityRow = ({ a, tone }: { a: PlanActivityBrief; tone: "today" | "overdue" | "done" }) => (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3">
      <div className="min-w-0">
        <p className="truncate text-[14.5px] font-bold text-ink">{a.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12.5px] text-body">
          {typeof a.day_number === "number" && <span>روز {a.day_number.toLocaleString("fa-IR")}</span>}
          {typeof a.duration_minutes === "number" && a.duration_minutes > 0 && <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{a.duration_minutes.toLocaleString("fa-IR")} دقیقه</span>}
          {a.is_required && <span className="font-bold text-steel-deep">الزامی</span>}
        </p>
      </div>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12px] font-extrabold",
          tone === "overdue" ? "bg-[#fbeceb] text-[#a33a34]" : tone === "done" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-steel/10 text-steel-deep"
        )}
      >
        {tone === "overdue" ? "معوق" : tone === "done" ? "انجام‌شده" : "امروز"}
      </span>
    </li>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-2">مسیر رشد و پیشرفت هوشمند</p>
          <h1 className="section-title">کجای مسیر هستید و قدم بعدی چیست؟</h1>
          <p className="section-lead mt-2">اینجا فضای تعاملی پیشرفت شماست؛ متفاوت از پرونده که محل مشاهده‌ی ارزیابی‌هاست. هر گام هدف، فعالیت، وضعیت و معیار ارزیابی مشخص دارد.</p>
        </div>
        <button type="button" onClick={() => void suggest()} disabled={aiBusy} className="btn-primary min-h-11 px-5 text-[14px] disabled:opacity-60">
          {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          پیشنهاد مسیر جدید با هوش مصنوعی
        </button>
      </header>

      {aiMsg && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-2.5 text-[14px] font-semibold text-[#8f322d]">{aiMsg}</p>}
      {proposal && (
        <section className="card-glass p-6" aria-label="مسیر پیشنهادی هوش مصنوعی">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-extrabold text-ink"><Sparkles className="h-5 w-5 text-steel" />پیشنهاد هوشمند (پیش‌نویس — برای شروع، مسیر را از کتابخانه انتخاب کنید)</h2>
          <p className="whitespace-pre-wrap text-[14.5px] leading-8 text-ink">{proposal}</p>
        </section>
      )}

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت مسیر شما…</p>
      ) : error ? (
        <div className="card-glass p-6 text-center">
          <p className="text-[14px] text-body">{error}</p>
          <button type="button" onClick={() => void reload()} className="btn-secondary mt-3 min-h-10 px-5 text-[13.5px]">تلاش مجدد</button>
        </div>
      ) : !active ? (
        <div className="card-glass p-8 text-center">
          <Map className="mx-auto mb-3 h-8 w-8 text-steel" />
          <p className="text-lg font-extrabold text-ink">هنوز مسیر فعالی ندارید</p>
          <p className="mx-auto mt-2 max-w-xl text-[14px] leading-7 text-body">با انجام یک آزمون، سیستم مسیر مناسب را پیشنهاد می‌کند؛ یا از کتابخانه‌ی مسیرها مسیر دلخواه را شروع کنید. پیشنهادهای حساس، پیش از انتشار نهایی، قابل بررسی توسط متخصص هستند.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link to="/tests" className="btn-primary min-h-11 px-6 text-[14px]">شروع با یک آزمون</Link>
            <Link to="/account#improvement" className="btn-secondary min-h-11 px-5 text-[14px]">مشاهده‌ی مسیرهای پیشنهادی</Link>
          </div>
        </div>
      ) : (
        <>
          <section className="card-glass p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-bold text-steel">مسیر فعال{plannedDays > 0 ? ` · روز ${dayIndex.toLocaleString("fa-IR")} از ${plannedDays.toLocaleString("fa-IR")}` : ""}</p>
                <h2 className="mt-1 text-xl font-extrabold text-ink">{active.title}</h2>
                {active.goal && <p className="mt-1 text-[13.5px] text-body">هدف: {active.goal}</p>}
              </div>
              <Link to={`/account/plans/${active.id}`} className="btn-secondary min-h-10 px-5 text-[13.5px]">ورود به محیط انجام <ArrowLeft className="h-4 w-4" /></Link>
            </div>
            <div className="mt-4">
              <div className="mb-1.5 flex justify-between text-[12.5px] font-bold">
                <span className="text-ink">انجام فعالیت‌های برنامه · {doneCount.toLocaleString("fa-IR")} از {totalCount.toLocaleString("fa-IR")}</span>
                <span className="text-steel-deep">{percent.toLocaleString("fa-IR")}٪</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-steel/10" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="درصد انجام فعالیت‌های برنامه">
                <div className="h-full rounded-full bg-gradient-to-l from-[#0284c7] to-[#38bdf8] transition-all duration-700" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
              </div>
            </div>
            <p className="mt-2 text-[12px] leading-6 text-fog">این نوار فقط نشان می‌دهد چه مقدار از فعالیت‌های برنامه انجام شده است؛ ارزیابی تغییرات روان‌شناختی با ارزیابی مجدد آزمون‌ها و نظر متخصص انجام می‌شود.</p>
            {/* گام‌نمای تصویری روزها */}
            {plannedDays > 0 && (
              <ol className="mt-5 flex flex-wrap items-center gap-1.5" aria-label="نمای روزهای مسیر">
                {Array.from({ length: Math.min(plannedDays, 30) }, (_, i) => {
                  const dayNo = i + 1;
                  const passed = dayNo < dayIndex || (dayNo === dayIndex && percent >= 100);
                  const current = dayNo === Math.max(dayIndex, 1);
                  return (
                    <li key={dayNo} title={`روز ${dayNo}`} className={cn("flex h-9 w-9 items-center justify-center rounded-full border text-[12px] font-black", passed ? "border-[#2f8d7c] bg-[#e7f5f0] text-[#256b5e]" : current ? "border-steel bg-steel text-white shadow-chip" : "border-ink/12 bg-white text-fog")}>
                      {passed ? <CheckCircle2 className="h-4 w-4" /> : dayNo.toLocaleString("fa-IR")}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card-glass p-6">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink"><CalendarCheck className="h-5 w-5 text-steel" />فعالیت‌های امروز</h2>
              {today.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-5 text-center text-[13.5px] text-body">فعالیت بازی برای امروز ندارید. <Circle className="mr-1 inline h-3.5 w-3.5" /> از محیط انجام مسیر، فعالیت بعدی را شروع کنید.</p>
              ) : (
                <ul className="space-y-2">{today.map((a) => <ActivityRow key={a.id} a={a} tone="today" />)}</ul>
              )}
              <Link to={`/account/plans/${active.id}`} className="btn-primary mt-4 min-h-10 w-full text-[13.5px]">ثبت انجام فعالیت‌ها</Link>
            </section>
            <section className="card-glass p-6">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink"><Clock3 className="h-5 w-5 text-steel" />معوق و نیازمند توجه ({(overdue.length + (active.overdue_count ?? 0)).toLocaleString("fa-IR")})</h2>
              {overdue.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-5 text-center text-[13.5px] text-body">مورد معوقی ندارید؛ استمرار شما عالی است.</p>
              ) : (
                <ul className="space-y-2">{overdue.map((a) => <ActivityRow key={a.id} a={a} tone="overdue" />)}</ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
