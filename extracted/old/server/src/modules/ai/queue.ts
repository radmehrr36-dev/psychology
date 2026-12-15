import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { loadSubsystem } from "./service.js";

const PURPOSES: Record<string, string> = {
  dossier_summary: "test_interpret", result_interpretation: "test_interpret",
  growth_suggestion: "ai_counsel", pro_plan: "ai_counsel", support_chat: "support",
};

export interface QueueSummary { processed: number; done: number; requeued: number; expired: number; failed: number }

/**
 * پردازش صف AI — برداشت اتمیک آیتم (Row Lock + SKIP LOCKED) تا دو Worker هم‌زمان
 * یک آیتم را پردازش نکنند.
 */
export async function processQueue(max = 10): Promise<QueueSummary> {
  const summary: QueueSummary = { processed: 0, done: 0, requeued: 0, expired: 0, failed: 0 };
  const { runTextForQueue } = await import("./queue-runner.js");

  for (let i = 0; i < max; i++) {
    const item = await db.transaction(async (tx) => {
      const rows = await tx.select().from(S.aiRequestQueue)
        .where(and(eq(S.aiRequestQueue.status, "queued"), lte(S.aiRequestQueue.nextRunAt, new Date())))
        .orderBy(S.aiRequestQueue.createdAt).limit(1).for("update", { skipLocked: true });
      const row = rows[0];
      if (!row) return null;
      await tx.update(S.aiRequestQueue).set({ status: "processing", attempts: row.attempts + 1, claimedAt: new Date() }).where(eq(S.aiRequestQueue.id, row.id));
      return row;
    });
    if (!item) break;
    summary.processed += 1;

    const payload = item.payload as { purpose?: string; input?: string; relationship_id?: string | null; requester_id?: string };
    const purpose = String(payload.purpose ?? "");
    const subsystem = PURPOSES[purpose];
    const ageHours = (Date.now() - item.createdAt.getTime()) / 3600_000;

    const finish = async (status: string, error: string | null, nextRunAt: Date | null = null, result?: string) => {
      await db.update(S.aiRequestQueue).set({
        status, lastError: error, nextRunAt: nextRunAt ?? new Date(),
        ...(result ? { payload: { ...payload, result } } : {}),
      }).where(eq(S.aiRequestQueue.id, item.id));
    };

    if (ageHours > 24 || item.attempts > 6) {
      await finish("expired", "expired");
      summary.expired += 1;
      continue;
    }
    if (!subsystem || subsystem !== item.subsystemKey) {
      await finish("failed", "invalid_payload");
      summary.failed += 1;
      continue;
    }
    const sys = await loadSubsystem(subsystem);
    if (!sys?.isEnabled) {
      await finish("queued", "subsystem_disabled", new Date(Date.now() + 10 * 60_000));
      summary.requeued += 1;
      continue;
    }

    // بازبینی مجدد رضایت هنگام پردازش صف (ممکن است لغو شده باشد)
    let context = "";
    if (purpose === "pro_plan" && payload.relationship_id && payload.requester_id) {
      const [rel] = await db.select().from(S.psychologistClients)
        .where(and(eq(S.psychologistClients.id, payload.relationship_id), eq(S.psychologistClients.psychologistUserId, payload.requester_id))).limit(1);
      const [consent] = rel
        ? await db.select().from(S.clientConsents).where(and(eq(S.clientConsents.relationshipId, rel.id), eq(S.clientConsents.status, "granted"))).limit(1)
        : [null];
      if (!rel || rel.status !== "active" || !consent?.scopeManagePaths) {
        await finish("failed", "consent_or_relationship_invalid");
        summary.failed += 1;
        continue;
      }
      context = "در پردازش صف از داده‌ی آزمون مراجع استفاده نشد؛ فقط بر اساس درخواست متخصص طراحی کن.";
    }

    const res = await runTextForQueue(subsystem, purpose, String(payload.input ?? ""), context, item.userId);
    if (res.ok) {
      await finish("done", null, null, res.text);
      if (item.userId) {
        await db.insert(S.notifications).values({
          userId: item.userId, kind: "ai_ready", title: "پاسخ درخواست هوشمند شما آماده است",
          body: "درخواستی که در صف بود پردازش شد.", link: purpose === "pro_plan" ? "/pro/assistant" : "/account",
        });
      }
      summary.done += 1;
    } else if (res.needsQueue) {
      const backoffMinutes = 5 * 2 ** Math.min(item.attempts, 6);
      await finish("queued", "no_available_api", new Date(Date.now() + backoffMinutes * 60_000));
      summary.requeued += 1;
    } else {
      await finish("failed", "no_valid_response");
      summary.failed += 1;
    }
  }

  // پاک‌سازی آیتم‌های پردازش‌مانده‌ی قدیمی
  await db.update(S.aiRequestQueue).set({ status: "queued", claimedAt: null })
    .where(and(eq(S.aiRequestQueue.status, "processing"), sql`${S.aiRequestQueue.claimedAt} < ${new Date(Date.now() - 15 * 60_000)}`));

  return summary;
}
