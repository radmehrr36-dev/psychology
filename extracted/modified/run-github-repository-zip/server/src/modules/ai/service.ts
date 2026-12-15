import { ProviderError, classifyHttp, normalizeModel, orderPools, runOnPool, runSubsystem, stagedPrompt, type Deps, type PoolRef, type Slot } from "./orchestrator.js";
import { db } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { and, desc, eq, sql } from "drizzle-orm";
import { decryptSecret } from "../../core/crypto.js";
import { env } from "../../env.js";

export { ProviderError, normalizeModel, orderPools, runOnPool, runSubsystem };

export const LIVE_MODEL = "gemini-4-live";

/** ساخت Deps واقعی روی MySQL: چرخش اتمیک، Cooldown، Circuit Breaker و لاگ بدون افشای کلید */
export function makeDeps(subsystem: string, maxRetries: number, promptChars: number, userId: string | null): Deps {
  return {
    maxRetries,
    async acquireSlot(poolId: string): Promise<Slot | null> {
      return await db.transaction(async (tx) => {
        const members = await tx.select({
          credentialId: S.aiPoolMembers.credentialId,
          sortOrder: S.aiPoolMembers.sortOrder,
          provider: S.aiCredentials.provider,
          model: S.aiCredentials.model,
          secretRef: S.aiCredentials.secretRef,
          isActive: S.aiCredentials.isActive,
          health: S.aiCredentials.health,
          rateLimitedUntil: S.aiCredentials.rateLimitedUntil,
        }).from(S.aiPoolMembers)
          .innerJoin(S.aiCredentials, eq(S.aiCredentials.id, S.aiPoolMembers.credentialId))
          .where(and(eq(S.aiPoolMembers.poolId, poolId), eq(S.aiPoolMembers.isActive, true)))
          .orderBy(S.aiPoolMembers.sortOrder)
          .for("update");

        const usable = members.filter((m) => m.isActive && m.health !== "disabled" && (!m.rateLimitedUntil || m.rateLimitedUntil.getTime() <= Date.now()));
        if (usable.length === 0) return null;

        const [state] = await tx.select().from(S.aiRotationState).where(eq(S.aiRotationState.poolId, poolId)).limit(1).for("update");
        const last = state?.lastPosition ?? -1;
        const nextPos = (last + 1) % members.length;
        let chosen = members[nextPos];
        for (let step = 0; step < members.length; step++) {
          const idx = (nextPos + step) % members.length;
          const candidate = members[idx];
          if (usable.some((u) => u.credentialId === candidate.credentialId)) {
            chosen = candidate;
            if (state) await tx.update(S.aiRotationState).set({ lastPosition: idx, updatedAt: new Date() }).where(eq(S.aiRotationState.poolId, poolId));
            else await tx.insert(S.aiRotationState).values({ poolId, lastPosition: idx });
            break;
          }
        }
        return { credential_id: chosen.credentialId, secret_id: chosen.secretRef, provider: chosen.provider, model: chosen.model };
      });
    },

    async reportResult(credentialId, _poolId, status, error) {
      const [sub] = await db.select().from(S.aiSubsystems).where(eq(S.aiSubsystems.key, subsystem)).limit(1);
      const cooldownHours = sub?.cooldownHours ?? 12;
      const patch: Record<string, unknown> = { lastUsedAt: new Date(), totalRequests: sql`${S.aiCredentials.totalRequests} + 1`, updatedAt: new Date() };
      if (status === "ok") {
        patch.totalOk = sql`${S.aiCredentials.totalOk} + 1`;
        patch.consecErrors = 0;
        patch.health = "healthy";
      } else if (status === "rate_limited") {
        patch.totalRateLimits = sql`${S.aiCredentials.totalRateLimits} + 1`;
        patch.rateLimitedUntil = new Date(Date.now() + cooldownHours * 3600_000);
        patch.health = "cooldown";
      } else if (status === "auth_error") {
        patch.isActive = false;
        patch.health = "disabled";
        patch.totalErrors = sql`${S.aiCredentials.totalErrors} + 1`;
      } else {
        patch.totalErrors = sql`${S.aiCredentials.totalErrors} + 1`;
        patch.consecErrors = sql`${S.aiCredentials.consecErrors} + 1`;
      }
      if (error) {
        patch.lastError = String(error).slice(0, 200);
        patch.lastErrorAt = new Date();
      }
      await db.update(S.aiCredentials).set(patch).where(eq(S.aiCredentials.id, credentialId));
      // Circuit Breaker: پس از ۵ خطای پیاپی کلید موقتاً غیرفعال می‌شود
      const [cred] = await db.select().from(S.aiCredentials).where(eq(S.aiCredentials.id, credentialId)).limit(1);
      if (cred && cred.consecErrors >= 5 && cred.health !== "disabled") {
        await db.update(S.aiCredentials).set({ health: "cooldown", rateLimitedUntil: new Date(Date.now() + 30 * 60_000) }).where(eq(S.aiCredentials.id, credentialId));
      }
    },

    async getSecret(secretRef: string) {
      try {
        return decryptSecret(secretRef);
      } catch {
        return null;
      }
    },

    sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),

    async log(entry) {
      try {
        await db.insert(S.aiRequestLogs).values({
          subsystemKey: subsystem, poolId: entry.pool_id, credentialId: entry.credential_id, model: entry.model,
          status: entry.status, latencyMs: entry.latency_ms, promptChars, errorCode: entry.error_code, userId,
        });
      } catch { /* لاگ نباید عملیات را بشکند */ }
    },
  };
}

