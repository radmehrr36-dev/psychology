import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { runQuery } from "./engine.js";
import { invalid } from "../../core/errors.js";
import { writeAudit, isAdmin } from "../../core/permissions.js";

const FilterSchema = z.object({
  col: z.string().min(1).max(64),
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "in", "is", "not", "contains"]),
  value: z.unknown(),
  /** عملگر داخلی برای not(col, op, value) — مثل not.is.null یا not.in.(a,b) */
  notOp: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "in", "is", "contains"]).optional(),
});

const QuerySchema = z.object({
  table: z.string().min(1).max(64),
  op: z.enum(["select", "insert", "update", "delete", "upsert"]),
  columns: z.string().max(2000).optional(),
  values: z.union([z.record(z.unknown()), z.array(z.record(z.unknown()))]).optional(),
  filters: z.array(FilterSchema).max(30).optional(),
  orExpr: z.string().max(1000).optional(),
  order: z.array(z.object({ col: z.string().max(64), ascending: z.boolean() })).max(5).optional(),
  limit: z.number().int().min(1).max(10000).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
  single: z.enum(["single", "maybe"]).optional(),
  onConflict: z.string().max(200).optional(),
  returning: z.boolean().optional(),
  withCount: z.boolean().optional(),
  head: z.boolean().optional(),
});

/**
 * لایه‌ی دسترسی داده — جایگزین PostgREST.
 * مرورگر هرگز به دیتابیس وصل نمی‌شود؛ فقط این API با سیاست‌های سمت سرور.
 */
export async function dataRoutes(app: FastifyInstance): Promise<void> {
  app.post("/data/query", async (req) => {
    const parsed = QuerySchema.safeParse(req.body);
    if (!parsed.success) throw invalid("درخواست داده نامعتبر است.", { body: parsed.error.issues[0]?.message ?? "" });
    const result = await runQuery(parsed.data, req.actor);
    if (parsed.data.op !== "select" && isAdmin(req.actor)) {
      await writeAudit(req.actor, `data.${parsed.data.op}`, parsed.data.table, {
        metadata: { filters: parsed.data.filters?.length ?? 0 },
      });
    }
    return { ok: true, data: result.data, count: result.count ?? null };
  });

  /** دسته‌ای از کوئری‌های مستقل در یک رفت‌وبرگشت (کاهش Round-trip صفحات) */
  app.post("/data/batch", async (req) => {
    const body = z.object({ queries: z.array(QuerySchema).min(1).max(8) }).safeParse(req.body);
    if (!body.success) throw invalid("درخواست دسته‌ای نامعتبر است.");
    const results = [];
    for (const q of body.data.queries) {
      try {
        const r = await runQuery(q, req.actor);
        results.push({ ok: true, data: r.data, count: r.count ?? null });
      } catch (e) {
        results.push({ ok: false, data: null, error: e instanceof Error ? e.message : "خطا" });
      }
    }
    return { ok: true, results };
  });
}
