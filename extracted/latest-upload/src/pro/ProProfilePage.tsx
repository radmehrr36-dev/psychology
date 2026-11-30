import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, Clock3, Eye, EyeOff, Save, XCircle } from "lucide-react";
import { supabase } from "../lib/supabase";
import { cn } from "../utils/cn";
import { proError } from "./api";
import { ProCard, ProNotice, ProSpinner, proInput } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";
import type { VerificationStatus } from "../lib/types";

const SPECIALTY_OPTIONS = [
  "اضطراب و استرس",
  "افسردگی و خلق",
  "روابط و خانواده",
  "کودک و نوجوان",
  "رشد فردی",
  "تروما",
  "اعتیاد",
  "مشاوره‌ی تحصیلی و شغلی",
];

const APPROACH_OPTIONS = ["CBT (درمان شناختی‌رفتاری)", "ACT (پذیرش و تعهد)", "طرحواره‌درمانی", "روان‌پویشی", "زوج‌درمانی", "ذهن‌آگاهی"];
const MODE_OPTIONS = [
  { key: "online", label: "آنلاین" },
  { key: "in_person", label: "حضوری" },
  { key: "phone", label: "تلفنی" },
];

const statusMeta: Record<VerificationStatus, { label: string; cls: string; icon: typeof Clock3 }> = {
  pending: { label: "در انتظار بررسی", cls: "bg-[#fdf1df] text-[#8a5a14]", icon: Clock3 },
  verified: { label: "تأییدشده", cls: "bg-[#e6f4ee] text-[#2f7556]", icon: BadgeCheck },
  rejected: { label: "ردشده", cls: "bg-[#fbeceb] text-[#a33a34]", icon: XCircle },
  unverified: { label: "تأییدنشده", cls: "bg-mist text-body", icon: Clock3 },
};

