import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { invalid, notFound } from "../../core/errors.js";
import { RPC_REGISTRY } from "./types.js";
import { registerTestRpcs } from "./tests.js";
import { registerImprovementRpcs } from "./improvement.js";
import { registerCounselorRpcs } from "./counselor.js";
import { registerCounselorPathRpcs } from "./counselor-paths.js";
import { registerCareRpcs } from "./care.js";
import { registerPlatformRpcs } from "./platform.js";
import { registerAiRpcs } from "./ai-admin.js";
import { registerRpcFixes } from "./fixes.js";
import { db } from "../../db/index.js";

let registered = false;

export function registerAllRpcs(): void {
  if (registered) return;
  registered = true;
  registerTestRpcs();
  registerImprovementRpcs();
  registerCounselorRpcs();
  registerCounselorPathRpcs();
  registerCareRpcs();
  registerPlatformRpcs();
  registerAiRpcs();
  // باید آخر ثبت شود تا پیاده‌سازی‌های ناسازگار قبلی را جایگزین کند
  registerRpcFixes();
}

const BodySchema = z.object({ args: z.record(z.unknown()).optional() });

/**
 * اجرای عملیات سرور (جایگزین RPCهای PostgreSQL).
 * هر عملیات تراکنش‌های خودش را مدیریت می‌کند؛ بنابراین این‌جا تراکنش بیرونی باز نمی‌شود
 * تا تراکنش تودرتو و Deadlock ایجاد نشود.
 */
export async function rpcRoutes(app: FastifyInstance): Promise<void> {
  registerAllRpcs();

  app.post("/rpc/:name", async (req) => {
    const name = (req.params as { name: string }).name;
    const handler = RPC_REGISTRY.get(name);
    if (!handler) throw notFound("این عملیات در سرور تعریف نشده است.");
    const parsed = BodySchema.safeParse(req.body ?? {});
    if (!parsed.success) throw invalid("ورودی عملیات نامعتبر است.");
    const result = await handler(parsed.data.args ?? {}, { actor: req.actor, exec: db, ip: req.ip });
    return { ok: true, data: result ?? null };
  });

  app.get("/rpc", async () => ({ ok: true, operations: [...RPC_REGISTRY.keys()].sort() }));
}
