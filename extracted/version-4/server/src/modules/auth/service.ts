import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import { accountLoginMethods, authOtps, loginEvents, notifications, psychologistApplications, sessions, userActivityDays, userIdentities, users } from "../../db/schema/index.js";
import { env } from "../../env.js";
import { badRequest, conflict, forbidden, invalid, notFound, unauthenticated } from "../../core/errors.js";
import { hashPassword, hmac, otpCode, randomToken, safeEqual, sha256, verifyPassword } from "../../core/crypto.js";
import { accountUsable, rateHit, writeAudit, type Actor } from "../../core/permissions.js";
import { publishToUser } from "../../core/realtime.js";

/* ─────────── نرمال‌سازی هویت (معادل normalize_phone_identity در PostgreSQL) ─────────── */
export function normalizePhone(input: string): string | null {
  let v = String(input).trim().replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  v = v.replace(/[\s\-().]/g, "");
  if (v.startsWith("+98")) v = `0${v.slice(3)}`;
  else if (v.startsWith("0098")) v = `0${v.slice(4)}`;
  else if (v.startsWith("98") && v.length === 12) v = `0${v.slice(2)}`;
  else if (v.startsWith("9") && v.length === 10) v = `0${v}`;
  return /^09\d{9}$/.test(v) ? v : null;
}

export const normalizeEmail = (v: string) => String(v).trim().toLowerCase();
export const normalizeUsername = (v: string) => String(v).trim().toLowerCase();

export type Identifier = { kind: "email" | "phone" | "username"; value: string; normalized: string };

export function parseIdentifier(raw: string): Identifier {
  const value = String(raw ?? "").trim();
  if (!value) throw invalid("ایمیل، شماره‌ی موبایل یا نام کاربری را وارد کنید.", { identifier: "الزامی" });
  if (value.includes("@")) {
    const n = normalizeEmail(value);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(n)) throw invalid("قالب ایمیل معتبر نیست.", { email: "نامعتبر" });
    return { kind: "email", value, normalized: n };
  }
  const phone = normalizePhone(value);
  if (phone) return { kind: "phone", value, normalized: phone };
  const n = normalizeUsername(value);
  if (!/^[a-z0-9._]{3,32}$/.test(n)) throw invalid("شناسه‌ی واردشده معتبر نیست.", { identifier: "نامعتبر" });
  return { kind: "username", value, normalized: n };
}

export function validatePassword(pw: string): void {
  if (typeof pw !== "string" || pw.length < 8) throw invalid("رمز عبور باید حداقل ۸ کاراکتر باشد.", { password: "کوتاه" });
  if (pw.length > 200) throw invalid("رمز عبور بیش از حد طولانی است.", { password: "طولانی" });
  if (!/[a-zA-Z\u0600-\u06FF]/.test(pw) || !/\d/.test(pw)) {
    throw invalid("رمز عبور باید شامل حرف و عدد باشد.", { password: "ضعیف" });
  }
}

async function findByIdentifier(id: Identifier) {
  const col = id.kind === "email" ? users.emailNormalized : id.kind === "phone" ? users.phoneNormalized : users.usernameNormalized;
  const rows = await db.select().from(users).where(eq(col, id.normalized)).limit(1);
  return rows[0] ?? null;
}

export function publicUser(u: typeof users.$inferSelect) {
  return {
    id: u.id, email: u.email, full_name: u.fullName, avatar_url: u.avatarUrl, role: u.role,
    account_status: u.accountStatus, account_kind: u.accountKind, username: u.username, phone: u.phone,
    phone_verified_at: u.phoneVerifiedAt?.toISOString() ?? null,
    contact_verified_at: u.contactVerifiedAt?.toISOString() ?? null,
    email_verified_at: u.emailVerifiedAt?.toISOString() ?? null,
    last_seen_at: u.lastSeenAt?.toISOString() ?? null,
    created_at: u.createdAt.toISOString(), updated_at: u.updatedAt.toISOString(),
  };
}

