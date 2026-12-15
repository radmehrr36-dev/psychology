import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

/** بارگذاری .env بدون وابستگی خارجی */
function loadDotEnv() {
  for (const candidate of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "server/.env")]) {
    if (!existsSync(candidate)) continue;
    for (const line of readFileSync(candidate, "utf8").split("\n")) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) continue;
      if (process.env[m[1]] !== undefined) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
    break;
  }
}
loadDotEnv();

const bool = (def: boolean) => z.enum(["true", "false", "1", "0"]).default(def ? "true" : "false").transform((v) => v === "true" || v === "1");
const int = (def: number) => z.coerce.number().int().default(def);

const Schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: int(8080),
  APP_ORIGINS: z.string().default("http://localhost:5173"),
  PUBLIC_APP_URL: z.string().default("http://localhost:5173"),
  API_PREFIX: z.string().default("/api/v1"),
  TRUST_PROXY: bool(false),

  DATABASE_URL: z.string().min(1, "DATABASE_URL تنظیم نشده است."),
  DB_POOL_SIZE: int(10),

  SESSION_SECRET: z.string().min(32, "SESSION_SECRET باید حداقل ۳۲ کاراکتر باشد."),
  SECRETS_MASTER_KEY: z.string().default(""),
  SESSION_TTL_DAYS: int(30),
  COOKIE_DOMAIN: z.string().default(""),
  COOKIE_SECURE: bool(false),
  COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),

  OTP_TTL_SECONDS: int(120),
  OTP_RESEND_SECONDS: int(45),
  OTP_MAX_ATTEMPTS: int(5),
  OTP_PROVIDER: z.enum(["development", "log", "webhook"]).default("log"),
  OTP_WEBHOOK_URL: z.string().default(""),
  OTP_WEBHOOK_TOKEN: z.string().default(""),
  OTP_IP_LIMIT: int(20),
  REGISTER_IP_LIMIT: int(8),
  LOGIN_IP_LIMIT: int(30),
  LOGIN_ID_LIMIT: int(10),
  OTP_DEST_LIMIT: int(5),
  DEV_OTP_ALLOWLIST: z.string().default(""),

  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_REDIRECT_URI: z.string().default(""),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_ROOT: z.string().default("./var/storage"),
  STORAGE_PUBLIC_BASE: z.string().default("/api/v1/storage/public"),
  STORAGE_MAX_UPLOAD_MB: int(25),
  S3_ENDPOINT: z.string().default(""),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default(""),
  S3_ACCESS_KEY_ID: z.string().default(""),
  S3_SECRET_ACCESS_KEY: z.string().default(""),
  S3_FORCE_PATH_STYLE: bool(true),

  REDIS_URL: z.string().default(""),

  GEMINI_LIVE_API_VERSION: z.string().default("v1alpha"),
  AI_HTTP_TIMEOUT_MS: int(45000),
  AI_QUEUE_WORKER_INTERVAL_MS: int(60000),
});

const parsed = Schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`پیکربندی محیط نامعتبر است:\n${issues}\nفایل server/.env.example را به server/.env کپی و تکمیل کنید.`);
}

const raw = parsed.data;

export const env = {
  ...raw,
  isProd: raw.NODE_ENV === "production",
  isDev: raw.NODE_ENV === "development",
  origins: raw.APP_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
  devOtpAllowlist: raw.NODE_ENV === "production" ? [] : raw.DEV_OTP_ALLOWLIST.split(",").map((s) => s.trim()).filter(Boolean),
  googleEnabled: Boolean(raw.GOOGLE_CLIENT_ID && raw.GOOGLE_CLIENT_SECRET && raw.GOOGLE_REDIRECT_URI),
  storageRoot: resolve(process.cwd(), raw.STORAGE_LOCAL_ROOT),
  maxUploadBytes: raw.STORAGE_MAX_UPLOAD_MB * 1024 * 1024,
};

export type Env = typeof env;

if (env.isProd) {
  if (!env.COOKIE_SECURE) throw new Error("در production باید COOKIE_SECURE=true باشد.");
  if (env.SESSION_SECRET.startsWith("change_me")) throw new Error("SESSION_SECRET پیش‌فرض در production مجاز نیست.");
  if (env.OTP_PROVIDER === "development") throw new Error("OTP_PROVIDER=development در production مجاز نیست.");
}
