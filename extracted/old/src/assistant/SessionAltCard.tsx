import { useState, type FormEvent } from "react";
import { CalendarClock } from "lucide-react";
import { dateTimeFa } from "../pro/api";
import type { SessionAltFormCard } from "./types";

interface Props {
  card: SessionAltFormCard;
  onSubmit: (args: { session_id: string; new_at: string; note?: string; session_label: string }) => void;
}

/** فرم درون‌چتی انتخاب زمان جایگزین جلسه (ارسال به کارت تأیید صریح) */
export function SessionAltCard({ card, onSubmit }: Props) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const handle = (e: FormEvent) => {
    e.preventDefault();
    if (!date || !time) return setErr("تاریخ و ساعت جایگزین را انتخاب کنید.");
    const dt = new Date(`${date}T${time}:00`);
    if (Number.isNaN(dt.getTime())) return setErr("تاریخ یا ساعت معتبر نیست.");
    if (dt.getTime() <= Date.now() + 3600_000) return setErr("زمان جایگزین باید حداقل یک ساعت بعد باشد.");
    setErr(null);
    onSubmit({
      session_id: card.sessionId,
      new_at: dt.toISOString(),
      ...(note.trim() ? { note: note.trim() } : {}),
      session_label: `${card.clientName} — ${card.sessionTitle}`,
    });
  };

  return (
    <form onSubmit={handle} className="space-y-2.5">
      <p className="flex items-center gap-1.5 text-[13px] font-extrabold text-steel-deep">
        <CalendarClock className="h-4 w-4" aria-hidden="true" />
        پیشنهاد زمان جایگزین
      </p>
      <p className="text-[12px] text-body">
        {card.clientName} — {card.sessionTitle}
        {card.currentScheduledAt ? ` (فعلی: ${dateTimeFa(card.currentScheduledAt)})` : ""}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="mb-0.5 block text-[11.5px] font-bold text-ink">تاریخ جدید *</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-field !min-h-9 w-full text-[12.5px]" required />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[11.5px] font-bold text-ink">ساعت *</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input-field !min-h-9 w-full text-[12.5px]" required />
        </label>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={300}
        placeholder="توضیح کوتاه برای مراجع (اختیاری)…"
        className="input-field !min-h-9 w-full text-[12.5px]"
      />
      {err && <p role="alert" className="text-[11.5px] font-semibold text-[#a33a34]">{err}</p>}
      <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm">
        بررسی و تأیید پیشنهاد
      </button>
    </form>
  );
}