async function logLogin(userId: string | null, identifier: string, method: string, result: "success" | "failure", ip?: string, ua?: string) {
  await db.insert(loginEvents).values({ userId, identifier: identifier.slice(0, 191), method, result, ip: ip?.slice(0, 64) ?? null, userAgent: ua?.slice(0, 300) ?? null });
}

/* ─────────── OTP ─────────── */
export interface OtpChallenge {
  challenge: string;
  expiresIn: number;
  resendAfter: number;
  /** نوع چالش صادرشده — فرانت‌اند باید همین مقدار را هنگام تأیید بفرستد */
  purpose: "register" | "login" | "reset" | "change_contact";
  devCode?: string;
}

async function deliverOtp(destination: string, code: string, purpose: string): Promise<void> {
  if (env.OTP_PROVIDER === "webhook" && env.OTP_WEBHOOK_URL) {
    const res = await fetch(env.OTP_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json", ...(env.OTP_WEBHOOK_TOKEN ? { authorization: `Bearer ${env.OTP_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ destination, code, purpose }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw badRequest("ارسال کد تأیید ناموفق بود. کمی بعد تلاش کنید.");
    return;
  }
  // حالت توسعه/لاگ: کد فقط در خروجی سرور چاپ می‌شود، هرگز به مرورگر نمی‌رود
  if (!env.isProd) console.info(`[OTP] ${purpose} → ${destination} : ${code}`);
}

export async function issueOtp(params: {
  userId: string | null;
  purpose: "register" | "login" | "reset" | "change_contact";
  destination: string;
  payload?: Record<string, unknown>;
  ip?: string;
}): Promise<OtpChallenge> {
  await rateHit(`otp:dest:${params.destination}`, env.OTP_DEST_LIMIT, 600);
  if (params.ip) await rateHit(`otp:ip:${params.ip}`, env.OTP_IP_LIMIT, 3600);

  const recent = await db.select().from(authOtps)
    .where(and(eq(authOtps.destination, params.destination), eq(authOtps.purpose, params.purpose), isNull(authOtps.consumedAt), gt(authOtps.expiresAt, new Date())))
    .orderBy(desc(authOtps.createdAt)).limit(1);
  const last = recent[0];
  if (last) {
    const elapsed = (Date.now() - last.createdAt.getTime()) / 1000;
    if (elapsed < env.OTP_RESEND_SECONDS) {
      return { challenge: last.id, expiresIn: Math.max(1, Math.floor((last.expiresAt.getTime() - Date.now()) / 1000)), resendAfter: Math.ceil(env.OTP_RESEND_SECONDS - elapsed), purpose: params.purpose };
    }
    await db.update(authOtps).set({ consumedAt: new Date() }).where(eq(authOtps.id, last.id));
  }

  const code = otpCode();
  const expiresAt = new Date(Date.now() + env.OTP_TTL_SECONDS * 1000);
  const [row] = await db.insert(authOtps).values({
    userId: params.userId,
    purpose: params.purpose,
    destination: params.destination,
    codeHash: hmac(code, `otp:${params.purpose}`),
    payload: params.payload ?? {},
    maxAttempts: env.OTP_MAX_ATTEMPTS,
    resendCount: (last?.resendCount ?? 0) + 1,
    expiresAt,
  }).$returningId();

  await deliverOtp(params.destination, code, params.purpose);
  return { challenge: row.id, expiresIn: env.OTP_TTL_SECONDS, resendAfter: env.OTP_RESEND_SECONDS, purpose: params.purpose, ...(env.isDev ? { devCode: code } : {}) };
}

export async function consumeOtp(challenge: string, code: string, purpose: string) {
  const rows = await db.select().from(authOtps).where(and(eq(authOtps.id, challenge), eq(authOtps.purpose, purpose))).limit(1);
  const otp = rows[0];
  if (!otp) throw invalid("کد تأیید یافت نشد؛ دوباره درخواست دهید.");
  if (otp.consumedAt) throw invalid("این کد قبلاً استفاده شده است.");
  if (otp.expiresAt.getTime() < Date.now()) throw invalid("مهلت کد تأیید به پایان رسیده است؛ کد جدید بگیرید.");
  if (otp.attempts >= otp.maxAttempts) throw invalid("تعداد تلاش‌های مجاز تمام شده است؛ کد جدید بگیرید.");
  if (!safeEqual(otp.codeHash, hmac(String(code).trim(), `otp:${purpose}`))) {
    await db.update(authOtps).set({ attempts: otp.attempts + 1 }).where(eq(authOtps.id, otp.id));
    throw invalid("کد تأیید نادرست است.", { code: "نادرست" });
  }
  await db.update(authOtps).set({ consumedAt: new Date() }).where(eq(authOtps.id, otp.id));
  return otp;
}

/* ─────────── ثبت‌نام ─────────── */
export interface RegisterInput {
  kind: "user" | "psychologist" | "support_specialist";
  fullName: string;
  email?: string;
  phone?: string;
  username?: string;
  password: string;
}

export async function register(input: RegisterInput, ip?: string): Promise<{ challenge: OtpChallenge; emailConfirmationSent?: boolean }> {
  const fullName = String(input.fullName ?? "").trim();
  if (fullName.length < 3) throw invalid("نام و نام خانوادگی را کامل بنویسید.", { fullName: "کوتاه" });
  validatePassword(input.password);
  const kind = (["user", "psychologist", "support_specialist"] as const).includes(input.kind) ? input.kind : "user";

  const email = input.email ? parseIdentifier(input.email) : null;
  const phone = input.phone ? parseIdentifier(input.phone) : null;
  if (email && email.kind !== "email") throw invalid("ایمیل معتبر نیست.", { email: "نامعتبر" });
  if (phone && phone.kind !== "phone") throw invalid("شماره‌ی موبایل معتبر نیست.", { phone: "نامعتبر" });
  if (!email && !phone) throw invalid("ایمیل یا شماره‌ی موبایل الزامی است.");

  const username = input.username ? normalizeUsername(input.username) : null;
  if (username && !/^[a-z0-9._]{3,32}$/.test(username)) throw invalid("نام کاربری باید ۳ تا ۳۲ کاراکتر انگلیسی، عدد، نقطه یا زیرخط باشد.", { username: "نامعتبر" });

  if (ip) await rateHit(`register:ip:${ip}`, env.REGISTER_IP_LIMIT, 3600);

  const existingChecks = await Promise.all([
    email ? findByIdentifier(email) : Promise.resolve(null),
    phone ? findByIdentifier(phone) : Promise.resolve(null),
    username ? findByIdentifier({ kind: "username", value: username, normalized: username }) : Promise.resolve(null),
  ]);
  if (existingChecks[0]) throw conflict("این ایمیل قبلاً ثبت شده است؛ وارد شوید یا رمز را بازیابی کنید.");
  if (existingChecks[1]) throw conflict("این شماره قبلاً ثبت شده است؛ وارد شوید یا رمز را بازیابی کنید.");
  if (existingChecks[2]) throw conflict("این نام کاربری قبلاً گرفته شده است.");

  const destination = phone?.normalized ?? email!.normalized;
  const passwordHash = await hashPassword(input.password);

  // اطلاعات ثبت‌نام تا زمان تأیید فقط در payload هش‌شده‌ی OTP نگه داشته می‌شود
  const challenge = await issueOtp({
    userId: null,
    purpose: "register",
    destination,
    ip,
    payload: { kind, fullName, email: email?.normalized ?? null, phone: phone?.normalized ?? null, username, passwordHash },
  });
  return { challenge };
}

/** ایجاد حساب پس از تأیید OTP — اتمیک */
export async function completeRegistration(challenge: string, code: string): Promise<{ userId: string; accountKind: string }> {
  const otp = await consumeOtp(challenge, code, "register");
  const p = otp.payload as { kind: "user" | "psychologist" | "support_specialist"; fullName: string; email: string | null; phone: string | null; username: string | null; passwordHash: string };

  const verifiedAt = new Date();

  const userId = await withTransaction(async (tx) => {
    const [created] = await tx.insert(users).values({
      email: p.email,
      emailNormalized: p.email,
      phone: p.phone,
      phoneNormalized: p.phone,
      username: p.username,
      usernameNormalized: p.username,
      passwordHash: p.passwordHash,
      fullName: p.fullName,
      firstName: p.fullName.split(" ")[0] ?? p.fullName,
      role: null,
      accountKind: p.kind,
      accountStatus: "active",
      phoneVerifiedAt: p.phone && otp.destination === p.phone ? verifiedAt : null,
      emailVerifiedAt: p.email && otp.destination === p.email ? verifiedAt : null,
      contactVerifiedAt: verifiedAt,
    }).$returningId();

    if (p.email) await tx.insert(accountLoginMethods).values({ userId: created.id, kind: "email", value: p.email, isVerified: true, isPrimary: !p.phone });
    if (p.phone) await tx.insert(accountLoginMethods).values({ userId: created.id, kind: "phone", value: p.phone, isVerified: true, isPrimary: true });

    if (p.kind === "psychologist") {
      await tx.insert(psychologistApplications).values({ userId: created.id, fullName: p.fullName, title: "روان‌شناس", status: "pending" });
    }
    await tx.insert(notifications).values({
      userId: created.id, kind: "welcome", title: "به آریاسازه خوش آمدید",
      body: "حساب شما فعال شد. از داشبورد می‌توانید آزمون‌ها و مسیر رشد خود را آغاز کنید.", link: "/account",
    });
    return created.id;
  });

  publishToUser(userId, "account", { status: "active" });
  return { userId, accountKind: p.kind };
}

/* ─────────── ورود ─────────── */
export async function login(identifierRaw: string, password: string, ip?: string, ua?: string): Promise<{ userId: string; needsVerification: boolean; challenge?: OtpChallenge }> {
  const id = parseIdentifier(identifierRaw);
  if (ip) await rateHit(`login:ip:${ip}`, env.LOGIN_IP_LIMIT, 900);
  await rateHit(`login:id:${id.normalized}`, env.LOGIN_ID_LIMIT, 900);

  const user = await findByIdentifier(id);
  const ok = await verifyPassword(user?.passwordHash, password);
  if (!user || !ok) {
    await logLogin(user?.id ?? null, id.normalized, id.kind, "failure", ip, ua);
    throw unauthenticated("اطلاعات ورود نادرست است.");
  }
  if (user.accountStatus === "suspended") {
    await logLogin(user.id, id.normalized, id.kind, "failure", ip, ua);
    throw forbidden("حساب شما معلق شده است. با پشتیبانی تماس بگیرید.");
  }

  const needsVerification = !user.role && !user.contactVerifiedAt && !env.devOtpAllowlist.includes(id.normalized);
  if (needsVerification) {
    const challenge = await issueOtp({ userId: user.id, purpose: "login", destination: id.normalized, ip });
    await logLogin(user.id, id.normalized, id.kind, "failure", ip, ua);
    return { userId: user.id, needsVerification: true, challenge };
  }

  await db.update(users).set({ lastSeenAt: new Date(), accountStatus: user.accountStatus === "pending" ? "active" : user.accountStatus }).where(eq(users.id, user.id));
  await logLogin(user.id, id.normalized, id.kind, "success", ip, ua);
  return { userId: user.id, needsVerification: false };
}

export async function verifyLoginOtp(challenge: string, code: string): Promise<string> {
  const otp = await consumeOtp(challenge, code, "login");
  if (!otp.userId) throw invalid("درخواست تأیید معتبر نیست.");
  await db.update(users).set({ contactVerifiedAt: new Date(), phoneVerifiedAt: new Date(), accountStatus: "active", lastSeenAt: new Date() }).where(eq(users.id, otp.userId));
  return otp.userId;
}

/* ─────────── بازیابی و تغییر رمز ─────────── */
export async function requestPasswordReset(emailRaw: string, ip?: string): Promise<{ sent: true; challenge?: string }> {
  const id = parseIdentifier(emailRaw);
  if (ip) await rateHit(`reset:ip:${ip}`, 6, 3600);
  const user = await findByIdentifier(id);
  // پاسخ همیشه یکسان است تا وجود حساب افشا نشود؛ شناسه‌ی چالش محرمانه نیست (کد، راز است)
  if (!user) return { sent: true };
  const challenge = await issueOtp({ userId: user.id, purpose: "reset", destination: id.normalized, ip });
  return { sent: true, challenge: challenge.challenge };
}

export async function completePasswordReset(challenge: string, code: string, newPassword: string): Promise<void> {
  validatePassword(newPassword);
  const otp = await consumeOtp(challenge, code, "reset");
  if (!otp.userId) throw invalid("درخواست بازیابی معتبر نیست.");
  const hash = await hashPassword(newPassword);
  await withTransaction(async (tx) => {
    await tx.update(users).set({ passwordHash: hash, contactVerifiedAt: new Date() }).where(eq(users.id, otp.userId!));
    await tx.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, otp.userId!), isNull(sessions.revokedAt)));
  });
}

