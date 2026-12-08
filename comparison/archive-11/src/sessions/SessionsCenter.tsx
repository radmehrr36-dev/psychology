import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CalendarClock,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Star,
  Video,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  proRpc,
  dateTimeFa,
  faNum,
  SESSION_MODE_LABEL,
  SESSION_STATUS_LABEL,
  type CounselorSessionRow,
  type ClientCareOverview,
  type SessionMode,
} from "../pro/api";
import { cn } from "../utils/cn";

type Filter = "all" | "upcoming" | "requested" | "past";

const MODE_ICON: Record<SessionMode, typeof Video> = {
  online: Video,
  in_person: MapPin,
  phone: Phone,
};

function Stars({
  value,
  onPick,
  disabled,
}: {
  value: number;
  onPick?: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-0.5" role={onPick ? "radiogroup" : undefined} aria-label="امتیازدهی">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role={onPick ? "radio" : undefined}
          aria-checked={onPick ? value === n : undefined}
          aria-label={`${n.toLocaleString("fa-IR")} ستاره`}
          disabled={!onPick || disabled}
          onClick={() => onPick?.(n)}
          className={cn(!onPick && "cursor-default", "p-0.5 transition-transform hover:scale-110")}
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
  const [slots, setSlots] = useState<
    Array<{ scheduled_at: string; duration_minutes: number; session_mode: SessionMode; location_note: string | null }>
  >([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [pickedSlot, setPickedSlot] = useState<string | null>(null);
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
  const [ratedMap, setRatedMap] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setLoading(true);
    if (mode === "user") {
      const res = await proRpc<ClientCareOverview>("client_care_overview");
      if (res.error) {
        setError(res.error);
      } else {
        setError(null);
        setSessions(res.data?.sessions ?? []);
        const activeRels = (res.data?.relationships ?? [])
          .filter((r) => r.status === "active")
          .map((r) => ({ id: r.id, name: r.counselor_name }));
        setRels(activeRels);
        setBookingRel((cur) => (activeRels.some((a) => a.id === cur) ? cur : activeRels[0]?.id ?? ""));
      }
      if (supabase) {
        const { data } = await supabase.from("session_ratings").select("session_id,rating");
        const map: Record<string, number> = {};
        ((data ?? []) as Array<{ session_id: string; rating: number }>).forEach((r) => {
          map[r.session_id] = r.rating;
        });
        setRatedMap(map);
      }
    } else {
      const res = await proRpc<CounselorSessionRow[]>("pro_list_sessions", { p_relationship_id: null, p_status: "" });
      if (res.error) {
        setError(res.error);
      } else {
        setError(null);
        setSessions(res.data ?? []);
      }
    }
    setLoading(false);
  }, [mode]);

  useEffect(() => {
    void load();
  }, [load]);

  // به‌روزرسانی زنده جلسات
  useEffect(() => {
    if (!supabase) return;
    const ch = supabase
      .channel(`sessions-realtime-${mode}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "counselor_sessions" }, () => {
        void load();
      })
      .subscribe();

    return () => {
      void supabase!.removeChannel(ch);
    };
  }, [mode, load]);

  const fetchSlots = async () => {
    if (!bookingRel) return setMsg({ kind: "err", text: "ابتدا یک مشاور را انتخاب کنید." });
    setSlotsLoading(true);
    setPickedSlot(null);
    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10);
    const res = await proRpc<
      Array<{ scheduled_at: string; duration_minutes: number; session_mode: SessionMode; location_note: string | null }>
    >("client_available_slots", { p_relationship_id: bookingRel, p_from: from, p_to: to });
    setSlotsLoading(false);
    if (res.error) {
      setMsg({ kind: "err", text: res.error });
    } else {
      setSlots(res.data ?? []);
      if ((res.data ?? []).length === 0) {
        setMsg({ kind: "err", text: "زمان آزادی برای ۲۱ روز آینده توسط مشاور تعریف نشده است." });
      }
    }
  };

  const bookSession = async (e: FormEvent) => {
    e.preventDefault();
    const slot = slots.find((s) => s.scheduled_at === pickedSlot);
    if (!slot) return;
    setBusyId("booking");
    const res = await proRpc("client_request_session", {
      p_relationship_id: bookingRel,
      p_scheduled_at: slot.scheduled_at,
      p_mode: slot.session_mode,
      p_note: note.trim() || null,
    });
    setBusyId(null);
    if (res.error) {
      // مدیریت خطای تداخل زمان در دیتابیس
      if (/تداخل|overlap|23P01/i.test(res.error)) {
        return setMsg({ kind: "err", text: "این بازه‌ی زمانی با جلسه‌ی دیگری تداخل دارد. لطفاً زمان دیگری را انتخاب کنید." });
      }
      return setMsg({ kind: "err", text: res.error });
    }
    setPickedSlot(null);
    setNote("");
    setSlots([]);
    setMsg({ kind: "ok", text: "درخواست جلسه با موفقیت ثبت شد و برای مشاور ارسال گردید." });
    await load();
  };

  const cancelSession = async (id: string, isPro: boolean) => {
    if (!window.confirm("آیا از لغو این جلسه اطمینان دارید؟")) return;
    setBusyId(id);
    const res = isPro
      ? await proRpc("pro_update_session", { p_session_id: id, p_action: "cancel", p_reason: "لغو توسط متخصص" })
      : await proRpc("client_cancel_session", { p_session_id: id });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "جلسه لغو شد." });
    await load();
  };

  const proUpdateStatus = async (id: string, action: string) => {
    setBusyId(id);
    const res = await proRpc("pro_update_session", { p_session_id: id, p_action: action });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "وضعیت جلسه به‌روزرسانی شد." });
    await load();
  };

  const submitAlternative = async (e: FormEvent) => {
    e.preventDefault();
    if (!altId || !altDate || !altTime) return;
    setBusyId(altId);
    const targetAt = new Date(`${altDate}T${altTime}:00`).toISOString();
    const res = await proRpc("pro_propose_alternative", {
      p_session_id: altId,
      p_new_at: targetAt,
      p_note: altNote.trim() || null,
    });
    setBusyId(null);
    if (res.error) {
      if (/تداخل|overlap|23P01/i.test(res.error)) {
        return setMsg({ kind: "err", text: "زمان پیشنهادی با جلسه دیگری تداخل دارد. ساعت یا روز دیگری انتخاب کنید." });
      }
      return setMsg({ kind: "err", text: res.error });
    }
    setAltId(null);
    setAltDate("");
    setAltTime("");
    setAltNote("");
    setMsg({ kind: "ok", text: "زمان جایگزین برای مراجع ارسال شد." });
    await load();
  };

  const respondAlternative = async (id: string, accept: boolean) => {
    setBusyId(id);
    const res = await proRpc("client_respond_alternative", { p_session_id: id, p_accept: accept });
    setBusyId(null);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({
      kind: "ok",
      text: accept ? "زمان جدید پذیرفته و جلسه تأیید شد." : "پیشنهاد رد شد؛ جلسه در وضعیت در انتظار باقی ماند.",
    });
    await load();
  };

  const submitRating = async (e: FormEvent) => {
    e.preventDefault();
    if (!rateId || !supabase) return;
    setBusyId(rateId);
    const { error: err } = await supabase.rpc("rate_session", {
      p_session_id: rateId,
      p_rating: rateVal,
      p_comment: rateComment.trim() || null,
    });
    setBusyId(null);
    if (err) {
      return setMsg({
        kind: "err",
        text: /completed|تکمیل/.test(err.message) ? "ثبت نظر و امتیاز تنها برای جلسات تکمیل‌شده ممکن است." : "ثبت نظر ناموفق بود.",
      });
    }
    setRatedMap((prev) => ({ ...prev, [rateId]: rateVal }));
    setRateId(null);
    setRateComment("");
    setMsg({ kind: "ok", text: "نظر و امتیاز شما با موفقیت ثبت شد." });
  };

  const now = Date.now();
  const visibleSessions = sessions.filter((s) => {
    const t = new Date(s.scheduled_at).getTime();
    if (filter === "upcoming") {
      return t >= now && (s.status === "confirmed" || s.status === "requested" || s.status === "alternative_proposed");
    }
    if (filter === "requested") {
      return s.status === "requested" || s.status === "alternative_proposed";
    }
    if (filter === "past") {
      return t < now || ["completed", "cancelled", "rejected", "no_show"].includes(s.status);
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">سیستم جلسات و نوبت‌دهی</p>
          <h1 className="section-title">
            {mode === "pro" ? "مدیریت جلسات مراجعان" : "جلسات من با متخصص"}
          </h1>
          <p className="mt-1 text-[13.5px] leading-7 text-body">
            پشتیبانی از ۳ روش آنلاین، حضوری و تلفنی. تماس تصویری به هیچ سرور یا سرویس پولی وابسته نیست و پس از فعال‌سازی لینک مربوطه در دسترس قرار می‌گیرد.
          </p>
        </div>

        {/* فیلتر وضعیت */}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="فیلتر جلسات">
          {(
            [
              ["all", "همه"],
              ["upcoming", "جلسات آینده"],
              ["requested", "در انتظار بررسی"],
              ["past", "سوابق"],
            ] as Array<[Filter, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={filter === k}
              onClick={() => setFilter(k)}
              className={cn("chip !min-h-10 text-[12.5px]", filter === k && "is-active font-extrabold")}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {error && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{error}</p>}
      {msg && (
        <p
          role={msg.kind === "ok" ? "status" : "alert"}
          className={cn(
            "rounded-2xl px-4 py-3 text-[14px] font-semibold",
            msg.kind === "ok" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fbeceb] text-[#8f322d]"
          )}
        >
          {msg.text}
        </p>
      )}

      {/* بخش رزرو نوبت جدید برای کاربر */}
      {mode === "user" && rels.length > 0 && (
        <section className="card-glass p-5">
          <h2 className="mb-3 flex items-center gap-2 text-[15.5px] font-extrabold text-ink">
            <CalendarClock className="h-5 w-5 text-steel" />
            رزرو نوبت جدید
          </h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-56 flex-1">
              <span className="mb-1 block text-[13px] font-bold text-ink">مشاور من *</span>
              <select
                value={bookingRel}
                onChange={(e) => setBookingRel(e.target.value)}
                className="input text-[13px]"
              >
                {rels.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void fetchSlots()}
              disabled={slotsLoading}
              className="btn-secondary min-h-11 px-5 text-[13.5px] disabled:opacity-60"
            >
              {slotsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              مشاهده زمان‌های آزاد مشاور
            </button>
          </div>

          {slots.length > 0 && (
            <form onSubmit={bookSession} className="mt-4 rounded-2xl bg-cream p-4">
              <p className="mb-2 text-[13px] font-bold text-ink">یک زمان آزاد را انتخاب کنید:</p>
              <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
                {slots.slice(0, 36).map((sl) => (
                  <button
                    key={sl.scheduled_at}
                    type="button"
                    onClick={() => setPickedSlot(sl.scheduled_at)}
                    aria-pressed={pickedSlot === sl.scheduled_at}
                    className={cn(
                      "chip !min-h-10 text-[12px] transition-all",
                      pickedSlot === sl.scheduled_at && "is-active font-extrabold shadow-sm"
                    )}
                  >
                    {dateTimeFa(sl.scheduled_at)} · {SESSION_MODE_LABEL[sl.session_mode]}
                  </button>
                ))}
              </div>

              {pickedSlot && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-ink/8 pt-3">
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="توضیح کوتاه برای مشاور (اختیاری)…"
                    maxLength={300}
                    className="input min-w-56 flex-1 text-[13px]"
                  />
                  <button
                    type="submit"
                    disabled={busyId === "booking"}
                    className="btn-primary min-h-11 px-6 text-[13.5px] disabled:opacity-50"
                  >
                    {busyId === "booking" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    ثبت درخواست نوبت
                  </button>
                </div>
              )}
            </form>
          )}
        </section>
      )}

      {/* لیست جلسات */}
      {loading ? (
        <p className="flex items-center gap-2 py-10 text-body">
          <Loader2 className="h-4 w-4 animate-spin" />دریافت جلسات…
        </p>
      ) : visibleSessions.length === 0 ? (
        <div className="card-glass p-12 text-center text-body">
          <CalendarClock className="mx-auto mb-2 h-8 w-8 text-fog" />
          <p className="font-bold text-ink">جلسه‌ای در این بخش یافت نشد.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visibleSessions.map((s) => {
            const Icon = MODE_ICON[s.session_mode] || Video;
            const isAlternative = s.status === "alternative_proposed";
            const proposedAltAt = (s as CounselorSessionRow & { proposed_alternative_at?: string }).proposed_alternative_at;

            return (
              <li key={s.id} className="card-glass p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[15.5px] font-extrabold text-ink">
                      <Icon className="h-4.5 w-4.5 text-steel-deep" />
                      {s.title}
                      <span className="rounded-full bg-mist px-2.5 py-0.5 text-[11.5px] font-bold text-steel-deep">
                        {SESSION_MODE_LABEL[s.session_mode]}
                      </span>
                    </p>

                    <p className="mt-1 text-[13px] text-body">
                      {mode === "pro"
                        ? s.client_name ? `مراجع: ${s.client_name} · ` : ""
                        : s.counselor_name ? `متخصص: ${s.counselor_name} · ` : ""}
                      {dateTimeFa(s.scheduled_at)} · {faNum(s.duration_minutes)} دقیقه
                    </p>

                    {s.session_mode === "in_person" && s.location_note && (
                      <p className="mt-1 text-[12.5px] text-body">📍 آدرس و محل مراجعه: {s.location_note}</p>
                    )}
                    {s.session_mode === "phone" && (
                      <p className="mt-1 text-[12.5px] text-body">📞 مشاوره تلفنی (تماس در ساعت مقرر توسط متخصص برقرار می‌شود)</p>
                    )}
                    {s.session_mode === "online" && !s.meeting_url && (
                      <p className="mt-1 text-[12px] text-fog">
                        تماس تصویری به هیچ سرور پولی وابسته نیست؛ لینک ورود پس از اتصال و تایید سرویس فعال می‌شود.
                      </p>
                    )}
                    {s.meeting_url && (
                      <a href={s.meeting_url} target="_blank" rel="noreferrer" className="btn-primary mt-2 inline-flex !min-h-8 px-4 text-[12px]">
                        ورود به اتاق جلسه
                      </a>
                    )}
                    {s.cancel_reason && (
                      <p className="mt-1 text-[12.5px] text-rose-600">علت لغو/رد: {s.cancel_reason}</p>
                    )}

                    {isAlternative && proposedAltAt && (
                      <div className="mt-2.5 rounded-2xl bg-amber-50 p-3 text-[12.5px] text-amber-900 border border-amber-200">
                        <p className="font-bold flex items-center gap-1.5">
                          <Clock className="h-4 w-4 text-amber-700" />
                          زمان جایگزین پیشنهادی مشاور: {dateTimeFa(proposedAltAt)}
                        </p>
                        {(s as CounselorSessionRow & { proposed_alternative_note?: string }).proposed_alternative_note && (
                          <p className="mt-0.5">توضیح مشاور: {(s as CounselorSessionRow & { proposed_alternative_note?: string }).proposed_alternative_note}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <span
                    className={cn(
                      "rounded-full px-3 py-1 text-[12px] font-extrabold",
                      s.status === "confirmed"
                        ? "bg-[#e7f5f0] text-[#256b5e]"
                        : s.status === "requested" || s.status === "alternative_proposed"
                        ? "bg-[#fdf3e0] text-[#8a5a14]"
                        : s.status === "completed"
                        ? "bg-steel/10 text-steel-deep"
                        : "bg-ink/10 text-body"
                    )}
                  >
                    {SESSION_STATUS_LABEL[s.status as keyof typeof SESSION_STATUS_LABEL] ?? s.status}
                  </span>
                </div>

                {/* دکمه‌های عملیات */}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/8 pt-3">
                  {/* عملیات متخصص */}
                  {mode === "pro" && s.status === "requested" && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void proUpdateStatus(s.id, "confirm")}
                        className="btn-primary !min-h-9 bg-emerald-600 px-4 text-[12.5px]"
                      >
                        تأیید درخواست
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void proUpdateStatus(s.id, "reject")}
                        className="btn-secondary !min-h-9 px-4 text-[12.5px] !text-[#a33a34]"
                      >
                        رد
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAltId(s.id);
                          setAltDate("");
                          setAltTime("");
                          setAltNote("");
                        }}
                        className="btn-secondary !min-h-9 px-4 text-[12.5px]"
                      >
                        پیشنهاد زمان جایگزین
                      </button>
                    </>
                  )}

                  {mode === "pro" && s.status === "confirmed" && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void proUpdateStatus(s.id, "complete")}
                        className="btn-secondary !min-h-9 px-4 text-[12.5px]"
                      >
                        ثبت برگزاری و تکمیل
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void proUpdateStatus(s.id, "no_show")}
                        className="btn-secondary !min-h-9 px-4 text-[12.5px]"
                      >
                        عدم حضور مراجع
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void cancelSession(s.id, true)}
                        className="min-h-9 px-3 text-[12.5px] font-bold text-rose-600 hover:underline"
                      >
                        لغو جلسه
                      </button>
                    </>
                  )}

                  {/* عملیات کاربر */}
                  {mode === "user" && s.status === "alternative_proposed" && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void respondAlternative(s.id, true)}
                        className="btn-primary !min-h-9 bg-emerald-600 px-4 text-[12.5px]"
                      >
                        پذیرش زمان جدید
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void respondAlternative(s.id, false)}
                        className="btn-secondary !min-h-9 px-4 text-[12.5px] !text-rose-600"
                      >
                        رد پیشنهاد
                      </button>
                    </>
                  )}

                  {mode === "user" && (s.status === "requested" || s.status === "confirmed") && (
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void cancelSession(s.id, false)}
                      className="min-h-9 px-3 text-[12.5px] font-bold text-rose-600 hover:underline"
                    >
                      لغو جلسه
                    </button>
                  )}

                  {/* امتیازدهی کاربر پس از جلسه تکمیل‌شده */}
                  {mode === "user" && s.status === "completed" && (
                    ratedMap[s.id] ? (
                      <span className="inline-flex items-center gap-2 text-[13px] font-bold text-body">
                        امتیاز ثبت‌شده شما: <Stars value={ratedMap[s.id]} />
                      </span>
                    ) : rateId === s.id ? (
                      <form onSubmit={submitRating} className="flex flex-wrap items-center gap-2 rounded-2xl bg-cream p-3">
                        <Stars value={rateVal} onPick={setRateVal} />
                        <input
                          value={rateComment}
                          onChange={(e) => setRateComment(e.target.value)}
                          placeholder="نظر شما درباره این جلسه (اختیاری)…"
                          maxLength={500}
                          className="input min-w-48 flex-1 !min-h-9 text-[12.5px]"
                        />
                        <button type="submit" disabled={busyId === s.id} className="btn-primary !min-h-9 px-4 text-[12.5px]">
                          ثبت نظر
                        </button>
                        <button type="button" onClick={() => setRateId(null)} className="btn-secondary !min-h-9 px-3 text-[12.5px]">
                          انصراف
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRateId(s.id);
                          setRateVal(5);
                          setRateComment("");
                        }}
                        className="btn-secondary !min-h-9 px-4 text-[12.5px]"
                      >
                        ثبت نظر و امتیازدهی
                      </button>
                    )
                  )}
                </div>

                {/* فرم متخصص برای پیشنهاد زمان جایگزین */}
                {mode === "pro" && altId === s.id && (
                  <form onSubmit={submitAlternative} className="mt-3 grid gap-3 rounded-2xl bg-cream p-4 sm:grid-cols-4">
                    <label className="block">
                      <span className="mb-1 block text-[12px] font-bold text-ink">تاریخ جدید *</span>
                      <input
                        type="date"
                        required
                        value={altDate}
                        onChange={(e) => setAltDate(e.target.value)}
                        className="input text-[12.5px]"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[12px] font-bold text-ink">ساعت *</span>
                      <input
                        type="time"
                        required
                        value={altTime}
                        onChange={(e) => setAltTime(e.target.value)}
                        className="input text-[12.5px]"
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1 block text-[12px] font-bold text-ink">توضیح کوتاه برای مراجع</span>
                      <input
                        type="text"
                        value={altNote}
                        onChange={(e) => setAltNote(e.target.value)}
                        placeholder="دلیل تغییر زمان…"
                        className="input text-[12.5px]"
                      />
                    </label>
                    <div className="flex gap-2 sm:col-span-4">
                      <button type="submit" disabled={busyId === s.id} className="btn-primary !min-h-9 px-5 text-[12.5px]">
                        ارسال زمان جایگزین
                      </button>
                      <button type="button" onClick={() => setAltId(null)} className="btn-secondary !min-h-9 px-4 text-[12.5px]">
                        انصراف
                      </button>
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
