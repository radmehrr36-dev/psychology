import { useEffect, useState, type FormEvent } from "react";
import { Bell, Camera, Loader2, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { cn } from "../utils/cn";

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;

export function ProfilePage() {
  const { profile, session, refresh, signOut } = useAuth();
  const [form, setForm] = useState({ first_name: "", last_name: "", username: "", city: "", bio: "", birth_date: "", gender: "" });
  const [prefs, setPrefs] = useState<Record<string, boolean>>({ in_app: true, session: true, message: true, plan: true, marketing: false });
  const [privacy, setPrivacy] = useState<Record<string, boolean>>({ show_avatar: true, show_city: false });
  const [avatar, setAvatar] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pass, setPass] = useState({ value: "", confirm: "" });
  const [passBusy, setPassBusy] = useState(false);

  useEffect(() => {
    if (!supabase || !session) return;
    supabase.from("profiles").select("first_name,last_name,username,city,bio,birth_date,gender,avatar_url,notification_prefs,privacy").eq("id", session.user.id).maybeSingle().then(({ data }) => {
      const r = (data ?? {}) as Record<string, unknown>;
      setForm({
        first_name: String(r.first_name ?? ""), last_name: String(r.last_name ?? ""), username: String(r.username ?? ""),
        city: String(r.city ?? ""), bio: String(r.bio ?? ""), birth_date: String(r.birth_date ?? ""), gender: String(r.gender ?? ""),
      });
      if (r.notification_prefs && typeof r.notification_prefs === "object") setPrefs({ in_app: true, session: true, message: true, plan: true, marketing: false, ...(r.notification_prefs as Record<string, boolean>) });
      if (r.privacy && typeof r.privacy === "object") setPrivacy({ show_avatar: true, show_city: false, ...(r.privacy as Record<string, boolean>) });
      setAvatar((r.avatar_url as string | null) ?? profile?.avatar_url ?? null);
    });
  }, [session, profile?.avatar_url]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !session) return;
    if (form.username && !USERNAME_RE.test(form.username.trim())) return setMsg({ kind: "err", text: "نام کاربری باید ۳ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد." });
    if (form.bio.length > 600) return setMsg({ kind: "err", text: "معرفی کوتاه حداکثر ۶۰۰ حرف است." });
    setSaving(true);
    setMsg(null);
    const full = `${form.first_name.trim()} ${form.last_name.trim()}`.trim();
    const { error } = await supabase.from("profiles").update({
      first_name: form.first_name.trim() || null,
      last_name: form.last_name.trim() || null,
      full_name: full || profile?.full_name,
      username: form.username.trim() || null,
      city: form.city.trim() || null,
      bio: form.bio.trim() || null,
      birth_date: form.birth_date || null,
      gender: form.gender || null,
      notification_prefs: prefs,
      privacy,
    }).eq("id", session.user.id);
    setSaving(false);
    if (error) {
      const m = error.message ?? "";
      if (/duplicate|unique/i.test(m)) return setMsg({ kind: "err", text: "این نام کاربری قبلاً استفاده شده است." });
      if (/row-level|permission/i.test(m)) return setMsg({ kind: "err", text: "شما مجوز ویرایش این فیلد را ندارید." });
      return setMsg({ kind: "err", text: "ذخیره ناموفق بود. دوباره تلاش کنید." });
    }
    await refresh();
    setMsg({ kind: "ok", text: "اطلاعات شخصی ذخیره شد." });
  };

  const uploadAvatar = async (file: File) => {
    if (!supabase || !session) return;
    if (!file.type.startsWith("image/")) return setMsg({ kind: "err", text: "فقط فایل تصویری مجاز است." });
    if (file.size > 3 * 1024 * 1024) return setMsg({ kind: "err", text: "حجم تصویر باید کمتر از ۳ مگابایت باشد." });
    setUploading(true);
    setMsg(null);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const path = `${session.user.id}/avatar-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: true });
      if (upErr) throw new Error("bucket");
      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      const url = data.publicUrl;
      const { error: dbErr } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", session.user.id);
      if (dbErr) throw dbErr;
      setAvatar(url);
      await refresh();
      setMsg({ kind: "ok", text: "تصویر پروفایل به‌روزرسانی شد." });
    } catch {
      setMsg({ kind: "err", text: "بارگذاری تصویر ناموفق بود. اگر سطل «avatars» در Storage ساخته نشده، از مدیر بخواهید آن را بسازد." });
    } finally {
      setUploading(false);
    }
  };

  const changePass = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (pass.value.length < 8) return setMsg({ kind: "err", text: "گذرواژه‌ی جدید حداقل ۸ حرف باشد." });
    if (pass.value !== pass.confirm) return setMsg({ kind: "err", text: "تکرار گذرواژه مطابقت ندارد." });
    setPassBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pass.value });
    setPassBusy(false);
    if (error) return setMsg({ kind: "err", text: "تغییر گذرواژه ناموفق بود." });
    setPass({ value: "", confirm: "" });
    setMsg({ kind: "ok", text: "گذرواژه با موفقیت تغییر کرد." });
  };

  const signOutAll = async () => {
    if (!window.confirm("از همه‌ی دستگاه‌ها خارج می‌شوید. ادامه می‌دهید؟")) return;
    await supabase?.auth.signOut({ scope: "global" });
    await signOut();
    window.location.assign("/login");
  };

  const initial = (profile?.full_name || session?.user.email || "؟").slice(0, 1).toUpperCase();

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <p className="section-label mb-2">حساب من</p>
        <h1 className="section-title">پروفایل کامل و تنظیمات شخصی</h1>
        <p className="section-lead mt-2">اطلاعات عمومی پروفایل از اطلاعات حساس روان‌شناختی جدا نگهداری می‌شود.</p>
      </header>

      {msg && <p role={msg.kind === "ok" ? "status" : "alert"} className={cn("rounded-2xl px-4 py-3 text-[14px] font-semibold", msg.kind === "ok" ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fbeceb] text-[#8f322d]")}>{msg.text}</p>}

      <section className="card-glass p-6">
        <div className="mb-5 flex items-center gap-4">
          <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-steel/12 text-2xl font-black text-steel-deep">
            {avatar ? <img src={avatar} alt="تصویر پروفایل" className="h-full w-full object-cover" /> : initial}
          </span>
          <div>
            <p className="text-[16px] font-extrabold text-ink">{profile?.full_name || session?.user.email}</p>
            <label className="btn-secondary mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 px-4 text-[13px]">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}تغییر تصویر پروفایل
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadAvatar(f); }} />
            </label>
          </div>
        </div>

        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2" noValidate>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">نام</span><input value={form.first_name} onChange={set("first_name")} maxLength={80} className="input" placeholder="مثلاً سارا" /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">نام خانوادگی</span><input value={form.last_name} onChange={set("last_name")} maxLength={80} className="input" placeholder="مثلاً محمدی" /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">نام کاربری (انگلیسی)</span><input dir="ltr" value={form.username} onChange={set("username")} maxLength={30} className="input text-left" placeholder="sara.m" /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">شهر / محل سکونت</span><input value={form.city} onChange={set("city")} maxLength={80} className="input" placeholder="اختیاری" /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">تاریخ تولد</span><input type="date" value={form.birth_date} onChange={set("birth_date")} className="input" /></label>
          <label className="block"><span className="mb-1 block text-[13.5px] font-bold text-ink">جنسیت (اختیاری)</span>
            <select value={form.gender} onChange={set("gender")} className="input">
              <option value="">ترجیح می‌دهم نگویم</option>
              <option value="female">زن</option>
              <option value="male">مرد</option>
              <option value="other">سایر</option>
              <option value="prefer_not_to_say">عدم نمایش</option>
            </select>
          </label>
          <label className="block sm:col-span-2"><span className="mb-1 block text-[13.5px] font-bold text-ink">معرفی کوتاه (اختیاری)</span><textarea value={form.bio} onChange={set("bio")} rows={3} maxLength={600} className="input" placeholder="چند جمله درباره‌ی خودتان…" /></label>
          <div className="sm:col-span-2 flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className="btn-primary min-h-11 px-6 text-[14.5px] disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}ذخیره‌ی اطلاعات</button>
          </div>
        </form>

        <dl className="mt-5 space-y-1.5 border-t border-ink/8 pt-4 text-[13.5px]">
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-body">ایمیل</dt><dd dir="ltr" className="font-bold text-ink">{session?.user.email ?? "—"}</dd></div>
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-body">شماره موبایل</dt><dd className="font-bold text-ink">{profile?.phone ?? "—"} {profile?.phone_verified_at ? <span className="mr-1 inline-flex items-center gap-1 rounded-full bg-[#e7f5f0] px-2 py-0.5 text-[11.5px] text-[#256b5e]"><ShieldCheck className="h-3 w-3" />تأییدشده</span> : <span className="mr-1 rounded-full bg-[#fdf3e0] px-2 py-0.5 text-[11.5px] font-bold text-[#8a5a14]">تأییدنشده</span>}</dd></div>
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-body">وضعیت حساب</dt><dd className="font-bold text-ink">{profile?.account_status === "active" ? "فعال" : profile?.account_status ?? "—"}</dd></div>
        </dl>
      </section>

      <section className="card-glass p-6">
        <h2 className="mb-3 flex items-center gap-2 text-[16px] font-extrabold text-ink"><Bell className="h-5 w-5 text-steel" />تنظیمات اعلان‌ها</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {([["in_app", "اعلان‌های درون‌برنامه"], ["session", "یادآوری جلسات"], ["message", "پیام‌های جدید"], ["plan", "برنامه‌ها و تمرین‌ها"], ["marketing", "خبرنامه و اطلاع‌رسانی عمومی"]] as Array<[string, string]>).map(([k, label]) => (
            <label key={k} className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5 text-[13.5px] font-bold text-ink">
              {label}
              <input type="checkbox" checked={Boolean(prefs[k])} onChange={(e) => setPrefs((p) => ({ ...p, [k]: e.target.checked }))} className="h-5 w-5 accent-steel" />
            </label>
          ))}
        </div>
        <p className="mt-2 text-[12.5px] text-fog">با «ذخیره‌ی اطلاعات» بالا، این تنظیمات هم ذخیره می‌شوند.</p>
      </section>

      <section className="card-glass p-6">
        <h2 className="mb-3 flex items-center gap-2 text-[16px] font-extrabold text-ink"><LockKeyhole className="h-5 w-5 text-steel" />امنیت و نشست‌ها</h2>
        <form onSubmit={changePass} className="grid gap-2 sm:grid-cols-2" noValidate>
          <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">گذرواژه‌ی جدید</span><input type="password" value={pass.value} onChange={(e) => setPass({ ...pass, value: e.target.value })} minLength={8} className="input" autoComplete="new-password" /></label>
          <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تکرار گذرواژه</span><input type="password" value={pass.confirm} onChange={(e) => setPass({ ...pass, confirm: e.target.value })} className="input" autoComplete="new-password" /></label>
          <div className="sm:col-span-2 flex flex-wrap gap-2">
            <button type="submit" disabled={passBusy} className="btn-secondary min-h-10 px-5 text-[13.5px] disabled:opacity-60">تغییر گذرواژه</button>
            <button type="button" onClick={() => void signOutAll()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#fbeceb] px-5 text-[13.5px] font-bold text-[#a33a34]"><LogOut className="h-4 w-4" />خروج از همه‌ی دستگاه‌ها</button>
          </div>
        </form>
        <p className="mt-4 border-t border-ink/8 pt-3 text-[12.5px] leading-7 text-fog">برای دریافت یا حذف اطلاعات حساب طبق سیاست‌های سایت، از بخش پشتیبانی درخواست ثبت کنید. حریم خصوصی: {privacy.show_city ? "شهر شما برای دیگران قابل مشاهده است." : "شهر شما خصوصی است."}</p>
        <label className="mt-2 flex cursor-pointer items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-2.5 text-[13.5px] font-bold text-ink">
          نمایش شهر در پروفایل عمومی
          <input type="checkbox" checked={Boolean(privacy.show_city)} onChange={(e) => setPrivacy((p) => ({ ...p, show_city: e.target.checked }))} className="h-5 w-5 accent-steel" />
        </label>
      </section>
    </div>
  );
}
