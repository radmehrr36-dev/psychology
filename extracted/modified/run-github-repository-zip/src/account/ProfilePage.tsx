import { useEffect, useState, type FormEvent } from "react";
import { Bell, Camera, Globe, KeyRound, Loader2, LockKeyhole, LogOut, Mail, Phone, Plus, ShieldCheck } from "lucide-react";
import { GoogleGlyph } from "../auth/fields";
import { resetOnboarding } from "../onboarding/OnboardingTour";
import { useI18n } from "../lib/i18n";
import { LANGS, type Lang } from "../lib/locales";
import { backend } from "../lib/backend";
import { useAuth } from "../lib/auth";
import { cn } from "../utils/cn";

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;

export function ProfilePage() {
  const { profile, session, refresh, signOut, linkGoogleIdentity } = useAuth();
  const { lang, setLang, t } = useI18n();
  const [form, setForm] = useState({ first_name: "", last_name: "", username: "", city: "", bio: "", birth_date: "", gender: "" });
  const [prefs, setPrefs] = useState<Record<string, boolean>>({ in_app: true, session: true, message: true, plan: true, marketing: false });
  const [privacy, setPrivacy] = useState<Record<string, boolean>>({ show_avatar: true, show_city: false });
  const [avatar, setAvatar] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pass, setPass] = useState({ value: "", confirm: "" });
  const [passBusy, setPassBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [second, setSecond] = useState<{ open: boolean; kind: "phone" | "email"; value: string; busy: boolean; challenge: string | null; masked: string | null; code: string }>({ open: false, kind: "phone", value: "", busy: false, challenge: null, masked: null, code: "" });
  const [linked, setLinked] = useState<string | null>(null);

  useEffect(() => {
    if (!backend || !session) return;
    backend.from("profiles").select("first_name,last_name,username,city,bio,birth_date,gender,avatar_url,notification_prefs,privacy").eq("id", session.user.id).maybeSingle().then(({ data }) => {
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
    if (!backend || !session) return;
    if (form.username && !USERNAME_RE.test(form.username.trim())) return setMsg({ kind: "err", text: "نام کاربری باید ۳ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد." });
    if (form.bio.length > 600) return setMsg({ kind: "err", text: "معرفی کوتاه حداکثر ۶۰۰ حرف است." });
    setSaving(true);
    setMsg(null);
    const full = `${form.first_name.trim()} ${form.last_name.trim()}`.trim();
    const { error } = await backend.from("profiles").update({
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
    if (!backend || !session) return;
    if (!file.type.startsWith("image/")) return setMsg({ kind: "err", text: "فقط فایل تصویری مجاز است." });
    if (file.size > 3 * 1024 * 1024) return setMsg({ kind: "err", text: "حجم تصویر باید کمتر از ۳ مگابایت باشد." });
    setUploading(true);
    setMsg(null);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const path = `${session.user.id}/avatar-${Date.now()}.${ext}`;
      const { error: upErr } = await backend.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: true });
      if (upErr) throw new Error("bucket");
      const { data } = backend.storage.from("avatars").getPublicUrl(path);
      const url = data.publicUrl;
      const { error: dbErr } = await backend.from("profiles").update({ avatar_url: url }).eq("id", session.user.id);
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
    if (!backend) return;
    if (pass.value.length < 8) return setMsg({ kind: "err", text: "گذرواژه‌ی جدید حداقل ۸ حرف باشد." });
    if (pass.value !== pass.confirm) return setMsg({ kind: "err", text: "تکرار گذرواژه مطابقت ندارد." });
    setPassBusy(true);
    const { error } = await backend.auth.updateUser({ password: pass.value });
    setPassBusy(false);
    if (error) return setMsg({ kind: "err", text: "تغییر گذرواژه ناموفق بود." });
    setPass({ value: "", confirm: "" });
    setMsg({ kind: "ok", text: "گذرواژه با موفقیت تغییر کرد." });
  };

  const signOutAll = async () => {
    if (!window.confirm("از همه‌ی دستگاه‌ها خارج می‌شوید. ادامه می‌دهید؟")) return;
    await backend?.auth.signOut({ scope: "global" });
    await signOut();
    window.location.assign("/login");
  };

  const initial = (profile?.full_name || session?.user.email || "؟").slice(0, 1).toUpperCase();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("linked");
    if (q) {
      setLinked(q);
      window.history.replaceState({}, "", window.location.pathname);
      void refresh();
    }
  }, [refresh]);

  const identities = (session?.user.identities ?? []) as Array<{ provider?: string }>;
  const providers = identities.map((i) => i.provider).filter(Boolean) as string[];
  const googleLinked = providers.includes("google");
  const emailVerified = Boolean(session?.user.email_confirmed_at);
  const hasPhone = Boolean(profile?.phone);
  const phoneVerified = Boolean(profile?.phone_verified_at);

  const linkGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    setMsg(null);
    const res = await linkGoogleIdentity();
    setGoogleBusy(false);
    if (!res.ok) setMsg({ kind: "err", text: res.error ?? "اتصال گوگل ناموفق بود." });
    // در صورت موفقیت مرورگر به گوگل منتقل و سپس به همین صفحه برمی‌گردد
  };

  const requestSecondMethod = async (e: FormEvent) => {
    e.preventDefault();
    if (!backend || !session || second.busy) return;
    setMsg(null);

    // مرحله‌ی دوم: تأیید کد و اتصال واقعی روش ورود
    if (second.challenge) {
      if (!/^\d{4,8}$/.test(second.code.trim())) return setMsg({ kind: "err", text: "کد تأیید را وارد کنید." });
      setSecond((x) => ({ ...x, busy: true }));
      const { error } = await backend.rpc("confirm_login_method", { p_challenge: second.challenge, p_code: second.code.trim() });
      setSecond((x) => ({ ...x, busy: false }));
      if (error) return setMsg({ kind: "err", text: error.message || "تأیید کد ناموفق بود." });
      setSecond({ open: false, kind: "phone", value: "", busy: false, challenge: null, masked: null, code: "" });
      await refresh();
      return setMsg({ kind: "ok", text: "روش ورود جدید تأیید و به همین حساب متصل شد." });
    }

    const v = second.value.trim();
    if (second.kind === "phone" && !/^(\+98|0098|98|0)?9\d{9}$/.test(v.replace(/[\s-]/g, ""))) {
      return setMsg({ kind: "err", text: "شماره‌ی موبایل معتبر وارد کنید (مثال: 09123456789)." });
    }
    if (second.kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      return setMsg({ kind: "err", text: "ایمیل معتبر وارد کنید." });
    }
    setSecond((x) => ({ ...x, busy: true }));
    const { data, error } = await backend.rpc<{ challenge: string; masked: string }>("request_login_method", { p_kind: second.kind, p_value: v });
    setSecond((x) => ({ ...x, busy: false }));
    if (error) {
      return setMsg({ kind: "err", text: error.message || "درخواست ناموفق بود. کمی بعد دوباره تلاش کنید." });
    }
    if (!data?.challenge) return setMsg({ kind: "err", text: "پاسخ سرور برای تأیید روش ورود معتبر نیست." });
    setSecond((x) => ({ ...x, challenge: data.challenge, masked: data.masked, code: "" }));
    setMsg({ kind: "ok", text: "کد تأیید ارسال شد. برای فعال‌سازی، کد را وارد و تأیید کنید." });
  };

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
        <h2 className="mb-3 flex items-center gap-2 text-[16px] font-extrabold text-ink"><Globe className="h-5 w-5 text-steel" />{t("profile.language")}</h2>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("profile.language")}>
          {LANGS.map((l) => (
            <button key={l.code} type="button" role="radio" aria-checked={lang === l.code} onClick={() => void setLang(l.code as Lang)} className={lang === l.code ? "ds-btn ds-btn--primary ds-btn--sm" : "ds-btn ds-btn--secondary ds-btn--sm"}>
              {l.native}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12.5px] leading-6 text-fog">{t("profile.languageHint")}</p>
        <div className="mt-3 border-t border-[var(--c-line)] pt-3">
          <button
            type="button"
            onClick={() => { void resetOnboarding().then(() => window.location.assign("/")); }}
            className="ds-btn ds-btn--secondary ds-btn--sm"
          >
            {t("onboarding.restart")}
          </button>
          <p className="mt-1.5 text-[12px] text-fog">آموزش تعاملی بخش‌های اصلی سایت در صفحه‌ی اصلی اجرا می‌شود.</p>
        </div>
      </section>

      <section className="card-glass p-6">
        <h2 className="mb-1 flex items-center gap-2 text-[16px] font-extrabold text-ink"><KeyRound className="h-5 w-5 text-steel" />روش‌های ورود به این حساب</h2>
        <p className="mb-3 text-[12.5px] leading-6 text-body">شناسه‌ی حساب و همه‌ی اطلاعات شما با اتصال روش جدید حفظ می‌شود؛ هیچ حساب دومی ساخته نمی‌شود.</p>
        {linked && <p role="status" className="mb-3 rounded-2xl bg-[#e7f5f0] px-4 py-2.5 text-[13.5px] font-semibold text-[#256b5e]">حساب گوگل با موفقیت به این حساب متصل شد.</p>}
        <ul className="space-y-2">
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3">
            <span className="flex items-center gap-2 text-[14px] font-bold text-ink"><Mail className="h-4 w-4 text-steel" />ایمیل <span dir="ltr" className="text-[12.5px] font-semibold text-body">{session?.user.email ?? "—"}</span></span>
            {emailVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#e7f5f0] px-2.5 py-1 text-[11.5px] font-bold text-[#256b5e]"><ShieldCheck className="h-3 w-3" />تأییدشده · قابل ورود</span>
            ) : (
              <span className="rounded-full bg-[#fdf3e0] px-2.5 py-1 text-[11.5px] font-bold text-[#8a5a14]">تأییدنشده</span>
            )}
          </li>
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3">
            <span className="flex items-center gap-2 text-[14px] font-bold text-ink"><Phone className="h-4 w-4 text-steel" />موبایل <span dir="ltr" className="text-[12.5px] font-semibold text-body">{profile?.phone ?? "—"}</span></span>
            {hasPhone ? (
              phoneVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#e7f5f0] px-2.5 py-1 text-[11.5px] font-bold text-[#256b5e]"><ShieldCheck className="h-3 w-3" />تأییدشده · قابل ورود</span>
              ) : (
                <span className="rounded-full bg-[#fdf3e0] px-2.5 py-1 text-[11.5px] font-bold text-[#8a5a14]">ثبت‌شده · تأییدنشده</span>
              )
            ) : (
              <button type="button" onClick={() => setSecond({ open: true, kind: "phone", value: "", busy: false, challenge: null, masked: null, code: "" })} className="ds-btn ds-btn--secondary ds-btn--sm"><Plus className="h-3.5 w-3.5" />افزودن شماره</button>
            )}
          </li>
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream px-4 py-3">
            <span className="flex items-center gap-2 text-[14px] font-bold text-ink"><GoogleGlyph className="h-4 w-4" />ورود با گوگل</span>
            {googleLinked ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#e7f5f0] px-2.5 py-1 text-[11.5px] font-bold text-[#256b5e]"><ShieldCheck className="h-3 w-3" />متصل · قابل ورود</span>
            ) : (
              <button type="button" onClick={() => void linkGoogle()} disabled={googleBusy} className="ds-btn ds-btn--secondary ds-btn--sm disabled:opacity-60">
                {googleBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}اتصال حساب گوگل
              </button>
            )}
          </li>
        </ul>
        {!hasPhone && !second.open && (
          <p className="mt-2 text-[12px] leading-6 text-fog">با افزودن شماره و تأیید آن با کد، می‌توانید با موبایل یا ایمیل وارد همین حساب شوید.</p>
        )}
        {second.open && (
          <form onSubmit={requestSecondMethod} className="mt-3 space-y-2 rounded-2xl border border-[var(--c-line)] bg-white/70 p-3">
            {second.challenge ? (
              <>
                <p className="text-[12.5px] font-bold text-ink">کد تأیید ارسال‌شده به <span dir="ltr">{second.masked ?? "ثبت جدید"}</span></p>
                <label className="block">
                  <span className="mb-1 block text-[12.5px] font-bold text-ink">کد تأیید</span>
                  <input dir="ltr" inputMode="numeric" autoComplete="one-time-code" value={second.code} onChange={(e) => setSecond((x) => ({ ...x, code: e.target.value }))} className="input text-center tracking-[0.4em]" placeholder="------" maxLength={8} />
                </label>
                <p className="text-[11.5px] leading-6 text-body">تا تأیید این کد، روش ورود فعلی شما بدون تغییر می‌ماند و هیچ اطلاعاتی جایگزین نمی‌شود.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={second.busy || !second.code.trim()} className="ds-btn ds-btn--primary ds-btn--sm disabled:opacity-60">{second.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}تأیید و اتصال</button>
                  <button type="button" onClick={() => setSecond((x) => ({ ...x, challenge: null, masked: null, code: "" }))} className="ds-btn ds-btn--ghost ds-btn--sm">تغییر اطلاعات</button>
                </div>
              </>
            ) : (
              <>
                <label className="block">
                  <span className="mb-1 block text-[12.5px] font-bold text-ink">{second.kind === "phone" ? "شماره‌ی موبایل جدید" : "ایمیل جدید"}</span>
                  <input dir="ltr" value={second.value} onChange={(e) => setSecond((x) => ({ ...x, value: e.target.value }))} className="input text-left" placeholder={second.kind === "phone" ? "09123456789" : "you@example.com"} inputMode={second.kind === "phone" ? "tel" : "email"} />
                </label>
                <p className="text-[11.5px] leading-6 text-body">کد تأیید به همین اطلاعات ارسال می‌شود؛ تا تأیید نشود، روش ورود فعلی بدون تغییر می‌ماند و اطلاعات تکراری پذیرفته نمی‌شود.</p>
                <div className="flex gap-2">
                  <button type="submit" disabled={second.busy || !second.value.trim()} className="ds-btn ds-btn--primary ds-btn--sm disabled:opacity-60">{second.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}ارسال کد تأیید</button>
                  <button type="button" onClick={() => setSecond({ open: false, kind: "phone", value: "", busy: false, challenge: null, masked: null, code: "" })} className="ds-btn ds-btn--ghost ds-btn--sm">انصراف</button>
                </div>
              </>
            )}
          </form>
        )}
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
