import { and, asc, desc, eq, getTableColumns, gt, gte, inArray, isNotNull, isNull, like, lt, lte, ne, not, or, sql, type Column, type SQL } from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";
import { db } from "../../db/index.js";
import { TABLES } from "../../db/schema/index.js";
import { badRequest, forbidden, notFound } from "../../core/errors.js";
import { isAdmin } from "../../core/permissions.js";
import { uuid } from "../../core/crypto.js";
import { normalizeEmail, normalizePhone, normalizeUsername } from "../auth/service.js";
import { publish } from "../../core/realtime.js";
import { policyFor, type TablePolicy } from "./policies.js";
import type { Actor } from "../../core/permissions.js";

export type FilterOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "in" | "is" | "not" | "contains";

export interface FilterNode {
  col: string;
  op: FilterOp;
  value?: unknown;
  /** عملگر داخلی not(col, op, value) به سبک PostgREST */
  notOp?: Exclude<FilterOp, "not">;
}

export interface QueryRequest {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  columns?: string;
  values?: Record<string, unknown> | Record<string, unknown>[];
  filters?: FilterNode[];
  /** رشته‌ی or به سبک PostgREST: "title.ilike.%x%,body.ilike.%y%" */
  orExpr?: string;
  order?: { col: string; ascending: boolean }[];
  limit?: number;
  offset?: number;
  single?: "single" | "maybe";
  onConflict?: string;
  returning?: boolean;
  /** شمارش کل ردیف‌های منطبق (فارغ از limit) برای صفحه‌بندی */
  withCount?: boolean;
  /** فقط شمارش؛ ردیفی برنمی‌گردد */
  head?: boolean;
}

const MAX_LIMIT = 5000;
const MAX_ROWS_WRITE = 200;

interface Meta {
  table: MySqlTable;
  byDb: Map<string, Column>;
  jsByDb: Map<string, string>;
  dbByJs: Map<string, string>;
}

const metaCache = new Map<string, Meta>();

function meta(name: string): Meta {
  const cached = metaCache.get(name);
  if (cached) return cached;
  const table = TABLES[name];
  if (!table) throw notFound("جدول درخواستی در سیستم تعریف نشده است.");
  const cols = getTableColumns(table) as Record<string, Column>;
  const byDb = new Map<string, Column>();
  const jsByDb = new Map<string, string>();
  const dbByJs = new Map<string, string>();
  for (const [js, col] of Object.entries(cols)) {
    byDb.set(col.name, col);
    jsByDb.set(col.name, js);
    dbByJs.set(js, col.name);
  }
  const m: Meta = { table, byDb, jsByDb, dbByJs };
  metaCache.set(name, m);
  return m;
}

export function knownTables(): string[] {
  return Object.keys(TABLES);
}

