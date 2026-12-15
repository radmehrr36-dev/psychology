import { and, eq, gt, sql } from "drizzle-orm";
import { db, type Executor } from "../db/index.js";
import { auditLogs, authRateEvents, rolePermissions, users } from "../db/schema/index.js";
import { forbidden, rateLimited } from "./errors.js";
import { redact } from "./errors.js";

export type AppRole = "super_admin" | "admin" | "content_manager" | "test_manager" | "support_agent" | "psychology_reviewer";

export interface Actor {
  id: string;
  email: string | null;
  fullName: string | null;
  role: AppRole | null;
  accountKind: "user" | "psychologist" | "support_specialist";
  accountStatus: "active" | "suspended" | "pending";
  contactVerifiedAt: Date | null;
  permissions: Set<string>;
  sessionId: string | null;
  csrfToken: string | null;
}

export const anonymous: Actor = {
  id: "", email: null, fullName: null, role: null, accountKind: "user", accountStatus: "pending",
  contactVerifiedAt: null, permissions: new Set(), sessionId: null, csrfToken: null,
};

export function isAuthenticated(a: Actor): boolean {
  return Boolean(a.id);
}

/** حساب قابل استفاده: فعال و (برای نقش‌های غیرمدیر) تأییدشده */
export function accountUsable(a: Actor): boolean {
  if (!a.id || a.accountStatus !== "active") return false;
  if (a.role) return true;
  return Boolean(a.contactVerifiedAt);
}

export function isAdmin(a: Actor): boolean {
  return Boolean(a.role) && a.accountStatus === "active";
}

export function isSuperAdmin(a: Actor): boolean {
  return a.role === "super_admin" && a.accountStatus === "active";
}

export function can(a: Actor, resource: string, action: string): boolean {
  if (!isAdmin(a)) return false;
  if (a.role === "super_admin") return true;
  const p = a.permissions;
  return p.has(`${resource}.${action}`) || p.has(`${resource}.*`) || p.has(`*.${action}`) || p.has("*.*");
}

export function requireAuth(a: Actor): void {
  if (!a.id) throw forbidden("برای ادامه وارد حساب کاربری شوید.");
}

export function requireUsable(a: Actor): void {
  requireAuth(a);
  if (!accountUsable(a)) throw forbidden("حساب شما فعال یا تأییدشده نیست.");
}

export function requirePermission(a: Actor, resource: string, action: string): void {
  if (!can(a, resource, action)) throw forbidden("شما مجوز انجام این عملیات را ندارید.");
}

export async function loadPermissions(role: string | null): Promise<Set<string>> {
  if (!role) return new Set();
  const rows = await db.select({ resource: rolePermissions.resource, action: rolePermissions.action }).from(rolePermissions).where(eq(rolePermissions.role, role));
  return new Set(rows.map((r) => `${r.resource}.${r.action}`));
}

export async function actorFromUser(row: typeof users.$inferSelect, sessionId: string | null, csrfToken: string | null): Promise<Actor> {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: (row.role as AppRole | null) ?? null,
    accountKind: (row.accountKind as Actor["accountKind"]) ?? "user",
    accountStatus: (row.accountStatus as Actor["accountStatus"]) ?? "pending",
    contactVerifiedAt: row.contactVerifiedAt ?? null,
    permissions: await loadPermissions(row.role),
    sessionId,
    csrfToken,
  };
}

/* ─────────── Rate Limit سمت سرور (پایگاه داده؛ بدون نیاز به Redis) ─────────── */
export async function rateHit(bucket: string, limit: number, windowSeconds: number, exec: Executor = db): Promise<void> {
  const since = new Date(Date.now() - windowSeconds * 1000);
  const [row] = await exec
    .select({ n: sql<number>`count(*)` })
    .from(authRateEvents)
    .where(and(eq(authRateEvents.bucket, bucket), gt(authRateEvents.createdAt, since)));
  if (Number(row?.n ?? 0) >= limit) throw rateLimited();
  await exec.insert(authRateEvents).values({ bucket });
}

/** پاک‌سازی دوره‌ای رویدادهای قدیمی نرخ درخواست */
export async function pruneRateEvents(): Promise<void> {
  await db.delete(authRateEvents).where(sql`${authRateEvents.createdAt} < ${new Date(Date.now() - 24 * 3600_000)}`);
}

/* ─────────── Audit ─────────── */
export async function writeAudit(
  actor: Actor | null,
  action: string,
  resourceType: string,
  opts?: { resourceId?: string | null; result?: "success" | "failure"; metadata?: Record<string, unknown>; exec?: Executor }
): Promise<void> {
  const meta = opts?.metadata ?? {};
  const safeMeta = JSON.parse(redact(JSON.stringify(meta))) as Record<string, unknown>;
  try {
    await (opts?.exec ?? db).insert(auditLogs).values({
      actorId: actor?.id || null,
      actorEmail: actor?.email ?? null,
      actorRole: actor?.role ?? null,
      action,
      resourceType,
      resourceId: opts?.resourceId ?? null,
      result: opts?.result ?? "success",
      metadata: safeMeta,
    });
  } catch {
    /* ثبت Audit هرگز نباید عملیات اصلی را بشکند */
  }
}
