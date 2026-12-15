import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";
import { unavailable } from "./errors.js";

export const uuid = () => randomUUID();
export const nowIso = () => new Date().toISOString();
export const sha256 = (v: string) => createHash("sha256").update(v, "utf8").digest("hex");

/** HMAC با کلید نشست — برای OTP و توکن‌ها (مقدار خام هرگز ذخیره نمی‌شود) */
export function hmac(value: string, purpose = "default"): string {
  return createHmac("sha256", `${env.SESSION_SECRET}:${purpose}`).update(value, "utf8").digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const otpCode = () => String(randomInt(100000, 1000000));

/* ─────────── Argon2id با fallback امن به scrypt ─────────── */
type ArgonModule = {
  hash: (pw: string, opts?: Record<string, unknown>) => Promise<string>;
  verify: (hash: string, pw: string) => Promise<boolean>;
};
let argon: ArgonModule | null | undefined;

async function loadArgon(): Promise<ArgonModule | null> {
  if (argon !== undefined) return argon;
  try {
    const mod = (await import("@node-rs/argon2")) as unknown as ArgonModule & { Algorithm?: Record<string, number> };
    argon = {
      hash: (pw) => mod.hash(pw, { algorithm: 2 /* Argon2id */, memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      verify: (h, pw) => mod.verify(h, pw),
    };
  } catch {
    argon = null;
  }
  return argon;
}

const ARGON_PARAMS = { algorithm: "argon2id", memoryCost: 19456, timeCost: 2, parallelism: 1 };

export async function hashPassword(password: string): Promise<string> {
  const a = await loadArgon();
  if (a) return a.hash(password);
  const { scrypt } = await import("node:crypto");
  const salt = randomBytes(16);
  const derived = await new Promise<Buffer>((res, rej) => scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
  return `scrypt$16384$8$1$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(hash: string | null | undefined, password: string): Promise<boolean> {
  if (!hash) return false;
  if (hash.startsWith("scrypt$")) {
    const [, n, r, p, salt, key] = hash.split("$");
    const { scrypt } = await import("node:crypto");
    const derived = await new Promise<Buffer>((res, rej) =>
      scrypt(password, Buffer.from(salt, "base64"), 64, { N: Number(n), r: Number(r), p: Number(p) }, (e, k) => (e ? rej(e) : res(k)))
    );
    return safeEqual(derived.toString("base64"), key);
  }
  const a = await loadArgon();
  if (!a) return false;
  try {
    return await a.verify(hash, password);
  } catch {
    return false;
  }
}

export const passwordHashAlgorithm = () => (argon === null ? "scrypt" : ARGON_PARAMS.algorithm);

/* ─────────── AES-256-GCM برای کلیدهای سرویس‌دهنده ─────────── */
function masterKey(): Buffer {
  const raw = env.SECRETS_MASTER_KEY.trim();
  if (!raw) throw unavailable("کلید اصلی رمزنگاری (SECRETS_MASTER_KEY) تنظیم نشده است؛ ثبت یا استفاده از کلیدهای API ممکن نیست.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw unavailable("SECRETS_MASTER_KEY باید دقیقاً ۳۲ بایت به‌صورت base64 باشد.");
  return key;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
}

export function decryptSecret(payload: string): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw unavailable("قالب کلید رمزنگاری‌شده نامعتبر است.");
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

export function maskSecret(secret: string): string {
  const tail = secret.slice(-4);
  return `••••${tail}`;
}