export async function changePassword(actor: Actor, newPassword: string): Promise<void> {
  validatePassword(newPassword);
  const rows = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
  const user = rows[0];
  if (!user) throw notFound("حساب یافت نشد.");
  if (user.passwordHash && (await verifyPassword(user.passwordHash, newPassword))) {
    throw invalid("رمز جدید باید با رمز قبلی متفاوت باشد.", { password: "تکراری" });
  }
  const hash = await hashPassword(newPassword);
  await db.update(users).set({ passwordHash: hash }).where(eq(users.id, actor.id));
  await db.update(sessions).set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, actor.id), isNull(sessions.revokedAt), actor.sessionId ? sql`${sessions.id} <> ${actor.sessionId}` : sql`1 = 1`));
  await writeAudit(actor, "auth.password_changed", "users", { resourceId: actor.id });
}

/* ─────────── وضعیت نشست و فعالیت ─────────── */
export async function sessionStatus(actor: Actor): Promise<{ phoneVerificationRequired: boolean; usable: boolean }> {
  if (!actor.id) return { phoneVerificationRequired: false, usable: false };
  const rows = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
  const u = rows[0];
  if (!u) return { phoneVerificationRequired: false, usable: false };
  const allowDev = env.devOtpAllowlist.includes(u.phoneNormalized ?? "") || env.devOtpAllowlist.includes(u.emailNormalized ?? "");
  return { phoneVerificationRequired: Boolean(!u.role && !u.contactVerifiedAt && !allowDev), usable: accountUsable(actor) };
}

