import { eq } from "drizzle-orm";
import { db, pool, pingDatabase } from "../db/index.js";
import * as S from "../db/schema/index.js";
import { hashPassword } from "../core/crypto.js";

/**
 * داده‌ی آزمایشی توسعه (فقط development).
 * حساب‌های تأییدشده برای تست نقش‌ها می‌سازد؛ تکرارپذیر (idempotent) است.
 *   npx tsx src/scripts/dev-test-accounts.ts
 */
const PASSWORD = "Qa!Test12345";

type Spec = {
  email: string;
  fullName: string;
  role?: string | null;
  accountKind: "user" | "psychologist" | "support_specialist";
  phone?: string;
  psychologist?: { verified: boolean; title: string; specialties: string[] };
};

const SPECS: Spec[] = [
  { email: "qa-admin@ariasaze.local", fullName: "مدیر آزمایشی", role: "super_admin", accountKind: "user", phone: "09120000001" },
  { email: "qa-user@ariasaze.local", fullName: "کاربر آزمایشی", role: null, accountKind: "user", phone: "09120000002" },
  { email: "qa-user2@ariasaze.local", fullName: "کاربر آزمایشی دو", role: null, accountKind: "user", phone: "09120000003" },
  {
    email: "qa-psy@ariasaze.local", fullName: "روان‌شناس آزمایشی", role: null, accountKind: "psychologist", phone: "09120000004",
    psychologist: { verified: true, title: "دکترای روان‌شناسی بالینی", specialties: ["اضطراب", "افسردگی"] },
  },
  {
    email: "qa-psy2@ariasaze.local", fullName: "روان‌شناس آزمایشی دو", role: null, accountKind: "psychologist", phone: "09120000005",
    psychologist: { verified: false, title: "کارشناسی ارشد مشاوره", specialties: ["روابط"] },
  },
  { email: "qa-content@ariasaze.local", fullName: "مدیر محتوا", role: "content_manager", accountKind: "user", phone: "09120000006" },
  { email: "qa-support@ariasaze.local", fullName: "پشتیبان", role: "support_agent", accountKind: "support_specialist", phone: "09120000007" },
];

async function main() {
  if (!(await pingDatabase())) {
    console.error("✗ اتصال به MySQL برقرار نشد.");
    process.exit(1);
  }
  const passwordHash = await hashPassword(PASSWORD);
  const now = new Date();
  const result: Array<Record<string, unknown>> = [];

  for (const spec of SPECS) {
    const [existing] = await db.select().from(S.users).where(eq(S.users.emailNormalized, spec.email)).limit(1);
    let userId: string;
    if (existing) {
      await db.update(S.users).set({
        passwordHash, role: spec.role ?? null, accountKind: spec.accountKind,
        accountStatus: "active", contactVerifiedAt: now, emailVerifiedAt: now,
        phone: spec.phone ?? existing.phone, phoneNormalized: spec.phone ?? existing.phoneNormalized,
        phoneVerifiedAt: now, updatedAt: now,
      }).where(eq(S.users.id, existing.id));
      userId = existing.id;
    } else {
      const [created] = await db.insert(S.users).values({
        email: spec.email, emailNormalized: spec.email,
        phone: spec.phone ?? null, phoneNormalized: spec.phone ?? null,
        passwordHash, fullName: spec.fullName, firstName: spec.fullName.split(" ")[0],
        role: spec.role ?? null, accountKind: spec.accountKind, accountStatus: "active",
        contactVerifiedAt: now, emailVerifiedAt: now, phoneVerifiedAt: now,
      }).$returningId();
      userId = created.id;
      await db.insert(S.accountLoginMethods).values({ userId, kind: "email", value: spec.email, isVerified: true, isPrimary: true });
    }

    if (spec.psychologist) {
      const [psy] = await db.select().from(S.psychologists).where(eq(S.psychologists.userId, userId)).limit(1);
      const values = {
        userId, displayName: spec.fullName, title: spec.psychologist.title,
        specialties: spec.psychologist.specialties, yearsExperience: 8,
        verificationStatus: spec.psychologist.verified ? "verified" : "pending",
        isActive: spec.psychologist.verified, acceptingClients: true,
        bio: "پروفایل آزمایشی برای تست سامانه.",
      };
      if (psy) await db.update(S.psychologists).set({ ...values, updatedAt: now }).where(eq(S.psychologists.id, psy.id));
      else await db.insert(S.psychologists).values(values);
    }

    result.push({ email: spec.email, id: userId, role: spec.role ?? null, kind: spec.accountKind });
  }

  console.info(JSON.stringify({ password: PASSWORD, accounts: result }, null, 2));
  await pool.end();
}

main().catch((e) => {
  console.error("✗ ناموفق:", e instanceof Error ? e.message : e);
  process.exit(1);
});
