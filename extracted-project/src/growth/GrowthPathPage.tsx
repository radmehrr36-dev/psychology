import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, BadgeCheck, CalendarCheck, CheckCircle2, ClipboardList, MessagesSquare, Pencil, RefreshCw, Route, Sparkles, Stethoscope, TrendingUp } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import { ACTIVITY_STATUS_LABEL, callRpc, type Overview, type Recommendation } from "../improvement/api";
import { proRpc, dateFa, faNum, type ClientCareOverview, type CounselorPathSummary } from "../pro/api";
import { EmptyState, Reveal, SkeletonList } from "../design/ui";
import { cn } from "../utils/cn";
import { aiPathsMode, archiveAiPath, listAiPaths, saveAiPath, type AiPathRow } from "./aiPaths";
import { FREQUENCY_LABEL, compareResults, completeStep, draftDays, markExerciseDone, participation, type ResultRow } from "./logic";

const ACT_FALLBACK: Record<string, string> = { pending: "در انتظار", todo: "در انتظار", in_progress: "در حال انجام", completed: "انجام‌شده", skipped: "ردشده" };
const actLabel = (s: string) => ACTIVITY_STATUS_LABEL[s] ?? ACT_FALLBACK[s] ?? "در انتظار";

interface PlanStep { id: string; day_number: number; title: string; description: string | null }
interface PlanAct { id: string; plan_step_id: string; title: string; status: string; duration_minutes: number | null; is_required: boolean }

interface GrowthData {
  overview: Overview | null;
  recs: Recommendation[];
  counselorPaths: CounselorPathSummary[];
  aiPaths: AiPathRow[];
  aiMode: "remote" | "memory";
  results: ResultRow[];
  planSteps: PlanStep[];
  planActs: PlanAct[];
}

function SourceBadge({ kind }: { kind: "counselor" | "site" | "ai" }) {
  const map = {
    counselor: { text: "مسیر رسمی مشاور", cls: "bg-[#e7f5f0] text-[#256b5e]", icon: Stethoscope },
    site: { text: "مسیر استاندارد سایت", cls: "bg-steel/10 text-steel-deep", icon: BadgeCheck },
    ai: { text: "مسیر شخصی (پیشنهاد AI، تأیید شما)", cls: "bg-[#f1ecfd] text-[#5b3fa8]", icon: Sparkles },
  }[kind];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold", map.cls)}>
      <map.icon className="h-3.5 w-3.5" aria-hidden="true" />
      {map.text}
    </span>
  );
}

function Section({ title, icon, action, children }: { title: string; icon: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Reveal>
      <section className="ds-card p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-ink">
            {icon}
            {title}
          </h2>
          {action}
        </div>
        {children}
      </section>
    </Reveal>
  );
}

function Bar({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-steel/10" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-full rounded-full bg-gradient-to-l from-[var(--c-primary-deep)] to-[var(--c-accent)] transition-[width] duration-700" style={{ width: `${v}%` }} />
    </div>
  );
}

/**
 * صفحه‌ی اختصاصی «مسیر بهبود»: منبع واحد اطلاعات مسیر. داشبورد، نتیجه‌ی آزمون و دستیار فقط خلاصه و پیوند به این صفحه دارند.
 */
