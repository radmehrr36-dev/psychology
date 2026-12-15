import type { FastifyInstance } from "fastify";
import { pool } from "../../db/index.js";
import { badRequest, forbidden, notFound } from "../../core/errors.js";
import { can, isAdmin, writeAudit, type Actor } from "../../core/permissions.js";
import { RPC_REGISTRY } from "./types.js";

/**
 * جایگزین Edge Function «admin» (supabase/functions/admin) با همان قرارداد:
 * POST /functions/admin  { action, payload }
 * عملیات: invite_admin · set_admin_role · set_account_status · service_check · secret_status · send_support_reply
 */

const ROLES = ["super_admin", "admin", "content_manager", "test_manager", "support_agent", "psychology_reviewer"];

/** کلیدهای سرویس‌های بیرونی فقط از محیط سرور خوانده می‌شوند (هرگز از دیتابیس یا مرورگر) */
function externalSecret(name: string | null | undefined): string | null {
  if (!name || !/^[A-Z0-9_]{3,64}$/.test(name)) return null;
  const v = process.env[name];
  return v && v.trim() ? v : null;
}

function allowedHealthUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error("only https");
  const allow = (process.env.SERVICE_HEALTH_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!allow.includes(url.hostname.toLowerCase())) throw new Error("host not allowed");
  return url.toString();
}

async function callRpc(name: string, args: Record<string, unknown>, actor: Actor, ip?: string) {
  const fn = RPC_REGISTRY.get(name);
  if (!fn) throw notFound("این عملیات در سرور تعریف نشده است.");
  const { db } = await import("../../db/index.js");
  return fn(args, { actor, exec: db, ip });
}

export async function adminFunctionRoutes(app: FastifyInstance): Promise<void> {
  app.post("/functions/admin", async (req) => {
    const actor = req.actor;
    if (!isAdmin(actor)) throw forbidden("دسترسی مدیریتی وجود ندارد.");
    const body = (req.body ?? {}) as { action?: string; payload?: Record<string, unknown> };
    const action = String(body.action ?? "");
    const payload = body.payload ?? {};

    switch (action) {
      case "invite_admin": {
        if (!can(actor, "admins", "write")) throw forbidden();
        const role = String(payload.role ?? "");
        if (!ROLES.includes(role)) throw badRequest("نقش نامعتبر است.");
        if (role === "super_admin" && actor.role !== "super_admin") throw forbidden("فقط مدیر ارشد می‌تواند مدیر ارشد دعوت کند.");
        const result = await callRpc("admin_invite_admin", { p_email: payload.email, p_role: role }, actor, req.ip);
        return { ok: true, ...(result && typeof result === "object" ? result : { invite: result }) };
      }
      case "set_admin_role": {
        if (!can(actor, "admins", "write")) throw forbidden();
        const userId = String(payload.user_id ?? "");
        const role = payload.role === null || payload.role === "" ? null : String(payload.role ?? "");
        if (!userId) throw badRequest("کاربر مشخص نشده است.");
        if (role !== null && !ROLES.includes(role)) throw badRequest("نقش نامعتبر است.");
        await callRpc("admin_change_admin_role_hardening", { p_user_id: userId, p_role: role }, actor, req.ip);
        return { ok: true };
      }
      case "set_account_status": {
        if (!can(actor, "users", "write")) throw forbidden();
        const status = String(payload.status ?? "");
        if (!["active", "suspended", "pending"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
        await callRpc("admin_change_account_hardening", { p_user_id: payload.user_id, p_status: status, p_kind: null }, actor, req.ip);
        return { ok: true };
      }
      case "service_check": {
        if (!can(actor, "settings", "api")) throw forbidden();
        const id = String(payload.service_id ?? "");
        const [found] = await pool.query("select * from service_settings where id = ? limit 1", [id]);
        const service = (found as Array<Record<string, unknown>>)[0];
        if (!service) throw notFound("سرویس یافت نشد.");
        const save = (status: string, error: string | null) =>
          pool.query("update service_settings set last_check_at = utc_timestamp(3), last_check_status = ?, last_error = ?, updated_at = utc_timestamp(3) where id = ?", [status, error, id]);
        const secret = externalSecret(service.secret_name as string);
        if (!secret) {
          await save("unconfigured", "کلید سرویس در متغیرهای محیطی سرور ثبت نشده است");
          await writeAudit(actor, "service_check", "service_settings", { resourceId: id, metadata: { result: "unconfigured" } });
          return { status: "unconfigured" };
        }
        let config: Record<string, unknown> = {};
        try { config = typeof service.config === "string" ? JSON.parse(service.config) : ((service.config as Record<string, unknown>) ?? {}); } catch { config = {}; }
        const healthUrl = typeof config.health_url === "string" ? config.health_url : null;
        if (!healthUrl) {
          await save("unconfigured", "آدرس بررسی سلامت در تنظیمات سرویس مشخص نشده است");
          return { status: "unconfigured" };
        }
        let ok = false;
        let detail = "";
        try {
          const res = await fetch(allowedHealthUrl(healthUrl), { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(8000), redirect: "error" });
          ok = res.ok;
          detail = ok ? "" : `HTTP ${res.status}`;
        } catch {
          detail = "اتصال ممکن نیست یا دامنه در فهرست مجاز سرور (SERVICE_HEALTH_ALLOWED_HOSTS) نیست";
        }
        await save(ok ? "ok" : "failed", ok ? null : detail.slice(0, 300));
        await writeAudit(actor, "service_check", "service_settings", { resourceId: id, metadata: { result: ok ? "ok" : "failed" } });
        return { status: ok ? "ok" : "failed" };
      }
      case "secret_status": {
        if (!can(actor, "settings", "api")) throw forbidden();
        const name = String(payload.secret_name ?? "");
        if (!/^[A-Z0-9_]{3,64}$/.test(name)) throw badRequest("نام متغیر نامعتبر است.");
        const value = externalSecret(name);
        return { configured: Boolean(value), masked: value ? "••••••••" : null };
      }
      case "send_support_reply": {
        if (!can(actor, "support", "write")) throw forbidden();
        const messageId = String(payload.message_id ?? "");
        const text = String(payload.body ?? "").slice(0, 5000);
        if (!messageId || !text.trim()) throw badRequest("متن پاسخ نامعتبر است.");
        const reply = await callRpc("support_reply", { p_id: messageId, p_body: text, p_internal: Boolean(payload.is_internal) }, actor, req.ip);
        return { ok: true, reply, delivery: "not_sent", note: "کانال ایمیل پیکربندی نشده است" };
      }
      default:
        throw badRequest("عملیات نامعتبر است.");
    }
  });
}
