import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { env } from "../../env.js";
import { badRequest, forbidden, invalid, notFound, unavailable } from "../../core/errors.js";
import { accountUsable, can, requireAuth, writeAudit, type Actor } from "../../core/permissions.js";
import { verifiedPsychologistId, activeConsent } from "../rpc/counselor.js";
import { ASSISTANT_SYSTEM_PROMPT, PRO_ASSISTANT_SYSTEM_PROMPT, liveFunctionDeclarations } from "./tools.js";
import { RPC_REGISTRY } from "../rpc/types.js";
import type { AssistantRole } from "./roles.js";
import { ProviderError, LIVE_MODEL, callText, consumeQuota, loadPools, loadPrompt, loadSubsystem, makeDeps, normalizeModel, orderPools, runOnPool, runSubsystem, stagedPrompt } from "./service.js";

const TEXT_SUBSYSTEMS = ["test_interpret", "ai_counsel", "support"] as const;
const PURPOSES: Record<string, (typeof TEXT_SUBSYSTEMS)[number]> = {
  dossier_summary: "test_interpret",
  result_interpretation: "test_interpret",
  growth_suggestion: "ai_counsel",
  pro_plan: "ai_counsel",
  support_chat: "support",
};

const DEFAULT_PROMPTS: Record<string, string> = {
  test_interpret: "تو موتور تفسیر آموزشی آزمون‌های روان‌شناختی آریاسازه هستی. فقط بر اساس نمره و بازه‌ی تفسیری معتبر همان آزمون توضیح بده. هرگز برچسب تشخیصی یا تشخیص قطعی نده. پاسخ فارسی.",
  ai_counsel: "تو دستیار تخصصی مشاوره‌ی آریاسازه هستی. تمرین‌های کوتاه، علمی و قابل اجرا پیشنهاد بده؛ هر برنامه هدف، مدت، مراحل، دستورالعمل و شاخص پیگیری داشته باشد. هیچ تشخیص یا تجویز دارویی نده. پاسخ فارسی.",
  support: "تو دستیار پشتیبانی آریاسازه هستی. فقط درباره‌ی امکانات سایت راهنمایی کن و در صورت نیاز کاربر را به ثبت تیکت هدایت کن. پاسخ فارسی و کوتاه.",
};

const PRO_PLAN_FORMAT = `خروجی را فقط به‌صورت یک شیء JSON معتبر برگردان (بدون متن قبل یا بعد) با ساختار:
{"title": string, "goal": string, "description": string, "duration_days": number,
 "tracking_indicators": [string],
 "steps": [{"title": string, "goal": string, "description": string,
   "exercises": [{"title": string, "instructions": string, "rationale": string,
     "exercise_type": "reflection"|"checklist"|"rating"|"practice"|"reading",
     "duration_minutes": number, "is_required": boolean}]}]}`;

