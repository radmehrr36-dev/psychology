import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { env } from "../env.js";

/**
 * Migration Runner مستقل و «قابل تکرار»:
 * - اگر دیتابیس وجود نداشته باشد، آن را می‌سازد.
 * - هر Migration فقط یک‌بار (با ثبت در جدول `__ariasaze_migrations`) اعمال می‌شود.
 * - اگر اجرای قبلی نیمه‌کاره مانده باشد (دیتابیس نیمه‌ساخته)، دستورات تکراری
 *   «جدول/ایندکس از قبل موجود» نادیده گرفته می‌شوند و بقیه‌ی دستورات کامل می‌شوند.
 * - هیچ Migrationای داده‌ی موجود را حذف نمی‌کند (فقط CREATE/ADD).
 */

const here = dirname(fileURLToPath(import.meta.url));
const drizzleDir = resolve(here, "../../drizzle");

// خطاهای قابل‌چشم‌پوشی: ساختار از قبل موجود است (بازیابی از دیتابیس نیمه‌ساخته)
const IGNORABLE_CODES = new Set([
  1050, // جدول از قبل موجود است
  1061, // ایندکس از قبل موجود است
  1062, // ردیف تکراری (seed-مانند)
  1022, // کلید یکتای تکراری
  1826, // نام FK تکراری است
  1823, // نام constraint تکراری است
]);

/**
 * محدودیت MySQL: نام Identifier حداکثر ۶۴ کاراکتر است.
 * نام‌های بلند تولیدشده توسط ORM به‌صورت قطعی (prefix + hash) کوتاه می‌شوند.
 */