export function GrowthPathPage() {
  const { session } = useAuth();
  const { tests } = useSiteData();
  const [data, setData] = useState<GrowthData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const userId = session?.user.id ?? null;

  const load = useCallback(async () => {
    if (!supabase) return setError("اتصال به پایگاه داده برقرار نیست.");
    const db = supabase;
    setError(null);
    const [ov, recs, care, results, ai, aiMode] = await Promise.all([
      callRpc<Overview>("my_improvement_overview"),
      callRpc<Recommendation[]>("my_path_recommendations"),
      proRpc<ClientCareOverview>("client_care_overview"),
      db.from("test_results").select("attempt_id,test_id,total_score,min_score,max_score,interpretation,computed_at").order("computed_at", { ascending: false }).limit(80),
      listAiPaths(),
      aiPathsMode(),
    ]);
    let planSteps: PlanStep[] = [];
    let planActs: PlanAct[] = [];
    const planId = ov.data?.active_plan?.id;
    if (planId) {
      const [s, a] = await Promise.all([
        db.from("user_plan_steps").select("id,day_number,title,description").eq("plan_id", planId).order("day_number").order("sort_order"),
        db.from("user_plan_activities").select("id,plan_step_id,title,status,duration_minutes,is_required").eq("plan_id", planId).order("sort_order"),
      ]);
      planSteps = (s.data ?? []) as PlanStep[];
      planActs = (a.data ?? []) as PlanAct[];
    }
    if (ov.error && care.error && results.error) setError("دریافت اطلاعات مسیر ناموفق بود. اتصال را بررسی و دوباره تلاش کنید.");
    setData({
      overview: ov.data,
      recs: (recs.data ?? []).filter((r) => !r.plan_id),
      counselorPaths: (care.data?.paths ?? []).filter((p) => p.status !== "archived" && p.status !== "draft"),
      aiPaths: ai,
      aiMode,
      results: (results.data ?? []) as ResultRow[],
      planSteps,
      planActs,
    });
  }, []);

  useEffect(() => {
    document.title = "مسیر بهبود من | آریاسازه";
    void load();
  }, [load]);

  const changes = useMemo(() => compareResults(data?.results ?? []), [data?.results]);
  const titleOf = (id: string) => tests.find((t) => t.id === id)?.title ?? "آزمون";

  const updateAiPath = async (row: AiPathRow, steps: AiPathRow["steps"], key: string) => {
    if (!userId) return;
    setBusy(key);
    const next = { ...row, steps };
    const res = await saveAiPath(userId, next);
    setBusy(null);
    if (!res.ok) return setMsg(res.message ?? "ذخیره ناموفق بود.");
    setData((d) => (d ? { ...d, aiPaths: d.aiPaths.map((p) => (p.id === row.id ? next : p)) } : d));
  };

  const archive = async (row: AiPathRow) => {
    if (!window.confirm(`مسیر «${row.title}» بایگانی شود؟ سوابق مشارکت شما حفظ می‌شود.`)) return;
    await archiveAiPath(row.id);
    setData((d) => (d ? { ...d, aiPaths: d.aiPaths.filter((p) => p.id !== row.id) } : d));
  };

  if (!data && !error) {
    return (
      <div className="space-y-4">
        <div className="ds-skeleton h-24 !rounded-[var(--ds-radius-card)]" />
        <SkeletonList rows={4} />
      </div>
    );
  }

  const plan = data?.overview?.active_plan ?? null;
  const metrics = plan?.metrics ?? null;
  const currentDay = Math.max(metrics?.day_index ?? 1, 1);
  const approved = (data?.aiPaths ?? []).filter((p) => p.status === "approved");
  const drafts = (data?.aiPaths ?? []).filter((p) => p.status === "draft");
  const nothing = !plan && (data?.counselorPaths.length ?? 0) === 0 && approved.length === 0 && drafts.length === 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1.5">مسیر بهبود من</p>
          <h1 className="text-[1.7rem] font-extrabold leading-tight text-ink">کجای مسیر هستید و قدم بعدی چیست؟</h1>
          <p className="mt-1.5 max-w-2xl text-[14px] leading-7 text-body">هر مسیر هدف، مراحل، تمرین و زمان بازبینی مشخص دارد. «مشارکت» (انجام تمرین) و «تغییر نتایج آزمون» جدا گزارش می‌شوند؛ انجام تمرین به‌تنهایی به‌معنای بهبود روان‌شناختی نیست.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/account/growth/builder" className="ds-btn ds-btn--primary">
            <MessagesSquare className="h-4 w-4" aria-hidden="true" />
            ساخت مسیر شخصی با گفت‌وگو
          </Link>
          <button type="button" onClick={() => void load()} className="ds-btn ds-btn--secondary ds-btn--icon" aria-label="به‌روزرسانی">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{error}</p>}
      {msg && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{msg}</p>}
      {data?.aiMode === "memory" && (
        <p role="status" className="rounded-2xl bg-[#fdf6e8] px-4 py-3 text-[13px] leading-7 text-[#8a5a14]">ذخیره‌ی دائمی مسیرهای شخصی هنوز در پایگاه داده فعال نشده است؛ مسیرهای شخصی فقط تا پایان همین نشست نگه‌داری می‌شوند.</p>
      )}

      {nothing && (
        <EmptyState
          icon={<Route className="h-6 w-6" />}
          title="هنوز مسیر فعالی ندارید"
          description="با یک آزمون، سیستم مسیر استاندارد مناسب را پیشنهاد می‌کند؛ یا با گفت‌وگو، مسیر شخصی خودتان را بسازید و پس از بازبینی تأیید کنید."
          action={
            <>
              <Link to="/account/growth/builder" className="ds-btn ds-btn--primary">ساخت مسیر با گفت‌وگو</Link>
              <Link to="/tests" className="ds-btn ds-btn--secondary">شروع با یک آزمون</Link>
            </>
          }
        />
      )}

      {/* ───── مسیرهای رسمی مشاور ───── */}
      {(data?.counselorPaths.length ?? 0) > 0 && (
        <Section title="مسیرهای تعریف‌شده توسط مشاور" icon={<Stethoscope className="h-5 w-5 text-steel" aria-hidden="true" />}>
          <p className="mb-3 text-[12.5px] leading-6 text-body">این مسیرها رسمی‌اند و فقط مشاور شما آن‌ها را تغییر می‌دهد؛ دستیار هوشمند اجازه‌ی تغییرشان را ندارد.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {data!.counselorPaths.map((p) => (
              <article key={p.id} className="rounded-3xl border border-[var(--c-line)] bg-white/80 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <SourceBadge kind="counselor" />
                  <span className="text-[12px] font-bold text-body">{p.counselor_name}</span>
                </div>
                <h3 className="text-[16px] font-extrabold text-ink">{p.title}</h3>
                {p.goal && <p className="mt-1 text-[13px] leading-6 text-body">هدف: {p.goal}</p>}
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[12px] font-bold">
                    <span className="text-ink">مشارکت: {faNum(p.metrics.exercises_completed)} از {faNum(p.metrics.exercises_total)} تمرین</span>
                    <span className="text-body">{faNum(p.metrics.steps_completed)} از {faNum(p.metrics.steps_total)} مرحله</span>
                  </div>
                  <Bar value={p.metrics.percent} label="درصد انجام تمرین‌های مسیر مشاور" />
                </div>
                <Link to={`/account/counselor/paths/${p.id}`} className="ds-btn ds-btn--secondary ds-btn--sm mt-3">
                  مشاهده‌ی مراحل و تمرین‌ها
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        </Section>
      )}

      {/* ───── مسیر استاندارد سایت (خط زمانی واقعی) ───── */}
      {plan && (
        <Section
          title={plan.title}
          icon={<Route className="h-5 w-5 text-steel" aria-hidden="true" />}
          action={
            <Link to={`/account/plans/${plan.id}`} className="ds-btn ds-btn--secondary ds-btn--sm">
              محیط انجام برنامه
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        >
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SourceBadge kind="site" />
            {metrics && metrics.planned_days > 0 && <span className="text-[12.5px] font-bold text-body">روز {faNum(currentDay)} از {faNum(metrics.planned_days)} · پایان برنامه‌ریزی‌شده: {dateFa(plan.planned_end_date)}</span>}
          </div>
          {plan.goal && <p className="mb-3 text-[13.5px] leading-7 text-body">هدف: {plan.goal}</p>}
          {metrics && (
            <div className="mb-4">
              <div className="mb-1 flex justify-between text-[12.5px] font-bold">
                <span className="text-ink">مشارکت: {faNum(metrics.completed)} از {faNum(metrics.total)} فعالیت انجام شده</span>
                <span className="text-steel-deep">{faNum(Math.round(metrics.percent))}٪</span>
              </div>
              <Bar value={metrics.percent} label="درصد انجام فعالیت‌های برنامه" />
            </div>
          )}
          {data!.planSteps.length > 0 ? (
            <ol className="ds-timeline" aria-label="مراحل مسیر">
              {data!.planSteps.map((s) => {
                const acts = data!.planActs.filter((a) => a.plan_step_id === s.id);
                const done = acts.length > 0 && acts.every((a) => a.status === "completed" || a.status === "skipped");
                const state = done ? "done" : s.day_number <= currentDay ? "active" : "pending";
                return (
                  <li key={s.id} className="ds-timeline__item" data-state={state}>
                    <span className="ds-timeline__node" aria-hidden="true">{done ? <CheckCircle2 className="h-4 w-4" /> : faNum(s.day_number)}</span>
                    <div className={cn("rounded-3xl border p-4", state === "active" ? "border-[var(--c-line-strong)] bg-white shadow-[var(--ds-shadow-sm)]" : "border-[var(--c-line)] bg-white/70")}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[15px] font-extrabold text-ink">روز {faNum(s.day_number)} · {s.title}</h3>
                        <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold", state === "done" ? "bg-[#e7f5f0] text-[#256b5e]" : state === "active" ? "bg-steel text-white" : "bg-ink/6 text-body")}>
                          {state === "done" ? "انجام‌شده" : state === "active" ? "در جریان" : "پیش رو"}
                        </span>
                      </div>
                      {s.description && <p className="mt-1 text-[13px] leading-6 text-body">{s.description}</p>}
                      {acts.length > 0 && (
                        <ul className="mt-2.5 flex flex-wrap gap-1.5">
                          {acts.map((a) => (
                            <li key={a.id}>
                              <Link to={`/account/plans/${plan.id}/activities/${a.id}`} className="chip !min-h-9 text-[12px]">
                                {a.title}
                                <span className="text-fog">· {actLabel(a.status)}{a.duration_minutes ? ` · ${faNum(a.duration_minutes)} دقیقه` : ""}</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="rounded-2xl bg-[var(--c-soft)] px-4 py-3 text-[13px] text-body">مراحل این برنامه در «محیط انجام برنامه» قابل مشاهده است.</p>
          )}
        </Section>
      )}

      {/* ───── مسیرهای شخصی (AI + تأیید کاربر) ───── */}
      {(approved.length > 0 || drafts.length > 0) && (
        <Section
          title="مسیرهای شخصی من"
          icon={<Sparkles className="h-5 w-5 text-steel" aria-hidden="true" />}
          action={<Link to="/account/growth/builder" className="ds-btn ds-btn--secondary ds-btn--sm">مسیر جدید</Link>}
        >
          <div className="space-y-5">
            {approved.map((p) => {
              const part = participation(p.steps);
              const reviewDue = p.review_at && p.review_at <= new Date().toISOString().slice(0, 10);
              return (
                <article key={p.id}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <SourceBadge kind="ai" />
                      <span className="rounded-full bg-[#e7f5f0] px-2.5 py-1 text-[11.5px] font-extrabold text-[#256b5e]">نسخه‌ی تأییدشده</span>
                    </div>
                    <div className="flex gap-1.5">
                      <Link to={`/account/growth/builder?id=${p.id}`} className="ds-btn ds-btn--ghost ds-btn--sm">
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        ویرایش
                      </Link>
                      <button type="button" onClick={() => void archive(p)} className="ds-btn ds-btn--ghost ds-btn--sm">بایگانی</button>
                    </div>
                  </div>
                  <h3 className="text-[16.5px] font-extrabold text-ink">{p.title}</h3>
                  {p.goal && <p className="mt-1 text-[13.5px] leading-7 text-body">هدف: {p.goal}</p>}
                  {p.reason && <p className="mt-1 rounded-2xl bg-[var(--c-soft)] px-3.5 py-2 text-[13px] leading-6 text-body"><strong className="text-ink">چرا این مسیر:</strong> {p.reason}</p>}
                  <p className="mt-2 text-[12.5px] font-bold text-body">
                    مشارکت: {faNum(part.sessions)} نوبت تمرین ثبت‌شده · {faNum(part.stepsDone)} از {faNum(part.stepsTotal)} مرحله · حدود {faNum(draftDays(p.steps))} روز
                    {p.review_at ? ` · بازبینی: ${dateFa(p.review_at)}` : ""}
                  </p>
                  {reviewDue && (
                    <p className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-[#fdf6e8] px-3.5 py-2 text-[13px] font-semibold text-[#8a5a14]">
                      <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                      زمان بازبینی این مسیر رسیده است. برای دیدن تغییر واقعی، آزمون مرتبط را دوباره انجام دهید.
                      <Link to="/tests" className="font-extrabold underline">آزمون‌ها</Link>
                    </p>
                  )}
                  <ol className="ds-timeline mt-3" aria-label={`مراحل ${p.title}`}>
                    {p.steps.map((s, si) => (
                      <li key={s.id} className="ds-timeline__item" data-state={s.status}>
                        <span className="ds-timeline__node" aria-hidden="true">{s.status === "done" ? <CheckCircle2 className="h-4 w-4" /> : faNum(si + 1)}</span>
                        <div className={cn("rounded-3xl border p-4", s.status === "active" ? "border-[var(--c-line-strong)] bg-white shadow-[var(--ds-shadow-sm)]" : "border-[var(--c-line)] bg-white/70")}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-[15px] font-extrabold text-ink">{s.title}</h4>
                            <span className="text-[12px] font-bold text-body">{faNum(s.duration_days)} روز · {s.status === "done" ? "تکمیل‌شده" : s.status === "active" ? "مرحله‌ی فعلی" : "پیش رو"}</span>
                          </div>
                          {s.goal && <p className="mt-1 text-[13px] leading-6 text-body">{s.goal}</p>}
                          <ul className="mt-2.5 space-y-2">
                            {s.exercises.map((e, ei) => {
                              const today = (e.last_done_at ?? "").slice(0, 10) === new Date().toISOString().slice(0, 10);
                              return (
                                <li key={e.id} className="rounded-2xl bg-[var(--c-soft)] px-3.5 py-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-[13.5px] font-bold text-ink">{e.title} <span className="font-semibold text-fog">· {faNum(e.minutes)} دقیقه · {FREQUENCY_LABEL[e.frequency]}</span></p>
                                    {s.status !== "pending" && (
                                      <button type="button" disabled={today || busy === e.id} onClick={() => void updateAiPath(p, markExerciseDone(p.steps, si, ei, new Date().toISOString()), e.id)} className="ds-btn ds-btn--secondary ds-btn--sm">
                                        {today ? "امروز ثبت شد" : "ثبت انجام امروز"}
                                      </button>
                                    )}
                                  </div>
                                  {e.instructions && <p className="mt-1 whitespace-pre-line text-[12.5px] leading-6 text-body">{e.instructions}</p>}
                                  {e.done_count > 0 && <p className="mt-1 text-[11.5px] font-bold text-steel-deep">{faNum(e.done_count)} نوبت ثبت‌شده</p>}
                                </li>
                              );
                            })}
                          </ul>
                          {s.status === "active" && (
                            <button type="button" disabled={busy === s.id} onClick={() => void updateAiPath(p, completeStep(p.steps, si), s.id)} className="ds-btn ds-btn--primary ds-btn--sm mt-3">
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              این مرحله را کامل کردم
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </article>
              );
            })}
            {drafts.length > 0 && (
              <div>
                <p className="mb-2 text-[13px] font-extrabold text-ink">پیش‌نویس‌های تأییدنشده</p>
                <ul className="space-y-2">
                  {drafts.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-[var(--c-line-strong)] bg-white/70 px-4 py-3">
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-bold text-ink">{p.title || "مسیر بدون عنوان"}</span>
                        <span className="text-[12px] text-body">نسخه‌ی پیشنهادی · هنوز فعال نشده · {dateFa(p.updated_at)}</span>
                      </span>
                      <Link to={`/account/growth/builder?id=${p.id}`} className="ds-btn ds-btn--secondary ds-btn--sm">ادامه‌ی ویرایش و تأیید</Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Section>
      )}

      {/* ───── مشارکت در برابر تغییر واقعی نتایج ───── */}
      <Section title="تغییر نتایج آزمون‌ها (جدا از مشارکت)" icon={<TrendingUp className="h-5 w-5 text-steel" aria-hidden="true" />}>
        {changes.length === 0 ? (
          <p className="rounded-2xl bg-[var(--c-soft)] px-4 py-3.5 text-[13.5px] leading-7 text-body">
            هنوز داده‌ی قابل‌مقایسه‌ای وجود ندارد. برای گزارش تغییر، باید یک آزمون را دست‌کم دو بار در زمان‌های مختلف انجام داده باشید. تا آن زمان هیچ عددی به‌عنوان «بهبود» نمایش داده نمی‌شود.
          </p>
        ) : (
          <ul className="space-y-2">
            {changes.map((c) => (
              <li key={c.test_id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--c-soft)] px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-ink">{titleOf(c.test_id)}</span>
                  <span className="text-[12.5px] text-body">
                    {faNum(c.count)} نوبت در {faNum(c.days)} روز · اولین: {faNum(c.first.total_score, 2)}{c.first.interpretation?.label ? ` (${c.first.interpretation.label})` : ""} ← آخرین: {faNum(c.latest.total_score, 2)}{c.latest.interpretation?.label ? ` (${c.latest.interpretation.label})` : ""}
                  </span>
                </span>
                <span className="rounded-full bg-white px-3 py-1 text-[12.5px] font-extrabold text-ink">
                  {c.comparable && c.delta !== null ? `تغییر نمره: ${c.delta > 0 ? "+" : ""}${faNum(c.delta, 2)}` : "نسخه‌ی آزمون تغییر کرده؛ مقایسه‌ی عددی معتبر نیست"}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] leading-6 text-fog">تغییر نمره فقط تفاوت دو نوبت را نشان می‌دهد و معنای آن به همان آزمون بستگی دارد (نمره‌ی بیشتر همیشه به‌معنای وضعیت بهتر نیست). این گزارش تشخیص یا ارزیابی بالینی نیست.</p>
      </Section>

      {/* ───── پیشنهادهای استاندارد بر اساس نتایج ───── */}
      {(data?.recs.length ?? 0) > 0 && (
        <Section title="مسیرهای استاندارد پیشنهادی بر اساس نتایج شما" icon={<ClipboardList className="h-5 w-5 text-steel" aria-hidden="true" />}>
          <ul className="grid gap-3 md:grid-cols-2">
            {data!.recs.slice(0, 4).map((r) => (
              <li key={r.id} className="rounded-3xl border border-[var(--c-line)] bg-white/80 p-4">
                <SourceBadge kind="site" />
                <h3 className="mt-2 text-[15.5px] font-extrabold text-ink">{r.title}</h3>
                {r.reason && <p className="mt-1 text-[13px] leading-6 text-body"><strong className="text-ink">دلیل پیشنهاد:</strong> {r.reason}</p>}
                <p className="mt-1 text-[12.5px] text-body">{faNum(r.duration_days)} روزه</p>
                <Link to={`/account/paths/${r.path_id}?attempt=${r.attempt_id}`} className="ds-btn ds-btn--secondary ds-btn--sm mt-3">مشاهده‌ی جزئیات و شروع</Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
