import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarClock, Loader2, MapPin, Phone, Star, Video } from "lucide-react";
import { backend } from "../lib/backend";
import { proRpc, dateTimeFa, faNum, SESSION_MODE_LABEL, SESSION_STATUS_LABEL, type CounselorSessionRow, type ClientCareOverview, type SessionMode } from "../pro/api";
import { cn } from "../utils/cn";

type Filter = "all" | "upcoming" | "requested" | "past";

const MODE_ICON: Record<SessionMode, typeof Video> = { online: Video, in_person: MapPin, phone: Phone };

/** خطای جلوگیری از تداخل (اعمال‌شده در دیتابیس) به پیام قابل‌فهم */
function sessionError(msg: string): { text: string; overlap: boolean } {
  if (/تداخل|overlap|conflict|exclusion|23P01/i.test(msg)) return { text: "این بازه با جلسه‌ی دیگری تداخل دارد. لطفاً زمان دیگری انتخاب کنید؛ فهرست زمان‌های آزاد به‌روزرسانی شد.", overlap: true };
  return { text: msg, overlap: false };
}

interface AltInfo { proposed_alternative_at?: string | null; proposed_alternative_note?: string | null }

function Stars({ value, onPick, disabled }: { value: number; onPick?: (n: number) => void; disabled?: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5" role={onPick ? "radiogroup" : undefined} aria-label="امتیاز">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role={onPick ? "radio" : undefined}
          aria-checked={onPick ? value === n : undefined}
          aria-label={`${n.toLocaleString("fa-IR")} ستاره`}
          disabled={!onPick || disabled}
          onClick={() => onPick?.(n)}
          className={cn(!onPick && "cursor-default")}
        >
          <Star className={cn("h-5 w-5", n <= value ? "fill-amber-400 text-amber-400" : "text-ink/20")} />
        </button>
      ))}
    </span>
  );
}