export async function touchLastSeen(actor: Actor): Promise<void> {
  if (!actor.id) return;
  const today = new Date().toISOString().slice(0, 10);
  await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, actor.id));
  await db.insert(userActivityDays).values({ userId: actor.id, day: today }).onDuplicateKeyUpdate({ set: { day: today } });
}

/* ─────────── Google OAuth 2.0 (مستقل از هر سرویس خارجی) ─────────── */
export function googleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export interface GoogleProfile { sub: string; email: string; email_verified: boolean; name: string; picture?: string }

export async function exchangeGoogleCode(code: string): Promise<GoogleProfile> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!tokenRes.ok) throw badRequest("اتصال به گوگل ناموفق بود. دوباره تلاش کنید.");
  const token = (await tokenRes.json()) as { access_token?: string };
  if (!token.access_token) throw badRequest("پاسخ گوگل معتبر نبود.");
  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${token.access_token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!infoRes.ok) throw badRequest("دریافت اطلاعات حساب گوگل ناموفق بود.");
  return (await infoRes.json()) as GoogleProfile;
}

export async function findOrCreateGoogleUser(profile: GoogleProfile, linkToUserId?: string): Promise<string> {
  const existing = await db.select().from(userIdentities)
    .where(and(eq(userIdentities.provider, "google"), eq(userIdentities.providerUserId, profile.sub))).limit(1);

  if (existing[0]) {
    if (linkToUserId && existing[0].userId !== linkToUserId) throw conflict("این حساب گوگل به حساب دیگری متصل است.");
    return existing[0].userId;
  }

  const email = normalizeEmail(profile.email ?? "");
  if (!email) throw badRequest("حساب گوگل ایمیل معتبری ندارد.");

  if (linkToUserId) {
    await db.insert(userIdentities).values({ userId: linkToUserId, provider: "google", providerUserId: profile.sub, email });
    return linkToUserId;
  }

  const byEmail = await db.select().from(users).where(eq(users.emailNormalized, email)).limit(1);
  if (byEmail[0]) {
    // اتصال خودکار فقط وقتی ایمیل گوگل تأییدشده باشد
    if (!profile.email_verified) throw conflict("این ایمیل قبلاً ثبت شده است؛ ابتدا با رمز وارد شوید و سپس گوگل را متصل کنید.");
    await db.insert(userIdentities).values({ userId: byEmail[0].id, provider: "google", providerUserId: profile.sub, email });
    return byEmail[0].id;
  }

  return await withTransaction(async (tx) => {
    const [created] = await tx.insert(users).values({
      email, emailNormalized: email, fullName: profile.name || email.split("@")[0],
      avatarUrl: profile.picture ?? null, passwordHash: null, role: null,
      accountKind: "user", accountStatus: "active",
      emailVerifiedAt: profile.email_verified ? new Date() : null,
      contactVerifiedAt: profile.email_verified ? new Date() : null,
    }).$returningId();
    await tx.insert(userIdentities).values({ userId: created.id, provider: "google", providerUserId: profile.sub, email });
    await tx.insert(accountLoginMethods).values({ userId: created.id, kind: "email", value: email, isVerified: profile.email_verified, isPrimary: true });
    return created.id;
  });
}