export async function loadSubsystem(key: string) {
  const [row] = await db.select().from(S.aiSubsystems).where(eq(S.aiSubsystems.key, key)).limit(1);
  return row ?? null;
}

export async function loadPools(key: string): Promise<PoolRef[]> {
  const rows = await db.select().from(S.aiPools).where(and(eq(S.aiPools.subsystemKey, key), eq(S.aiPools.isActive, true)));
  return rows.map((p) => ({ id: p.id, provider: p.provider, model: normalizeModel(p.model) }));
}

export async function loadPrompt(key: string, fallback: string): Promise<string> {
  const rows = await db.select().from(S.aiPrompts)
    .where(and(eq(S.aiPrompts.subsystemKey, key), eq(S.aiPrompts.isActive, true)))
    .orderBy(desc(S.aiPrompts.version)).limit(1);
  if (rows[0]?.content?.trim()) return rows[0].content;
  const sub = await loadSubsystem(key);
  return sub?.systemPrompt?.trim() || fallback;
}

/** سهمیه‌ی روزانه‌ی کاربر — اتمیک */
export async function consumeQuota(userId: string, subsystem: string): Promise<{ allowed: boolean; remaining: number }> {
  const windowStart = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return await db.transaction(async (tx) => {
    const rows = await tx.select().from(S.aiUserQuotas)
      .where(and(eq(S.aiUserQuotas.userId, userId), eq(S.aiUserQuotas.subsystemKey, subsystem), eq(S.aiUserQuotas.windowStart, windowStart)))
      .limit(1).for("update");
    const row = rows[0];
    if (!row) {
      await tx.insert(S.aiUserQuotas).values({ userId, subsystemKey: subsystem, windowStart, used: 1 });
      return { allowed: true, remaining: 59 };
    }
    if (row.used >= row.dailyLimit) return { allowed: false, remaining: 0 };
    await tx.update(S.aiUserQuotas).set({ used: row.used + 1, updatedAt: new Date() }).where(eq(S.aiUserQuotas.id, row.id));
    return { allowed: true, remaining: row.dailyLimit - row.used - 1 };
  });
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = env.AI_HTTP_TIMEOUT_MS): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    throw new ProviderError("network_error", e instanceof Error ? e.name : "fetch_failed");
  }
}

/** فراخوانی متنی سرویس‌دهنده — کلید فقط در هدر (نه URL) */
export async function callText(provider: string, model: string, apiKey: string, system: string, prompt: string, maxTokens: number): Promise<string> {
  const m = normalizeModel(model);
  if (provider === "google") {
    const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: Math.min(Math.max(maxTokens, 8), 8192), temperature: 0.5 },
      }),
    });
    const body = await res.text();
    const kind = classifyHttp(res.status, body);
    if (kind) throw new ProviderError(kind, `http_${res.status}`, res.status);
    let j: Record<string, unknown> = {};
    try { j = JSON.parse(body); } catch { throw new ProviderError("content_error", "bad_json"); }
    const cands = (j.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>) ?? [];
    const text = cands.map((c) => (c.content?.parts ?? []).map((p) => p.text ?? "").join("")).join("\n").trim();
    if (!text) throw new ProviderError("content_error", "empty_or_blocked");
    return text;
  }
  if (provider === "groq") {
    const res = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: m,
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
        max_tokens: Math.min(Math.max(maxTokens, 8), 8192),
        temperature: 0.5,
      }),
    });
    const body = await res.text();
    const kind = classifyHttp(res.status, body);
    if (kind) throw new ProviderError(kind, `http_${res.status}`, res.status);
    let j: Record<string, unknown> = {};
    try { j = JSON.parse(body); } catch { throw new ProviderError("content_error", "bad_json"); }
    const text = String((j.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content ?? "").trim();
    if (!text) throw new ProviderError("content_error", "empty");
    return text;
  }
  throw new ProviderError("config_error", "unknown_provider");
}

export { stagedPrompt };
