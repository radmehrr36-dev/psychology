import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Bell, CalendarClock, ClipboardList, MessageSquare, Route, Stethoscope } from "lucide-react";
import { dateTimeFa, faNum, proRpc, type ClientCareOverview } from "../pro/api";
import { PathChip, ProBar } from "../pro/ui";

export function ClientCareSummary() {
  const [data, setData] = useState<ClientCareOverview | null>(null);

  useEffect(() => {
    let cancelled = false;
    void proRpc<ClientCareOverview>("client_care_overview").then((r) => {
      if (!cancelled && !r.error && r.data) setData(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return null;

  const activePaths = data.paths.filter((p) => p.status === "active" || p.status === "paused");
  const openTests = data.assigned_tests.filter((t) => t.status === "assigned" || t.status === "started");
  const upcomingSessions = data.sessions.filter((s) => s.status === "requested" || s.status === "confirmed");
  const unread = data.relationships.reduce((sum, r) => sum + (r.unread_messages ?? 0), 0);

  if (
    data.invitations.length === 0 &&
    activePaths.length === 0 &&
    openTests.length === 0 &&
    upcomingSessions.length === 0 &&
    data.reminders.length === 0 &&
    unread === 0
  ) {
    return null;
  }

  return (
    <section aria-labelledby="care-summary-title" className="card-glass space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="care-summary-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
          <Stethoscope className="h-5 w-5 text-steel" />
          مسیرها و همراهی مشاور من
        </h2>
        <Link to="/account/counselor" className="inline-flex items-center gap-1 text-[13.5px] font-bold text-steel">
          باز کردن بخش مشاور <ArrowLeft className="h-3.5 w-3.5" />
        </Link>
      </div>

      {data.invitations.length > 0 && (
        <div className="rounded-2xl border border-steel/25 bg-[#eef0fb] p-4">
          <p className="font-bold text-ink">{faNum(data.invitations.length)} دعوت‌نامه‌ی جدید از طرف مشاور دارید</p>
          <Link to="/account/counselor" className="btn-primary mt-2.5 min-h-10 px-4 text-[13.5px]">
            مشاهده و بررسی رضایت‌نامه <ArrowLeft className="h-4 w-4" />
          </Link>
        </div>
      )}

      {data.reminders.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3 text-[13.5px]">
          <span className="flex items-center gap-2 font-bold text-ink"><Bell className="h-4 w-4 text-steel" />{data.reminders[0].message}</span>
          <Link to="/account/counselor" className="font-bold text-steel">مشاهده</Link>
        </div>
      )}

      {activePaths.length > 0 && (
        <div className="space-y-3">
          {activePaths.map((cp) => (
            <div key={cp.id} className="rounded-2xl bg-cream p-4">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold text-ink"><Route className="h-4 w-4 text-steel" />{cp.title}</span>
                <PathChip status={cp.status} />
              </div>
              <p className="mb-2 text-[12.5px] text-body">از طرف {cp.counselor_name} · {faNum(cp.metrics.steps_completed)} از {faNum(cp.metrics.steps_total)} مرحله</p>
              <ProBar value={cp.metrics.percent} />
              <div className="mt-3 flex items-center justify-between text-[13px]">
                <span className="font-bold text-ink">{faNum(cp.metrics.percent)}٪ تکمیل</span>
                <Link to={`/account/counselor/paths/${cp.id}`} className="font-bold text-steel">انجام تمرین‌ها <ArrowLeft className="inline h-3.5 w-3.5" /></Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {openTests.length > 0 && (
        <ul className="space-y-2">
          {openTests.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3 text-[13.5px]">
              <span className="flex items-center gap-2 font-bold text-ink"><ClipboardList className="h-4 w-4 text-steel" />آزمون پیشنهادی: {t.title}</span>
              <Link to={`/tests/${t.slug}/take`} className="font-bold text-steel">شروع آزمون <ArrowLeft className="inline h-3.5 w-3.5" /></Link>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-3 text-[13px] text-body">
        {upcomingSessions.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-cream px-3 py-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-steel" />
            جلسه‌ی پیش رو: <strong className="text-ink">{dateTimeFa(upcomingSessions[0].scheduled_at)}</strong>
          </span>
        )}
        {unread > 0 && (
          <Link to="/account/counselor" className="inline-flex items-center gap-1.5 rounded-full bg-[#fbeceb] px-3 py-1.5 font-bold text-[#a33a34]">
            <MessageSquare className="h-3.5 w-3.5" />
            {faNum(unread)} پیام خوانده‌نشده از مشاور
          </Link>
        )}
      </div>
    </section>
  );
}
