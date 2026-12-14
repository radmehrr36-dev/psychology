/** آیا همان کد داخل پروژه (با کلید رمزگشایی‌شده از DB) کار می‌کند؟ */
import { db } from "../db/index.js";
import * as S from "../db/schema/index.js";
import { eq } from "drizzle-orm";
import { decryptSecret } from "../core/crypto.js";
import { callText } from "../modules/ai/service.js";

const [cred] = await db.select().from(S.aiCredentials).where(eq(S.aiCredentials.provider, "google")).limit(1);
const key = cred ? decryptSecret(cred.secretRef) : "";
console.info("cred:", cred?.name, "keyPrefix:", key.slice(0, 6), "len:", key.length);

for (const m of ["gemini-3.5-flash-lite"]) {
  try {
    const t0 = Date.now();
    const out = await callText("google", m, key, "Reply with OK.", "ping", 8);
    console.info("OK", m, Date.now() - t0, "ms ->", out.slice(0, 40));
  } catch (e) {
    const err = e as { kind?: string; httpStatus?: number; message?: string };
    console.info("FAIL", m, err.kind, err.httpStatus, err.message?.slice(0, 120));
  }
}

const [g] = await db.select().from(S.aiCredentials).where(eq(S.aiCredentials.provider, "groq")).limit(1);
const gk = g ? decryptSecret(g.secretRef) : "";
console.info("groq cred:", g?.name, "keyPrefix:", gk.slice(0, 6), "len:", gk.length);
try {
  const t0 = Date.now();
  const out = await callText("groq", g!.model, gk, "Reply with OK.", "ping", 8);
  console.info("OK groq", g!.model, Date.now() - t0, "ms ->", out.slice(0, 40));
} catch (e) {
  const err = e as { kind?: string; httpStatus?: number; message?: string };
  console.info("FAIL groq", err.kind, err.httpStatus, err.message?.slice(0, 120));
}
process.exit(0);
