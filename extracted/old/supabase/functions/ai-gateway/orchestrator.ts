// منطق خالص و قابل‌آزمون درگاه AI — بدون وابستگی به Deno، Supabase یا SDK.
// همه‌ی دسترسی‌ها (چرخش، Vault، فراخوانی سرویس‌دهنده) از طریق Deps تزریق می‌شوند
// تا بتوان آن را با Mock آزمود (tests/ai-gateway-orchestrator.test.ts).
//
// اصول:
// • هیچ اجرای موازی: هر فراخوانی await می‌شود و حلقه‌ها کاملاً ترتیبی‌اند.
// • Cursor چرخش فقط در دیتابیس (ai_acquire_slot) — اینجا هیچ حالت داخلی نگه داشته نمی‌شود.
// • تعداد کلیدهای هر Pool ثابت نیست؛ تا وقتی ai_acquire_slot کلید تازه بدهد ادامه می‌دهیم
//   و با دیدن کلید تکراری (یعنی یک دور کامل) متوقف می‌شویم.

export type ReportStatus = "ok" | "rate_limited" | "auth_error" | "error";
export type FailureKind = "rate_limited" | "auth_error" | "network_error" | "upstream_error" | "content_error" | "config_error";

export class ProviderError extends Error {
  kind: FailureKind;
  httpStatus?: number;
  constructor(kind: FailureKind, message: string, httpStatus?: number) {
    super(message);
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

export interface Slot {
  credential_id: string;
  secret_id: string;
  provider: string;
  model: string;
}

export interface PoolRef {
  id: string;
  provider: string;
  model: string;
}

export interface LogEntry {
  pool_id: string;
  credential_id: string | null;
  model: string;
  status: "ok" | "error" | "rate_limited" | "auth_error";
  latency_ms: number;
  error_code: string | null;
}

export interface Deps {
  acquireSlot(poolId: string): Promise<Slot | null>;
  reportResult(credentialId: string, poolId: string, status: ReportStatus, error: string | null): Promise<void>;
  getSecret(secretId: string): Promise<string | null>;
  sleep(ms: number): Promise<void>;
  now(): number;
  log?(entry: LogEntry): Promise<void>;
  /** حداکثر تلاش مجدد برای خطای شبکه/۵xx روی همان کلید */
  maxRetries: number;
  /** محافظ ایمنی در برابر حلقه‌ی بی‌پایان در صورت رفتار غیرعادی دیتابیس (محدودیت تعداد کلید نیست) */
  safetyCap?: number;
}

/** دسته‌بندی پاسخ HTTP سرویس‌دهنده — خطای محتوایی هرگز RateLimit حساب نمی‌شود */
export function classifyHttp(status: number, body: string): FailureKind | null {
  if (status >= 200 && status < 300) return null;
  const b = body || "";
  if (status === 429 || /RESOURCE_EXHAUSTED|rate[_ ]?limit|quota exceeded|too many requests/i.test(b)) return "rate_limited";
  if (status === 401 || status === 403) return "auth_error";
  if (status === 400 && /API[_ ]?KEY[_ ]?INVALID|API key not valid|invalid api key|invalid_api_key/i.test(b)) return "auth_error";
  // مدل ناموجود = خطای پیکربندی Pool؛ کلید را غیرفعال نمی‌کنیم چون همان کلید در Poolهای دیگر سالم است
  if (status === 404) return "config_error";
  if (status === 408 || status >= 500) return "network_error";
  return "upstream_error";
}

export function reportStatusFor(kind: FailureKind): ReportStatus {
  if (kind === "rate_limited") return "rate_limited";
  if (kind === "auth_error") return "auth_error";
  return "error";
}

export type PoolOutcome<T> =
  | { ok: true; value: T; credentialId: string; model: string }
  | { ok: false; reason: "exhausted" | "config_error" | "content_error"; tried: number };

/**
 * اجرای یک کار روی یک Pool با چرخش دیتابیسی. هر کلید انتخاب‌شده نتیجه‌اش گزارش می‌شود.
 * attempt فقط یک‌بار در لحظه اجرا می‌شود (ترتیبی).
 */
export async function runOnPool<T>(
  deps: Deps,
  pool: PoolRef,
  attempt: (slot: Slot, apiKey: string) => Promise<T>
): Promise<PoolOutcome<T>> {
  const seen = new Set<string>();
  const cap = deps.safetyCap ?? 1000;
  let tried = 0;
  for (let i = 0; i < cap; i++) {
    const slot = await deps.acquireSlot(pool.id);
    if (!slot) return { ok: false, reason: "exhausted", tried };
    if (seen.has(slot.credential_id)) return { ok: false, reason: "exhausted", tried };
    seen.add(slot.credential_id);
    tried++;

    const apiKey = await deps.getSecret(slot.secret_id);
    if (!apiKey) {
      await deps.reportResult(slot.credential_id, pool.id, "error", "secret_missing");
      await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: "error", latency_ms: 0, error_code: "secret_missing" });
      continue;
    }

    let lastKind: FailureKind = "upstream_error";
    let lastMessage = "";
    const started = deps.now();
    for (let r = 0; r <= Math.max(0, deps.maxRetries); r++) {
      try {
        const value = await attempt(slot, apiKey);
        await deps.reportResult(slot.credential_id, pool.id, "ok", null);
        await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: "ok", latency_ms: deps.now() - started, error_code: null });
        return { ok: true, value, credentialId: slot.credential_id, model: slot.model };
      } catch (e) {
        const pe = e instanceof ProviderError ? e : new ProviderError("network_error", e instanceof Error ? e.message : "unknown");
        lastKind = pe.kind;
        lastMessage = pe.message;
        if (pe.kind !== "network_error") break; // فقط خطای موقت شبکه تلاش مجدد دارد
        if (r < deps.maxRetries) await deps.sleep(500 * 2 ** r);
      }
    }
    const latency = deps.now() - started;

    if (lastKind === "content_error") {
      // کلید سالم است؛ مشکل از محتوای پاسخ مدل است
      await deps.reportResult(slot.credential_id, pool.id, "ok", null);
      await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: "error", latency_ms: latency, error_code: "content_error" });
      return { ok: false, reason: "content_error", tried };
    }
    if (lastKind === "config_error") {
      await deps.reportResult(slot.credential_id, pool.id, "error", "model_not_found");
      await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: "error", latency_ms: latency, error_code: "config_error" });
      return { ok: false, reason: "config_error", tried };
    }
    const status = reportStatusFor(lastKind);
    await deps.reportResult(slot.credential_id, pool.id, status, safeError(lastKind, lastMessage));
    await deps.log?.({ pool_id: pool.id, credential_id: slot.credential_id, model: slot.model, status: status === "rate_limited" ? "rate_limited" : status === "auth_error" ? "auth_error" : "error", latency_ms: latency, error_code: lastKind });
    // ادامه با کلید بعدی همین Pool
  }
  return { ok: false, reason: "exhausted", tried };
}