/** تبدیل ردیف دیتابیس به قالب snake_case + ISO برای فرانت‌اند */
export function serializeRow(m: Meta, row: Record<string, unknown>, hidden: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [js, value] of Object.entries(row)) {
    const dbName = m.dbByJs.get(js) ?? js;
    if (hidden.has(dbName)) continue;
    out[dbName] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

function columnOf(m: Meta, name: string): Column {
  const col = m.byDb.get(name);
  if (!col) throw badRequest("ستون درخواستی معتبر نیست.");
  return col;
}

function coerceValue(col: Column, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  const type = String((col as unknown as { dataType?: string }).dataType ?? "");
  if (type === "date" && !(value instanceof Date)) {
    const d = new Date(String(value));
    if (Number.isNaN(d.getTime())) throw badRequest("قالب تاریخ نامعتبر است.");
    return d;
  }
  if (type === "number" && typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  if (type === "boolean" && typeof value !== "boolean") return value === "true" || value === 1;
  return value;
}

function condition(m: Meta, f: FilterNode): SQL {
  const col = columnOf(m, f.col);
  const v = coerceValue(col, f.value);
  switch (f.op) {
    case "eq": return v === null ? isNull(col) : eq(col, v);
    case "neq": return v === null ? isNotNull(col) : ne(col, v);
    case "gt": return gt(col, v);
    case "gte": return gte(col, v);
    case "lt": return lt(col, v);
    case "lte": return lte(col, v);
    case "like": return like(col, String(f.value));
    case "ilike": return sql`lower(${col}) like lower(${String(f.value)})`;
    case "in": {
      const list = Array.isArray(f.value) ? f.value : String(f.value).replace(/^\(|\)$/g, "").split(",");
      const clean = list.map((x) => coerceValue(col, typeof x === "string" ? x.trim().replace(/^"|"$/g, "") : x)).filter((x) => x !== null);
      return clean.length ? inArray(col, clean) : sql`1 = 0`;
    }
    case "is":
      if (f.value === null || f.value === "null") return isNull(col);
      if (f.value === true || f.value === "true") return eq(col, true);
      if (f.value === false || f.value === "false") return eq(col, false);
      return sql`1 = 0`;
    case "not": {
      const inner = f.notOp ?? "eq";
      if (inner === "is" || ((inner === "eq") && (f.value === null || f.value === "null"))) {
        if (f.value === null || f.value === "null") return isNotNull(col);
        return not(condition(m, { col: f.col, op: "is", value: f.value })) as SQL;
      }
      // NULL ها در NOT(...) نادیده گرفته نمی‌شوند (رفتار PostgREST: ستون NULL در not.eq حذف می‌شود)
      return not(condition(m, { col: f.col, op: inner, value: f.value })) as SQL;
    }
    case "contains": {
      const list = Array.isArray(f.value) ? f.value : [f.value];
      return sql`json_contains(${col}, ${JSON.stringify(list)})`;
    }
    default: throw badRequest("عملگر فیلتر پشتیبانی نمی‌شود.");
  }
}

/** پارس امن عبارت or به سبک PostgREST (فقط ستون‌ها و عملگرهای شناخته‌شده) */
function parseOr(m: Meta, expr: string): SQL | null {
  const parts: SQL[] = [];
  for (const raw of expr.split(/,(?![^(]*\))/)) {
    const seg = raw.trim();
    const match = /^([a-z_][a-z0-9_]*)\.(eq|neq|gt|gte|lt|lte|like|ilike|is|in)\.(.*)$/i.exec(seg);
    if (!match) continue;
    const [, colName, op, rawValue] = match;
    if (!m.byDb.has(colName)) continue;
    let value: unknown = rawValue;
    if (op === "in") value = rawValue.replace(/^\(|\)$/g, "").split(",");
    else if (rawValue === "null") value = null;
    parts.push(condition(m, { col: colName, op: op as FilterOp, value }));
  }
  return parts.length ? (or(...parts) as SQL) : null;
}

interface EmbedSpec { alias: string; table: string; columns: string; inner: boolean }

/** جداسازی بخش‌های تودرتو مثل «tests(title_fa)» یا «cat:categories!inner(name)» از فهرست ستون‌ها */
function splitSelect(spec: string | undefined): { plain: string | undefined; embeds: EmbedSpec[] } {
  if (!spec) return { plain: spec, embeds: [] };
  const parts: string[] = [];
  let depth = 0, buf = "";
  for (const ch of spec) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(buf); buf = ""; continue; }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf);
  const plain: string[] = [];
  const embeds: EmbedSpec[] = [];
  for (const raw of parts.map((p) => p.trim()).filter(Boolean)) {
    const m = /^(?:([a-z_][a-z0-9_]*)\s*:\s*)?([a-z_][a-z0-9_]*)(!inner|!left|![a-z0-9_]+)?\s*\(([\s\S]*)\)$/i.exec(raw);
    if (m) embeds.push({ alias: m[1] ?? m[2], table: m[2] === "profiles" ? "users" : m[2], columns: m[4].trim() || "*", inner: m[3] === "!inner" });
    else plain.push(raw);
  }
  return { plain: plain.length ? plain.join(",") : (embeds.length ? "*" : spec), embeds };
}

const singular = (t: string) => (t.endsWith("ies") ? `${t.slice(0, -3)}y` : t.endsWith("s") ? t.slice(0, -1) : t);

