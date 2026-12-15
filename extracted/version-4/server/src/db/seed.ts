import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { db, pool, pingDatabase } from "./index.js";
import * as S from "./schema/index.js";

/**
 * Seedهای ضروری سیستم — فقط نقش‌ها، مجوزها، زیرسیستم‌های AI و تنظیمات پایه.
 * هیچ داده‌ی نمونه، آزمون ناقص، تصویر یا حساب آزمایشی ساخته نمی‌شود.
 */

const PERMISSION_MATRIX: Record<string, Array<[string, string]>> = {
  super_admin: [["*", "*"]],
  admin: [
    ["content", "read"], ["content", "write"], ["content", "publish"],
    ["tests", "read"], ["tests", "write"], ["tests", "review"], ["tests", "publish"],
    ["media", "read"], ["media", "write"], ["users", "read"], ["users", "write"],
    ["psychologists", "read"], ["psychologists", "write"], ["messages", "read"], ["messages", "write"],
    ["improvement", "read"], ["improvement", "write"], ["settings", "read"], ["settings", "write"],
    ["settings", "api"], ["admins", "read"], ["admins", "write"],
  ],
  content_manager: [
    ["content", "read"], ["content", "write"], ["content", "publish"],
    ["media", "read"], ["media", "write"], ["improvement", "read"], ["improvement", "write"],
  ],
  test_manager: [
    ["tests", "read"], ["tests", "write"], ["tests", "review"], ["tests", "publish"],
    ["improvement", "read"], ["improvement", "write"], ["media", "read"],
  ],
  psychology_reviewer: [["tests", "read"], ["tests", "review"], ["content", "read"], ["psychologists", "read"]],
  support_agent: [["messages", "read"], ["messages", "write"], ["users", "read"]],
};

const AI_SUBSYSTEMS = [
  { key: "assistant", displayName: "دستیار هوشمند (گفت‌وگوی زنده)", executionOrder: ["gemini-live"], executionStrategy: "first_success" },
  { key: "test_interpret", displayName: "تفسیر آزمون", executionOrder: ["gemini-flash-lite", "openai/gpt-oss-120b"], executionStrategy: "first_success" },
  { key: "ai_counsel", displayName: "مشاوره و طراحی مسیر", executionOrder: ["gemini-flash-lite", "openai/gpt-oss-120b"], executionStrategy: "sequential_all" },
  { key: "support", displayName: "پشتیبانی هوشمند", executionOrder: ["gemini-flash-lite"], executionStrategy: "first_success" },
];

const BASE_SETTINGS: Array<{ key: string; value: Record<string, unknown>; isPublic: boolean }> = [
  { key: "site.identity", value: { name: "آریاسازه", tagline: "به سوی شکوفه پنهان تو" }, isPublic: true },
  { key: "site.contact", value: { email: "", phone: "", address: "" }, isPublic: true },
  { key: "site.features", value: { registration: true, psychologistApplications: true, supportAi: false }, isPublic: true },
  { key: "design.tokens", value: {}, isPublic: true },
  { key: "seo.default", value: { title: "آریاسازه | آرامش ذهن، آینده‌ای روشن‌تر", description: "پلتفرم روان‌شناسی آریاسازه" }, isPublic: true },
  { key: "seo.default", value: { title: "آریاسازه | آرامش ذهن، آینده‌ای روشن‌تر", description: "پلتفرم روان‌شناسی آریاسازه" }, isPublic: true },
  { key: "security.session", value: { ttlDays: 30 }, isPublic: false },
];


/* ─────────── محتوای پیش‌فرض سایت (خروجی دقیق seedهای Migrationهای اصلی) ─────────── */
async function seedDefaultContent(): Promise<void> {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), "seed-content.json");
  const content = JSON.parse(readFileSync(file, "utf8")) as Record<string, Array<Record<string, unknown>>>;
  const uniqueBy: Record<string, string[]> = { site_sections: ["key"], categories: ["slug"], service_settings: ["name"], site_navigation: ["location", "href"] };
  for (const [table, list] of Object.entries(content)) {
    const [colRows] = await pool.query(`show columns from \`${table}\``);
    const cols = new Set((colRows as Array<{ Field: string }>).map((c) => c.Field));
    let added = 0;
    for (const row of list) {
      const keys = uniqueBy[table] ?? ["id"];
      const [exists] = await pool.query(`select 1 from \`${table}\` where ${keys.map((k) => `\`${k}\` <=> ?`).join(" and ")} limit 1`, keys.map((k) => row[k] ?? null));
      if ((exists as unknown[]).length) continue;
      const entries = Object.entries(row).filter(([k]) => cols.has(k) && k !== "updated_by");
      const values = entries.map(([, v]) => (v instanceof Date ? v : v !== null && typeof v === "object" ? JSON.stringify(v) : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v) : v));
      await pool.query(`insert into \`${table}\` (${entries.map(([k]) => `\`${k}\``).join(",")}) values (${entries.map(() => "?").join(",")})`, values);
      added++;
    }
    console.info(`✓ ${table}: ${added} مورد پیش‌فرض جدید`);
  }
}

async function main() {
  if (!(await pingDatabase())) {
    console.error("✗ اتصال به MySQL برقرار نشد.");
    process.exit(1);
  }

  let permissions = 0;
  for (const [role, pairs] of Object.entries(PERMISSION_MATRIX)) {
    for (const [resource, action] of pairs) {
      const existing = await db.select({ id: S.rolePermissions.id }).from(S.rolePermissions)
        .where(sql`${S.rolePermissions.role} = ${role} and ${S.rolePermissions.resource} = ${resource} and ${S.rolePermissions.action} = ${action}`).limit(1);
      if (existing.length) continue;
      await db.insert(S.rolePermissions).values({ role, resource, action });
      permissions += 1;
    }
  }
  console.info(`✓ مجوزهای نقش‌ها: ${permissions} مورد جدید`);

  for (const sub of AI_SUBSYSTEMS) {
    const [existing] = await db.select().from(S.aiSubsystems).where(eq(S.aiSubsystems.key, sub.key)).limit(1);
    if (existing) continue;
    await db.insert(S.aiSubsystems).values({
      key: sub.key, displayName: sub.displayName, isEnabled: false,
      executionOrder: sub.executionOrder, executionStrategy: sub.executionStrategy,
      cooldownHours: 12, maxRetries: 2,
    });
  }
  console.info("✓ زیرسیستم‌های هوش مصنوعی (غیرفعال تا زمان ثبت کلید)");

  for (const setting of BASE_SETTINGS) {
    const [existing] = await db.select().from(S.siteSettings).where(eq(S.siteSettings.key, setting.key)).limit(1);
    if (existing) continue;
    await db.insert(S.siteSettings).values({ key: setting.key, value: setting.value, isPublic: setting.isPublic });
  }
  console.info("✓ تنظیمات پایه‌ی سایت");

  await seedDefaultContent();
  console.info("\nSeed کامل شد. برای ساخت اولین مدیر ارشد: npm run admin:bootstrap");
  await pool.end();
}

main().catch((e) => {
  console.error("✗ Seed ناموفق بود:", e instanceof Error ? e.message : e);
  process.exit(1);
});