/** پیام خطای امن (بدون هیچ بخشی از کلید یا محتوای درخواست) */
export function safeError(kind: FailureKind, message: string): string {
  const cleaned = (message || "").replace(/(AIza[0-9A-Za-z_-]{10,}|gsk_[0-9A-Za-z]{10,}|key=[^&\s]+|Bearer\s+\S+)/g, "[redacted]");
  return `${kind}${cleaned ? `: ${cleaned.slice(0, 160)}` : ""}`;
}

export type Strategy = "sequential_all" | "first_success";

export interface StepTrace {
  pool_id: string;
  model: string;
  status: "ok" | "exhausted" | "config_error" | "content_error";
}

export interface SubsystemResult {
  ok: boolean;
  text: string | null;
  steps: StepTrace[];
  /** true اگر حداقل یک مدل به‌دلیل نبود کلید سالم رد شد و هیچ مدلی موفق نشد → باید صف شود */
  needsQueue: boolean;
}

/**
 * اجرای ترتیبی مدل‌های یک زیرسیستم.
 * sequential_all: هر مدل درخواست + نتایج قبلی را می‌گیرد و پاسخ یکپارچه‌ی کامل می‌دهد؛
 *   خروجی نهایی = پاسخ آخرین مدل موفق (که نتایج قبلی را جمع‌بندی کرده است).
 * first_success: پس از اولین پاسخ معتبر متوقف می‌شود.
 */