/** ساخت زمینه‌ی مجاز برنامه‌ی مشاور — با بررسی سمت سرور ارتباط و رضایت */
async function proPlanContext(relationshipId: string, actorId: string): Promise<{ ok: true; context: string } | { ok: false; message: string }> {
  const [rel] = await db.select().from(S.psychologistClients)
    .where(and(eq(S.psychologistClients.id, relationshipId), eq(S.psychologistClients.psychologistUserId, actorId))).limit(1);
  if (!rel) return { ok: false, message: "دسترسی به پرونده‌ی این مراجع مجاز نیست." };
  if (rel.status !== "active") return { ok: false, message: "ارتباط با این مراجع فعال نیست." };
  const consent = await activeConsent(relationshipId);
  if (!consent) return { ok: false, message: "رضایت‌نامه‌ی فعال برای این مراجع ثبت نشده است." };
  if (!consent.scopeManagePaths) return { ok: false, message: "مراجع مجوز طراحی مسیر را نداده است." };

  const lines: string[] = [];
  if (consent.scopeAiSummary && consent.scopeViewTests && rel.clientUserId) {
    const results = await db.select().from(S.testResults).where(eq(S.testResults.userId, rel.clientUserId)).orderBy(desc(S.testResults.computedAt)).limit(6);
    const testIds = [...new Set(results.map((r) => r.testId))];
    const tests = testIds.length ? await db.select().from(S.tests).where(sql`${S.tests.id} in (${sql.join(testIds.map((t) => sql`${t}`), sql`, `)})`) : [];
    const byId = new Map(tests.map((t) => [t.id, t.titleFa]));
    for (const r of results) {
      const label = (r.interpretation as { label?: string })?.label ?? "بدون برچسب";
      lines.push(`- ${byId.get(r.testId) ?? "آزمون"}: امتیاز ${r.totalScore}${r.maxScore ? ` از ${r.maxScore}` : ""} — ${label} (${r.computedAt.toISOString().slice(0, 10)})`);
    }
  }
  return {
    ok: true,
    context: lines.length > 0
      ? `نتایج مجاز آزمون‌های مراجع (با رضایت استفاده‌ی AI؛ بدون نام):\n${lines.join("\n")}`
      : "از داده‌های آزمون مراجع استفاده نشد (رضایت استفاده‌ی AI یا مشاهده‌ی نتایج ثبت نشده است). فقط بر اساس درخواست متخصص طراحی کن.",
  };
}

async function runText(subsystem: string, purpose: string, input: string, context: string, userId: string | null) {
  const sys = await loadSubsystem(subsystem);
  if (!sys || !sys.isEnabled) return { kind: "disabled" as const };
  const pools = orderPools(await loadPools(subsystem), sys.executionOrder).filter((p) => normalizeModel(p.model) !== LIVE_MODEL);
  if (pools.length === 0) return { kind: "no_pools" as const };
  const strategy = sys.executionStrategy === "first_success" ? "first_success" : "sequential_all";
  const system = await loadPrompt(subsystem, DEFAULT_PROMPTS[subsystem] ?? "");
  const base = [`هدف درخواست: ${purpose}`, context ? `زمینه:\n${context}` : "", `درخواست:\n${input}`, purpose === "pro_plan" ? PRO_PLAN_FORMAT : ""].filter(Boolean).join("\n\n");
  const deps = makeDeps(subsystem, Math.min(Math.max(sys.maxRetries ?? 2, 0), 5), base.length, userId);
  const maxTokens = purpose === "pro_plan" ? 4096 : 1500;
  const out = await runSubsystem(deps, pools, strategy, (prev) => {
    const p = stagedPrompt(base, prev);
    return purpose === "pro_plan" && prev.length > 0 ? `${p}\n\n${PRO_PLAN_FORMAT}` : p;
  }, (slot, key, prompt) => callText(slot.provider, slot.model, key, system, prompt, maxTokens));
  return { kind: "done" as const, out, strategy };
}

/** صدور توکن موقت و محدود Gemini Live — کلید اصلی هرگز به مرورگر نمی‌رسد */
async function createLiveToken(apiKey: string, role: AssistantRole, verified: boolean, voice: boolean) {
  const { GoogleGenAI, Modality } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: env.GEMINI_LIVE_API_VERSION } });
  const now = Date.now();
  const expireTime = new Date(now + 30 * 60_000).toISOString();
  const newSessionExpireTime = new Date(now + 60_000).toISOString();
  const model = LIVE_MODEL;
  const systemInstruction = role === "psychologist" && verified ? PRO_ASSISTANT_SYSTEM_PROMPT : ASSISTANT_SYSTEM_PROMPT;
  const token = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime,
      newSessionExpireTime,
      liveConnectConstraints: {
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          outputAudioTranscription: {},
          systemInstruction,
          tools: [{ functionDeclarations: liveFunctionDeclarations(role, verified) as never }],
        },
      },
      lockAdditionalFields: [],
    },
  });
  if (!token?.name) throw new ProviderError("upstream_error", "no_token");
  return { token: token.name, expireTime, voice };
}

