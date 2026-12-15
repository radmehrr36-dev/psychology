import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "../../db/index.js";
import { oauthStates, sessions, users } from "../../db/schema/index.js";
import { env } from "../../env.js";
import { badRequest, forbidden, invalid, notFound, unauthenticated } from "../../core/errors.js";
import { actorFromUser, requireAuth, writeAudit } from "../../core/permissions.js";
import { clearSessionCookies, issueSession, revokeAllUserSessions, revokeSession, setSessionCookies } from "../../core/session.js";
import * as svc from "./service.js";

const RegisterSchema = z.object({
  kind: z.enum(["user", "psychologist", "support_specialist"]).default("user"),
  fullName: z.string().min(3).max(160),
  email: z.string().max(320).optional(),
  phone: z.string().max(32).optional(),
  username: z.string().max(32).optional(),
  password: z.string().min(8).max(200),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  /** وضعیت نشست + پروفایل + مجوزها (جایگزین getSession + loadProfile) */
  app.get("/auth/session", async (req) => {
    if (!req.actor.id) return { ok: true, session: null, user: null, permissions: [], googleEnabled: env.googleEnabled };
    const rows = await db.select().from(users).where(eq(users.id, req.actor.id)).limit(1);
    const u = rows[0];
    if (!u) return { ok: true, session: null, user: null, permissions: [], googleEnabled: env.googleEnabled };
    const status = await svc.sessionStatus(req.actor);
    return {
      ok: true,
      session: { expires_at: null, csrf_token: req.actor.csrfToken },
      user: svc.publicUser(u),
      permissions: [...req.actor.permissions],
      phoneVerificationRequired: status.phoneVerificationRequired,
      googleEnabled: env.googleEnabled,
    };
  });

  app.post("/auth/register", async (req, reply) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) throw invalid("اطلاعات ثبت‌نام کامل نیست.", { form: parsed.error.issues[0]?.message ?? "" });
    const res = await svc.register(parsed.data, req.ip);
    reply.code(201);
    return { ok: true, ...res };
  });

  app.post("/auth/verify", async (req, reply) => {
    const body = z.object({ challenge: z.string().uuid(), code: z.string().min(4).max(8), purpose: z.enum(["register", "login", "reset", "change_contact"]).default("register") }).safeParse(req.body);
    if (!body.success) throw invalid("کد تأیید یا شناسه‌ی درخواست نامعتبر است.");
    let userId: string;
    if (body.data.purpose === "register") userId = (await svc.completeRegistration(body.data.challenge, body.data.code)).userId;
    else userId = await svc.verifyLoginOtp(body.data.challenge, body.data.code);
    const s = await issueSession(userId, req);
    setSessionCookies(reply, s);
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    const actor = await actorFromUser(rows[0], s.sessionId, s.csrfToken);
    await writeAudit(actor, "auth.verified", "users", { resourceId: userId });
    return { ok: true, user: svc.publicUser(rows[0]), csrf_token: s.csrfToken, session_token: s.token };
  });

  app.post("/auth/resend", async (req) => {
    const body = z.object({ challenge: z.string().uuid().optional() }).safeParse(req.body ?? {});
    if (!body.success) throw invalid("درخواست نامعتبر است.");
    if (!body.data.challenge) throw invalid("شناسه‌ی درخواست تأیید موجود نیست.");
    const rows = await db.query.authOtps.findFirst({ where: (t, { eq: e }) => e(t.id, body.data.challenge!) });
    if (!rows) throw invalid("درخواست تأیید یافت نشد.");
    const challenge = await svc.issueOtp({ userId: rows.userId, purpose: rows.purpose as "register", destination: rows.destination, payload: rows.payload as Record<string, unknown>, ip: req.ip });
    return { ok: true, ...challenge };
  });

  app.post("/auth/login", async (req, reply) => {
    const body = z.object({ identifier: z.string().min(3).max(320), password: z.string().min(1).max(200) }).safeParse(req.body);
    if (!body.success) throw invalid("شناسه یا رمز عبور نامعتبر است.");
    const res = await svc.login(body.data.identifier, body.data.password, req.ip, String(req.headers["user-agent"] ?? ""));
    if (res.needsVerification) {
      return { ok: true, needsVerification: true, challenge: res.challenge ? { challenge: res.challenge.challenge, expiresIn: res.challenge.expiresIn, resendAfter: res.challenge.resendAfter, purpose: res.challenge.purpose } : undefined };
    }
    const s = await issueSession(res.userId, req);
    setSessionCookies(reply, s);
    const rows = await db.select().from(users).where(eq(users.id, res.userId)).limit(1);
    return { ok: true, needsVerification: false, user: svc.publicUser(rows[0]), csrf_token: s.csrfToken, session_token: s.token };
  });

  app.post("/auth/logout", async (req, reply) => {
    const body = z.object({ scope: z.enum(["local", "global"]).default("local") }).safeParse(req.body ?? {});
    const scope = body.success ? body.data.scope : "local";
    if (scope === "global" && req.actor.id) {
      await revokeAllUserSessions(req.actor.id);
      await writeAudit(req.actor, "auth.logout_all", "users", { resourceId: req.actor.id });
    } else {
      await revokeSession(req.actor.sessionId);
    }
    clearSessionCookies(reply);
    return { ok: true, scope };
  });

  app.post("/auth/password/reset-request", async (req) => {
    const body = z.object({ email: z.string().min(3).max(320) }).safeParse(req.body);
    if (!body.success) throw invalid("ایمیل یا شماره معتبر نیست.");
    return { ok: true, ...(await svc.requestPasswordReset(body.data.email, req.ip)) };
  });

  app.post("/auth/password/reset", async (req, reply) => {
    const body = z.object({ challenge: z.string().uuid(), code: z.string().min(4).max(8), password: z.string().min(8).max(200) }).safeParse(req.body);
    if (!body.success) throw invalid("اطلاعات بازیابی رمز کامل نیست.");
    await svc.completePasswordReset(body.data.challenge, body.data.code, body.data.password);
    clearSessionCookies(reply);
    return { ok: true };
  });

  app.post("/auth/password/change", async (req) => {
    requireAuth(req.actor);
    const body = z.object({ password: z.string().min(8).max(200) }).safeParse(req.body);
    if (!body.success) throw invalid("رمز عبور جدید معتبر نیست.");
    await svc.changePassword(req.actor, body.data.password);
    return { ok: true };
  });

  /** فهرست نشست‌های فعال کاربر جاری (برای نمایش در پنل امنیت) */
  app.get("/auth/sessions", async (req) => {
    requireAuth(req.actor);
    const rows = await db.select().from(sessions)
      .where(and(eq(sessions.userId, req.actor.id), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.createdAt)).limit(20);
    return {
      ok: true,
      sessions: rows.map((x) => ({
        id: x.id, current: x.id === req.actor.sessionId, ip: x.ip, user_agent: x.userAgent,
        created_at: x.createdAt.toISOString(), expires_at: x.expiresAt.toISOString(), last_seen_at: x.lastSeenAt?.toISOString() ?? null,
      })),
    };
  });

  /** ابطال یک نشست مشخص (فقط نشست‌های خود کاربر) */
  app.post("/auth/sessions/revoke", async (req) => {
    requireAuth(req.actor);
    const body = z.object({ id: z.string().uuid() }).safeParse(req.body);
    if (!body.success) throw invalid("نشست نامعتبر است.");
    const rows = await db.select({ id: sessions.id }).from(sessions)
      .where(and(eq(sessions.id, body.data.id), eq(sessions.userId, req.actor.id), isNull(sessions.revokedAt))).limit(1);
    if (!rows[0]) throw notFound("نشست یافت نشد.");
    await revokeSession(body.data.id);
    await writeAudit(req.actor, "auth.session_revoked", "sessions", { resourceId: body.data.id });
    return { ok: true };
  });

  app.post("/auth/touch", async (req) => {
    await svc.touchLastSeen(req.actor);
    return { ok: true };
  });

  app.get("/auth/session-status", async (req) => ({ ok: true, ...(await svc.sessionStatus(req.actor)) }));

  /** روش ورود پیشنهادی برای شناسه (جایگزین request_login_method) */
  app.post("/auth/login-method", async (req) => {
    const body = z.object({ identifier: z.string().min(3).max(320) }).safeParse(req.body);
    if (!body.success) throw invalid("شناسه نامعتبر است.");
    const id = svc.parseIdentifier(body.data.identifier);
    return { ok: true, kind: id.kind, normalized: id.kind === "username" ? id.normalized : id.normalized.replace(/^(09\d{3})\d{4}(\d{2})$/, "$1****$2") };
  });

  /* ─────────── Google OAuth ─────────── */
  app.get("/auth/oauth/google/start", async (req, reply) => {
    if (!env.googleEnabled) throw badRequest("ورود با گوگل هنوز روی این سرور پیکربندی نشده است.");
    const q = z.object({ next: z.string().max(300).optional(), mode: z.enum(["login", "link"]).default("login") }).safeParse(req.query);
    const mode = q.success ? q.data.mode : "login";
    if (mode === "link" && !req.actor.id) throw unauthenticated();
    const state = svc.newOAuthState();
    await db.insert(oauthStates).values({
      stateHash: svc.hashState(state), mode,
      userId: mode === "link" ? req.actor.id : null,
      nextPath: q.success ? (q.data.next ?? null) : null,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
    return reply.redirect(svc.googleAuthUrl(state));
  });

  app.get("/auth/oauth/google/callback", async (req, reply) => {
    const q = z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }).safeParse(req.query);
    const fail = (msg: string) => reply.redirect(`${env.PUBLIC_APP_URL}/login?error=${encodeURIComponent(msg)}`);
    if (!q.success || q.data.error) return fail("ورود با گوگل لغو شد.");
    if (!q.data.code || !q.data.state) return fail("پاسخ گوگل ناقص بود.");
    const rows = await db.select().from(oauthStates)
      .where(and(eq(oauthStates.stateHash, svc.hashState(q.data.state)), gt(oauthStates.expiresAt, new Date()))).limit(1);
    const stateRow = rows[0];
    if (!stateRow) return fail("درخواست ورود منقضی شده است؛ دوباره تلاش کنید.");
    await db.delete(oauthStates).where(eq(oauthStates.id, stateRow.id));

    try {
      const profile = await svc.exchangeGoogleCode(q.data.code);
      const userId = await svc.findOrCreateGoogleUser(profile, stateRow.mode === "link" ? (stateRow.userId ?? undefined) : undefined);
      if (stateRow.mode === "link") {
        await writeAudit(req.actor, "auth.google_linked", "users", { resourceId: userId });
        return reply.redirect(`${env.PUBLIC_APP_URL}/account/profile?linked=google`);
      }
      const u = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
      if (u.accountStatus === "suspended") throw forbidden("حساب شما معلق شده است.");
      const s = await issueSession(userId, req);
      setSessionCookies(reply, s);
      const next = stateRow.nextPath && stateRow.nextPath.startsWith("/") ? stateRow.nextPath : (u.role ? "/admin" : u.accountKind === "psychologist" ? "/pro" : u.accountKind === "support_specialist" ? "/desk" : "/account");
      return reply.redirect(`${env.PUBLIC_APP_URL}${next}`);
    } catch (e) {
      return fail(e instanceof Error ? e.message : "ورود با گوگل ناموفق بود.");
    }
  });

  app.post("/auth/oauth/google/link", async (req) => {
    requireAuth(req.actor);
    if (!env.googleEnabled) throw badRequest("اتصال گوگل هنوز پیکربندی نشده است.");
    const state = svc.newOAuthState();
    await db.insert(oauthStates).values({ stateHash: svc.hashState(state), mode: "link", userId: req.actor.id, expiresAt: new Date(Date.now() + 10 * 60_000) });
    return { ok: true, url: svc.googleAuthUrl(state) };
  });
}