/** حل رابطه‌ی تودرتو با سیاست خواندن جدول مقصد (many-to-one یا one-to-many) */
async function resolveEmbeds(baseTable: string, rows: Record<string, unknown>[], embeds: EmbedSpec[], actor: Actor): Promise<Record<string, unknown>[]> {
  if (!embeds.length || !rows.length) return rows;
  let out = rows;
  for (const e of embeds) {
    const target = TABLES[e.table] ? meta(e.table) : null;
    const tPolicy = policyFor(e.table);
    if (!target || !tPolicy) { out = out.map((r) => ({ ...r, [e.alias]: null })); continue; }
    const base = meta(baseTable);
    const fkOnBase = [`${singular(e.table)}_id`, `${e.alias}_id`, e.table === "users" ? "user_id" : ""].find((c) => c && base.byDb.has(c));
    const fkOnTarget = `${singular(baseTable === "users" ? "profiles" : baseTable)}_id`;
    const scope = await resolveScope(tPolicy.read, actor);
    const tHidden = new Set(tPolicy.hiddenColumns ?? []);
    if (fkOnBase) {
      const ids = [...new Set(out.map((r) => r[fkOnBase]).filter((v) => typeof v === "string"))] as string[];
      const where = scope === false || !ids.length ? false : combine(scope, inArray(columnOf(target, "id"), ids) as SQL);
      const found = where === false ? [] : ((await db.select().from(target.table).where(where).limit(MAX_LIMIT)) as Record<string, unknown>[]).map((r) => serializeRow(target, r, tHidden));
      const byId = new Map(found.map((r) => [String(r.id ?? ""), pick(r, e.columns)]));
      out = out.map((r) => ({ ...r, [e.alias]: byId.get(String(r[fkOnBase])) ?? null }));
    } else if (target.byDb.has(fkOnTarget)) {
      const ids = [...new Set(out.map((r) => r.id).filter((v) => typeof v === "string"))] as string[];
      const where = scope === false || !ids.length ? false : combine(scope, inArray(columnOf(target, fkOnTarget), ids) as SQL);
      const found = where === false ? [] : ((await db.select().from(target.table).where(where).limit(MAX_LIMIT)) as Record<string, unknown>[]).map((r) => serializeRow(target, r, tHidden));
      out = out.map((r) => ({ ...r, [e.alias]: found.filter((x) => x[fkOnTarget] === r.id).map((x) => pick(x, e.columns)) }));
    } else {
      out = out.map((r) => ({ ...r, [e.alias]: null }));
    }
    if (e.inner) out = out.filter((r) => r[e.alias] !== null && !(Array.isArray(r[e.alias]) && (r[e.alias] as unknown[]).length === 0));
  }
  return out;
}

function pick(row: Record<string, unknown>, columns: string): Record<string, unknown> {
  if (!columns || columns.trim() === "*") return row;
  const out: Record<string, unknown> = {};
  for (const c of columns.split(",").map((x) => x.trim()).filter(Boolean)) {
    const [alias, name] = c.includes(":") ? c.split(":").map((x) => x.trim()) : [c, c];
    if (name in row) out[alias] = row[name];
  }
  return out;
}

function selectColumns(m: Meta, spec: string | undefined, hidden: Set<string>): Record<string, unknown> | undefined {
  if (!spec || spec.trim() === "*") return undefined;
  const names = spec.split(",").map((s) => s.trim()).filter(Boolean);
  const out: Record<string, unknown> = {};
  for (const n of names) {
    const plain = n.split(":").pop()!.trim();
    if (!m.byDb.has(plain)) continue;
    if (hidden.has(plain)) continue;
    out[m.jsByDb.get(plain)!] = m.byDb.get(plain)!;
  }
  return Object.keys(out).length ? out : undefined;
}

function deserializeValues(m: Meta, input: Record<string, unknown>, policy: TablePolicy, actor: Actor, isInsert: boolean, tableName: string): Record<string, unknown> {
  const protectedCols = new Set(policy.protectedColumns ?? []);
  // مدیران و کارشناسان پشتیبانی (برای فیلدهای داخلی تیکت) می‌توانند ستون‌های محافظت‌شده را بنویسند
  const staff = isAdmin(actor) || (tableName === "support_messages" && actor.accountKind === "support_specialist");
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const dbName = m.byDb.has(key) ? key : (m.dbByJs.get(key) ?? key);
    if (!m.byDb.has(dbName)) continue;
    if (protectedCols.has(dbName) && !staff) continue;
    if (dbName === "id" && !isInsert) continue;
    out[m.jsByDb.get(dbName)!] = coerceValue(m.byDb.get(dbName)!, value);
  }
  if (isInsert && policy.ownerColumn && actor.id) {
    const js = m.jsByDb.get(policy.ownerColumn);
    if (js) out[js] = actor.id;
  }
  // همگام‌سازی ستون‌های نرمال‌شده‌ی هویت (جلوگیری از ناهماهنگی ورود با شناسه)
  if (tableName === "users") {
    if (typeof out.email === "string" && out.email.trim()) out.emailNormalized = normalizeEmail(out.email);
    if (typeof out.phone === "string" && out.phone.trim()) out.phoneNormalized = normalizePhone(out.phone) ?? null;
    if (typeof out.username === "string" && out.username.trim()) out.usernameNormalized = normalizeUsername(out.username);
    if (out.email === null) out.emailNormalized = null;
    if (out.phone === null) out.phoneNormalized = null;
    if (out.username === null) out.usernameNormalized = null;
  }
  return out;
}