function shortenIdentifiers(stmt: string): string {
  // فقط نام Constraintها (پس از کلیدواژه‌ی CONSTRAINT) کوتاه می‌شوند — نه هر متن بین backtick
  return stmt.replace(/(CONSTRAINT\s+)`([^`]{65,})`/gi, (_m, kw: string, name: string) => {
    let h = 5381;
    for (let i = 0; i < name.length; i++) h = ((h << 5) + h + name.charCodeAt(i)) >>> 0;
    return kw + "`" + name.slice(0, 52) + "_" + h.toString(36).slice(0, 8) + "`";
  });
}

interface JournalEntry { idx: number; tag: string }

async function main() {
  const url = new URL(env.DATABASE_URL);
  const dbName = url.pathname.replace(/^\//, "");
  if (!dbName) throw new Error("DATABASE_URL باید نام دیتابیس داشته باشد (مثلاً /ariasaze).");

  // ۱) اتصال بدون دیتابیس + ساخت دیتابیس
  const bootstrap = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    multipleStatements: false,
    allowPublicKeyRetrieval: true,
  } as Parameters<typeof mysql.createConnection>[0]);
  try {
    await bootstrap.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    console.info(`✓ دیتابیس «${dbName}» آماده است.`);
  } catch (e) {
    // کاربر دیتابیس ممکن است اجازه‌ی CREATE DATABASE نداشته باشد؛ اگر دیتابیس از قبل
    // وجود داشته و به آن دسترسی دارد، ادامه می‌دهیم (سناریوی رایج هاست اشتراکی).
    const errno = (e as { errno?: number }).errno;
    if (errno !== 1044 && errno !== 1045) throw e;
    try {
      await bootstrap.query(`USE \`${dbName}\``);
      console.info(`✓ دیتابیس «${dbName}» از قبل موجود است (بدون ساخت).`);
    } catch {
      throw e;
    }
  }
  await bootstrap.end();

  // ۲) اتصال به دیتابیس
  const conn = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: dbName,
    timezone: "Z",
    multipleStatements: false,
    allowPublicKeyRetrieval: true,
  } as Parameters<typeof mysql.createConnection>[0]);

  await conn.query(`CREATE TABLE IF NOT EXISTS __ariasaze_migrations (
    tag varchar(191) NOT NULL PRIMARY KEY,
    applied_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`);

  const journal = JSON.parse(readFileSync(resolve(drizzleDir, "meta/_journal.json"), "utf8")) as { entries: JournalEntry[] };
  journal.entries.sort((a, b) => a.idx - b.idx);

  /**
   * دفتر Migration ممکن است از ابزار قبلی (drizzle-kit) با ستون‌های id/hash/created_at
   * باقی مانده باشد؛ در آن حالت ستون tag وجود ندارد و رانر نمی‌تواند کار کند.
   * اینجا ساختار شناسایی و به‌صورت بی‌خطر اصلاح می‌شود (بدون از دست دادن داده/ساختار).
   */
  const [journalCols] = await conn.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '__ariasaze_migrations'",
  );
  const hasTag = (journalCols as Array<{ COLUMN_NAME: string }>).some((c) => c.COLUMN_NAME === "tag");
  if (!hasTag) {
    const [cntRows] = await conn.query("SELECT COUNT(*) AS n FROM __ariasaze_migrations");
    const legacyRows = Number((cntRows as Array<{ n: number | string }>)[0]?.n ?? 0);
    const [tblRows] = await conn.query(
      "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME NOT LIKE '\\_\\_%'",
    );
    const hasSchema = Number((tblRows as Array<{ n: number | string }>)[0]?.n ?? 0) > 0;

    if (legacyRows === 0) {
      await conn.query("DROP TABLE __ariasaze_migrations");
      console.info("• دفتر Migration قدیمی و خالی شناسایی شد و بازنشانی شد.");
    } else {
      const backup = `__ariasaze_migrations_legacy_${Date.now()}`;
      await conn.query(`RENAME TABLE __ariasaze_migrations TO \`${backup}\``);
      console.info(`• دفتر Migration قدیمی به «${backup}» منتقل شد (داده حفظ شد).`);
    }
    await conn.query(`CREATE TABLE __ariasaze_migrations (
      tag varchar(191) NOT NULL PRIMARY KEY,
      applied_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);
    // اگر جداول از قبل ساخته شده‌اند، اولین Migration «اعمال‌شده» تلقی می‌شود
    const first = journal.entries[0];
    if (hasSchema && first) {
      await conn.query("INSERT IGNORE INTO __ariasaze_migrations (tag) VALUES (?)", [first.tag]);
      console.info(`• «${first.tag}» به‌عنوان اعمال‌شده ثبت شد (ساختار موجود تشخیص داده شد).`);
    }
  }

  const [applied] = await conn.query("SELECT tag FROM __ariasaze_migrations");
  const appliedTags = new Set((applied as Array<{ tag: string }>).map((r) => r.tag));

  let ran = 0;
  for (const entry of journal.entries.sort((a, b) => a.idx - b.idx)) {
    if (appliedTags.has(entry.tag)) continue;
    const file = resolve(drizzleDir, `${entry.tag}.sql`);
    const sqlText = readFileSync(file, "utf8");
    const statements = sqlText
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    console.info(`در حال اعمال ${entry.tag} (${statements.length} دستور)…`);
    let done = 0;
    let skipped = 0;
    for (const rawStmt of statements) {
      const stmt = shortenIdentifiers(rawStmt);
      try {
        await conn.query(stmt);
        done += 1;
      } catch (e) {
        const errno = (e as { errno?: number }).errno;
        if (errno && IGNORABLE_CODES.has(errno)) {
          skipped += 1;
          continue;
        }
        console.error(`✗ خطا در ${entry.tag}:`);
        console.error(stmt.slice(0, 400));
        throw e;
      }
    }
    await conn.query("INSERT IGNORE INTO __ariasaze_migrations (tag) VALUES (?)", [entry.tag]);
    ran += 1;
    console.info(`✓ ${entry.tag} اعمال شد (${done} اجرا، ${skipped} ازقبل‌موجود).`);
  }

  if (ran === 0) console.info("✓ دیتابیس از قبل به‌روز بود؛ Migration جدیدی لازم نبود.");
  else console.info(`✓ ${ran} Migration با موفقیت اعمال شد.`);
  await conn.end();
}

main().catch((e) => {
  console.error("✗ اجرای Migration ناموفق بود:", e instanceof Error ? e.message : e);
  process.exit(1);
});
