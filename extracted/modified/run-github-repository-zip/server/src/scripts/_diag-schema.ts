/**
 * مقایسه‌ی دقیق Schema درایزل (منبع اجرا) با MySQL واقعی.
 * هر ستونی که در درایزل هست ولی در DB نیست = کوئری خراب می‌شود.
 */
import { getTableColumns } from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";
import { db } from "../db/index.js";
import { TABLES } from "../db/schema/index.js";

const rows = await db.execute<{ TABLE_NAME: string; COLUMN_NAME: string }>(
  "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()" as never,
);
const raw = (Array.isArray(rows) ? rows[0] : (rows as unknown as { rows: unknown[] }).rows) as Array<{ TABLE_NAME: string; COLUMN_NAME: string }>;

const dbCols = new Map<string, Set<string>>();
for (const r of raw ?? []) {
  if (!dbCols.has(r.TABLE_NAME)) dbCols.set(r.TABLE_NAME, new Set());
  dbCols.get(r.TABLE_NAME)!.add(r.COLUMN_NAME);
}

const missingTables: string[] = [];
const missingColumns: Record<string, string[]> = {};
const extraColumns: Record<string, string[]> = {};
const registry = TABLES as Record<string, MySqlTable>;

for (const [name, table] of Object.entries(registry)) {
  const actual = dbCols.get(name);
  if (!actual) { missingTables.push(name); continue; }
  const declared = Object.values(getTableColumns(table) as Record<string, { name: string }>).map((c) => c.name);
  const miss = declared.filter((c) => !actual.has(c));
  if (miss.length) missingColumns[name] = miss;
  const extra = [...actual].filter((c) => !declared.includes(c));
  if (extra.length) extraColumns[name] = extra;
}

const dbOnlyTables = [...dbCols.keys()].filter((t) => !registry[t] && !t.startsWith("__"));

console.info(JSON.stringify({
  drizzleTables: Object.keys(registry).length,
  dbTables: dbCols.size,
  missingTables,
  missingColumns,
  extraColumnsInDb: extraColumns,
  dbOnlyTables,
}, null, 2));
process.exit(0);