async function resolveScope(scope: TablePolicy["read"], actor: Actor): Promise<SQL | true | false> {
  if (!scope) return false;
  const result = await scope({ actor });
  return result === undefined ? false : result;
}

function combine(base: SQL | true | false, extra?: SQL | null): SQL | false {
  if (base === false) return false;
  if (base === true) return (extra ?? sql`1 = 1`) as SQL;
  return extra ? (and(base, extra) as SQL) : base;
}

export interface QueryResult {
  data: unknown;
  count?: number;
}

export async function runQuery(req: QueryRequest, actor: Actor): Promise<QueryResult> {
  const policy = policyFor(req.table);
  if (!policy) throw forbidden("دسترسی به این جدول مجاز نیست.");
  const m = meta(req.table);
  const hidden = new Set(policy.hiddenColumns ?? []);

  const userConditions: SQL[] = (req.filters ?? []).map((f) => condition(m, f));
  if (req.orExpr) {
    const parsed = parseOr(m, req.orExpr);
    if (parsed) userConditions.push(parsed);
  }
  const userWhere = userConditions.length ? (and(...userConditions) as SQL) : null;

  if (req.op === "select") {
    const scope = await resolveScope(policy.read, actor);
    if (scope === false) throw forbidden("شما مجوز مشاهده‌ی این داده‌ها را ندارید.");
    const where = combine(scope, userWhere);
    const { plain, embeds } = splitSelect(req.columns);
    let cols = selectColumns(m, plain, hidden);
    // ستون‌های کلید رابطه برای حل بخش تودرتو لازم‌اند حتی اگر صریحاً انتخاب نشده باشند
    if (cols && embeds.length) for (const k of ["id", ...embeds.map((e) => `${singular(e.table)}_id`)]) if (m.byDb.has(k) && !hidden.has(k)) cols[m.jsByDb.get(k)!] = m.byDb.get(k)!;
    let total: number | undefined;
    if (req.withCount || req.head) {
      const [c] = await db.select({ n: sql<number>`count(*)` }).from(m.table).where(where === false ? undefined : where);
      total = Number(c?.n ?? 0);
    }
    if (req.head) {
      return { data: (req.single ? null : []) as unknown, count: total ?? 0 };
    }
    let q = (cols ? db.select(cols as never).from(m.table) : db.select().from(m.table)).$dynamic();
    if (where !== false) q = q.where(where);
    for (const o of req.order ?? []) {
      if (!m.byDb.has(o.col) || hidden.has(o.col)) continue;
      q = q.orderBy(o.ascending ? asc(columnOf(m, o.col)) : desc(columnOf(m, o.col)));
    }
    const limit = Math.min(Math.max(req.limit ?? (req.single ? 2 : 100), 1), MAX_LIMIT);
    q = q.limit(limit).offset(Math.max(req.offset ?? 0, 0));
    const rows = (await q) as Record<string, unknown>[];
    const data = await resolveEmbeds(req.table, rows.map((r) => serializeRow(m, r, hidden)), embeds, actor);
    if (req.single === "single" && data.length !== 1) throw notFound("رکورد موردنظر یافت نشد.");
    return { data: req.single ? (data[0] ?? null) : data, count: total ?? data.length };
  }

  const isInsert = req.op === "insert" || req.op === "upsert";
  const scopeKey = isInsert ? "insert" : req.op === "update" ? "update" : "delete";
  const scope = await resolveScope(policy[scopeKey], actor);
  if (scope === false) throw forbidden("شما مجوز انجام این عملیات را ندارید.");

  if (isInsert) {
    const list = Array.isArray(req.values) ? req.values : [req.values ?? {}];
    if (list.length === 0) return { data: [] };
    if (list.length > MAX_ROWS_WRITE) throw badRequest("تعداد رکوردهای ارسالی بیش از حد مجاز است.");
    const rows = list.map((v) => deserializeValues(m, v, policy, actor, true, req.table));
    // شناسه‌ی قطعی پیش از درج تولید می‌شود تا بازخوانی رکورد ایجادشده معین باشد (جلوگیری از خواندن رکورد تصادفی)
    const hasIdColumn = m.byDb.has("id");
    for (const row of rows) {
      if (hasIdColumn && (row.id === undefined || row.id === null || row.id === "")) row.id = uuid();
    }
    if (req.op === "upsert" && req.onConflict) {
      const conflictCols = req.onConflict.split(",").map((c) => c.trim()).filter((c) => m.byDb.has(c));
      const target = conflictCols.map((c) => columnOf(m, c));
      const updateSet: Record<string, unknown> = {};
      for (const key of Object.keys(rows[0])) {
        if (conflictCols.includes(m.dbByJs.get(key) ?? "")) continue;
        updateSet[key] = sql`values(${columnOf(m, m.dbByJs.get(key)!)})`;
      }
      void target;
      await db.insert(m.table).values(rows as never).onDuplicateKeyUpdate({ set: updateSet as never });
    } else {
      await db.insert(m.table).values(rows as never);
    }
    if (!req.returning) return { data: null };
    // MySQL بازگردانی مستقیم ندارد؛ رکوردها با شناسه‌ی تولیدشده بازخوانی می‌شوند
    const readScope = await resolveScope(policy.read, actor);
    let sel = db.select().from(m.table).$dynamic();
    if (hasIdColumn) {
      const where = combine(readScope, inArray(columnOf(m, "id"), rows.map((r) => r.id as string)) as SQL);
      if (where === false) return { data: req.single ? null : [] };
      sel = sel.where(where);
    } else {
      const keys = Object.entries(rows[0]);
      const lookup = keys
        .filter(([js]) => ["key", "slug", "userId", "poolId", "sessionId", "attemptId", "conversationId", "itemKey"].includes(js))
        .map(([js, v]) => eq(columnOf(m, m.dbByJs.get(js)!), v));
      const where = combine(readScope, lookup.length ? (and(...lookup) as SQL) : null);
      if (where === false) return { data: req.single ? null : [] };
      sel = sel.where(where);
    }
    const back = (await sel.limit(Math.max(list.length, 1))) as Record<string, unknown>[];
    const data = back.map((r) => serializeRow(m, r, hidden));
    emitRealtime(policy, data);
    return { data: req.single ? (data[0] ?? null) : data };
  }

  const where = combine(scope, userWhere);
  if (where === false) throw forbidden("شما مجوز انجام این عملیات را ندارید.");

  // پیش‌خوانی ردیف‌های هدف برای رویداد بلادرنگ و بازگردانی نتیجه
  let targets: Record<string, unknown>[] = [];
  if (req.returning || policy.realtime) {
    targets = (await db.select().from(m.table).where(where).limit(MAX_ROWS_WRITE)) as Record<string, unknown>[];
  }

  if (req.op === "update") {
    const patch = deserializeValues(m, (req.values ?? {}) as Record<string, unknown>, policy, actor, false, req.table);
    if (Object.keys(patch).length === 0) return { data: targets.map((r) => serializeRow(m, r, hidden)) };
    const touch = m.byDb.get("updated_at");
    if (touch) patch[m.jsByDb.get("updated_at")!] = new Date();
    await db.update(m.table).set(patch as never).where(where);
  } else {
    await db.delete(m.table).where(where);
  }

  const data = targets.map((r) => serializeRow(m, r, hidden));
  if (req.op === "update" && req.returning) {
    const refreshed = (await db.select().from(m.table).where(where).limit(MAX_ROWS_WRITE)) as Record<string, unknown>[];
    const out = refreshed.map((r) => serializeRow(m, r, hidden));
    emitRealtime(policy, out);
    return { data: req.single ? (out[0] ?? null) : out };
  }
  emitRealtime(policy, data);
  return { data: req.returning ? (req.single ? (data[0] ?? null) : data) : null };
}

function emitRealtime(policy: TablePolicy, rows: Record<string, unknown>[]): void {
  if (!policy.realtime) return;
  for (const row of rows) {
    for (const room of policy.realtime.room(row)) {
      if (!room.id || room.id === "undefined") continue;
      publish(room, policy.realtime.event, { id: row.id ?? null });
    }
    if (typeof row.user_id === "string") publish({ kind: "user", id: row.user_id }, policy.realtime.event, { id: row.id ?? null });
  }
}