export const newOAuthState = () => randomToken(24);
export const hashState = (s: string) => sha256(s);

export { or, gt, isNull, and, eq };

/* ─────────── اتصال روش ورود دوم (جایگزین request_login_method پیشنهادی) ─────────── */
export async function requestLoginMethod(actor: Actor, kind: string, raw: string): Promise<OtpChallenge & { kind: string }> {
  if (!actor.id) throw unauthenticated();
  const value = raw.trim();
  let normalized: string | null;
  if (kind === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) throw invalid("ایمیل معتبر وارد کنید.", { value: "نامعتبر" });
    normalized = normalizeEmail(value);
  } else if (kind === "phone") {
    normalized = normalizePhone(value);
    if (!normalized) throw invalid("شماره‌ی موبایل معتبر وارد کنید.", { value: "نامعتبر" });
  } else throw badRequest("نوع روش ورود نامعتبر است.");
  const col = kind === "email" ? users.emailNormalized : users.phoneNormalized;
  const taken = await db.select({ id: users.id }).from(users).where(eq(col, normalized)).limit(1);
  if (taken[0] && taken[0].id !== actor.id) throw conflict("این اطلاعات در حساب دیگری ثبت شده است (duplicate).");
  const challenge = await issueOtp({ userId: actor.id, purpose: "change_contact", destination: normalized, payload: { kind, value } });
  return { ...challenge, kind };
}

