import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  AtSign, Check, Headset, Loader2, LockKeyhole, Mail, Phone, RotateCcw,
  ShieldCheck, Stethoscope, UserRound, type LucideIcon,
} from "lucide-react";
import { homePathFor, useAuth, type ChallengeInfo } from "../lib/auth";
import type { AccountKind, Profile } from "../lib/types";
import { cn } from "../utils/cn";
import { AuthLayout } from "../auth/AuthLayout";
import { AuthAlert, AuthPasswordField, AuthTextField, GoogleButton, SegmentedControl } from "../auth/fields";
import { DsButton } from "../design/ui";
import { AppLoader } from "../design/ui";

/* ───────────────────────── کمکی‌ها ───────────────────────── */

const faDigits = (v: string) => v.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const CHALLENGE_KEY = "aria:registration-challenge";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^(\+98|0098|98|0)?9\d{9}$/;
const USERNAME_RE = /^[a-zA-Z][a-zA-Z0-9_.]{2,23}$/;

function rememberChallenge(challenge: ChallengeInfo) {
  try { sessionStorage.setItem(CHALLENGE_KEY, JSON.stringify({ challenge, createdAt: Date.now() })); } catch { /* storage is optional */ }
}

function rememberedChallenge(): ChallengeInfo | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CHALLENGE_KEY) ?? "null");
    return saved && Date.now() - saved.createdAt < 900000 && typeof saved.challenge?.challenge === "string" ? saved.challenge : null;
  } catch { return null; }
}

