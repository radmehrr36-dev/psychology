export * from "./core.js";
export * from "./tests.js";
export * from "./counselor.js";
export * from "./platform.js";

import { is } from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import * as core from "./core.js";
import * as testsSchema from "./tests.js";
import * as counselor from "./counselor.js";
import * as platform from "./platform.js";

/** نگاشت نام جدول (snake_case) → جدول Drizzle */
export const TABLES: Record<string, MySqlTable> = (() => {
  const out: Record<string, MySqlTable> = {};
  for (const group of [core, testsSchema, counselor, platform]) {
    for (const [key, value] of Object.entries(group as Record<string, unknown>)) {
      if (is(value as never, MySqlTable)) out[snake(key)] = value as MySqlTable;
    }
  }
  return out;
})();

export function snake(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}
