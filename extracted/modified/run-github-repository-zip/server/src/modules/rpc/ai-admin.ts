import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { requirePermission, writeAudit } from "../../core/permissions.js";
import { encryptSecret, maskSecret } from "../../core/crypto.js";
import { defineRpcGroup, num, optStr, str, uuidOf } from "./types.js";

/** مدیریت کلیدها، Poolها و پرامپت‌های هوش مصنوعی — کلیدها فقط رمزنگاری‌شده ذخیره می‌شوند */
export function registerAiRpcs(): void {
  defineRpcGroup({
    async ai_admin_create_credential(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      // کلید ممکن است با نام p_secret (قرارداد قدیم) یا p_api_key (قرارداد پنل) بیاید
      const secret = str(args.p_secret ?? args.p_api_key).trim();
      if (secret.length < 12) throw badRequest("کلید واردشده معتبر نیست.");
      const name = str(args.p_name).trim();
      const provider = str(args.p_provider);
      if (name.length < 2) throw badRequest("نام کلید را وارد کنید.");
      if (!["google", "groq"].includes(provider)) throw badRequest("سرویس‌دهنده پشتیبانی نمی‌شود.");

      // Poolهای انتخاب‌شده در پنل: اعتبارسنجی می‌شوند و کلید هم‌زمان به آن‌ها متصل می‌شود
      const poolIds = Array.isArray(args.p_pool_ids)
        ? (args.p_pool_ids as unknown[]).map((x) => str(x).trim()).filter(Boolean)
        : [];
      const pools = poolIds.length ? await db.select().from(S.aiPools).where(inArray(S.aiPools.id, poolIds)) : [];
      if (pools.length !== poolIds.length) throw notFound("یکی از Poolهای انتخاب‌شده یافت نشد.");
      if (pools.some((p) => p.provider !== provider)) throw badRequest("سرویس‌دهنده‌ی کلید با Pool انتخاب‌شده سازگار نیست.");

      // مدل: صریح، وگرنه از Pool انتخاب‌شده، وگرنه پیش‌فرض سرویس‌دهنده
      const defaultModel = provider === "google" ? "gemini-3.5-flash-lite" : "openai/gpt-oss-120b";
      const model = (str(args.p_model).trim() || pools[0]?.model || defaultModel).trim();
      if (!model) throw badRequest("مدل را مشخص کنید.");

      const [row] = await db.insert(S.aiCredentials).values({
        name, provider, model, secretRef: encryptSecret(secret), maskedPreview: maskSecret(secret),
        isActive: args.p_active !== false, health: "unknown",
      }).$returningId();

      let attached = 0;
      for (const pool of pools) {
        const siblings = await db.select({ s: S.aiPoolMembers.sortOrder }).from(S.aiPoolMembers).where(eq(S.aiPoolMembers.poolId, pool.id));
        const nextSort = siblings.reduce((m, r) => Math.max(m, Number(r.s) || 0), 0) + 1;
        await db.insert(S.aiPoolMembers).values({ poolId: pool.id, credentialId: row.id, sortOrder: nextSort })
          .onDuplicateKeyUpdate({ set: { sortOrder: nextSort, isActive: true } });
        attached += 1;
      }

      await writeAudit(ctx.actor, "ai.credential.create", "ai_credentials", { resourceId: row.id, metadata: { provider, model, attached } });
      return row.id;
    },

    async ai_admin_rotate_credential_secret(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const id = uuidOf(args.p_credential_id);
      const secret = str(args.p_secret ?? args.p_api_key).trim();
      if (secret.length < 12) throw badRequest("کلید جدید معتبر نیست.");
      const [cred] = await db.select().from(S.aiCredentials).where(eq(S.aiCredentials.id, id)).limit(1);
      if (!cred) throw notFound("کلید یافت نشد.");
      await db.update(S.aiCredentials).set({
        secretRef: encryptSecret(secret), maskedPreview: maskSecret(secret), health: "unknown",
        consecErrors: 0, rateLimitedUntil: null, isActive: true, lastError: null, updatedAt: new Date(),
      }).where(eq(S.aiCredentials.id, id));
      await writeAudit(ctx.actor, "ai.credential.rotate", "ai_credentials", { resourceId: id });
      return true;
    },

    async ai_admin_set_credential_active(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const id = uuidOf(args.p_credential_id);
      await db.update(S.aiCredentials).set({ isActive: args.p_active === true, updatedAt: new Date() }).where(eq(S.aiCredentials.id, id));
      await writeAudit(ctx.actor, "ai.credential.toggle", "ai_credentials", { resourceId: id });
      return true;
    },

    async ai_admin_delete_credential(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const id = uuidOf(args.p_credential_id);
      const links = await db.select({ id: S.aiPoolMembers.id }).from(S.aiPoolMembers).where(eq(S.aiPoolMembers.credentialId, id)).limit(1);
      if (links.length) throw conflict("این کلید هنوز به یک Pool متصل است؛ ابتدا اتصال را حذف کنید.");
      await db.delete(S.aiCredentials).where(eq(S.aiCredentials.id, id));
      await writeAudit(ctx.actor, "ai.credential.delete", "ai_credentials", { resourceId: id });
      return true;
    },

    async ai_admin_create_pool(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const subsystem = str(args.p_subsystem);
      const [sub] = await db.select().from(S.aiSubsystems).where(eq(S.aiSubsystems.key, subsystem)).limit(1);
      if (!sub) throw notFound("زیرسیستم یافت نشد.");
      const provider = str(args.p_provider);
      const model = str(args.p_model).trim();
      const [row] = await db.insert(S.aiPools).values({
        subsystemKey: subsystem, provider, model, displayName: str(args.p_name).trim() || `${provider} / ${model}`,
      }).$returningId();
      await writeAudit(ctx.actor, "ai.pool.create", "ai_pools", { resourceId: row.id });
      return row.id;
    },

    async ai_admin_attach_credential(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const poolId = uuidOf(args.p_pool_id);
      const credentialId = uuidOf(args.p_credential_id);
      const [pool] = await db.select().from(S.aiPools).where(eq(S.aiPools.id, poolId)).limit(1);
      const [cred] = await db.select().from(S.aiCredentials).where(eq(S.aiCredentials.id, credentialId)).limit(1);
      if (!pool || !cred) throw notFound("Pool یا کلید یافت نشد.");
      if (pool.provider !== cred.provider) throw badRequest("سرویس‌دهنده‌ی کلید با Pool سازگار نیست.");
      await db.insert(S.aiPoolMembers).values({ poolId, credentialId, sortOrder: num(args.p_sort_order, 0) })
        .onDuplicateKeyUpdate({ set: { sortOrder: num(args.p_sort_order, 0), isActive: true } });
      return true;
    },

    async ai_admin_save_prompt(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const subsystem = str(args.p_subsystem);
      const content = str(args.p_content).trim();
      if (content.length < 20) throw badRequest("متن پرامپت خیلی کوتاه است.");
      const [last] = await db.select().from(S.aiPrompts).where(eq(S.aiPrompts.subsystemKey, subsystem)).orderBy(desc(S.aiPrompts.version)).limit(1);
      await db.update(S.aiPrompts).set({ isActive: false }).where(eq(S.aiPrompts.subsystemKey, subsystem));
      const [row] = await db.insert(S.aiPrompts).values({
        subsystemKey: subsystem, name: str(args.p_name).trim() || `نسخه ${(last?.version ?? 0) + 1}`,
        content, version: (last?.version ?? 0) + 1, isActive: true,
      }).$returningId();
      await writeAudit(ctx.actor, "ai.prompt.save", "ai_prompts", { resourceId: row.id });
      return row.id;
    },

    async ai_admin_usage(args, ctx) {
      requirePermission(ctx.actor, "settings", "read");
      const days = Math.min(Math.max(num(args.p_days, 30), 1), 365);
      const since = new Date(Date.now() - days * 86400_000);
      const bySubsystem = await db.select({
        subsystem: S.aiRequestLogs.subsystemKey,
        total: sql<number>`count(*)`,
        ok: sql<number>`sum(case when ${S.aiRequestLogs.status} = 'ok' then 1 else 0 end)`,
        avg_latency: sql<number>`coalesce(avg(${S.aiRequestLogs.latencyMs}), 0)`,
      }).from(S.aiRequestLogs).where(sql`${S.aiRequestLogs.createdAt} >= ${since}`).groupBy(S.aiRequestLogs.subsystemKey);
      const byCredential = await db.select({
        id: S.aiCredentials.id, name: S.aiCredentials.name, provider: S.aiCredentials.provider, model: S.aiCredentials.model,
        health: S.aiCredentials.health, is_active: S.aiCredentials.isActive, masked_preview: S.aiCredentials.maskedPreview,
        total_requests: S.aiCredentials.totalRequests, total_ok: S.aiCredentials.totalOk,
        total_errors: S.aiCredentials.totalErrors, total_rate_limits: S.aiCredentials.totalRateLimits,
        rate_limited_until: S.aiCredentials.rateLimitedUntil, last_used_at: S.aiCredentials.lastUsedAt,
      }).from(S.aiCredentials);
      return {
        period_days: days,
        subsystems: bySubsystem.map((r) => ({ subsystem: r.subsystem, total: Number(r.total), ok: Number(r.ok), avg_latency_ms: Math.round(Number(r.avg_latency)) })),
        credentials: byCredential,
      };
    },

    async ai_admin_health(_args, ctx) {
      requirePermission(ctx.actor, "settings", "read");
      const subs = await db.select().from(S.aiSubsystems);
      const pools = await db.select().from(S.aiPools);
      const members = await db.select().from(S.aiPoolMembers).where(eq(S.aiPoolMembers.isActive, true));
      const creds = await db.select().from(S.aiCredentials);
      const now = Date.now();
      return subs.map((s) => {
        const own = pools.filter((p) => p.subsystemKey === s.key && p.isActive);
        const usable = own.filter((p) => members.some((m) => {
          if (m.poolId !== p.id) return false;
          const c = creds.find((x) => x.id === m.credentialId);
          return c?.isActive && c.health !== "disabled" && (!c.rateLimitedUntil || c.rateLimitedUntil.getTime() <= now);
        }));
        return {
          key: s.key, display_name: s.displayName, is_enabled: s.isEnabled,
          pools: own.length, ready_pools: usable.length,
          status: !s.isEnabled ? "disabled" : usable.length > 0 ? "ready" : own.length > 0 ? "degraded" : "unconfigured",
        };
      });
    },

    async ai_admin_set_subsystem(args, ctx) {
      requirePermission(ctx.actor, "settings", "api");
      const key = str(args.p_key);
      const [sub] = await db.select().from(S.aiSubsystems).where(eq(S.aiSubsystems.key, key)).limit(1);
      if (!sub) throw notFound("زیرسیستم یافت نشد.");
      await db.update(S.aiSubsystems).set({
        isEnabled: args.p_enabled === undefined ? sub.isEnabled : args.p_enabled === true,
        executionOrder: Array.isArray(args.p_order) ? (args.p_order as string[]) : sub.executionOrder,
        executionStrategy: optStr(args.p_strategy) ?? sub.executionStrategy,
        maxRetries: args.p_max_retries == null ? sub.maxRetries : num(args.p_max_retries, 2),
        cooldownHours: args.p_cooldown_hours == null ? sub.cooldownHours : num(args.p_cooldown_hours, 12),
        updatedAt: new Date(),
      }).where(eq(S.aiSubsystems.key, key));
      await writeAudit(ctx.actor, "ai.subsystem.update", "ai_subsystems", { resourceId: key });
      return true;
    },
  });
}

export { and, forbidden };