export async function confirmLoginMethod(actor: Actor, challenge: string, code: string): Promise<{ kind: string }> {
  if (!actor.id) throw unauthenticated();
  const otp = await consumeOtp(challenge, code, "change_contact");
  if (otp.userId !== actor.id) throw forbidden("این کد متعلق به حساب شما نیست.");
  const kind = String(otp.payload?.kind ?? "");
  const value = String(otp.payload?.value ?? "");
  const now = new Date();
  const patch = kind === "email"
    ? { email: value, emailNormalized: otp.destination, emailVerifiedAt: now, contactVerifiedAt: now, updatedAt: now }
    : { phone: value, phoneNormalized: otp.destination, phoneVerifiedAt: now, contactVerifiedAt: now, updatedAt: now };
  try {
    await db.update(users).set(patch).where(eq(users.id, actor.id));
  } catch (e) {
    if ((e as { errno?: number })?.errno === 1062 || /Duplicate/i.test(String((e as Error)?.message))) throw conflict("این اطلاعات در حساب دیگری ثبت شده است (duplicate).");
    throw e;
  }
  await writeAudit(actor, "auth.login_method_linked", "users", { resourceId: actor.id, metadata: { kind } });
  publishToUser(actor.id, "account", { id: actor.id });
  return { kind };
}