export async function runSubsystem(
  deps: Deps,
  pools: PoolRef[],
  strategy: Strategy,
  buildPrompt: (previous: Array<{ model: string; text: string }>) => string,
  call: (slot: Slot, apiKey: string, prompt: string) => Promise<string>
): Promise<SubsystemResult> {
  const steps: StepTrace[] = [];
  const previous: Array<{ model: string; text: string }> = [];
  let exhaustedAny = false;
  for (const pool of pools) {
    const prompt = buildPrompt(previous);
    const out = await runOnPool(deps, pool, (slot, key) => call(slot, key, prompt));
    if (out.ok) {
      steps.push({ pool_id: pool.id, model: out.model, status: "ok" });
      previous.push({ model: out.model, text: String(out.value) });
      if (strategy === "first_success") break;
    } else {
      steps.push({ pool_id: pool.id, model: pool.model, status: out.reason });
      if (out.reason === "exhausted") exhaustedAny = true;
    }
  }
  if (previous.length === 0) return { ok: false, text: null, steps, needsQueue: exhaustedAny };
  return { ok: true, text: previous[previous.length - 1].text, steps, needsQueue: false };
}

/** ساخت پرامپت مرحله‌ای برای استراتژی sequential_all */
export function stagedPrompt(base: string, previous: Array<{ model: string; text: string }>): string {
  if (previous.length === 0) return base;
  const prior = previous
    .map((p, i) => `── ارزیابی مرحله‌ی ${i + 1} ──\n${p.text.slice(0, 6000)}`)
    .join("\n\n");
  return `${base}\n\n════ ارزیابی‌های مراحل قبلی (از مدل‌های دیگر) ════\n${prior}\n\n════ دستور این مرحله ════\nابتدا به‌طور مستقل درخواست را ارزیابی کن. سپس نقاط مشترک، اختلاف دیدگاه‌ها و خطاهای احتمالی ارزیابی‌های قبلی را بررسی کن. در پایان فقط یک پاسخ نهایی، یکپارچه، دقیق و قابل ارائه به کاربر بنویس (نه فهرست پاسخ‌های خام).`;
}

/** نگاشت شناسه‌های کوتاه به شناسه‌ی واقعی مدل؛ مقدار دیتابیس اولویت دارد */
export const LIVE_MODEL = "gemini-4-live";
const ALIASES: Record<string, string> = {
  "gemini-live": LIVE_MODEL,
  "gemini-4-live": LIVE_MODEL,
  "flash-lite": "gemini-3.5-flash-lite",
  "gemini-flash-lite": "gemini-3.5-flash-lite",
  "gpt-oss-120b": "openai/gpt-oss-120b",
  "gpt-oss-20b": "openai/gpt-oss-20b",
};
export function normalizeModel(model: string): string {
  const m = String(model || "").trim().replace(/^models\//, "");
  return ALIASES[m] ?? m;
}

/** ترتیب Poolها بر اساس execution_order دیتابیس (شناسه‌ی Pool یا شناسه/نام مدل) */
export function orderPools<P extends PoolRef>(pools: P[], executionOrder: unknown): P[] {
  const order = Array.isArray(executionOrder) ? executionOrder.map((x) => String(x)) : [];
  if (order.length === 0) return [...pools];
  const used = new Set<string>();
  const out: P[] = [];
  for (const key of order) {
    const nk = normalizeModel(key);
    const p = pools.find((x) => !used.has(x.id) && (x.id === key || normalizeModel(x.model) === nk));
    if (p) {
      used.add(p.id);
      out.push(p);
    }
  }
  // Poolهای فعالی که در execution_order نیامده‌اند اجرا نمی‌شوند (ادمین آن‌ها را از ترتیب حذف کرده است)
  return out;
}