export function SessionsCenter({ mode }: { mode: "user" | "pro" }) {
  const [sessions, setSessions] = useState<CounselorSessionRow[]>([]);
  const [rels, setRels] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  // رزرو جدید (کاربر)
  const [bookingRel, setBookingRel] = useState("");
  const [slots, setSlots] = useState<Array<{ scheduled_at: string; duration_minutes: number; session_mode: SessionMode; location_note: string | null }>>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");

  // زمان جایگزین (متخصص)
  const [altId, setAltId] = useState<string | null>(null);
  const [altDate, setAltDate] = useState("");
  const [altTime, setAltTime] = useState("");
  const [altNote, setAltNote] = useState("");

  // امتیاز (کاربر)
  const [rateId, setRateId] = useState<string | null>(null);
  const [rateVal, setRateVal] = useState(5);
  const [rateComment, setRateComment] = useState("");
  const [rated, setRated] = useState<Record<string, number>>({});
  const [alts, setAlts] = useState<Record<string, AltInfo>>({});

  const load = useCallback(async () => {
    setLoading(true);
    if (mode === "user") {
      const res = await proRpc<ClientCareOverview>("client_care_overview");
      if (res.error) setError(res.error);
      else {
        setError(null);
        setSessions(res.data?.sessions ?? []);
        const act = (res.data?.relationships ?? []).filter((r) => r.status === "active").map((r) => ({ id: r.id, name: r.counselor_name }));
        setRels(act);
        setBookingRel((cur) => (act.some((a) => a.id === cur) ? cur : act[0]?.id ?? ""));
      }
      if (backend) {
        const { data } = await backend.from("session_ratings").select("session_id,rating");
        const m: Record<string, number> = {};
        ((data ?? []) as Array<{ session_id: string; rating: number }>).forEach((r) => { m[r.session_id] = r.rating; });
        setRated(m);
      }
    } else {
      const res = await proRpc<CounselorSessionRow[]>("pro_list_sessions", { p_relationship_id: null, p_status: "" });
      if (res.error) setError(res.error);
      else {
        setError(null);
        setSessions(res.data ?? []);
      }
    }
    setLoading(false);
  }, [mode]);

  useEffect(() => {
    void load();
  }, [load]);

  // جزئیات زمان جایگزین مستقیماً از counselor_sessions (RLS: فقط طرفین جلسه)
  useEffect(() => {
    const ids = sessions.filter((x) => x.status === "alternative_proposed").map((x) => x.id);
    if (!backend || ids.length === 0) return setAlts({});
    void backend.from("counselor_sessions").select("*").in("id", ids).then(({ data }) => {
      const m: Record<string, AltInfo> = {};
      ((data ?? []) as Array<{ id: string } & AltInfo>).forEach((r) => { m[r.id] = { proposed_alternative_at: r.proposed_alternative_at ?? null, proposed_alternative_note: r.proposed_alternative_note ?? null }; });
      setAlts(m);
    });
  }, [sessions]);

  // به‌روزرسانی زنده‌ی جلسات در هر دو پنل
  useEffect(() => {
    if (!backend) return;
    const ch = backend.channel(`sessions-${mode}`).on("postgres_changes", { event: "*", schema: "public", table: "counselor_sessions" }, () => {
      void load();
    }).subscribe();
    return () => {
      void backend!.removeChannel(ch);
    };
  }, [mode, load]);

  const fetchSlots = async () => {
    if (!bookingRel) return setMsg({ kind: "err", text: "ابتدا ارتباط فعال با مشاور را انتخاب کنید." });
    setSlotsLoading(true);
    setPicked(null);
    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10);
    const res = await proRpc<Array<{ scheduled_at: string; duration_minutes: number; session_mode: SessionMode; location_note: string | null }>>("client_available_slots", { p_relationship_id: bookingRel, p_from: from, p_to: to });
    setSlotsLoading(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setSlots(res.data ?? []);
    if ((res.data ?? []).length === 0) setMsg({ kind: "err", text: "زمان آزادی برای ۲۱ روز آینده ثبت نشده است." });
  };

  const book = async (e: FormEvent) => {
    e.preventDefault();
    const slot = slots.find((s) => s.scheduled_at === picked);
    if (!slot) return;
    setBusyId("book");
    const res = await proRpc("client_request_session", { p_relationship_id: bookingRel, p_scheduled_at: slot.scheduled_at, p_mode: slot.session_mode, p_note: note.trim() || null });
    setBusyId(null);
    if (res.error) {
      const e2 = sessionError(res.error);
      setMsg({ kind: "err", text: e2.text });
      if (e2.overlap) void fetchSlots();
      return;
    }
    setPicked(null);
    setNote("");
    setSlots([]);
    setMsg({ kind: "ok", text: "درخواست نوبت ثبت و برای مشاور ارسال شد." });
    await load();
  };

  const cancel = async (id: string, isPro: boolean) => {
    if (!window.confirm("این جلسه لغو شود؟")) return;
    setBusyId(id);
    const res = isPro
      ? await proRpc("pro_update_session", { p_session_id: id, p_action: "cancel", p_reason: "لغو توسط مشاور" })
      : await proRpc("client_cancel_session", { p_session_id: id });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "جلسه لغو شد." });
    await load();
  };

  const proAct = async (id: string, action: string) => {
    setBusyId(id);
    const res = await proRpc("pro_update_session", { p_session_id: id, p_action: action });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: sessionError(res.error).text });
    setMsg({ kind: "ok", text: "وضعیت جلسه به‌روزرسانی شد." });
    await load();
  };

  const proposeAlt = async (e: FormEvent) => {
    e.preventDefault();
    if (!altId || !altDate || !altTime) return;
    setBusyId(altId);
    const at = new Date(`${altDate}T${altTime}:00`).toISOString();
    const res = await proRpc("pro_propose_alternative", { p_session_id: altId, p_new_at: at, p_note: altNote.trim() || null });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: sessionError(res.error).text });
    setAltId(null);
    setAltDate("");
    setAltTime("");
    setAltNote("");
    setMsg({ kind: "ok", text: "زمان جایگزین برای مراجع ارسال شد." });
    await load();
  };

  const respondAlt = async (id: string, accept: boolean) => {
    setBusyId(id);
    const res = await proRpc("client_respond_alternative", { p_session_id: id, p_accept: accept });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: sessionError(res.error).text });
    setMsg({ kind: "ok", text: accept ? "زمان جایگزین پذیرفته و جلسه تأیید شد." : "پیشنهاد رد شد؛ درخواست به حالت انتظار برگشت." });
    await load();
  };

  const submitRate = async (e: FormEvent) => {
    e.preventDefault();
    if (!rateId || !backend) return;
    setBusyId(rateId);
    const { error: err } = await backend.rpc("rate_session", { p_session_id: rateId, p_rating: rateVal, p_comment: rateComment.trim() || null });
    setBusyId(null);
    if (err) return setMsg({ kind: "err", text: /completed|تکمیل/.test(err.message) ? "امتیاز فقط برای جلسه‌ی تکمیل‌شده ثبت می‌شود." : "ثبت نظر ناموفق بود." });
    setRated((p) => ({ ...p, [rateId]: rateVal }));
    setRateId(null);
    setRateComment("");
    setMsg({ kind: "ok", text: "نظر و امتیاز شما ثبت شد. سپاس از بازخوردتان." });
  };

  const now = Date.now();
  const visible = sessions.filter((s) => {
    const t = new Date(s.scheduled_at).getTime();
    if (filter === "upcoming") return t >= now && (s.status === "confirmed" || s.status === "requested" || s.status === "alternative_proposed");
    if (filter === "requested") return s.status === "requested" || s.status === "alternative_proposed";
    if (filter === "past") return t < now || ["completed", "cancelled", "rejected", "no_show"].includes(s.status);
    return true;
  });

  const joinHint = (s: CounselorSessionRow) => {
    if (s.session_mode === "online") return s.meeting_url ? { label: "ورود به جلسه‌ی آنلاین", href: s.meeting_url } : null;
    return null;
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">جلسات و نوبت‌دهی</p>
          <h1 className="section-title">{mode === "pro" ? "مدیریت جلسات مراجعان" : "جلسات من با متخصص"}</h1>
          <p className="mt-1 text-[14px] leading-7 text-body">
            {mode === "pro" ? "درخواست‌ها را تأیید یا رد کنید، زمان جایگزین پیشنهاد دهید و وضعیت برگزاری را ثبت کنید." : "زمان آزاد مشاور را ببینید، درخواست ثبت کنید و وضعیت آن را دنبال کنید. تماس تصویری فعلاً فعال نیست؛ لینک جلسه پس از فعال‌سازی سرویس نمایش داده می‌شود."}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="پالایش جلسات" data-assistant-section={mode === "pro" ? "pro.sessions.filters" : "user.sessions.filters"}>
          {(Object.entries({ all: "همه", upcoming: "آینده", requested: "در انتظار", past: "گذشته" }) as Array<[Filter, string]>).map(([k, label]) => (
            <button key={k} type="button" role="tab" data-assistant-control={mode === "pro" ? `pro.sessions.filter.${k}` : `user.sessions.filter.${k}`} aria-selected={filter === k} onClick={() => setFilter(k)} className={cn("chip !min-h-10 text-[13px]", filter === k && "is-active")}>{label}</button>
          ))}
        </div>
      </header>

      {error && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{error}</p>}
      {msg && <p role={msg.kind === "ok" ? "status" : "alert"} className={cn("rounded-2xl px-4 py-3 text-[14px] font-semibold", msg.kind === "ok" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fbeceb] text-[#8f322d]")}>{msg.text}</p>}

      {mode === "user" && rels.length > 0 && (
        <section className="card-glass p-5" data-assistant-section="user.sessions.booking">
          <h2 className="mb-3 flex items-center gap-2 text-[16px] font-extrabold text-ink"><CalendarClock className="h-5 w-5 text-steel" />رزرو نوبت جدید</h2>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-52 flex-1">
              <span className="mb-1 block text-[13px] font-bold text-ink">مشاور</span>
              <select value={bookingRel} onChange={(e) => setBookingRel(e.target.value)} className="input">
                {rels.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => void fetchSlots()} disabled={slotsLoading} className="btn-secondary min-h-12 px-5 text-[14px] disabled:opacity-60">
              {slotsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} مشاهده‌ی زمان‌های آزاد
            </button>
          </div>
          {slots.length > 0 && (
            <form onSubmit={book} className="mt-4 rounded-2xl bg-cream p-4">
              <p className="mb-2 text-[13.5px] font-bold text-ink">یک زمان انتخاب کنید:</p>
              <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
                {slots.slice(0, 40).map((sl) => (
                  <button key={sl.scheduled_at} type="button" onClick={() => setPicked(sl.scheduled_at)} aria-pressed={picked === sl.scheduled_at} className={cn("chip !min-h-10 text-[12.5px]", picked === sl.scheduled_at && "is-active")}>
                    {dateTimeFa(sl.scheduled_at)} · {SESSION_MODE_LABEL[sl.session_mode]}
                  </button>
                ))}
              </div>
              {picked && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-ink/8 pt-3">
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="توضیح کوتاه برای مشاور (اختیاری)…" maxLength={300} className="input min-w-52 flex-1" />
                  <button type="submit" disabled={busyId === "book"} className="btn-primary min-h-11 px-6 text-[14px] disabled:opacity-60">ثبت درخواست نوبت</button>
                </div>
              )}
            </form>
          )}
        </section>
      )}

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت جلسات…</p>
      ) : visible.length === 0 ? (
        <div className="card-glass p-10 text-center">
          <CalendarClock className="mx-auto mb-2 h-7 w-7 text-fog" />
          <p className="font-bold text-ink">جلسه‌ای در این بخش نیست</p>
          <p className="mt-1 text-[13.5px] text-body">{mode === "user" ? "با انتخاب زمان آزاد مشاور، اولین نوبت را رزرو کنید." : "درخواست‌های جدید مراجعان اینجا نمایش داده می‌شوند."}</p>
        </div>
      ) : (
        <ul className="space-y-3" data-assistant-section={mode === "pro" ? "pro.sessions.list" : "user.sessions.list"}>
          {visible.map((s) => {
            const Icon = MODE_ICON[s.session_mode] ?? Video;
            const join = joinHint(s);
            return (
              <li key={s.id} className="card-glass p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[15.5px] font-extrabold text-ink">
                      <Icon className="h-4.5 w-4.5 text-steel" />{s.title}
                      <span className="rounded-full bg-steel/10 px-2.5 py-0.5 text-[12px] font-bold text-steel-deep">{SESSION_MODE_LABEL[s.session_mode]}</span>
                    </p>
                    <p className="mt-1 text-[13px] text-body">
                      {mode === "pro" ? s.client_name ? `مراجع: ${s.client_name} · ` : "" : s.counselor_name ? `${s.counselor_name} · ` : ""}
                      {dateTimeFa(s.scheduled_at)} · {faNum(s.duration_minutes)} دقیقه
                    </p>
                    {s.session_mode === "in_person" && s.location_note && <p className="mt-1 text-[13px] text-body">📍 محل برگزاری: {s.location_note}</p>}
                    {s.session_mode === "online" && !s.meeting_url && <p className="mt-1 text-[12.5px] text-fog">لینک ورود پس از فعال‌سازی سرویس تماس تصویری اعلام می‌شود.</p>}
                    {s.cancel_reason && <p className="mt-1 text-[13px] text-[#a33a34]">توضیح: {s.cancel_reason}</p>}
                    {s.status === "alternative_proposed" && (
                      <p className="mt-2 rounded-xl bg-[#fdf3e0] px-3 py-2 text-[13px] font-semibold text-[#8a5a14]">
                        {mode === "pro" ? "در انتظار پاسخ مراجع به زمان پیشنهادی شما: " : "مشاور زمان جایگزین پیشنهاد داده است: "}
                        {alts[s.id]?.proposed_alternative_at ? dateTimeFa(alts[s.id]!.proposed_alternative_at!) : "—"}
                        {alts[s.id]?.proposed_alternative_note ? ` · ${alts[s.id]!.proposed_alternative_note}` : ""}
                      </p>
                    )}
                  </div>
                  <span className={cn("rounded-full px-3 py-1 text-[12.5px] font-extrabold", s.status === "confirmed" ? "bg-[#e7f5f0] text-[#256b5e]" : s.status === "requested" || s.status === "alternative_proposed" ? "bg-[#fdf3e0] text-[#8a5a14]" : s.status === "completed" ? "bg-steel/10 text-steel-deep" : "bg-ink/8 text-body")}>
                    {SESSION_STATUS_LABEL[s.status as keyof typeof SESSION_STATUS_LABEL] ?? s.status}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {join && <a href={join.href} target="_blank" rel="noreferrer" className="btn-primary min-h-10 px-5 text-[13.5px]">{join.label}</a>}
                  {mode === "pro" && s.status === "requested" && (
                    <>
                      <button type="button" disabled={busyId === s.id} onClick={() => void proAct(s.id, "confirm")} className="btn-primary min-h-10 bg-[#2f8d7c] px-4 text-[13px] disabled:opacity-60">تأیید</button>
                      <button type="button" disabled={busyId === s.id} onClick={() => void proAct(s.id, "reject")} className="btn-secondary min-h-10 px-4 text-[13px] !text-[#a33a34]">رد</button>
                      <button type="button" onClick={() => { setAltId(s.id); setAltDate(""); setAltTime(""); }} className="btn-secondary min-h-10 px-4 text-[13px]">پیشنهاد زمان جایگزین</button>
                    </>
                  )}
                  {mode === "pro" && s.status === "confirmed" && (
                    <>
                      <button type="button" disabled={busyId === s.id} onClick={() => void proAct(s.id, "complete")} className="btn-secondary min-h-10 px-4 text-[13px]">ثبت برگزاری</button>
                      <button type="button" disabled={busyId === s.id} onClick={() => void proAct(s.id, "no_show")} className="btn-secondary min-h-10 px-4 text-[13px]">عدم حضور</button>
                      <button type="button" disabled={busyId === s.id} onClick={() => void cancel(s.id, true)} className="min-h-10 px-3 text-[13px] font-bold text-[#a33a34]">لغو</button>
                    </>
                  )}
                  {mode === "user" && s.status === "alternative_proposed" && (
                    <>
                      <button type="button" disabled={busyId === s.id} onClick={() => void respondAlt(s.id, true)} className="btn-primary min-h-10 bg-[#2f8d7c] px-4 text-[13px] disabled:opacity-60">پذیرش زمان جدید</button>
                      <button type="button" disabled={busyId === s.id} onClick={() => void respondAlt(s.id, false)} className="btn-secondary min-h-10 px-4 text-[13px]">رد پیشنهاد</button>
                    </>
                  )}
                  {mode === "user" && (s.status === "requested" || s.status === "confirmed") && (
                    <button type="button" disabled={busyId === s.id} onClick={() => void cancel(s.id, false)} className="min-h-10 px-3 text-[13px] font-bold text-[#a33a34]">لغو جلسه</button>
                  )}
                  {mode === "user" && s.status === "completed" && (
                    rated[s.id] ? (
                      <span className="inline-flex items-center gap-2 text-[13px] font-bold text-body">امتیاز شما: <Stars value={rated[s.id]} /></span>
                    ) : rateId === s.id ? (
                      <form onSubmit={submitRate} className="flex flex-wrap items-center gap-2 rounded-2xl bg-cream p-2.5">
                        <Stars value={rateVal} onPick={setRateVal} />
                        <input value={rateComment} onChange={(e) => setRateComment(e.target.value)} placeholder="نظر شما (اختیاری)…" maxLength={500} className="input min-w-44 flex-1 !min-h-10 text-[13px]" />
                        <button type="submit" disabled={busyId === s.id} className="btn-primary min-h-10 px-4 text-[13px]">ثبت نظر</button>
                        <button type="button" onClick={() => setRateId(null)} className="btn-secondary min-h-10 px-3 text-[13px]">انصراف</button>
                      </form>
                    ) : (
                      <button type="button" onClick={() => { setRateId(s.id); setRateVal(5); setRateComment(""); }} className="btn-secondary min-h-10 px-4 text-[13px]">ثبت نظر و امتیاز</button>
                    )
                  )}
                </div>

                {mode === "pro" && altId === s.id && (
                  <form onSubmit={proposeAlt} className="mt-3 grid gap-2 rounded-2xl bg-cream p-4 sm:grid-cols-4">
                    <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">تاریخ جایگزین</span><input type="date" required value={altDate} onChange={(e) => setAltDate(e.target.value)} className="input" /></label>
                    <label className="block"><span className="mb-1 block text-[12.5px] font-bold text-ink">ساعت</span><input type="time" required value={altTime} onChange={(e) => setAltTime(e.target.value)} className="input" /></label>
                    <label className="block sm:col-span-2"><span className="mb-1 block text-[12.5px] font-bold text-ink">توضیح (اختیاری)</span><input value={altNote} onChange={(e) => setAltNote(e.target.value)} maxLength={300} placeholder="دلیل پیشنهاد…" className="input" /></label>
                    <div className="flex gap-2 sm:col-span-4">
                      <button type="submit" disabled={busyId === s.id} className="btn-primary min-h-10 px-5 text-[13px]">ارسال پیشنهاد</button>
                      <button type="button" onClick={() => setAltId(null)} className="btn-secondary min-h-10 px-4 text-[13px]">انصراف</button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
