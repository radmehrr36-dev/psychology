import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  MessageSquare,
  Plus,
  Route,
  UserPlus,
  Users,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { dateTimeFa, faNum, proRpc, SESSION_MODE_LABEL, type ProDashboardOverview } from "./api";
import { ProCard, ProNotice, ProSpinner, SessionChip } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";

export function ProDashboardPage() {
  const { profile } = useAuth();
  const { row, loading: gateLoading } = usePsychologistProfile();
  const [data, setData] = useState<ProDashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const verified = row?.verification_status === "verified";

  const load = useCallback(async () => {
    if (!verified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await proRpc<ProDashboardOverview>("pro_dashboard_overview");
    if (res.error) setError(res.error);
    else {
      setError(null);
      setData(res.data);
    }
    setLoading(false);
  }, [verified]);

  useEffect(() => {
    if (!gateLoading) void load();
  }, [gateLoading, load]);

  const respondRequest = async (id: string, accept: boolean) => {
    setBusyId(id);
    setActionMsg(null);
    const res = await proRpc("pro_respond_client_request", { p_relationship_id: id, p_accept: accept });
    setBusyId(null);
    if (res.error) return setActionMsg({ kind: "err", text: res.error });
    setActionMsg({ kind: "ok", text: accept ? "درخواست مراجع تأیید و پرونده فعال شد." : "درخواست رد شد." });
    await load();
  };

  if (gateLoading) return <ProSpinner label="در حال آماده‌سازی پنل مشاور…" />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  const s = data?.stats;
  const pendingTotal = (s?.pending_client_requests ?? 0) + (s?.pending_session_requests ?? 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-label mb-1">داشبورد تخصصی مشاور</p>
          <h1 className="section-title">سلام{row?.display_name || profile?.full_name ? `، ${row?.display_name || profile?.full_name}` : ""}</h1>
          <p className="mt-1 text-[14.5px] leading-7 text-body">نمای لحظه‌ای از مراجعان، مسیرهای بهبود، تمرین‌ها، جلسات و موارد نیازمند پیگیری شما.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/pro/clients?invite=1" data-assistant-control="pro.dashboard.invite_btn" className="btn-primary min-h-11 bg-steel-deep px-5 text-[14px] hover:bg-steel">
            <Plus className="h-4 w-4" />
            افزودن / دعوت مراجع
          </Link>
          <Link to="/pro/schedule" data-assistant-control="pro.dashboard.schedule_btn" className="btn-secondary min-h-11 px-4 text-[14px]">
            <CalendarClock className="h-4 w-4" />
            تقویم و نوبت‌ها
          </Link>
        </div>
      </header>

      {error && <ProNotice tone="error">{error}</ProNotice>}
      {actionMsg && <ProNotice tone={actionMsg.kind === "ok" ? "ok" : "error"}>{actionMsg.text}</ProNotice>}

      {loading ? (
        <ProSpinner label="دریافت آمار واقعی داشبورد…" />
      ) : data && s ? (
        <>
          <section data-assistant-section="pro.dashboard.stats" className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6" aria-label="شاخص‌های عملیاتی">
            {[
              { label: "مراجعان فعال", value: s.active_clients, sub: `${faNum(s.new_clients_30d)} جدید در ۳۰ روز اخیر`, icon: Users, to: "/pro/clients" },
              { label: "مراجعان جدید", value: s.new_clients_30d, sub: "متصل‌شده در ۳۰ روز گذشته", icon: UserPlus, to: "/pro/clients?status=active" },
              { label: "مسیرهای بهبود فعال", value: s.active_paths, sub: "مسیرهای در حال اجرای مراجعان", icon: Route, to: "/pro/clients" },
              { label: "تمرین‌های انجام‌شده", value: s.completed_exercises, sub: `${faNum(s.pending_exercises)} تمرین در انتظار`, icon: ClipboardCheck, to: "/pro/clients" },
              { label: "جلسات پیش رو", value: s.upcoming_sessions, sub: `${faNum(s.pending_session_requests)} نوبت منتظر تأیید`, icon: CalendarClock, to: "/pro/schedule" },
              { label: "درخواست‌ها و پیام‌ها", value: pendingTotal + s.unread_messages, sub: `${faNum(s.unread_messages)} پیام خوانده‌نشده`, icon: MessageSquare, to: "/pro/messages" },
            ].map((k) => (
              <Link key={k.label} to={k.to} className="card-glass flex flex-col p-4 transition-transform duration-200 hover:-translate-y-0.5">
                <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-steel-deep/12 text-steel-deep">
                  <k.icon className="h-4.5 w-4.5" />
                </span>
                <p className="text-[13px] font-semibold text-body">{k.label}</p>
                <p className="mt-0.5 text-2xl font-semibold text-ink">{faNum(k.value)}</p>
                <p className="mt-auto pt-1 text-[12px] text-fog">{k.sub}</p>
              </Link>
            ))}
          </section>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* موارد نیازمند پیگیری */}
            <ProCard className="lg:col-span-6" data-assistant-section="pro.dashboard.followups">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                  <Bell className="h-5 w-5 text-steel-deep" />
                  نیازمند پیگیری مشاور
                </h2>
                <span className="rounded-full bg-cream px-3 py-0.5 text-[12.5px] font-bold text-body">
                  {faNum(data.follow_ups.length + data.client_requests.length)} مورد
                </span>
              </div>

              {data.client_requests.length > 0 && (
                <div className="mb-4 space-y-2.5" data-assistant-section="pro.dashboard.requests">
                  <p className="text-[13px] font-bold text-steel">درخواست‌های جدید مراجعان</p>
                  {data.client_requests.map((req) => (
                    <div key={req.id} className="rounded-2xl border border-steel-deep/20 bg-[#e9f4f2]/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-ink">{req.client_name}</p>
                          <p className="text-[12.5px] text-body">ثبت درخواست: {dateTimeFa(req.created_at)}</p>
                        </div>
                        <div className="flex gap-1.5">
                          <button type="button" disabled={busyId === req.id} onClick={() => void respondRequest(req.id, true)} className="btn-primary min-h-9 bg-steel-deep px-3.5 text-[13px] hover:bg-steel">تأیید</button>
                          <button type="button" disabled={busyId === req.id} onClick={() => void respondRequest(req.id, false)} className="btn-secondary min-h-9 px-3.5 text-[13px] !text-[#a33a34]">رد</button>
                        </div>
                      </div>
                      {req.invite_message && <p className="mt-2 text-[13.5px] leading-6 text-body">{req.invite_message}</p>}
                    </div>
                  ))}
                </div>
              )}

              {data.follow_ups.length === 0 && data.client_requests.length === 0 ? (
                <div className="rounded-2xl bg-cream px-4 py-8 text-center">
                  <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-steel-deep" />
                  <p className="font-bold text-ink">مورد فوری برای پیگیری ثبت نشده است</p>
                  <p className="mt-1 text-[13.5px] text-body">پاسخ‌های بررسی‌نشده، پیام‌های جدید و تمرین‌های معوق اینجا نمایش داده می‌شوند.</p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {data.follow_ups.map((f, idx) => (
                    <li key={`${f.kind}-${f.relationship_id}-${idx}`}>
                      <Link
                        to={
                          f.kind === "unread_message"
                            ? `/pro/clients/${f.relationship_id}?tab=messages`
                            : f.path_id
                              ? `/pro/clients/${f.relationship_id}/paths/${f.path_id}`
                              : `/pro/clients/${f.relationship_id}`
                        }
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3 transition-colors hover:bg-cream-alt"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[14.5px] font-bold text-ink">{f.title}</p>
                          <p className="text-[12.5px] text-body">{f.client_name} · {dateTimeFa(f.at)}</p>
                        </div>
                        <ArrowLeft className="h-4 w-4 shrink-0 text-steel-deep" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </ProCard>

            {/* جلسات پیش رو */}
            <ProCard className="lg:col-span-6" data-assistant-section="pro.dashboard.upcoming_sessions">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                  <CalendarClock className="h-5 w-5 text-steel-deep" />
                  جلسات پیش رو
                </h2>
                <Link to="/pro/schedule" className="text-[13.5px] font-bold text-steel-deep">مدیریت تقویم</Link>
              </div>
              {data.upcoming_sessions.length === 0 ? (
                <div className="rounded-2xl bg-cream px-4 py-8 text-center">
                  <Clock className="mx-auto mb-2 h-6 w-6 text-fog" />
                  <p className="font-bold text-ink">جلسه‌ی آینده‌ای ثبت نشده است</p>
                  <p className="mt-1 text-[13.5px] text-body">از بخش تقویم و نوبت‌ها می‌توانید زمان‌های آزاد خود را تعریف یا جلسه ثبت کنید.</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {data.upcoming_sessions.map((ses) => (
                    <li key={ses.id} className="rounded-2xl border border-ink/6 bg-white/80 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link to={`/pro/clients/${ses.relationship_id}?tab=sessions`} className="font-bold text-ink hover:text-steel-deep">
                          {ses.client_name} — {ses.title}
                        </Link>
                        <SessionChip status={ses.status} />
                      </div>
                      <p className="mt-1 text-[13px] text-body">
                        {dateTimeFa(ses.scheduled_at)} · {faNum(ses.duration_minutes)} دقیقه · {SESSION_MODE_LABEL[ses.session_mode]}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </ProCard>

            {/* فعالیت‌های اخیر */}
            <ProCard className="lg:col-span-12" data-assistant-section="pro.dashboard.activities">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                  <Activity className="h-5 w-5 text-steel-deep" />
                  فعالیت‌های اخیر مراجعان و مسیرها
                </h2>
              </div>
              {data.recent_activities.length === 0 ? (
                <p className="rounded-2xl bg-cream px-4 py-6 text-center text-[14px] text-body">هنوز فعالیتی ثبت نشده است. با دعوت مراجع و تعریف مسیر، گزارش فعالیت‌ها اینجا ظاهر می‌شود.</p>
              ) : (
                <ul className="divide-y divide-ink/6">
                  {data.recent_activities.map((a, idx) => (
                    <li key={idx} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[14.5px] font-semibold text-ink">{a.summary}</p>
                        <p className="text-[12.5px] text-body">{a.client_name} · {dateTimeFa(a.at)}</p>
                      </div>
                      <Link
                        to={a.path_id ? `/pro/clients/${a.relationship_id}/paths/${a.path_id}` : `/pro/clients/${a.relationship_id}`}
                        className="inline-flex items-center gap-1 text-[13px] font-bold text-steel-deep"
                      >
                        مشاهده <ArrowLeft className="h-3.5 w-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </ProCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
