import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  Check,
  ClipboardList,
  LockKeyhole,
  MessageSquare,
  Route,
  ShieldCheck,
  Stethoscope,
  Unplug,
  UserPlus,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { cn } from "../utils/cn";
import { useConfirm } from "../improvement/useConfirm";
import {
  DEFAULT_SCOPES,
  SCOPE_LABELS,
  SESSION_MODE_LABEL,
  dateFa,
  dateTimeFa,
  faNum,
  proRpc,
  type ClientCareOverview,
  type ConsentScopes,
  type SessionMode,
} from "../pro/api";
import { PathChip, ProBar, ProCard, ProNotice, ProSpinner, RelChip, SessionChip, proInput } from "../pro/ui";
import { CounselorThread } from "../pro/CounselorThread";

interface PublicExpertOption {
  id: string;
  display_name: string;
  title: string | null;
  specialties?: string[];
  accepting_clients?: boolean;
}

interface AvailableSlot {
  scheduled_at: string;
  duration_minutes: number;
  session_mode: SessionMode;
  location_note: string | null;
}

export function ClientCarePage() {
  const [params, setParams] = useSearchParams();
  const { ask, dialog } = useConfirm();
  const [data, setData] = useState<ClientCareOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [inviteCode, setInviteCode] = useState(params.get("invite") ?? "");
  const [inviteScopes, setInviteScopes] = useState<ConsentScopes>({ ...DEFAULT_SCOPES });
  const [busy, setBusy] = useState(false);

  // انتخاب مشاور برای درخواست اتصال
  const [experts, setExperts] = useState<PublicExpertOption[]>([]);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestForm, setRequestForm] = useState({ psychologist_id: "", message: "", scopes: { ...DEFAULT_SCOPES } });

  // نوبت‌دهی
  const [bookingRelId, setBookingRelId] = useState<string | null>(null);
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [bookingNote, setBookingNote] = useState("");
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);

  // چت
  const [chatRelId, setChatRelId] = useState<string | null>(null);

  // ویرایش دسترسی
  const [editingConsentRel, setEditingConsentRel] = useState<string | null>(null);
  const [editScopes, setEditScopes] = useState<ConsentScopes>({ ...DEFAULT_SCOPES });

  const load = useCallback(async () => {
    setLoading(true);
    const res = await proRpc<ClientCareOverview>("client_care_overview");
    if (res.error) setError(res.error);
    else {
      setError(null);
      setData(res.data);
      const firstActive = res.data?.relationships.find((r) => r.status === "active")?.id ?? null;
      setChatRelId((cur) => (cur && res.data?.relationships.some((r) => r.id === cur) ? cur : firstActive));
      setBookingRelId((cur) => (cur && res.data?.relationships.some((r) => r.id === cur) ? cur : firstActive));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!supabase) return;
    supabase
      .from("psychologists")
      .select("id,display_name,title,specialties,accepting_clients")
      .eq("is_active", true)
      .eq("verification_status", "verified")
      .order("display_name")
      .then(({ data: rows }) => {
        if (rows) setExperts(rows as PublicExpertOption[]);
      });
  }, []);

  const respondInvitation = async (relId: string | null, code: string | null, accept: boolean, scopes?: ConsentScopes) => {
    setBusy(true);
    setMsg(null);
    const res = await proRpc<string>("client_respond_invitation", {
      p_relationship_id: relId,
      p_invite_code: code,
      p_accept: accept,
      p_scopes: scopes ?? inviteScopes,
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    if (code) {
      setInviteCode("");
      setParams({});
    }
    setMsg({ kind: "ok", text: accept ? "اتصال با رضایت شما فعال شد." : "دعوت رد شد." });
    await load();
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    await respondInvitation(null, inviteCode.trim(), true, inviteScopes);
  };

  const requestCounselor = async (e: FormEvent) => {
    e.preventDefault();
    if (!requestForm.psychologist_id) return setMsg({ kind: "err", text: "یک مشاور انتخاب کنید." });
    setBusy(true);
    const res = await proRpc("client_request_counselor", {
      p_psychologist_id: requestForm.psychologist_id,
      p_message: requestForm.message.trim() || null,
      p_scopes: requestForm.scopes,
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setRequestOpen(false);
    setRequestForm({ psychologist_id: "", message: "", scopes: { ...DEFAULT_SCOPES } });
    setMsg({ kind: "ok", text: "درخواست ارتباط برای مشاور ارسال شد." });
    await load();
  };

  const saveScopes = async (relId: string) => {
    setBusy(true);
    const res = await proRpc("client_update_consent", { p_relationship_id: relId, p_scopes: editScopes });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setEditingConsentRel(null);
    setMsg({ kind: "ok", text: "محدوده‌ی دسترسی‌های مشاور به‌روزرسانی شد." });
    await load();
  };

  const revokeConsent = async (relId: string, name: string) => {
    if (!(await ask({
      title: "لغو رضایت و قطع دسترسی مشاور",
      description: `با لغو رضایت، دسترسی «${name}» به پرونده، نتایج آزمون‌ها و اطلاعات شما فوراً قطع می‌شود. سوابق و نتایج شما در حساب خودتان بدون حذف حفظ می‌شوند. ادامه می‌دهید؟`,
      confirmLabel: "لغو رضایت و قطع دسترسی",
      dangerous: true,
    }))) return;
    setBusy(true);
    const res = await proRpc("client_revoke_consent", { p_relationship_id: relId });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "رضایت شما لغو و دسترسی مشاور قطع شد." });
    await load();
  };

  const fetchSlots = async (relId: string) => {
    setSlotsLoading(true);
    setSelectedSlot(null);
    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
    const res = await proRpc<AvailableSlot[]>("client_available_slots", { p_relationship_id: relId, p_from: from, p_to: to });
    setSlotsLoading(false);
    if (res.error) setMsg({ kind: "err", text: res.error });
    else setSlots(res.data ?? []);
  };

  const bookSlot = async () => {
    if (!bookingRelId || !selectedSlot) return;
    setBusy(true);
    const res = await proRpc("client_request_session", {
      p_relationship_id: bookingRelId,
      p_scheduled_at: selectedSlot.scheduled_at,
      p_mode: selectedSlot.session_mode,
      p_note: bookingNote.trim() || null,
    });
    setBusy(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setSelectedSlot(null);
    setBookingNote("");
    setSlots([]);
    setMsg({ kind: "ok", text: "درخواست نوبت ثبت و برای مشاور ارسال شد." });
    await load();
  };

  const cancelSession = async (id: string) => {
    const res = await proRpc("client_cancel_session", { p_session_id: id });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "جلسه لغو شد." });
    await load();
  };

  const markReminderRead = async (id: string) => {
    await proRpc("client_mark_reminder_read", { p_reminder_id: id });
    await load();
  };

  if (loading) return <ProSpinner label="دریافت اطلاعات بخش مشاور…" />;

  const activeRels = (data?.relationships ?? []).filter((r) => r.status === "active");
  const activeChatRel = activeRels.find((r) => r.id === chatRelId) ?? activeRels[0] ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-label mb-1">همراهی تخصصی</p>
          <h1 className="section-title">مشاور، مسیرهای اختصاصی و جلسات من</h1>
          <p className="mt-1 text-[14.5px] leading-7 text-body">اتصال به مشاور فقط با رضایت صریح شما فعال می‌شود و هر زمان می‌توانید دسترسی را محدود یا قطع کنید.</p>
        </div>
        {experts.length > 0 && (
          <button type="button" onClick={() => setRequestOpen((v) => !v)} className="btn-secondary min-h-11 px-4 text-[14px]">
            <UserPlus className="h-4 w-4" />درخواست ارتباط با متخصص
          </button>
        )}
      </header>

      {error && <ProNotice tone="info">{error}</ProNotice>}
      {msg && <ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice>}

      {/* یادآوری‌های جلسه */}
      {data && data.reminders.length > 0 && (
        <div className="space-y-2">
          {data.reminders.map((rm) => (
            <div key={rm.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-steel/20 bg-[#eef0fb] px-4 py-3 text-[14px]">
              <span className="flex items-center gap-2 font-bold text-ink">
                <Bell className="h-4 w-4 text-steel" />
                {rm.message}
              </span>
              <button type="button" onClick={() => void markReminderRead(rm.id)} className="text-[12.5px] font-bold text-steel">متوجه شدم</button>
            </div>
          ))}
        </div>
      )}

      {/* دعوت‌نامه‌های در انتظار پذیرش */}
      {data && data.invitations.length > 0 && (
        <ProCard className="border border-steel/25">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
            <Stethoscope className="h-5 w-5 text-steel" />
            دعوت‌نامه‌های اتصال از سوی مشاور
          </h2>
          <div className="space-y-4">
            {data.invitations.map((inv) => (
              <div key={inv.id} className="rounded-2xl bg-cream p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-ink">{inv.counselor_name}{inv.counselor_title ? ` · ${inv.counselor_title}` : ""}</p>
                    <p className="text-[12.5px] text-body">ارسال دعوت: {dateTimeFa(inv.created_at)}</p>
                  </div>
                </div>
                {inv.invite_message && <p className="mb-3 text-[13.5px] text-body">{inv.invite_message}</p>}
                <p className="mb-2 text-[13px] font-bold text-ink">دسترسی‌های درخواستی مشاور (قابل تنظیم پیش از تأیید):</p>
                <div className="mb-4 grid gap-2 sm:grid-cols-2">
                  {SCOPE_LABELS.map((sc) => {
                    const checked = inviteScopes[sc.key] ?? inv.requested_scopes[sc.key];
                    return (
                      <label key={sc.key} className="flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px]">
                        <input
                          type="checkbox"
                          checked={Boolean(checked)}
                          onChange={(e) => setInviteScopes({ ...inviteScopes, [sc.key]: e.target.checked })}
                          className="mt-0.5 h-4 w-4 accent-[#4a58a6]"
                        />
                        <span><strong className="block text-ink">{sc.label}</strong><span className="text-body">{sc.hint}</span></span>
                      </label>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => void respondInvitation(inv.id, null, true, inviteScopes)} className="btn-primary min-h-10 px-5 text-[13.5px]">
                    <Check className="h-4 w-4" />پذیرش و تأیید رضایت‌نامه
                  </button>
                  <button type="button" disabled={busy} onClick={() => void respondInvitation(inv.id, null, false)} className="btn-secondary min-h-10 px-4 text-[13.5px] !text-[#a33a34]">رد دعوت</button>
                </div>
              </div>
            ))}
          </div>
        </ProCard>
      )}

      {/* پذیرش با کد دعوت */}
      <ProCard>
        <h2 className="mb-2 text-base font-bold text-ink">اتصال با کد دعوت مشاور</h2>
        <p className="mb-3 text-[13.5px] text-body">اگر مشاور به شما کد دعوت داده است، آن را وارد کنید تا درخواست رضایت‌نامه برایتان نمایش داده شود.</p>
        <form onSubmit={submitCode} className="flex flex-wrap gap-2">
          <input dir="ltr" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="INVITE CODE" className={`${proInput} max-w-xs text-left`} />
          <button type="submit" disabled={busy || !inviteCode.trim()} className="btn-primary min-h-11 px-5 text-[14px]">بررسی و اتصال</button>
        </form>
      </ProCard>

      {/* درخواست ارتباط با متخصص */}
      {requestOpen && (
        <ProCard>
          <h2 className="mb-3 text-lg font-semibold text-ink">درخواست ارتباط با متخصص</h2>
          <form onSubmit={requestCounselor} className="space-y-3" noValidate>
            <label className="block">
              <span className="mb-1 block text-[13px] font-bold text-ink">انتخاب متخصص تأییدشده *</span>
              <select value={requestForm.psychologist_id} onChange={(e) => setRequestForm({ ...requestForm, psychologist_id: e.target.value })} className={proInput}>
                <option value="">انتخاب کنید…</option>
                {experts.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.display_name}{ex.title ? ` — ${ex.title}` : ""}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[13px] font-bold text-ink">پیام یا موضوع درخواست (اختیاری)</span>
              <textarea rows={2} value={requestForm.message} onChange={(e) => setRequestForm({ ...requestForm, message: e.target.value })} className={`${proInput} py-2`} />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className="btn-primary min-h-10 px-5 text-[13.5px]">ارسال درخواست</button>
              <button type="button" onClick={() => setRequestOpen(false)} className="btn-secondary min-h-10 px-4 text-[13.5px]">انصراف</button>
            </div>
          </form>
        </ProCard>
      )}

      {/* مسیرهای اختصاصی مشاور */}
      <ProCard>
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
          <Route className="h-5 w-5 text-steel" />
          مسیرهای اختصاصی بهبود من
        </h2>
        {!data || data.paths.length === 0 ? (
          <p className="rounded-2xl bg-cream px-4 py-5 text-[14px] text-body">هنوز مسیر اختصاصی از طرف مشاور برای شما تعریف نشده است.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.paths.map((cp) => (
              <div key={cp.id} className="rounded-2xl border border-ink/8 bg-white/85 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-body">از طرف {cp.counselor_name}</span>
                  <PathChip status={cp.status} />
                </div>
                <h3 className="text-lg font-semibold text-ink">{cp.title}</h3>
                {cp.goal && <p className="mt-1 text-[13.5px] text-body">{cp.goal}</p>}
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[12.5px] font-bold">
                    <span>{faNum(cp.metrics.percent)}٪ تکمیل</span>
                    <span className="text-body">{faNum(cp.metrics.steps_completed)} از {faNum(cp.metrics.steps_total)} مرحله</span>
                  </div>
                  <ProBar value={cp.metrics.percent} />
                </div>
                <Link to={`/account/counselor/paths/${cp.id}`} className="btn-primary mt-4 min-h-10 w-full text-[13.5px]">
                  مشاهده و انجام تمرین‌ها <ArrowLeft className="h-4 w-4" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </ProCard>

      {/* آزمون‌های اختصاص‌یافته */}
      {data && data.assigned_tests.length > 0 && (
        <ProCard>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
            <ClipboardList className="h-5 w-5 text-steel" />
            آزمون‌های پیشنهادی / اختصاص‌یافته‌ی مشاور
          </h2>
          <ul className="space-y-2.5">
            {data.assigned_tests.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-cream px-4 py-3">
                <div>
                  <p className="font-bold text-ink">{a.title}</p>
                  <p className="text-[12.5px] text-body">
                    مشاور: {a.counselor_name}{a.due_date ? ` · مهلت: ${dateFa(a.due_date)}` : ""}
                    {a.note_for_client ? ` · ${a.note_for_client}` : ""}
                  </p>
                </div>
                {a.status === "completed" && a.attempt_id ? (
                  <Link to={`/tests/${a.slug}/result/${a.attempt_id}`} className="btn-secondary min-h-10 px-4 text-[13px]">مشاهده‌ی نتیجه</Link>
                ) : (
                  <Link to={`/tests/${a.slug}/take`} className="btn-primary min-h-10 px-4 text-[13px]">
                    {a.status === "started" ? "ادامه‌ی آزمون" : "شروع آزمون"} <ArrowLeft className="h-3.5 w-3.5" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </ProCard>
      )}

      {/* جلسات و نوبت‌دهی */}
      {activeRels.length > 0 && (
        <ProCard>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
              <CalendarClock className="h-5 w-5 text-steel" />
              جلسات و نوبت‌دهی
            </h2>
            {bookingRelId && (
              <button type="button" onClick={() => void fetchSlots(bookingRelId)} className="btn-secondary min-h-10 px-4 text-[13.5px]">
                مشاهده‌ی زمان‌های آزاد مشاور
              </button>
            )}
          </div>

          {slotsLoading && <ProSpinner label="دریافت زمان‌های آزاد…" />}
          {slots.length > 0 && (
            <div className="mb-4 rounded-2xl bg-cream p-4">
              <p className="mb-2 text-[13.5px] font-bold text-ink">یک زمان آزاد برای ۱۴ روز آینده انتخاب کنید:</p>
              <div className="flex flex-wrap gap-2">
                {slots.slice(0, 24).map((sl) => {
                  const on = selectedSlot?.scheduled_at === sl.scheduled_at;
                  return (
                    <button
                      key={sl.scheduled_at}
                      type="button"
                      onClick={() => setSelectedSlot(sl)}
                      className={cn(
                        "rounded-xl border px-3 py-2 text-[12.5px] font-bold transition-colors",
                        on ? "border-steel bg-steel text-white" : "border-ink/12 bg-white text-ink hover:border-steel"
                      )}
                    >
                      {dateTimeFa(sl.scheduled_at)} ({SESSION_MODE_LABEL[sl.session_mode]})
                    </button>
                  );
                })}
              </div>
              {selectedSlot && (
                <div className="mt-3 space-y-2 border-t border-ink/8 pt-3">
                  <input value={bookingNote} onChange={(e) => setBookingNote(e.target.value)} placeholder="توضیح کوتاه برای مشاور (اختیاری)…" className={proInput} />
                  <button type="button" disabled={busy} onClick={() => void bookSlot()} className="btn-primary min-h-10 px-5 text-[13.5px]">ثبت درخواست نوبت</button>
                </div>
              )}
            </div>
          )}

          {data && data.sessions.length === 0 ? (
            <p className="text-[13.5px] text-body">هنوز جلسه‌ای ثبت نشده است.</p>
          ) : (
            <ul className="space-y-2.5">
              {data?.sessions.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/8 bg-white/80 p-3.5">
                  <div>
                    <p className="font-bold text-ink">{s.title} — {s.counselor_name}</p>
                    <p className="text-[12.5px] text-body">{dateTimeFa(s.scheduled_at)} · {faNum(s.duration_minutes)} دقیقه · {SESSION_MODE_LABEL[s.session_mode]}</p>
                    {s.meeting_url && (
                      <a href={s.meeting_url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[12.5px] font-bold text-steel underline">ورود به جلسه‌ی آنلاین</a>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <SessionChip status={s.status} />
                    {(s.status === "requested" || s.status === "confirmed") && (
                      <button type="button" onClick={() => void cancelSession(s.id)} className="text-[12.5px] font-bold text-[#a33a34]">لغو</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ProCard>
      )}

      {/* گفت‌وگو با مشاور */}
      {activeChatRel && (
        <ProCard>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
              <MessageSquare className="h-5 w-5 text-steel" />
              گفت‌وگو با {activeChatRel.counselor_name}
            </h2>
            {activeRels.length > 1 && (
              <select value={activeChatRel.id} onChange={(e) => setChatRelId(e.target.value)} className={`${proInput} w-auto`}>
                {activeRels.map((r) => <option key={r.id} value={r.id}>{r.counselor_name}</option>)}
              </select>
            )}
          </div>
          <CounselorThread
            relationshipId={activeChatRel.id}
            mode="client"
            canSend={Boolean(activeChatRel.consent?.scopes.messaging)}
            peerName={activeChatRel.counselor_name}
            onRead={() => void load()}
          />
        </ProCard>
      )}

      {/* مدیریت رضایت و دسترسی‌ها */}
      {data && data.relationships.length > 0 && (
        <ProCard>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
            <ShieldCheck className="h-5 w-5 text-steel" />
            مشاوران و مدیریت رضایت‌نامه‌ها
          </h2>
          <div className="space-y-3">
            {data.relationships.map((r) => (
              <div key={r.id} className="rounded-2xl border border-ink/8 bg-white/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-ink">{r.counselor_name}{r.counselor_title ? ` · ${r.counselor_title}` : ""}</p>
                    <p className="text-[12.5px] text-body">
                      {r.connected_at ? `اتصال: ${dateFa(r.connected_at)}` : `ثبت: ${dateFa(r.created_at)}`}
                      {r.disconnected_at ? ` · قطع: ${dateFa(r.disconnected_at)}` : ""}
                    </p>
                  </div>
                  <RelChip status={r.status} />
                </div>

                {r.status === "active" && r.consent && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingConsentRel(editingConsentRel === r.id ? null : r.id);
                        setEditScopes({ ...r.consent!.scopes });
                      }}
                      className="btn-secondary min-h-9 px-3.5 text-[12.5px]"
                    >
                      <LockKeyhole className="h-3.5 w-3.5" />تنظیم سطح دسترسی
                    </button>
                    <button type="button" onClick={() => void revokeConsent(r.id, r.counselor_name)} className="btn-secondary min-h-9 px-3.5 text-[12.5px] !text-[#a33a34]">
                      <Unplug className="h-3.5 w-3.5" />لغو رضایت و قطع دسترسی
                    </button>
                  </div>
                )}

                {editingConsentRel === r.id && (
                  <div className="mt-3 grid gap-2 rounded-2xl bg-cream p-3 sm:grid-cols-2">
                    {SCOPE_LABELS.map((sc) => (
                      <label key={sc.key} className="flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px]">
                        <input
                          type="checkbox"
                          checked={editScopes[sc.key]}
                          onChange={(e) => setEditScopes({ ...editScopes, [sc.key]: e.target.checked })}
                          className="mt-0.5 h-4 w-4 accent-[#4a58a6]"
                        />
                        <span><strong className="block text-ink">{sc.label}</strong></span>
                      </label>
                    ))}
                    <div className="sm:col-span-2 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void saveScopes(r.id)} className="btn-primary min-h-9 px-4 text-[13px]">ذخیره دسترسی‌ها</button>
                      <button type="button" onClick={() => setEditingConsentRel(null)} className="btn-secondary min-h-9 px-4 text-[13px]">انصراف</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {data.access_logs.length > 0 && (
            <div className="mt-5 border-t border-ink/8 pt-4">
              <p className="mb-2 text-[13px] font-bold text-ink">گزارش شفاف دسترسی به اطلاعات پرونده‌ی شما</p>
              <ul className="space-y-1 text-[12px] text-body">
                {data.access_logs.slice(0, 8).map((l) => (
                  <li key={l.id} className="flex justify-between rounded-xl bg-cream px-3 py-1.5">
                    <span>{l.counselor_name ?? "مشاور"} · {l.action}</span>
                    <span>{dateTimeFa(l.created_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ProCard>
      )}
      {dialog}
    </div>
  );
}
