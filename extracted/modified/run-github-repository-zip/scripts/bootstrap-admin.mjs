#!/usr/bin/env node
/**
 * آریاسازه — ساخت اولین مدیر ارشد از طریق بک‌اند مستقل (Fastify + MySQL).
 * این اسکریپت هیچ SDK قدیمی یا کلید سرویسی در مرورگر/آرشیو نگه نمی‌دارد و
 * صرفاً همان مسیر رسمی «npm run admin:bootstrap» را اجرا می‌کند.
 *
 * استفاده:
 *   BOOTSTRAP_ADMIN_EMAIL=you@example.com \
 *   BOOTSTRAP_ADMIN_PASSWORD='یک-رمز-قوی-۱۲-کاراکتری' \
 *   node scripts/bootstrap-admin.mjs
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const email = process.env.BOOTSTRAP_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? "";
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "";
const name = process.env.BOOTSTRAP_ADMIN_NAME ?? process.env.ADMIN_NAME ?? "مدیر ارشد";

if (!email || !password) {
  console.error("✗ BOOTSTRAP_ADMIN_EMAIL و BOOTSTRAP_ADMIN_PASSWORD را تنظیم کنید (فقط در محیط اجرای محلی/سرور).");
  process.exit(1);
}
if (!existsSync(join("server", "package.json"))) {
  console.error("✗ پوشه‌ی server یافت نشد؛ اسکریپت را از ریشه‌ی پروژه اجرا کنید.");
  process.exit(1);
}

const child = spawn("npm", ["run", "admin:bootstrap"], {
  cwd: join(process.cwd(), "server"),
  stdio: "inherit",
  env: { ...process.env, BOOTSTRAP_ADMIN_EMAIL: email, BOOTSTRAP_ADMIN_PASSWORD: password, BOOTSTRAP_ADMIN_NAME: name },
});
child.on("exit", (code) => process.exit(code ?? 1));
