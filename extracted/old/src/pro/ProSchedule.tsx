import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Bell, CalendarClock, Clock3, Plus, Trash2 } from "lucide-react";
import {
  SESSION_MODE_LABEL,
  WEEKDAYS_FA,
  dateFa,
  dateTimeFa,
  faNum,
  proRpc,
  type AvailabilitySlot,
  type ClientSummary,
  type CounselorSessionRow,
  type SessionMode,
} from "./api";
import { ProCard, ProNotice, ProSpinner, SessionChip, proInput } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";

export function ProSchedulePage() {
  const { row, loading: gateLoading } = usePsychologistProfile();
  const verified = row?.verification_status === "verified";

  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [sessions, setSessions] = useState<CounselorSessionRow[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState("");

  // فرم زمان آزاد
  const [availForm, setAvailForm] = useState({
    kind: "weekly" as "weekly" | "date",
    weekday: "0",
    specific_date: "",
    start_time: "09:00",
    end_time: "13:00",
    slot_minutes: "50",
    session_mode: "online" as SessionMode,
    location_note: "",
    is_blocked: false,
  });
  const [savingAvail, setSavingAvail] = useState(false);

  // فرم ثبت جلسه
  const [sesForm, setSesForm] = useState({
    relationship_id: "",
    title: "جلسه‌ی مشاوره",
    date: "",
    time: "10:00",
    duration: "50",
    mode: "online" as SessionMode,
    meeting_url: "",
    location_note: "",
  });
  const [savingSes, setSavingSes] = useState(false);

  // تغییر زمان
  const [rescheduleTarget, setRescheduleTarget] = useState<{ id: string; date: string; time: string } | null>(null);

  const load = useCallback(async () => {
    if (!verified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const [av, ses, cls] = await Promise.all([
      proRpc<AvailabilitySlot[]>("pro_manage_availability", { p_action: "list" }),
      proRpc<CounselorSessionRow[]>("pro_list_sessions", { p_relationship_id: null, p_status: statusFilter }),
      proRpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "active" }),
    ]);
    if (av.error || ses.error) setError(av.error ?? ses.error);
    else {
      setError(null);
      setSlots(av.data ?? []);
      setSessions(ses.data ?? []);
      setClients(cls.data ?? []);
    }
    setLoading(false);
  }, [verified, statusFilter]);

  useEffect(() => {
    if (!gateLoading) void load();
  }, [gateLoading, load]);

  const addSlot = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (availForm.kind === "date" && !availForm.specific_date) return setMsg({ kind: "err", text: "تاریخ مشخص را وارد کنید." });
    setSavingAvail(true);
    const res = await proRpc("pro_manage_availability", {
      p_action: "save",
      p_id: null,
      p_payload: {
        weekday: availForm.kind === "weekly" ? Number(availForm.weekday) : null,
        specific_date: availForm.kind === "date" ? availForm.specific_date : null,
        start_time: availForm.start_time,
        end_time: availForm.end_time,
        slot_minutes: Number(availForm.slot_minutes) || 50,
        session_mode: availForm.session_mode,
        location_note: availForm.location_note.trim(),
        is_blocked: availForm.kind === "date" ? availForm.is_blocked : false,
        is_active: true,
      },
    });
    setSavingAvail(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "بازه زمانی در تقویم ذخیره شد." });
    await load();
  };

  const deleteSlot = async (id: string) => {
    const res = await proRpc("pro_manage_availability", { p_action: "delete", p_id: id });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    await load();
  };

  const createSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!sesForm.relationship_id || !sesForm.date || !sesForm.time) {
      return setMsg({ kind: "err", text: "مراجع، تاریخ و ساعت جلسه را مشخص کنید." });
    }
    setSavingSes(true);
    setMsg(null);
    const scheduled = new Date(`${sesForm.date}T${sesForm.time}:00`).toISOString();
    const res = await proRpc("pro_create_session", {
      p_relationship_id: sesForm.relationship_id,
      p_scheduled_at: scheduled,
      p_duration_minutes: Number(sesForm.duration) || 50,
      p_mode: sesForm.mode,
      p_title: sesForm.title.trim() || "جلسه‌ی مشاوره",
      p_meeting_url: sesForm.meeting_url.trim() || null,
      p_location_note: sesForm.location_note.trim() || null,
    });
    setSavingSes(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setSesForm({ ...sesForm, date: "", meeting_url: "" });
    setMsg({ kind: "ok", text: "جلسه در تقویم ثبت و تأیید شد." });
    await load();
  };

  const actSession = async (id: string, action: string, scheduledAt?: string) => {
    setMsg(null);
    const res = await proRpc("pro_update_session", {
      p_session_id: id,
      p_action: action,
      ...(scheduledAt ? { p_scheduled_at: scheduledAt } : {}),
    });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setRescheduleTarget(null);
    setMsg({ kind: "ok", text: "وضعیت جلسه به‌روزرسانی شد." });
    await load();
  };

  const sendReminder = async (id: string) => {
    const res = await proRpc("pro_send_session_reminder", { p_session_id: id });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "یادآوری درون‌برنامه‌ای برای مراجع ارسال شد." });
    await load();
  };

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  const requests = sessions.filter((s) => s.status === "requested");

  return (
    <div className="space-y-6">
      <header>
        <p className="section-label mb-1">نوبت‌دهی و تقویم</p>
        <h1 className="section-title">زمان‌های آزاد و جلسات</h1>
        <p className="mt-1 text-[14.5px] leading-7 text-body">زمان‌های حضور هفتگی یا تاریخ‌های مشخص را تعریف کنید تا مراجعان بتوانند درخواست نوبت ثبت کنند.</p>
      </header>

      {error && <ProNotice tone="error">{error}</ProNotice>}
      {msg && <ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice>}

      {loading ? (
        <ProSpinner label="دریافت تقویم و جلسات…" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* زمان‌های آزاد مشاور */}
          <ProCard className="lg:col-span-5" data-assistant-section="pro.schedule.availability">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
              <Clock3 className="h-5 w-5 text-steel-deep" />
              زمان‌های آزاد من
            </h2>
            <form onSubmit={addSlot} className="mb-4 grid gap-3 rounded-2xl bg-cream p-3.5 sm:grid-cols-2" noValidate>
              <label className="block">
                <span className="mb-1 block text-[12.5px] font-bold text-ink">نوع بازه</span>
                <select value={availForm.kind} onChange={(e) => setAvailForm({ ...availForm, kind: e.target.value as "weekly" | "date" })} className={proInput}>
                  <option value="weekly">تکرار هفتگی</option>
                  <option value="date">تاریخ مشخص / مسدودسازی</option>
                </select>
              </label>
              {availForm.kind === "weekly" ? (
                <label className="block">
                  <span className="mb-1 block text-[12.5px] font-bold text-ink">روز هفته</span>
                  <select value={availForm.weekday} onChange={(e) => setAvailForm({ ...availForm, weekday: e.target.value })} className={proInput}>
                    {WEEKDAYS_FA.map((d, idx) => <option key={idx} value={idx}>{d}</option>)}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="mb-1 block text-[12.5px] font-bold text-ink">تاریخ</span>
                  <input type="date" value={availForm.specific_date} onChange={(e) => setAvailForm({ ...availForm, specific_date: e.target.value })} className={proInput} />
                </label>
              )}
              <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">از ساعت</span><input type="time" value={availForm.start_time} onChange={(e) => setAvailForm({ ...availForm, start_time: e.target.value })} className={proInput} /></label>
              <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">تا ساعت</span><input type="time" value={availForm.end_time} onChange={(e) => setAvailForm({ ...availForm, end_time: e.target.value })} className={proInput} /></label>
              <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">مدت هر نوبت (دقیقه)</span><input type="number" min={15} max={180} value={availForm.slot_minutes} onChange={(e) => setAvailForm({ ...availForm, slot_minutes: e.target.value })} className={proInput} /></label>
              <label className="block">
                <span className="mb-1 block text-[12.5px] font-bold text-ink">نوع جلسه</span>
                <select value={availForm.session_mode} onChange={(e) => setAvailForm({ ...availForm, session_mode: e.target.value as SessionMode })} className={proInput}>
                  {Object.entries(SESSION_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {availForm.kind === "date" && (
                <label className="flex items-center gap-2 text-[13px] font-semibold text-ink sm:col-span-2">
                  <input type="checkbox" checked={availForm.is_blocked} onChange={(e) => setAvailForm({ ...availForm, is_blocked: e.target.checked })} className="h-4 w-4 accent-steel" />
                  این تاریخ تعطیل/مسدود باشد (بدون نوبت‌دهی)
                </label>
              )}
              <div className="sm:col-span-2">
                <button type="submit" disabled={savingAvail} className="btn-primary min-h-10 w-full bg-steel-deep text-[13.5px] hover:bg-steel">
                  <Plus className="h-4 w-4" />افزودن بازه زمانی
                </button>
              </div>
            </form>

            {slots.length === 0 ? (
              <p className="text-[13.5px] text-body">هنوز بازه‌ای تعریف نکرده‌اید.</p>
            ) : (
              <ul className="space-y-2 text-[13px]">
                {slots.map((sl) => (
                  <li key={sl.id} className="flex items-center justify-between gap-2 rounded-2xl border border-ink/8 bg-white/80 px-3.5 py-2.5">
                    <div>
                      <p className="font-bold text-ink">
                        {sl.weekday !== null ? `هر ${WEEKDAYS_FA[sl.weekday]}` : dateFa(sl.specific_date)} · {sl.start_time.slice(0, 5)} تا {sl.end_time.slice(0, 5)}
                      </p>
                      <p className="text-[12px] text-body">
                        {sl.is_blocked ? "روز مسدودشده" : `${SESSION_MODE_LABEL[sl.session_mode]} · هر نوبت ${faNum(sl.slot_minutes)} دقیقه`}
                      </p>
                    </div>
                    <button type="button" onClick={() => void deleteSlot(sl.id)} className="flex h-8 w-8 items-center justify-center rounded-lg text-[#a33a34] hover:bg-[#fbeceb]" aria-label="حذف بازه"><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            )}
          </ProCard>

          {/* صف درخواست‌ها + جلسات + ثبت جلسه */}
          <div className="space-y-5 lg:col-span-7">
            {requests.length > 0 && (
              <ProCard className="border border-steel-deep/25" data-assistant-section="pro.schedule.requests">
                <h2 className="mb-3 text-lg font-semibold text-ink">درخواست‌های نوبت در انتظار تأیید ({faNum(requests.length)})</h2>
                <ul className="space-y-2.5">
                  {requests.map((s) => (
                    <li key={s.id} className="rounded-2xl bg-[#e9f4f2]/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-ink">{s.client_name} — {s.title}</p>
                          <p className="text-[13px] text-body">{dateTimeFa(s.scheduled_at)} · {SESSION_MODE_LABEL[s.session_mode]}</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" onClick={() => void actSession(s.id, "confirm")} className="btn-primary min-h-9 bg-steel-deep px-3.5 text-[12.5px]">تأیید</button>
                          <button type="button" onClick={() => setRescheduleTarget({ id: s.id, date: "", time: "10:00" })} className="btn-secondary min-h-9 px-3 text-[12.5px]">تغییر زمان</button>
                          <button type="button" onClick={() => void actSession(s.id, "reject")} className="btn-secondary min-h-9 px-3 text-[12.5px] !text-[#a33a34]">رد</button>
                        </div>
                      </div>
                      {s.client_note && <p className="mt-2 text-[13px] text-body">یادداشت مراجع: {s.client_note}</p>}
                    </li>
                  ))}
                </ul>
              </ProCard>
            )}

            <ProCard data-assistant-section="pro.schedule.create">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
                <CalendarClock className="h-5 w-5 text-steel-deep" />
                ثبت جلسه‌ی جدید
              </h2>
              {clients.length === 0 ? (
                <p className="text-[13.5px] text-body">برای ثبت جلسه، ابتدا باید مراجع فعالی داشته باشید.</p>
              ) : (
                <form onSubmit={createSession} className="grid gap-3 sm:grid-cols-3" noValidate>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[12.5px] font-bold text-ink">مراجع *</span>
                    <select value={sesForm.relationship_id} onChange={(e) => setSesForm({ ...sesForm, relationship_id: e.target.value })} className={proInput}>
                      <option value="">انتخاب مراجع…</option>
                      {clients.map((c) => <option key={c.id} value={c.id}>{c.client_name}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12.5px] font-bold text-ink">نوع جلسه</span>
                    <select value={sesForm.mode} onChange={(e) => setSesForm({ ...sesForm, mode: e.target.value as SessionMode })} className={proInput}>
                      {Object.entries(SESSION_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">تاریخ *</span><input type="date" value={sesForm.date} onChange={(e) => setSesForm({ ...sesForm, date: e.target.value })} className={proInput} /></label>
                  <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">ساعت *</span><input type="time" value={sesForm.time} onChange={(e) => setSesForm({ ...sesForm, time: e.target.value })} className={proInput} /></label>
                  <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">مدت (دقیقه)</span><input type="number" min={15} max={240} value={sesForm.duration} onChange={(e) => setSesForm({ ...sesForm, duration: e.target.value })} className={proInput} /></label>
                  {sesForm.mode === "online" ? (
                    <label className="block sm:col-span-3"><span className="mb-1 block text-[12.5px] font-bold text-ink">لینک جلسه‌ی آنلاین (HTTPS بیرونی در صورت استفاده)</span><input dir="ltr" value={sesForm.meeting_url} onChange={(e) => setSesForm({ ...sesForm, meeting_url: e.target.value })} placeholder="https://..." className={`${proInput} text-left`} /></label>
                  ) : (
                    <label className="block sm:col-span-3"><span className="mb-1 block text-[12.5px] font-bold text-ink">آدرس یا توضیح مکان</span><input value={sesForm.location_note} onChange={(e) => setSesForm({ ...sesForm, location_note: e.target.value })} className={proInput} /></label>
                  )}
                  <div className="sm:col-span-3">
                    <button type="submit" disabled={savingSes} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ثبت و تأیید جلسه</button>
                  </div>
                </form>
              )}
            </ProCard>

            <ProCard data-assistant-section="pro.schedule.list">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-ink">تقویم و تاریخچه جلسات</h2>
                <select data-assistant-control="pro.schedule.status_filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${proInput} w-auto`} aria-label="فیلتر وضعیت جلسات">
                  <option value="">همه‌ی وضعیت‌ها</option>
                  <option value="requested">در انتظار تأیید</option>
                  <option value="confirmed">تأییدشده</option>
                  <option value="completed">برگزارشده</option>
                  <option value="cancelled">لغوشده</option>
                  <option value="no_show">عدم حضور</option>
                </select>
              </div>
              {sessions.length === 0 ? (
                <p className="text-[13.5px] text-body">جلسه‌ای با این فیلتر یافت نشد.</p>
              ) : (
                <ul className="space-y-3">
                  {sessions.map((s) => (
                    <li key={s.id} className="rounded-2xl border border-ink/8 bg-white/80 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <Link to={`/pro/clients/${s.relationship_id}?tab=sessions`} className="font-bold text-ink hover:text-steel-deep">
                            {s.client_name} — {s.title}
                          </Link>
                          <p className="text-[13px] text-body">{dateTimeFa(s.scheduled_at)} · {faNum(s.duration_minutes)} دقیقه · {SESSION_MODE_LABEL[s.session_mode]}</p>
                        </div>
                        <SessionChip status={s.status} />
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {s.status === "confirmed" && (
                          <>
                            <button type="button" onClick={() => void actSession(s.id, "complete")} className="btn-primary min-h-9 bg-steel-deep px-3.5 text-[12.5px]">برگزار شد</button>
                            <button type="button" onClick={() => setRescheduleTarget({ id: s.id, date: "", time: "10:00" })} className="btn-secondary min-h-9 px-3 text-[12.5px]">تغییر زمان</button>
                            <button type="button" onClick={() => void sendReminder(s.id)} className="btn-secondary min-h-9 px-3 text-[12.5px]"><Bell className="h-3.5 w-3.5" />یادآوری</button>
                            <button type="button" onClick={() => void actSession(s.id, "no_show")} className="btn-secondary min-h-9 px-3 text-[12.5px]">عدم حضور</button>
                            <button type="button" onClick={() => void actSession(s.id, "cancel")} className="btn-secondary min-h-9 px-3 text-[12.5px] !text-[#a33a34]">لغو</button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </ProCard>
          </div>
        </div>
      )}

      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4" onClick={() => setRescheduleTarget(null)}>
          <div role="dialog" aria-modal="true" aria-label="تغییر زمان جلسه" className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-3 text-lg font-semibold text-ink">تغییر زمان جلسه</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تاریخ جدید</span><input type="date" value={rescheduleTarget.date} onChange={(e) => setRescheduleTarget({ ...rescheduleTarget, date: e.target.value })} className={proInput} /></label>
              <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">ساعت جدید</span><input type="time" value={rescheduleTarget.time} onChange={(e) => setRescheduleTarget({ ...rescheduleTarget, time: e.target.value })} className={proInput} /></label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRescheduleTarget(null)} className="btn-secondary min-h-10 px-4 text-[13px]">انصراف</button>
              <button
                type="button"
                disabled={!rescheduleTarget.date || !rescheduleTarget.time}
                onClick={() => void actSession(rescheduleTarget.id, "reschedule", new Date(`${rescheduleTarget.date}T${rescheduleTarget.time}:00`).toISOString())}
                className="btn-primary min-h-10 bg-steel-deep px-5 text-[13px]"
              >
                ثبت زمان جدید
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
