import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { env } from "../env.js";
import * as schema from "./schema/index.js";

export const pool = mysql.createPool({
  uri: env.DATABASE_URL,
  connectionLimit: env.DB_POOL_SIZE,
  timezone: "Z",
  dateStrings: false,
  supportBigNumbers: true,
  bigNumberStrings: false,
  charset: "utf8mb4_unicode_ci",
  enableKeepAlive: true,
  waitForConnections: true,
  multipleStatements: false,
  // MySQL 8.4 پیش‌فرض caching_sha2_password است؛ برای اتصال غیر TLS (توسعه/شبکه داخلی)
  // دریافت کلید عمومی سرور لازم است. در Production ترجیحاً TLS فعال شود.
  allowPublicKeyRetrieval: true,
} as Parameters<typeof mysql.createPool>[0]);

export const db: MySql2Database<typeof schema> = drizzle(pool, { schema, mode: "default" });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

/** اجرای اتمیک چندمرحله‌ای با تلاش مجدد روی Deadlock */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await db.transaction(fn);
    } catch (e) {
      lastError = e;
      const code = (e as { code?: string })?.code ?? "";
      if (!["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(code) || attempt === retries) throw e;
      await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
    }
  }
  throw lastError;
}

export async function pingDatabase(): Promise<boolean> {
  try {
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    return true;
  } catch {
    return false;
  }
}

export { schema };