/**
 * عملیات مدیریتی (جایگزین Edge Function «admin»).
 * هم از `/functions/admin` (قرارداد فرانت) و هم از اکشن `admin` در ai-gateway قابل فراخوانی است.
 */
export async function handleAdminOps(
  body: Record<string, unknown>,
  actor: Actor,
  ip?: string,
): Promise<Record<string, unknown>> {
  const act = String(body.action ?? "");
  const payload = (body.payload ?? {}) as Record<string, unknown>;

  if (act === "secret_status") {
    if (!can(actor, "settings", "read")) throw forbidden();
    const name = String(payload.secret_name ?? "");
    const val = process.env[name] ?? "";
    return { ok: true, configured: val.length > 0, masked: val ? `••••${val.slice(-4)}` : null };
  }

  if (act === "service_check") {
    if (!can(actor, "settings", "read")) throw forbidden();
    const id = String(payload.service_id ?? "");
    const [row] = await db.select().from(S.serviceSettings).where(eq(S.serviceSettings.id, id)).limit(1);
    if (!row) throw notFound("سرویس یافت نشد.");
    const status = row.isEnabled ? "ok" : "disabled";
    await db.update(S.serviceSettings).set({ lastCheckAt: new Date(), lastCheckStatus: status, lastError: null }).where(eq(S.serviceSettings.id, id));
    return { ok: true, status, checked_at: new Date().toISOString() };
  }

  const map: Record<string, string> = {
    invite_admin: "admin_invite_admin",
    set_admin_role: "admin_change_admin_role_hardening",
    change_admin_role: "admin_change_admin_role_hardening",
    reset_password: "admin_reset_user_password",
    revoke_invite: "admin_revoke_invite",
    change_account: "admin_change_account_hardening",
    set_account_status: "admin_set_account_status",
    set_account_kind: "admin_set_account_kind",
  };
  const rpcName = map[act];
  if (!rpcName) throw badRequest("عملیات مدیریتی نامعتبر است.");
  const handler = RPC_REGISTRY.get(rpcName);
  if (!handler) throw badRequest("عملیات مدیریتی پیاده‌سازی نشده است.");
  const argMap: Record<string, Record<string, unknown>> = {
    invite_admin: { p_email: payload.email, p_role: payload.role },
    set_admin_role: { p_user_id: payload.user_id, p_role: payload.role ?? null },
    change_admin_role: { p_user_id: payload.user_id, p_role: payload.role ?? null },
    reset_password: { p_user_id: payload.user_id, p_password: payload.password },
    revoke_invite: { p_id: payload.invite_id ?? payload.id },
    change_account: { p_user_id: payload.user_id, p_kind: payload.kind ?? null, p_status: payload.status ?? null, p_reason: payload.reason ?? null },
    set_account_status: { p_user_id: payload.user_id, p_status: payload.status, p_reason: payload.reason ?? null },
    set_account_kind: { p_user_id: payload.user_id, p_kind: payload.kind },
  };
  const data = await handler(argMap[act] ?? {}, { actor, exec: db, ip });
  return { ok: true, ...(typeof data === "object" && data !== null ? data : { result: data }) };
}

