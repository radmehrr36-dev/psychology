/**
 * موتور چرخش کلید، Retry، Circuit Breaker و اجرای ترتیبی مدل‌ها.
 * منطق خالص و بدون وابستگی به دیتابیس تا مستقیماً قابل تست باشد.
 */

export type ErrorKind = "rate_limited" | "auth_error" | "network_error" | "content_error" | "config_error" | "upstream_error";
export type ReportStatus = "ok" | ErrorKind;

export class ProviderError extends Error {
  constructor(public readonly kind: ErrorKind, message: string, public readonly httpStatus?: number) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface PoolRef { id: string; provider: string; model: string }
export interface Slot { credential_id: string; secret_id: string; provider: string; model: string }
export interface LogEntry { pool_id: string; credential_id: string; model: string; status: string; latency_ms: number; error_code: string | null }

export interface Deps {
  maxRetries: number;
  acquireSlot(poolId: string): Promise<Slot | null>;
  reportResult(credentialId: string, poolId: string, status: ReportStatus, error: string | null): Promise<void>;
  getSecret(secretId: string): Promise<string | null>;
  sleep(ms: number): Promise<void>;
  now(): number;
  log?(entry: LogEntry): Promise<void>;
}

export type Strategy = "sequential_all" | "first_success";

const MODEL_ALIASES: Record<string, string> = {
  "gemini-live": "gemini-4-live",
  "flash-lite": "gemini-3.5-flash-lite",
  "gemini-flash-lite": "gemini-3.5-flash-lite",
  "flash": "gemini-3.5-flash",
  "gemini-flash": "gemini-3.5-flash",
  "gpt-oss-120b": "openai/gpt-oss-120b",
  "gpt-oss-20b": "openai/gpt-oss-20b",
};

export function normalizeModel(model: string): string {
  const m = String(model ?? "").trim();
  return MODEL_ALIASES[m] ?? m;
}

export function classifyHttp(status: number, body: string): ErrorKind | null {
  if (status >= 200 && status < 300) return null;
  if (status === 429) return "rate_limited";
  if (status === 401) return "auth_error";
  if (status === 403) {
    // ۴۰۳ همیشه یعنی «کلید نامعتبر» نیست؛ محدودیت جغرافیایی/شبکه هم ۴۰۳ می‌دهد
    // (اغلب با صفحه‌ی HTML یا پیام Forbidden). این حالت نباید کلید را برای همیشه
    // غیرفعال کند، وگرنه یک قطعی VPN تمام استخر را از کار می‌اندازد.
    if (/<!doctype html|<html|forbidden(!!1)?\b|not supported in your (country|region)|location is not supported|territory/i.test(body)) {
      return "upstream_error";
    }
    return "auth_error";
  }
  if (status === 404) return "config_error";
  if (status === 400) return /safety|blocked|invalid/i.test(body) ? "upstream_error" : "config_error";
  if (status >= 500) return "upstream_error";
  return "upstream_error";
}

const SECRET_RE = /(AIza[0-9A-Za-z_-]{8,}|gsk_[0-9A-Za-z_-]{8,}|sk-[0-9A-Za-z_-]{8,}|key=[^\s&]+)/gi;
export function safeError(kind: string, message: string): string {
  const clean = String(message).replace(SECRET_RE, "[محرمانه]");
  const map: Record<string, string> = {
    rate_limited: "سقف درخواست این کلید پر شده است.",
    auth_error: "کلید این سرویس معتبر نیست.",
    network_error: "ارتباط با سرویس‌دهنده برقرار نشد.",
    content_error: "پاسخ معتبری تولید نشد.",
    config_error: "پیکربندی مدل نادرست است.",
    upstream_error: "سرویس‌دهنده خطای موقت برگرداند.",
  };
  return `${map[kind] ?? "خطای سرویس"} (${clean.slice(0, 80)})`;
}

/** ترتیب Poolها بر اساس execution_order ذخیره‌شده در تنظیمات */
export function orderPools(pools: PoolRef[], order: unknown): PoolRef[] {
  const list = Array.isArray(order) ? order.map((x) => normalizeModel(String(x))) : [];
  if (list.length === 0) return pools;
  const rank = (p: PoolRef) => {
    const i = list.indexOf(normalizeModel(p.model));
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return pools.filter((p) => rank(p) !== Number.MAX_SAFE_INTEGER).sort((a, b) => rank(a) - rank(b));
}

export function stagedPrompt(base: string, previous: string[]): string {
  if (previous.length === 0) return base;
  return `${base}\n\nپاسخ‌های مراحل قبل (برای بازبینی و تکمیل):\n${previous.map((p, i) => `مرحله ${i + 1}: ${p}`).join("\n\n")}`;
}

export type PoolResult<T> = { ok: true; value: T } | { ok: false; reason: string; tried: number };

/** اجرا روی یک Pool با چرخش کلیدها و Retry محدود روی خطای شبکه */
export async function runOnPool<T>(deps: Deps, pool: PoolRef, fn: (slot: Slot, apiKey: string) => Promise<T>): Promise<PoolResult<T>> {
  const seen = new Set<string>();
  let tried = 0;
  let lastReason = "no_available_key";

  for (;;) {
    const slot = await deps.acquireSlot(pool.id);
    if (!slot) break;
    // یک دور کامل روی کلیدهای سالم زده شده است
    if (seen.has(slot.credential_id)) break;
    seen.add(slot.credential_id);
    tried += 1;

    const key = await deps.getSecret(slot.secret_id);
    if (!key) {
      await deps.reportResult(slot.credential_id, pool.id, "config_error", "secret_missing");
      lastReason = "secret_missing";
      continue;
    }

    let networkAttempts = 0;
    for (;;) {
      const started = deps.now();
      try {
        const value = await fn(slot, key);
        await deps.reportResult(slot.credential_id, pool.id, "ok", null);
        await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: "ok", latency_ms: deps.now() - started, error_code: null });
        return { ok: true, value };
      } catch (e) {
        const pe = e instanceof ProviderError ? e : new ProviderError("upstream_error", e instanceof Error ? e.message : "unknown");
        await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: pe.kind, latency_ms: deps.now() - started, error_code: pe.kind });
        if (pe.kind === "network_error" && networkAttempts < deps.maxRetries) {
          networkAttempts += 1;
          await deps.sleep(Math.min(250 * 2 ** networkAttempts, 2000));
          continue;
        }
        await deps.reportResult(slot.credential_id, pool.id, pe.kind, safeError(pe.kind, pe.message));
        lastReason = pe.kind;
        break;
      }
    }
  }
  return { ok: false, reason: lastReason, tried };
}