export function ProProfilePage() {
  const { row, loading, reload } = usePsychologistProfile();
  const [form, setForm] = useState({
    display_name: "",
    title: "",
    education: "",
    license_number: "",
    years_experience: "",
    city: "",
    avatar_url: "",
    bio: "",
    specialties: [] as string[],
    approaches: [] as string[],
    languages: "فارسی",
    consultation_modes: [] as string[],
    accepting_clients: false,
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!row) return;
    setForm({
      display_name: row.display_name ?? "",
      title: row.title ?? "",
      education: row.education ?? "",
      license_number: row.license_number ?? "",
      years_experience: row.years_experience !== null && row.years_experience !== undefined ? String(row.years_experience) : "",
      city: row.city ?? "",
      avatar_url: row.avatar_url ?? "",
      bio: row.bio ?? "",
      specialties: row.specialties ?? [],
      approaches: row.approaches ?? [],
      languages: (row.languages ?? ["فارسی"]).join("، "),
      consultation_modes: row.consultation_modes ?? [],
      accepting_clients: Boolean(row.accepting_clients),
    });
  }, [row]);

  const toggleItem = (field: "specialties" | "approaches" | "consultation_modes", val: string) => {
    setForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(val) ? prev[field].filter((x) => x !== val) : [...prev[field], val],
    }));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !row) return;
    if (form.display_name.trim().length < 2) return setMsg({ kind: "err", text: "نام نمایشی حداقل ۲ کاراکتر است." });
    setSaving(true);
    setMsg(null);
    const langs = form.languages
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const payload: Record<string, unknown> = {
      display_name: form.display_name.trim(),
      title: form.title.trim() || null,
      education: form.education.trim() || null,
      years_experience: form.years_experience ? Number(form.years_experience) : null,
      city: form.city.trim() || null,
      avatar_url: form.avatar_url.trim() || null,
      bio: form.bio.trim() || null,
      specialties: form.specialties,
      approaches: form.approaches,
      languages: langs.length ? langs : ["فارسی"],
      consultation_modes: form.consultation_modes,
      accepting_clients: form.accepting_clients,
    };
    if (row.verification_status !== "verified") {
      payload.license_number = form.license_number.trim() || null;
    }
    const { error } = await supabase.from("psychologists").update(payload).eq("id", row.id);
    setSaving(false);
    if (error) return setMsg({ kind: "err", text: proError(error) });
    setMsg({ kind: "ok", text: "پروفایل حرفه‌ای ذخیره شد." });
    await reload();
  };

  if (loading) return <ProSpinner label="دریافت پروفایل حرفه‌ای…" />;
  if (!row) return <PsychologistGateNotice row={null} loading={false} />;

  const meta = statusMeta[row.verification_status];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="section-label mb-1">پروفایل حرفه‌ای مشاور</p>
        <h1 className="section-title">اطلاعات تخصصی و نمایش عمومی</h1>
      </header>

      <ProCard className="flex flex-wrap items-center gap-3">
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13.5px] font-bold", meta.cls)}>
          <meta.icon className="h-4 w-4" />
          وضعیت تأیید مدیریت: {meta.label}
        </span>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13.5px] font-bold", row.is_active ? "bg-[#e6f4ee] text-[#2f7556]" : "bg-mist text-body")}>
          {row.is_active ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          {row.is_active ? "در فهرست عمومی سایت فعال است" : "در فهرست عمومی سایت مخفی است"}
        </span>
        {!row.is_active && <p className="w-full text-[13px] text-body">فعال‌سازی نمایش عمومی در سایت فقط پس از تأیید مدارک توسط مدیر انجام می‌شود.</p>}
      </ProCard>

      <ProCard>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2" noValidate>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">نام نمایشی *</span><input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} className={proInput} required /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">عنوان تخصصی</span><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="روان‌شناس بالینی" className={proInput} /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">مدرک تحصیلی</span><input value={form.education} onChange={(e) => setForm({ ...form, education: e.target.value })} className={proInput} /></label>
          <label className="block">
            <span className="mb-1 block text-[13.5px] font-bold text-ink">شماره‌ی پروانه / نظام</span>
            <input
              dir="ltr"
              disabled={row.verification_status === "verified"}
              value={form.license_number}
              onChange={(e) => setForm({ ...form, license_number: e.target.value })}
              className={cn(proInput, "text-left", row.verification_status === "verified" && "bg-cream opacity-80")}
            />
            {row.verification_status === "verified" && <span className="mt-1 block text-[11.5px] text-fog">پس از تأیید مدارک، تغییر شماره‌ی پروانه فقط با بررسی مدیریت ممکن است.</span>}
          </label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">سابقه کاری (سال)</span><input type="number" min={0} max={70} value={form.years_experience} onChange={(e) => setForm({ ...form, years_experience: e.target.value })} className={proInput} /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">شهر (برای جلسات حضوری)</span><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={proInput} /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">زبان‌های مشاوره</span><input value={form.languages} onChange={(e) => setForm({ ...form, languages: e.target.value })} placeholder="فارسی، انگلیسی" className={proInput} /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">آدرس تصویر پروفایل</span><input dir="ltr" value={form.avatar_url} onChange={(e) => setForm({ ...form, avatar_url: e.target.value })} placeholder="https://..." className={`${proInput} text-left`} /></label>

          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-[13.5px] font-bold text-ink">حوزه‌های تخصصی</legend>
            <div className="flex flex-wrap gap-2">
              {SPECIALTY_OPTIONS.map((sp) => {
                const on = form.specialties.includes(sp);
                return (
                  <button key={sp} type="button" aria-pressed={on} onClick={() => toggleItem("specialties", sp)} className={cn("min-h-9 rounded-full border px-3.5 text-[13px] font-bold transition-colors", on ? "border-[#2f7d77] bg-[#2f7d77]/10 text-[#2f7d77]" : "border-ink/12 bg-white text-body")}>
                    {sp}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-[13.5px] font-bold text-ink">رویکردهای درمانی</legend>
            <div className="flex flex-wrap gap-2">
              {APPROACH_OPTIONS.map((ap) => {
                const on = form.approaches.includes(ap);
                return (
                  <button key={ap} type="button" aria-pressed={on} onClick={() => toggleItem("approaches", ap)} className={cn("min-h-9 rounded-full border px-3.5 text-[13px] font-bold transition-colors", on ? "border-steel bg-steel/10 text-steel" : "border-ink/12 bg-white text-body")}>
                    {ap}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-[13.5px] font-bold text-ink">شیوه‌های برگزاری جلسه</legend>
            <div className="flex flex-wrap gap-2">
              {MODE_OPTIONS.map((m) => {
                const on = form.consultation_modes.includes(m.key);
                return (
                  <button key={m.key} type="button" aria-pressed={on} onClick={() => toggleItem("consultation_modes", m.key)} className={cn("min-h-9 rounded-full border px-3.5 text-[13px] font-bold transition-colors", on ? "border-[#2f7d77] bg-[#2f7d77]/10 text-[#2f7d77]" : "border-ink/12 bg-white text-body")}>
                    {m.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="block sm:col-span-2">
            <span className="mb-1 block text-[13.5px] font-bold text-ink">معرفی و توضیحات حرفه‌ای</span>
            <textarea rows={4} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} className={`${proInput} py-2.5 leading-7`} />
          </label>

          <label className="flex items-center gap-2 text-[14px] font-bold text-ink sm:col-span-2">
            <input type="checkbox" checked={form.accepting_clients} onChange={(e) => setForm({ ...form, accepting_clients: e.target.checked })} className="h-4 w-4 accent-[#2f7d77]" />
            آماده پذیرش درخواست مراجع جدید هستم
          </label>

          {row.credentials_summary && (
            <p className="rounded-xl bg-cream px-3.5 py-2 text-[13px] text-body sm:col-span-2">
              اطلاعات تأییدشده توسط مدیریت: <strong className="text-ink">{row.credentials_summary}</strong>
            </p>
          )}
          {msg && <div className="sm:col-span-2"><ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice></div>}

          <div className="flex flex-wrap gap-2 border-t border-ink/8 pt-4 sm:col-span-2">
            <button type="submit" disabled={saving} className="btn-primary min-h-11 bg-[#2f7d77] px-6 hover:bg-[#246661]">
              <Save className="h-4 w-4" />ذخیره پروفایل
            </button>
            <Link to="/psychologists" className="btn-secondary min-h-11 px-5">پیش‌نمایش فهرست عمومی متخصصان</Link>
            <Link to="/pro/apply" className="btn-secondary min-h-11 px-5">مدارک و درخواست همکاری</Link>
          </div>
        </form>
      </ProCard>
    </div>
  );
}
