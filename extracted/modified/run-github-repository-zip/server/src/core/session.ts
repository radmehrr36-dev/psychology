import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db/index.js";
import { sessions, users } from "../db/schema/index.js";
import { env } from "../env.js";
import { hmac, randomToken, safeEqual } from "./crypto.js";
import { actorFromUser, anonymous, type Actor } from "./permissions.js";
import { unauthenticated } from "./errors.js";

export const SESSION_COOKIE = "aria_session";
export const CSRF_COOKIE = "aria_csrf";
export const CSRF_HEADER = "x-csrf-token";

const cookieBase = {
  path: "/",
  domain: env.COOKIE_DOMAIN || undefined,
  secure: env.COOKIE_SECURE,
  sameSite: env.COOKIE_SAMESITE,
} as const;

export interface IssuedSession {
  token: string;
  csrfToken: string;
  sessionId: string;
  expiresAt: Date;
}

export async function issueSession(userId: string, req: FastifyRequest): Promise<IssuedSession> {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 86400_000);
  const [row] = await db
    .insert(sessions)
    .values({
      userId,
      tokenHash: hmac(token, "session"),
      csrfToken,
      userAgent: String(req.headers["user-agent"] ?? "").slice(0, 300),
      ip: req.ip?.slice(0, 64) ?? null,
      expiresAt,
      lastSeenAt: new Date(),
    })
    .$returningId();
  return { token, csrfToken, sessionId: row.id, expiresAt };
}

export function setSessionCookies(reply: FastifyReply, s: IssuedSession): void {
  reply.setCookie(SESSION_COOKIE, s.token, { ...cookieBase, httpOnly: true, expires: s.expiresAt });
  // کوکی CSRF عمداً httpOnly=false است تا کلاینت بتواند هدر را بسازد (Double Submit)
  reply.setCookie(CSRF_COOKIE, s.csrfToken, { ...cookieBase, httpOnly: false, expires: s.expiresAt });
}

export function clearSessionCookies(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { ...cookieBase, httpOnly: true });
  reply.clearCookie(CSRF_COOKIE, { ...cookieBase, httpOnly: false });
}

export function readSessionToken(req: FastifyRequest): string | null {
  const cookie = req.cookies?.[SESSION_COOKIE];
  if (cookie) return cookie;
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return null;
}

export async function resolveActor(req: FastifyRequest): Promise<Actor> {
  const token = readSessionToken(req);
  if (!token) return anonymous;
  const rows = await db
    .select({ s: sessions, u: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hmac(token, "session")), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const hit = rows[0];
  if (!hit) return anonymous;
  return actorFromUser(hit.u, hit.s.id, hit.s.csrfToken);
}

export async function revokeSession(sessionId: string | null): Promise<void> {
  if (!sessionId) return;
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sessionId));
}

export async function revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<void> {
  const rows = await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  for (const r of rows) {
    if (exceptSessionId && r.id === exceptSessionId) continue;
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, r.id));
  }
}

/** محافظ CSRF برای همه‌ی درخواست‌های تغییردهنده وضعیت */
export function assertCsrf(req: FastifyRequest, actor: Actor): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  // بدون نشست کوکی، حمله‌ی CSRF معنا ندارد (توکن Bearer در هدر ارسال می‌شود)
  if (!req.cookies?.[SESSION_COOKIE]) return;
  if (!actor.sessionId) return;
  const header = req.headers[CSRF_HEADER];
  const provided = Array.isArray(header) ? header[0] : header;
  const cookie = req.cookies?.[CSRF_COOKIE];
  if (!provided || !cookie || !actor.csrfToken) throw unauthenticated("توکن امنیتی درخواست معتبر نیست؛ صفحه را دوباره بارگذاری کنید.");
  if (!safeEqual(provided, cookie) || !safeEqual(provided, actor.csrfToken)) {
    throw unauthenticated("توکن امنیتی درخواست معتبر نیست؛ صفحه را دوباره بارگذاری کنید.");
  }
}