export interface SubsystemResult {
  ok: boolean;
  text: string;
  steps: Array<{ model: string; status: string }>;
  needsQueue: boolean;
}

/** اجرای ترتیبی چند مدل؛ هرگز موازی اجرا نمی‌شود */
export async function runSubsystem(
  deps: Deps,
  pools: PoolRef[],
  strategy: Strategy,
  buildPrompt: (previous: string[]) => string,
  call: (slot: Slot, apiKey: string, prompt: string) => Promise<string>
): Promise<SubsystemResult> {
  const steps: Array<{ model: string; status: string }> = [];
  const previous: string[] = [];
  let last = "";

  for (const pool of pools) {
    const prompt = buildPrompt(previous);
    const res = await runOnPool(deps, pool, (slot, key) => call(slot, key, prompt));
    if (res.ok) {
      steps.push({ model: pool.model, status: "ok" });
      last = res.value;
      if (strategy === "first_success") return { ok: true, text: last, steps, needsQueue: false };
      previous.push(res.value);
    } else {
      steps.push({ model: pool.model, status: res.reason === "no_available_key" || res.reason === "rate_limited" ? "exhausted" : res.reason });
    }
  }
  if (last) return { ok: true, text: last, steps, needsQueue: false };
  return { ok: false, text: "", steps, needsQueue: true };
}