function useNextPath() {
  const location = useLocation();
  const next = new URLSearchParams(location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") && !/^\/(login|register|verify)/.test(next) ? next : null;
}

/** مقصد بعد از ورود: مدیر همیشه به پنل مدیریت؛ بقیه به مسیر درخواستی (در صورت امن بودن) یا پنل نوع حساب */
function destinationFor(profile: Profile | null | undefined, next: string | null): string {
  const home = homePathFor(profile);
  if (profile?.role && profile.account_status === "active") return home;
  if (next && /^\/tests\//.test(next)) return next;
  return home;
}

/* ───────────────────────── کد تأیید (OTP) ───────────────────────── */

function useTick() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60).toLocaleString("fa-IR")}:${String(s % 60).padStart(2, "0").replace(/\d/g, (d) => Number(d).toLocaleString("fa-IR"))}`;
};

function OtpForm({ info, onInfo, onVerified, destinationHint, purpose = "register" }: { info: ChallengeInfo; onInfo: (c: ChallengeInfo) => void; onVerified: () => void | Promise<void>; destinationHint?: string; purpose?: "register" | "login" }) {
  const { verifyOtp, resendOtp } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState(() => Date.now() + info.expiresIn * 1000);
  const [resendAt, setResendAt] = useState(() => Date.now() + info.resendAfter * 1000);
  const now = useTick();
  const submittingRef = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    if (!/^\d{6}$/.test(code)) return setError("کد تأیید ۶ رقمی است.");
    submittingRef.current = true;
    setBusy(true);
    const res = await verifyOtp(info.challenge, code, purpose);
    if (!res.ok) {
      setBusy(false);
      submittingRef.current = false;
      return setError(res.error ?? "تأیید کد ناموفق بود.");
    }
    await onVerified();
    setBusy(false);
    submittingRef.current = false;
  };

  const resend = async () => {
    setError(null);
    setNotice(null);
    setResending(true);
    const res = await resendOtp(info.challenge);
    setResending(false);
    if (!res.ok || !res.challenge) return setError(res.error ?? "ارسال دوباره‌ی کد ناموفق بود.");
    onInfo(res.challenge);
    setCode("");
    setExpiresAt(Date.now() + res.challenge.expiresIn * 1000);
    setResendAt(Date.now() + res.challenge.resendAfter * 1000);
    setNotice("اگر اطلاعات شما معتبر باشد، کد جدید ارسال شد.");
  };

  const expired = now >= expiresAt;
  const canResend = now >= resendAt && !resending;

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <AuthAlert tone="info">
        کد تأیید ۶ رقمی برای {destinationHint ?? "نشانی شما"} ارسال شد.
      </AuthAlert>
      <label className="block">
        <span className="mb-1.5 block text-[13.5px] font-bold text-ink">کد تأیید</span>
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(faDigits(e.target.value).replace(/\D/g, "").slice(0, 6))}
          className="input !rounded-full py-3 text-center text-2xl font-black tracking-[0.5em]"
          placeholder="------"
          aria-label="کد تأیید ۶ رقمی"
          autoFocus
        />
      </label>
      <p className={cn("text-center text-[13.5px] font-semibold", expired ? "text-[#a33a34]" : "text-body")} aria-live="polite">
        {expired ? "مدت اعتبار کد تمام شد؛ کد جدید بگیرید." : `اعتبار کد: ${mmss(expiresAt - now)}`}
      </p>
      {error && <AuthAlert tone="error">{error}</AuthAlert>}
      {notice && <AuthAlert tone="success">{notice}</AuthAlert>}
      <DsButton type="submit" loading={busy} disabled={expired || code.length !== 6} block>تأیید و ادامه</DsButton>
      <button type="button" onClick={() => void resend()} disabled={!canResend} className="mx-auto flex min-h-11 items-center gap-2 text-[14px] font-bold text-steel disabled:opacity-50">
        {resending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
        {canResend ? "ارسال دوباره‌ی کد" : `ارسال دوباره تا ${mmss(resendAt - now)}`}
      </button>
    </form>
  );
}

/* ───────────────────────── ورود ───────────────────────── */

type LoginMethod = "phone" | "email";

export function LoginPage() {
  const { session, profile, loading, configured, signIn, signInWithGoogle, needsVerification } = useAuth();
  const navigate = useNavigate();
  const next = useNextPath();
  const location = useLocation();
  const flash = (location.state as { notice?: string } | null)?.notice;
  const [method, setMethod] = useState<LoginMethod>("phone");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && session && profile) {
    return <Navigate to={needsVerification ? "/verify" : destinationFor(profile, next)} replace />;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!configured) return setError("اتصال به سرویس حساب کاربری برقرار نیست.");
    const id = method === "phone" ? faDigits(identifier).replace(/[\s-]/g, "") : identifier.trim();
    if (!id || !password) return setError("شناسه و رمز عبور را وارد کنید.");
    if (method === "phone" && !PHONE_RE.test(id)) return setError("شماره‌ی موبایل معتبر وارد کنید (مثال: 09123456789).");
    if (method === "email" && !EMAIL_RE.test(id) && !USERNAME_RE.test(id)) return setError("ایمیل یا نام کاربری معتبر وارد کنید.");
    setBusy(true);
    const res = await signIn(id, password);
    setBusy(false);
    if (res.needsVerification && res.challenge) return navigate("/verify", { state: { challenge: res.challenge, purpose: "login", destinationHint: method === "phone" ? `شماره‌ی ${id}` : id }, replace: true });
    if (!res.ok) return setError(res.error ?? "ورود ناموفق بود.");
    if (res.requiresPhoneVerification) return navigate("/verify", { replace: true });
    navigate(destinationFor(res.profile, next), { replace: true });
  };

  const google = async () => {
    if (googleBusy) return;
    setError(null);
    if (!configured) return setError("اتصال به سرویس حساب کاربری برقرار نیست.");
    setGoogleBusy(true);
    const res = await signInWithGoogle(next);
    setGoogleBusy(false);
    if (!res.ok) setError(res.error ?? "ورود با گوگل ناموفق بود.");
    // در صورت موفقیت، مرورگر به گوگل منتقل می‌شود و پس از بازگشت، نشست برقرار است
  };

  return (
    <AuthLayout
      title="خوش آمدید"
      subtitle="برای ادامه، وارد حساب کاربری خود شوید."
      footer={<>حساب کاربری ندارید؟ <Link to={next ? `/register?next=${encodeURIComponent(next)}` : "/register"} className="font-extrabold text-steel-deep">ثبت‌نام کنید</Link></>}
    >
      <div className="space-y-4">
        <SegmentedControl<LoginMethod>
          label="روش ورود"
          value={method}
          onChange={(v) => { setMethod(v); setIdentifier(""); setError(null); }}
          options={[
            { value: "phone", label: "شماره موبایل", icon: <Phone className="h-4 w-4" aria-hidden="true" /> },
            { value: "email", label: "ایمیل", icon: <Mail className="h-4 w-4" aria-hidden="true" /> },
          ]}
        />
        {flash && <AuthAlert tone="success">{flash}</AuthAlert>}
        <form onSubmit={submit} className="space-y-4" noValidate>
          {method === "phone" ? (
            <AuthTextField label="شماره موبایل" icon={Phone} dir="ltr" inputMode="tel" autoComplete="tel" value={identifier} onChange={(e) => setIdentifier(e.target.value)} inputClassName="text-left" placeholder="09123456789" />
          ) : (
            <AuthTextField label="ایمیل یا نام کاربری" icon={AtSign} dir="ltr" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} inputClassName="text-left" placeholder="you@example.com" />
          )}
          <AuthPasswordField label="رمز عبور" value={password} onChange={setPassword} autoComplete="current-password" />
          {error && <AuthAlert tone="error">{error}</AuthAlert>}
          <DsButton type="submit" loading={busy} disabled={!configured} block>ورود به حساب کاربری</DsButton>
        </form>
        <div className="flex items-center gap-3 text-[12.5px] font-bold text-fog" aria-hidden="true">
          <span className="h-px flex-1 bg-[var(--c-line)]" />
          یا ورود با
          <span className="h-px flex-1 bg-[var(--c-line)]" />
        </div>
        <button type="button" onClick={() => void google()} disabled={googleBusy || !configured} className="group block w-full disabled:opacity-70" aria-label="ورود با گوگل">
          <GoogleButton busy={googleBusy} label="ورود با گوگل" />
        </button>
        <p className="text-center text-[13px]">
          <Link to="/forgot-password" className="font-bold text-steel hover:text-ink">رمز عبور را فراموش کرده‌اید؟</Link>
        </p>
      </div>
    </AuthLayout>
  );
}

/* ───────────────────────── ثبت‌نام ───────────────────────── */

const KIND_CARDS: Array<{ kind: AccountKind; title: string; desc: string; cta: string; icon: LucideIcon; note?: string }> = [
  { kind: "user", title: "کاربر عادی", desc: "آزمون‌های خودشناسی، گزارش‌های شخصی، تمرین‌ها و پشتیبانی آنلاین برای شناخت بهتر خودتان.", cta: "ثبت‌نام به‌عنوان کاربر عادی", icon: UserRound },
  { kind: "psychologist", title: "روانشناس", desc: "پروفایل حرفه‌ای، ثبت مدارک و همکاری با آریاسازه در پنل مخصوص متخصصان.", cta: "ثبت‌نام به‌عنوان روانشناس", icon: Stethoscope, note: "پروفایل پس از بررسی مدارک فعال می‌شود." },
  { kind: "support_specialist", title: "متخصص پشتیبان", desc: "پاسخ‌گویی به پیام‌های کاربران و پیگیری تیکت‌ها در پنل مخصوص پشتیبانی.", cta: "ثبت‌نام به‌عنوان متخصص پشتیبان", icon: Headset, note: "فعال‌سازی حساب با تأیید مدیر انجام می‌شود." },
];

const KIND_LABEL: Record<AccountKind, string> = { user: "کاربر عادی", psychologist: "روانشناس", support_specialist: "متخصص پشتیبان" };

const maskPhone = (p: string) => {
  const d = faDigits(p).replace(/\D/g, "");
  return d.length >= 7 ? `${d.slice(0, 4)}***${d.slice(-3)}` : "";
};

type RegisterMethod = "phone" | "email";

export function RegisterPage() {
  const { session, profile, loading, configured, registerAccount, registerWithEmail, signInWithGoogle, needsVerification, refresh } = useAuth();
  const location = useLocation();
  const next = useNextPath();
  const queryKind = new URLSearchParams(location.search).get("kind");
  const preset = KIND_CARDS.find((c) => c.kind === queryKind)?.kind ?? null;

  const [step, setStep] = useState<"kind" | "form" | "otp">(preset ? "form" : "kind");
  const [kind, setKind] = useState<AccountKind>(preset ?? "user");
  const [method, setMethod] = useState<RegisterMethod>("phone");
  const [form, setForm] = useState({ fullName: "", username: "", email: "", phone: "", password: "", confirm: "" });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [info, setInfo] = useState<ChallengeInfo | null>(null);

  if (!loading && session && profile && step !== "otp") {
    return <Navigate to={needsVerification ? "/verify" : destinationFor(profile, next)} replace />;
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const strongPassword = (pw: string) => pw.length >= 8 && new TextEncoder().encode(pw).length <= 72 && /\p{L}/u.test(pw) && /[0-9۰-۹٠-٩]/.test(pw);

  const validate = () => {
    const errs: Record<string, string> = {};
    if (form.fullName.trim().length < 2) errs.fullName = "نام و نام خانوادگی را وارد کنید.";
    if (method === "phone") {
      if (!USERNAME_RE.test(form.username.trim())) errs.username = "۳ تا ۲۴ کاراکتر انگلیسی (حرف، عدد، _ و .) و شروع با حرف.";
      if (!EMAIL_RE.test(form.email.trim())) errs.email = "ایمیل معتبر وارد کنید.";
      if (!PHONE_RE.test(faDigits(form.phone).replace(/[\s-]/g, ""))) errs.phone = "شماره‌ی موبایل معتبر وارد کنید (مثال: 09123456789).";
    } else {
      if (!EMAIL_RE.test(form.email.trim())) errs.email = "ایمیل معتبر وارد کنید.";
    }
    if (!strongPassword(form.password)) errs.password = "حداقل ۸ کاراکتر، شامل حرف و عدد و حداکثر ۷۲ بایت باشد.";
    if (form.confirm !== form.password) errs.confirm = "تکرار رمز عبور یکسان نیست.";
    return errs;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!configured) return setError("اتصال به سرویس حساب کاربری برقرار نیست.");
    const errs = validate();
    setFieldErrors(errs);
    if (Object.keys(errs).length) return setError("اطلاعات واردشده را بررسی کنید.");
    if (!accepted) return setError("پذیرش قوانین و حریم خصوصی لازم است.");
    setBusy(true);
    if (method === "email") {
      // ثبت‌نام با ایمیل: کد تأیید ۶ رقمی به همین ایمیل ارسال می‌شود و مالکیت آن اثبات می‌شود
      const res = await registerWithEmail({ fullName: form.fullName.trim(), email: form.email.trim(), password: form.password });
      setBusy(false);
      if (!res.ok) return setError(res.error ?? "ثبت‌نام ناموفق بود.");
      setForm((f) => ({ ...f, password: "", confirm: "" }));
      if (res.needsVerification && res.challenge) {
        setInfo(res.challenge);
        rememberChallenge(res.challenge);
        setStep("otp");
      } else {
        navigateAfterRegister(res.profile);
      }
      return;
    }
    const res = await registerAccount({
      kind,
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      phone: faDigits(form.phone).replace(/[\s-]/g, ""),
      username: form.username.trim(),
      password: form.password,
    });
    setBusy(false);
    if (!res.ok || !res.challenge) {
      if (res.fields) setFieldErrors(res.fields);
      return setError(res.error ?? "ثبت‌نام ناموفق بود.");
    }
    setInfo(res.challenge);
    rememberChallenge(res.challenge);
    setForm((f) => ({ ...f, password: "", confirm: "" }));
    setStep("otp");
  };

  const navigateAfterRegister = (p: Profile | null | undefined) => {
    window.location.assign(destinationFor(p, next));
  };

  const google = async () => {
    if (googleBusy) return;
    setError(null);
    if (!configured) return setError("اتصال به سرویس حساب کاربری برقرار نیست.");
    setGoogleBusy(true);
    const res = await signInWithGoogle(next);
    setGoogleBusy(false);
    if (!res.ok) setError(res.error ?? "ادامه با گوگل ناموفق بود.");
  };

  const afterVerified = async () => {
    try { sessionStorage.removeItem(CHALLENGE_KEY); } catch { /* storage is optional */ }
    setForm((f) => ({ ...f, password: "", confirm: "" }));
    // نشست واقعی همین حالا توسط سرور صادر شده است؛ بدون نیاز به ورود مجدد وارد پنل می‌شویم
    await refresh();
    const home = homePathFor({ role: null, account_status: "active", account_kind: kind } as Profile);
    window.location.assign(next && next.startsWith("/") ? next : home);
  };

  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : "/login";

  if (step === "otp" && info) {
    return (
      <AuthLayout
        title="تأیید شماره‌ی موبایل"
        subtitle={`ثبت‌نام به‌عنوان ${KIND_LABEL[kind]}`}
        footer={<>قبلاً ثبت‌نام کرده‌اید؟ <Link to="/login" className="font-extrabold text-steel-deep">وارد شوید</Link> یا <Link to="/forgot-password" className="font-extrabold text-steel-deep">رمز را بازیابی کنید</Link></>}
      >
        <OtpForm info={info} onInfo={(challenge) => { setInfo(challenge); rememberChallenge(challenge); }} onVerified={afterVerified} purpose="register" destinationHint={method === "phone" ? `شماره‌ی ${maskPhone(form.phone)}` : `ایمیل ${form.email.trim()}`} />
      </AuthLayout>
    );
  }

  if (step === "kind") {
    return (
      <AuthLayout
        title="ساخت حساب"
        subtitle="نوع حساب خود را انتخاب کنید."
        footer={<>قبلاً ثبت‌نام کرده‌اید؟ <Link to={loginHref} className="font-extrabold text-steel-deep">وارد شوید</Link></>}
      >
        <div className="grid gap-3">
          {KIND_CARDS.map((c) => (
            <button
              key={c.kind}
              type="button"
              onClick={() => { setKind(c.kind); setMethod("phone"); setStep("form"); }}
              className="group flex items-center gap-4 rounded-3xl border border-[var(--c-line)] bg-white/80 p-4 text-right transition-all hover:-translate-y-0.5 hover:border-steel/40 hover:shadow-card focus-visible:ring-4 focus-visible:ring-steel/15"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-steel/10 text-steel transition-colors group-hover:bg-steel group-hover:text-white">
                <c.icon className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15.5px] font-extrabold text-ink">{c.title}</span>
                <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-6 text-body">{c.desc}</span>
                {c.note && <span className="mt-0.5 block text-[12px] font-semibold text-steel-deep">{c.note}</span>}
              </span>
              <Check className="h-4 w-4 shrink-0 text-steel opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          ))}
        </div>
      </AuthLayout>
    );
  }

  const card = KIND_CARDS.find((c) => c.kind === kind)!;
  const emailOnlyPro = method === "email" && kind !== "user";
  return (
    <AuthLayout
      title={`ثبت‌نام ${card.title}`}
      subtitle="روش ثبت‌نام را انتخاب و اطلاعات خود را وارد کنید."
      footer={<>قبلاً ثبت‌نام کرده‌اید؟ <Link to={loginHref} className="font-extrabold text-steel-deep">وارد شوید</Link></>}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => setStep("kind")} className="text-[13.5px] font-bold text-steel hover:text-ink">← تغییر نوع حساب</button>
        </div>
        {card.note && <AuthAlert tone="info">{card.note}</AuthAlert>}
        <SegmentedControl<RegisterMethod>
          label="روش ثبت‌نام"
          value={method}
          onChange={(v) => { setMethod(v); setError(null); setFieldErrors({}); }}
          options={[
            { value: "phone", label: "شماره موبایل", icon: <Phone className="h-4 w-4" aria-hidden="true" /> },
            { value: "email", label: "ایمیل", icon: <Mail className="h-4 w-4" aria-hidden="true" /> },
          ]}
        />
        {emailOnlyPro && <AuthAlert tone="info">ثبت‌نام سریع با ایمیل فقط برای کاربر عادی است؛ برای حساب تخصصی از روش شماره موبایل استفاده کنید تا نوع حساب و مدارک بررسی شود.</AuthAlert>}
        <form onSubmit={submit} className="space-y-4" noValidate>
          <AuthTextField label="نام و نام خانوادگی" icon={UserRound} value={form.fullName} onChange={set("fullName")} autoComplete="name" error={fieldErrors.fullName} />
          {method === "phone" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <AuthTextField label="نام کاربری" icon={AtSign} dir="ltr" inputClassName="text-left" value={form.username} onChange={set("username")} autoComplete="username" error={fieldErrors.username} placeholder="username" />
                <AuthTextField label="شماره‌ی موبایل" icon={Phone} dir="ltr" inputClassName="text-left" inputMode="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" error={fieldErrors.phone} placeholder="09123456789" />
              </div>
              <AuthTextField label="ایمیل" icon={Mail} type="email" dir="ltr" inputClassName="text-left" value={form.email} onChange={set("email")} autoComplete="email" error={fieldErrors.email} placeholder="you@example.com" hint="با ثبت هر دو روش، بعداً با موبایل یا ایمیل وارد همین حساب می‌شوید." />
            </>
          ) : (
            <AuthTextField label="ایمیل" icon={Mail} type="email" dir="ltr" inputClassName="text-left" value={form.email} onChange={set("email")} autoComplete="email" error={fieldErrors.email} placeholder="you@example.com" hint="کد تأیید ۶ رقمی به همین ایمیل ارسال می‌شود. افزودن شماره موبایل بعداً از پروفایل ممکن است." />
          )}
          <AuthPasswordField label="رمز عبور" value={form.password} onChange={(v) => setForm((f) => ({ ...f, password: v }))} autoComplete="new-password" showStrength error={fieldErrors.password} />
          <AuthPasswordField label="تکرار رمز عبور" value={form.confirm} onChange={(v) => setForm((f) => ({ ...f, confirm: v }))} autoComplete="new-password" error={fieldErrors.confirm} />
          <label className="flex items-start gap-2.5 text-[13.5px] leading-6 text-body">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1 h-4 w-4 accent-steel" />
            <span>
              <Link to="/p/terms" className="font-bold text-steel">قوانین</Link> و <Link to="/p/privacy" className="font-bold text-steel">حریم خصوصی</Link> را می‌پذیرم. آزمون‌ها برای خودشناسی‌اند و جایگزین تشخیص یا درمان نیستند.
            </span>
          </label>
          {error && <AuthAlert tone="error">{error}</AuthAlert>}
          <DsButton type="submit" loading={busy} disabled={!configured || emailOnlyPro} block>
            {method === "phone" ? "دریافت کد تأیید" : "ثبت‌نام با ایمیل"}
          </DsButton>
        </form>
        <div className="flex items-center gap-3 text-[12.5px] font-bold text-fog" aria-hidden="true">
          <span className="h-px flex-1 bg-[var(--c-line)]" />
          یا ادامه با
          <span className="h-px flex-1 bg-[var(--c-line)]" />
        </div>
        <button type="button" onClick={() => void google()} disabled={googleBusy || !configured} className="group block w-full disabled:opacity-70" aria-label="ثبت‌نام با گوگل">
          <GoogleButton busy={googleBusy} label="ثبت‌نام با گوگل" />
        </button>
      </div>
    </AuthLayout>
  );
}

/* ───────────────────────── تأیید OTP برای حساب‌های تأییدنشده ───────────────────────── */

export function VerifyPage() {
  const { session, profile, loading, needsVerification, resendOtp, refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as { challenge?: ChallengeInfo; purpose?: "register" | "login"; destinationHint?: string } | null);
  const purpose: "register" | "login" = state?.purpose === "login" ? "login" : "register";
  const destinationHint = state?.destinationHint;
  const initial = state?.challenge ?? rememberedChallenge();
  const [info, setInfo] = useState<ChallengeInfo | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(false);

  // حساب واردشده و تأییدنشده: درخواست کد با JWT (فقط یک‌بار)
  useEffect(() => {
    if (info || requested.current || loading || !session || !needsVerification) return;
    requested.current = true;
    void resendOtp().then((res) => {
      if (res.ok && res.challenge) setInfo(res.challenge);
      else setError(res.error ?? "ارسال کد ناموفق بود.");
    });
  }, [info, loading, session, needsVerification, resendOtp]);

  if (loading) return <div className="flex items-center justify-center gap-2 py-24 text-body" role="status"><Loader2 className="h-4 w-4 animate-spin" />در حال بررسی…</div>;
  if (!session && !info) return <Navigate to="/login" replace />;
  if (session && profile && !needsVerification) return <Navigate to={homePathFor(profile)} replace />;

  const done = async () => {
    try { sessionStorage.removeItem(CHALLENGE_KEY); } catch { /* storage is optional */ }
    // سرور هنگام تأیید، نشست واقعی صادر کرده است؛ وضعیت کاربر را بدون ورود مجدد به‌روزرسانی می‌کنیم
    await refresh();
    navigate("/", { replace: true });
  };

  return (
    <AuthLayout
      title={purpose === "login" ? "تأیید ورود" : "تأیید حساب"}
      subtitle="برای ادامه، کد ارسال‌شده را وارد کنید."
      footer={session ? <button type="button" onClick={() => void signOut()} className="font-bold text-body hover:text-ink">خروج از حساب</button> : undefined}
    >
      {info ? (
        <OtpForm info={info} onInfo={(challenge) => { setInfo(challenge); rememberChallenge(challenge); }} onVerified={done} purpose={purpose} destinationHint={destinationHint} />
      ) : error ? (
        <AuthAlert tone="error">{error}</AuthAlert>
      ) : (
        <div className="flex items-center gap-2 py-6 text-body" role="status"><Loader2 className="h-4 w-4 animate-spin" />در حال ارسال کد…</div>
      )}
    </AuthLayout>
  );
}

/* ───────────────────────── فراموشی و تعیین رمز جدید ───────────────────────── */

export function ForgotPasswordPage() {
  const { resetPassword, configured } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!EMAIL_RE.test(email.trim()) && !PHONE_RE.test(faDigits(email).replace(/[\s-]/g, ""))) return setError("ایمیل یا شماره‌ی موبایل معتبر وارد کنید.");
    setBusy(true);
    const res = await resetPassword(email.trim());
    setBusy(false);
    if (!res.ok) return setError(res.error ?? "ارسال کد بازیابی ناموفق بود.");
    // پیام همیشه یکسان است تا وجود حساب افشا نشود؛ فقط وقتی چالش واقعی هست ادامه می‌دهیم
    if (res.challenge) {
      try { sessionStorage.setItem("aria:reset-challenge", JSON.stringify({ challenge: res.challenge, createdAt: Date.now() })); } catch { /* optional */ }
      navigate("/reset-password", { state: { challenge: res.challenge, destinationHint: `ایمیل ${email.trim()}` }, replace: true });
      return;
    }
    setSent(true);
  };

  return (
    <AuthLayout
      title="بازیابی رمز عبور"
      subtitle="کد تأیید به ایمیل یا شماره‌ی حساب شما ارسال می‌شود."
      footer={<Link to="/login" className="font-extrabold text-steel-deep">بازگشت به ورود</Link>}
    >
      {sent ? (
        <div className="space-y-4">
          <AuthAlert tone="success">اگر این نشانی ثبت شده باشد، کد بازیابی ارسال می‌شود. پوشه‌ی هرزنامه را هم بررسی کنید.</AuthAlert>
          <Link to="/login" className="ds-btn ds-btn--secondary ds-btn--block">بازگشت به ورود</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <AuthTextField label="ایمیل یا شماره‌ی موبایل حساب" icon={Mail} type="text" dir="ltr" inputClassName="text-left" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" />
          {error && <AuthAlert tone="error">{error}</AuthAlert>}
          <DsButton type="submit" loading={busy} disabled={!configured} block>ارسال کد بازیابی</DsButton>
        </form>
      )}
    </AuthLayout>
  );
}

// آیکون کلید: نام lucide در نسخه‌ها متفاوت است؛ از LockKeyhole استفاده می‌شود
const KeyRoundIcon = LockKeyhole;
void KeyRoundIcon;

export function ResetPasswordPage() {
  const { confirmPasswordReset, resendOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const stateChallenge = (location.state as { challenge?: ChallengeInfo; destinationHint?: string } | null)?.challenge ?? null;
  const stateHint = (location.state as { challenge?: ChallengeInfo; destinationHint?: string } | null)?.destinationHint;
  const [info, setInfo] = useState<ChallengeInfo | null>(() => {
    if (stateChallenge) return stateChallenge;
    try {
      const saved = JSON.parse(sessionStorage.getItem("aria:reset-challenge") ?? "null");
      return saved && Date.now() - saved.createdAt < 900000 && typeof saved.challenge?.challenge === "string" ? saved.challenge : null;
    } catch { return null; }
  });
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // بدون چالش معتبر (منقضی/مستقیم)، اجازه‌ی تغییر رمز نیست
  if (!info) {
    return (
      <AuthLayout title="درخواست بازیابی معتبر نیست" subtitle="ممکن است کد منقضی شده یا مستقیم وارد این صفحه شده باشید.">
        <Link to="/forgot-password" className="ds-btn ds-btn--primary ds-btn--block">درخواست کد جدید</Link>
      </AuthLayout>
    );
  }

  const resend = async () => {
    setError(null);
    setResending(true);
    const res = await resendOtp(info.challenge);
    setResending(false);
    if (!res.ok || !res.challenge) return setError(res.error ?? "ارسال دوباره‌ی کد ناموفق بود.");
    const next = res.challenge;
    setInfo(next);
    try { sessionStorage.setItem("aria:reset-challenge", JSON.stringify({ challenge: next, createdAt: Date.now() })); } catch { /* optional */ }
    setCode("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^\d{6}$/.test(code)) return setError("کد تأیید ۶ رقمی است.");
    if (password.length < 8 || new TextEncoder().encode(password).length > 72 || !/\p{L}/u.test(password) || !/[0-9۰-۹٠-٩]/.test(password)) return setError("رمز عبور حداقل ۸ کاراکتر، شامل حرف و عدد و حداکثر ۷۲ بایت باشد.");
    if (password !== confirm) return setError("تکرار رمز عبور یکسان نیست.");
    setBusy(true);
    const res = await confirmPasswordReset(info.challenge, code, password);
    setBusy(false);
    if (!res.ok) return setError(res.error ?? "تغییر رمز ناموفق بود.");
    try { sessionStorage.removeItem("aria:reset-challenge"); } catch { /* optional */ }
    // نشست‌های قبلی در سرور باطل شده‌اند؛ با رمز جدید وارد شوید
    navigate("/login", { replace: true, state: { notice: "رمز عبور تغییر کرد. با رمز جدید وارد شوید." } });
  };

  return (
    <AuthLayout
      title="تعیین رمز عبور جدید"
      subtitle={stateHint ? `کد ارسال‌شده به ${stateHint} را وارد و رمز تازه انتخاب کنید.` : "کد تأیید را وارد و رمز تازه انتخاب کنید."}
      footer={<Link to="/forgot-password" className="font-extrabold text-steel-deep">درخواست کد جدید</Link>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block">
          <span className="mb-1.5 block text-[13.5px] font-bold text-ink">کد تأیید ۶ رقمی</span>
          <input inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} value={code}
            onChange={(e) => setCode(faDigits(e.target.value).replace(/\D/g, "").slice(0, 6))}
            className="input !rounded-full py-3 text-center text-2xl font-black tracking-[0.5em]" placeholder="------" aria-label="کد تأیید ۶ رقمی" />
        </label>
        <AuthPasswordField label="رمز عبور جدید" value={password} onChange={setPassword} autoComplete="new-password" showStrength />
        <AuthPasswordField label="تکرار رمز عبور جدید" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        <DsButton type="submit" loading={busy} disabled={code.length !== 6} block>ذخیره‌ی رمز جدید</DsButton>
        <button type="button" onClick={() => void resend()} disabled={resending} className="mx-auto flex min-h-11 items-center gap-2 text-[14px] font-bold text-steel disabled:opacity-50">
          {resending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}ارسال دوباره‌ی کد
        </button>
      </form>
    </AuthLayout>
  );
}

/* ───────────────────────── محافظ مسیرها ───────────────────────── */

function StatusScreen({ tone, title, children }: { tone: "pending" | "suspended" | "error"; title: string; children: ReactNode }) {
  const { signOut, error } = useAuth();
  return (
    <div className="mx-auto max-w-lg card-glass p-8 text-center">
      <span className={cn("mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl", tone === "pending" ? "bg-[#fdf3e0] text-[#a56a14]" : "bg-[#fbeceb] text-[#a33a34]")}>
        <ShieldCheck className="h-6 w-6" />
      </span>
      <h1 className="mb-2 text-xl font-semibold text-ink">{title}</h1>
      <div className="mb-6 text-[15px] leading-8 text-body">{children}</div>
      {error && <div className="mb-4"><AuthAlert tone="error">{error}</AuthAlert></div>}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link to="/" className="ds-btn ds-btn--secondary">صفحه‌ی اصلی</Link>
        <button type="button" onClick={() => void signOut()} className="ds-btn ds-btn--primary">خروج از حساب</button>
      </div>
    </div>
  );
}

/**
 * محافظ مسیرهای نیازمند ورود. نکته: این فقط یک لایه‌ی رابط کاربری است؛
 * دسترسی واقعی به داده با RLS و RPCهای سمت سرور کنترل می‌شود.
 *  - kinds: فقط این نوع‌های حساب (دارندگان نقش مدیریتی هم عبور می‌کنند)
 */
export function RequireAuth({ children, kinds, psychologistOnly = false }: { children: ReactNode; kinds?: AccountKind[]; psychologistOnly?: boolean }) {
  const { session, profile, loading, configured, needsVerification, homePath, accountKind } = useAuth();
  const location = useLocation();
  if (!configured) {
    return <div className="mx-auto max-w-md card-glass p-6 text-center text-[15px] leading-7 text-body">حساب کاربری نیازمند اتصال به سرور آریاسازه است و در این نسخه پیکربندی نشده.</div>;
  }
  if (loading) return <AppLoader inline />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!profile) {
    return <StatusScreen tone="error" title="پروفایل حساب در دسترس نیست">اطلاعات حساب شما دریافت نشد. چند لحظه بعد دوباره تلاش کنید یا از حساب خارج شوید.</StatusScreen>;
  }
  if (needsVerification) return <Navigate to="/verify" replace />;
  if (profile.account_status === "pending") {
    return <StatusScreen tone="pending" title="حساب شما در انتظار تأیید است">شماره‌ی شما تأیید شده، اما فعال‌سازی نهایی این نوع حساب نیازمند تأیید مدیر است. پس از تأیید می‌توانید وارد پنل شوید.</StatusScreen>;
  }
  if (profile.account_status === "suspended") {
    return <StatusScreen tone="suspended" title="حساب شما غیرفعال شده است">برای پیگیری با پشتیبانی آریاسازه تماس بگیرید.</StatusScreen>;
  }
  const allowed = kinds ?? (psychologistOnly ? (["psychologist"] as AccountKind[]) : undefined);
  if (allowed && (Boolean(profile.role) || !allowed.includes(accountKind))) return <Navigate to={homePath} replace />;
  return <>{children}</>;
}