export async function aiGatewayRoutes(app: FastifyInstance): Promise<void> {
  /** نقش واقعی دستیار فقط از دیتابیس خوانده می‌شود (نه از بدنه‌ی درخواست) */
  const resolveRole = async (actorId: string, kind: string, role: string | null): Promise<{ role: AssistantRole; verified: boolean }> => {
    if (role) return { role: "guest", verified: false };
    if (kind === "psychologist") {
      const verified = Boolean(await verifiedPsychologistId({ id: actorId, accountKind: "psychologist", accountStatus: "active", role: null } as never));
      return { role: "psychologist", verified };
    }
    return { role: "user", verified: false };
  };

  app.post("/functions/ai-gateway", async (req, reply) => {
    requireAuth(req.actor);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action === "invoke") {
      const parsed = z.object({ purpose: z.string(), input: z.string().min(2).max(8000), relationship_id: z.string().uuid().optional() }).safeParse(body);
      if (!parsed.success) throw invalid("نوع درخواست یا متن ورودی نامعتبر است.");
      const subsystem = PURPOSES[parsed.data.purpose];
      if (!subsystem) throw badRequest("نوع درخواست نامعتبر است.");
      if (!accountUsable(req.actor)) throw forbidden("حساب شما فعال نیست.");

      let context = "";
      if (parsed.data.purpose === "pro_plan") {
        if (!parsed.data.relationship_id) throw badRequest("مراجع مشخص نشده است.");
        if (!(await verifiedPsychologistId(req.actor))) throw forbidden("فقط روان‌شناسان تأییدشده می‌توانند برنامه طراحی کنند.");
        const ctx = await proPlanContext(parsed.data.relationship_id, req.actor.id);
        if (!ctx.ok) { reply.code(403); return { ok: false, error: "forbidden", message: ctx.message }; }
        context = ctx.context;
      }

      const quota = await consumeQuota(req.actor.id, subsystem);
      if (!quota.allowed) { reply.code(429); return { ok: false, error: "quota_exceeded", message: "سقف استفاده‌ی امروز شما از این سرویس پر شده است." }; }

      const res = await runText(subsystem, parsed.data.purpose, parsed.data.input, context, req.actor.id);
      if (res.kind === "disabled") { reply.code(503); return { ok: false, error: "subsystem_disabled", message: "این سرویس هوشمند فعلاً غیرفعال است." }; }
      if (res.kind === "no_pools") { reply.code(503); return { ok: false, error: "no_pools", message: "هیچ مدلی برای این سرویس تنظیم نشده است." }; }
      if (res.out.ok) return { ok: true, text: res.out.text, strategy: res.strategy, steps: res.out.steps };
      if (res.out.needsQueue) {
        const [q] = await db.insert(S.aiRequestQueue).values({
          subsystemKey: subsystem, userId: req.actor.id,
          payload: { kind: "text", purpose: parsed.data.purpose, input: parsed.data.input.slice(0, 4000), relationship_id: parsed.data.relationship_id ?? null, requester_id: req.actor.id },
        }).$returningId();
        reply.code(202);
        return { ok: false, queued: true, queue_id: q.id, error: "queued", message: "همه‌ی سرویس‌ها موقتاً در دسترس نیستند؛ درخواست شما در صف قرار گرفت." };
      }
      reply.code(502);
      return { ok: false, error: "no_valid_response", message: "پاسخ معتبری تولید نشد؛ درخواست را شفاف‌تر بنویسید.", steps: res.out.steps };
    }

    if (action === "live_token") {
      if (!accountUsable(req.actor)) throw forbidden("حساب شما فعال نیست.");
      const { role, verified } = await resolveRole(req.actor.id, req.actor.accountKind, req.actor.role);
      const sys = await loadSubsystem("assistant");
      if (!sys || !sys.isEnabled) { reply.code(503); return { ok: false, error: "subsystem_disabled", message: "دستیار هوشمند فعلاً غیرفعال است." }; }
      const pools = orderPools(await loadPools("assistant"), sys.executionOrder).filter((p) => p.provider === "google" && normalizeModel(p.model) === LIVE_MODEL);
      if (pools.length === 0) { reply.code(503); return { ok: false, error: "no_live_pool", message: "سرویس گفت‌وگوی زنده پیکربندی نشده است." }; }
      const quota = await consumeQuota(req.actor.id, "assistant");
      if (!quota.allowed) { reply.code(429); return { ok: false, error: "quota_exceeded", message: "سقف استفاده‌ی امروز شما از دستیار پر شده است." }; }
      const deps = makeDeps("assistant", Math.min(Math.max(sys.maxRetries ?? 2, 0), 5), 0, req.actor.id);
      for (const pool of pools) {
        const out = await runOnPool(deps, pool, (_slot, key) => createLiveToken(key, role, verified, body.voice === true));
        if (out.ok) {
          return { ok: true, token: out.value.token, model: LIVE_MODEL, api_version: env.GEMINI_LIVE_API_VERSION, expires_at: out.value.expireTime, role, verified };
        }
      }
      reply.code(503);
      return { ok: false, queued: true, error: "assistant_queued", message: "ظرفیت دستیار هوشمند فعلاً تکمیل است؛ ابزارهای قطعی سایت همچنان در دسترس‌اند." };
    }

    if (action === "admin") {
      // درگاه عملیات مدیریتی (جایگزین Edge Function «admin»)
      return await handleAdminOps((req.body ?? {}) as Record<string, unknown>, req.actor, req.ip);
    }

    if (action === "queue_result") {
      const id = String(body.queue_id ?? "");
      const [row] = await db.select().from(S.aiRequestQueue).where(and(eq(S.aiRequestQueue.id, id), eq(S.aiRequestQueue.userId, req.actor.id))).limit(1);
      if (!row) throw notFound("درخواست یافت نشد.");
      const payload = row.payload as { result?: string };
      return { ok: true, status: row.status, text: row.status === "done" && typeof payload.result === "string" ? payload.result : null };
    }

    if (action === "queue_status") {
      if (!can(req.actor, "settings", "read")) throw forbidden();
      const rows = await db.select({
        id: S.aiRequestQueue.id, subsystem_key: S.aiRequestQueue.subsystemKey, status: S.aiRequestQueue.status,
        attempts: S.aiRequestQueue.attempts, last_error: S.aiRequestQueue.lastError,
        next_run_at: S.aiRequestQueue.nextRunAt, created_at: S.aiRequestQueue.createdAt,
      }).from(S.aiRequestQueue).orderBy(desc(S.aiRequestQueue.createdAt)).limit(100);
      return { ok: true, queue: rows };
    }

    if (action === "queue_retry" || action === "queue_expire") {
      if (!can(req.actor, "settings", "api")) throw forbidden();
      const id = String(body.id ?? "");
      await db.update(S.aiRequestQueue).set({ status: action === "queue_retry" ? "queued" : "expired", nextRunAt: new Date(), lastError: action === "queue_expire" ? "expired_by_admin" : null }).where(eq(S.aiRequestQueue.id, id));
      await writeAudit(req.actor, `ai.queue.${action}`, "ai_request_queue", { resourceId: id });
      return { ok: true };
    }

    if (action === "process_queue") {
      if (!can(req.actor, "settings", "api")) throw forbidden();
      const { processQueue } = await import("./queue.js");
      return { ok: true, summary: await processQueue(Math.min(Math.max(Number(body.max ?? 10), 1), 50)) };
    }

    if (action === "test_credential") {
      if (!can(req.actor, "settings", "api")) throw forbidden();
      const credentialId = String(body.credential_id ?? "");
      const poolId = String(body.pool_id ?? "");
      const [link] = await db.select().from(S.aiPoolMembers).where(and(eq(S.aiPoolMembers.poolId, poolId), eq(S.aiPoolMembers.credentialId, credentialId))).limit(1);
      if (!link) throw badRequest("این اعتبارنامه به Pool انتخاب‌شده متصل نیست.");
      const [cred] = await db.select().from(S.aiCredentials).where(eq(S.aiCredentials.id, credentialId)).limit(1);
      const [pool] = await db.select().from(S.aiPools).where(eq(S.aiPools.id, poolId)).limit(1);
      if (!cred || !pool) throw notFound("اعتبارنامه یا Pool یافت نشد.");
      const deps = makeDeps("test", 0, 0, null);
      const key = await deps.getSecret(cred.secretRef);
      if (!key) return { ok: false, error_kind: "secret_missing", message: "کلید رمزگشایی نشد؛ SECRETS_MASTER_KEY را بررسی کنید." };
      const started = Date.now();
      const model = normalizeModel(pool.model);
      try {
        if (model === LIVE_MODEL) {
          const { role, verified } = await resolveRole(req.actor.id, req.actor.accountKind, req.actor.role);
          await createLiveToken(key, role, verified, false);
        } else {
          await callText(pool.provider, model, key, "Reply with OK.", "ping", 8);
        }
        return { ok: true, model, latency_ms: Date.now() - started, message: "اتصال موفق بود." };
      } catch (e) {
        const pe = e instanceof ProviderError ? e : new ProviderError("network_error", "unknown");
        return { ok: false, model, latency_ms: Date.now() - started, error_kind: pe.kind, http_status: pe.httpStatus ?? null, message: "اتصال ناموفق بود." };
      }
    }

    throw badRequest("عملیات نامعتبر است.");
  });

  /** درگاه پشتیبانی هوشمند (جایگزین Edge Function support-ai) */
  app.post("/functions/support-ai", async (req, reply) => {
    requireAuth(req.actor);
    const parsed = z.object({ message: z.string().min(2).max(4000), history: z.array(z.object({ role: z.string(), text: z.string() })).max(12).optional() }).safeParse(req.body);
    if (!parsed.success) throw invalid("متن پیام نامعتبر است.");
    const sys = await loadSubsystem("support");
    if (!sys || !sys.isEnabled) { reply.code(503); return { ok: false, message: "دستیار پشتیبانی فعلاً غیرفعال است." }; }
    const quota = await consumeQuota(req.actor.id, "support");
    if (!quota.allowed) { reply.code(429); return { ok: false, message: "سقف استفاده‌ی امروز شما پر شده است." }; }
    const history = (parsed.data.history ?? []).map((h) => `${h.role === "user" ? "کاربر" : "دستیار"}: ${h.text}`).join("\n");
    const res = await runText("support", "support_chat", parsed.data.message, history ? `تاریخچه:\n${history}` : "", req.actor.id);
    if (res.kind !== "done" || !res.out.ok) { reply.code(503); return { ok: false, message: "پاسخ معتبری تولید نشد؛ می‌توانید تیکت ثبت کنید." }; }
    return { ok: true, text: res.out.text };
  });

  /** درگاه عملیات مدیریتی (قرارداد فرانت: /functions/admin) */
  app.post("/functions/admin", async (req) => {
    requireAuth(req.actor);
    return await handleAdminOps((req.body ?? {}) as Record<string, unknown>, req.actor, req.ip);
  });

  /** درگاه احراز هویت (سازگاری با فراخوانی‌های قدیمی فرانت‌اند) */
  app.post("/functions/auth-gateway", async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = String(body.action ?? "");
    if (action === "session_status") {
      const { sessionStatus } = await import("../auth/service.js");
      return { ok: true, ...(await sessionStatus(req.actor)) };
    }
    throw badRequest("این عملیات به مسیرهای /auth منتقل شده است.");
  });

  app.get("/functions/ai-gateway/health", async () => {
    const subsystems = await db.select().from(S.aiSubsystems);
    const pools = await db.select().from(S.aiPools).where(eq(S.aiPools.isActive, true));
    if (subsystems.length === 0) throw unavailable("زیرسیستم‌های هوش مصنوعی هنوز پیکربندی نشده‌اند.");
    return {
      ok: true,
      subsystems: subsystems.map((s) => ({ key: s.key, enabled: s.isEnabled, pools: pools.filter((p) => p.subsystemKey === s.key).length })),
    };
  });
}
