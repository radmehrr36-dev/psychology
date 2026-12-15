import { eq, sql } from "drizzle-orm";
import { db, pool, pingDatabase } from "../db/index.js";
import * as S from "../db/schema/index.js";
import { hashPassword } from "../core/crypto.js";

/**
 * ساخت امن اولین مدیر ارشد.
 * اطلاعات فقط از Environment خوانده می‌شود؛ هیچ رمز پیش‌فرضی در سورس وجود ندارد.
 *   BOOTSTRAP_ADMIN_EMAIL=... BOOTSTRAP_ADMIN_PASSWORD=... npm run admin:bootstrap
 */
async function main() {
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? "";
  const fullName = (process.env.BOOTSTRAP_ADMIN_NAME ?? "مدیر ارشد").trim();

  if (!email || !password) {
    console.error("✗ BOOTSTRAP_ADMIN_EMAIL و BOOTSTRAP_ADMIN_PASSWORD را در محیط یا فایل .env تنظیم کنید.");
    process.exit(1);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    console.error("✗ ایمیل مدیر معتبر نیست.");
    process.exit(1);
  }
  if (password.length < 12 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    console.error("✗ رمز مدیر باید حداقل ۱۲ کاراکتر و شامل حرف و عدد باشد.");
    process.exit(1);
  }
  if (!(await pingDatabase())) {
    console.error("✗ اتصال به MySQL برقرار نشد.");
    process.exit(1);
  }

  const [existingAdmins] = await db.select({ n: sql<number>`count(*)` }).from(S.users).where(eq(S.users.role, "super_admin"));
  const [existingUser] = await db.select().from(S.users).where(eq(S.users.emailNormalized, email)).limit(1);

  if (Number(existingAdmins?.n ?? 0) > 0 && !existingUser) {
    console.error("✗ مدیر ارشد از قبل وجود دارد. برای افزودن مدیر جدید از پنل «مدیران و دسترسی‌ها» استفاده کنید.");
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);

  if (existingUser) {
    await db.update(S.users).set({
      role: "super_admin", accountStatus: "active", passwordHash,
      contactVerifiedAt: new Date(), emailVerifiedAt: new Date(), updatedAt: new Date(),
    }).where(eq(S.users.id, existingUser.id));
    console.info(`✓ حساب موجود «${email}» به مدیر ارشد ارتقا یافت.`);
  } else {
    await db.insert(S.users).values({
      email, emailNormalized: email, fullName, firstName: fullName.split(" ")[0],
      passwordHash, role: "super_admin", accountKind: "user", accountStatus: "active",
      contactVerifiedAt: new Date(), emailVerifiedAt: new Date(),
    });
    console.info(`✓ اولین مدیر ارشد «${email}» ساخته شد.`);
  }

  console.info("اکنون می‌توانید با این ایمیل و رمز از مسیر /login وارد شوید.");
  await pool.end();
}

main().catch((e) => {
  console.error("✗ ساخت مدیر ناموفق بود:", e instanceof Error ? e.message : e);
  process.exit(1);
});
