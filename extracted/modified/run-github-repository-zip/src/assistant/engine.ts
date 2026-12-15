import { canRoleExecute, getActionContract, type ActionContract } from "./registry";
import { resolveIntent, type Intent } from "./intents";
import { UUID_RE } from "./proTools";
import type { ActionErrorKind, Card, PageContext, PathDraftState, ToolOutput } from "./types";

/**
 * موتور مرکزی برنامه‌ریزی و اجرای درخواست‌های دستیار:
 * User Message → Role Detection → Current Page Context → Intent Resolution →
 * Capability Validation → Action Planning → Confirmation if Required →
 * Deterministic Executor or AI Tool → Result Verification → User Feedback
 */

const SECRET_RE = /(AIza[0-9A-Za-z_-]{10,}|gsk_[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(api[_-]?key|token|secret|password)\s*[:=]\s*\S+)/gi;

/** پاک‌سازی پیام خطا از هرگونه کلید/توکن احتمالی */
export function redactSecrets(msg: string): string {
  return msg.replace(SECRET_RE, "[محرمانه]");
}

/** دسته‌بندی استاندارد خطاها به پیام فارسی قابل‌فهم */
export function classifyError(err: unknown): { kind: ActionErrorKind; message: string } {
  const raw = redactSecrets(err instanceof Error ? err.message : typeof err === "string" ? err : "").trim();
  const hasFa = /[\u0600-\u06FF]/.test(raw);

  if (/timeout|timed?\s*out|مهلت زمانی/i.test(raw)) {
    return { kind: "timeout", message: hasFa ? raw : "پاسخ‌گویی سرویس بیش از حد طول کشید. لطفاً کمی بعد دوباره تلاش کنید." };
  }
  if (/Failed to fetch|NetworkError|network|ECONN|ارتباط با سرور|اتصال به پایگاه داده/i.test(raw)) {
    return { kind: "network", message: hasFa ? raw : "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کرده و دوباره تلاش کنید." };
  }
  if (/JWT|unauthenticated|unauthorized|401|نشست شما|وارد حساب/i.test(raw)) {
    return { kind: "auth", message: hasFa ? raw : "نشست شما منقضی شده یا وارد حساب نشده‌اید. لطفاً دوباره وارد شوید." };
  }
  if (/42501|permission denied|row-level security|forbidden|مجوز|دسترسی مجاز نیست|فقط روان‌شناسان/i.test(raw)) {
    return { kind: "permission", message: hasFa ? raw : "شما مجوز انجام این عملیات را ندارید." };
  }
  if (/P0002|not_found|یافت نشد|وجود ندارد/i.test(raw)) {
    return { kind: "not_found", message: hasFa ? raw : "اطلاعات یا مورد درخواستی یافت نشد." };
  }
  if (/duplicate|unique|23505|تکراری|قبلاً انجام شده|در حال اجرا/i.test(raw)) {
    return { kind: "duplicate", message: hasFa ? raw : "این عملیات تکراری است یا هم‌اکنون در حال انجام است." };
  }
  if (/تداخل|overlap|conflict|23P01/i.test(raw)) {
    return { kind: "validation", message: hasFa ? raw : "این زمان با جلسه‌ی دیگری تداخل دارد." };
  }
  if (/22023|23514|نامعتبر|حداقل|قالب/i.test(raw)) {
    return { kind: "validation", message: hasFa ? raw : "ورودی‌های عملیات معتبر نیستند." };
  }
  if (/quota|ai_failed|no_valid_response|subsystem_disabled|هوش مصنوعی|سهمیه|صف/i.test(raw)) {
    return { kind: "ai_error", message: hasFa ? raw : "سرویس هوش مصنوعی در حال حاضر پاسخ معتبری برنگرداند." };
  }
  if (/storage|bucket|ذخیره/i.test(raw)) {
    return { kind: "storage", message: hasFa ? raw : "ذخیره‌سازی اطلاعات با خطا روبه‌رو شد." };
  }
  if (/rpc|function|schema cache|42P01|42883/i.test(raw)) {
    return { kind: "rpc", message: hasFa ? raw : "اجرای سرویس پایگاه داده با خطا روبه‌رو شد." };
  }
  if (hasFa) return { kind: "unknown", message: raw };
  return { kind: "unknown", message: "انجام عملیات ناموفق بود. لطفاً دوباره تلاش کنید." };
}

/** اجرای Promise با سقف زمان برای جلوگیری از آویزان‌ماندن رابط کاربری */
export async function withTimeout<T>(promise: Promise<T>, ms: number, label = "عملیات"): Promise<T> {
  if (ms <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`مهلت زمانی ${label} به پایان رسید. لطفاً دوباره تلاش کنید.`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** ساخت کلید پایدار برای جلوگیری از اجرای تکراری عملیات تغییردهنده داده */
export function canonicalKey(tool: string, args: Record<string, unknown>, scope = ""): string {
  const sorted = Object.keys(args)
    .sort()
    .reduce<Record<string, unknown>>((acc, k) => {
      // برچسب‌های صرفاً نمایشی در کلید تأثیر ندارند
      if (k === "client_name" || k === "session_label" || k === "title") return acc;
      acc[k] = args[k];
      return acc;
    }, {});
  return `${scope}::${tool}::${JSON.stringify(sorted)}`;
}

/** محافظ Idempotency برای عملیات حساس و غیرتکرارپذیر */
export class IdempotencyGuard {
  private inFlight = new Set<string>();
  private completed = new Map<string, number>();

  constructor(private readonly windowMs = 15_000) {}

  private prune(now: number) {
    for (const [k, at] of this.completed.entries()) {
      if (now - at > this.windowMs) this.completed.delete(k);
    }
  }

  acquire(key: string, now = Date.now()): { ok: true } | { ok: false; reason: "in_flight" | "recently_completed" } {
    this.prune(now);
    if (this.inFlight.has(key)) return { ok: false, reason: "in_flight" };
    if (this.completed.has(key)) return { ok: false, reason: "recently_completed" };
    this.inFlight.add(key);
    return { ok: true };
  }

  complete(key: string, succeeded: boolean, now = Date.now()) {
    this.inFlight.delete(key);
    if (succeeded) this.completed.set(key, now);
  }

  reset() {
    this.inFlight.clear();
    this.completed.clear();
  }
}

/** اعتبارسنجی ورودی‌های ابزار طبق قرارداد رجیستری */
export function validateActionArgs(contract: ActionContract, args: Record<string, unknown>): string | null {
  for (const field of contract.inputs) {
    const val = args[field.name];
    const missing = val === undefined || val === null || (typeof val === "string" && val.trim() === "");
    if (missing) {
      if (field.required) return `فیلد الزامی «${field.description}» وارد نشده است.`;
      continue;
    }
    switch (field.type) {
      case "string":
        if (typeof val !== "string") return `مقدار «${field.description}» باید متن باشد.`;
        if (field.minLength !== undefined && val.trim().length < field.minLength) return `«${field.description}» کوتاه‌تر از حد مجاز است.`;
        if (field.maxLength !== undefined && val.length > field.maxLength) return `«${field.description}» طولانی‌تر از حد مجاز است.`;
        break;
      case "uuid":
        if (typeof val !== "string" || !UUID_RE.test(val.trim())) return `شناسه‌ی «${field.description}» نامعتبر است.`;
        break;
      case "number":
        if (typeof val !== "number" || !Number.isFinite(val)) return `مقدار «${field.description}» باید عدد معتبر باشد.`;
        break;
      case "boolean":
        if (typeof val !== "boolean") return `مقدار «${field.description}» نامعتبر است.`;
        break;
      case "iso_date":
        if (typeof val !== "string" || Number.isNaN(new Date(val).getTime())) return `زمان «${field.description}» معتبر نیست.`;
        break;
      case "enum":
        if (typeof val !== "string" || (field.enumValues && !field.enumValues.includes(val))) {
          return `مقدار «${field.description}» مجاز نیست.`;
        }
        break;
      case "string[]":
        if (!Array.isArray(val) || !val.every((x) => typeof x === "string")) return `«${field.description}» باید فهرستی از متن باشد.`;
        break;
      case "object":
        if (typeof val !== "object" || Array.isArray(val)) return `«${field.description}» باید یک ساختار معتبر باشد.`;
        break;
    }
  }
  return null;
}

export type ExecutionPlan =
  | { kind: "execute"; intent: Intent; contract: ActionContract }
  | { kind: "confirm"; intent: Intent; contract: ActionContract; idempotencyKey: string }
  | { kind: "clarify"; question: string; card?: Card }
  | { kind: "deny"; message: string; code: ActionErrorKind }
  | { kind: "delegate_ai"; text: string };

/** تبدیل پیام طبیعی کاربر به برنامه‌ی اجرایی قابل راستی‌آزمایی */
export function planRequest(
  text: string,
  ctx: PageContext,
  opts?: { activeDraft?: PathDraftState | null }
): ExecutionPlan {
  const q = text.trim();
  if (!q) return { kind: "clarify", question: "لطفاً درخواست خود را بنویسید." };

  const resolved = resolveIntent(q, ctx, { hasActiveDraft: Boolean(opts?.activeDraft), activeDraft: opts?.activeDraft ?? null });
  if (resolved.kind === "none") return { kind: "delegate_ai", text: q };
  if (resolved.kind === "clarify") return { kind: "clarify", question: resolved.question, card: resolved.card };

  return planToolCall(resolved.tool, resolved.args, ctx, { fromModel: false, activeDraft: opts?.activeDraft ?? null });
}

/** برنامه‌ریزی یک فراخوانی ابزار (از Intent، دکمه‌ی UI یا مدل AI) */
export function planToolCall(
  tool: string,
  args: Record<string, unknown>,
  ctx: PageContext,
  opts?: { fromModel?: boolean; activeDraft?: PathDraftState | null }
): ExecutionPlan {
  const auth = canRoleExecute(tool, ctx.role, ctx.proVerified);
  if (!auth.allowed) {
    return { kind: "deny", message: auth.reason ?? "اجرای این عملیات مجاز نیست.", code: auth.code ?? "permission" };
  }
  const contract = getActionContract(tool)!;

  // پیش‌شرط مراجع انتخاب‌شده (هرگز حدس زده نمی‌شود)
  if (contract.requiresSelectedClient && !args.relationship_id && !ctx.selectedClient) {
    return {
      kind: "clarify",
      question: "برای انجام این کار ابتدا مراجع موردنظر را انتخاب کنید یا نام او را بگویید.",
      card: {
        kind: "info",
        tone: "warn",
        text: "هنوز مراجعی انتخاب نشده است؛ برای جلوگیری از اشتباه، مراجع را حدس نمی‌زنم.",
        actions: [{ label: "نمایش مراجعان فعال", tool: "list_pro_clients", args: { status: "active" }, variant: "primary" }],
      },
    };
  }

  // پیش‌شرط پیش‌نویس برای ذخیره/انتشار بدون path_id
  if (tool === "save_improvement_path_draft" && !opts?.activeDraft) {
    return { kind: "clarify", question: "پیش‌نویس فعالی برای ذخیره وجود ندارد. ابتدا یک برنامه بهبود طراحی کنید." };
  }
  if (tool === "publish_improvement_path" && !args.path_id && !opts?.activeDraft) {
    return { kind: "clarify", question: "مسیر یا پیش‌نویسی برای انتشار انتخاب نشده است. ابتدا یک برنامه طراحی یا از پرونده مراجع انتخاب کنید." };
  }

  const valErr = validateActionArgs(contract, args);
  if (valErr) {
    return { kind: "deny", message: valErr, code: "validation" };
  }

  const needsConfirm = contract.requiresConfirmation || (Boolean(opts?.fromModel) && Boolean(contract.requiresConfirmationFromModel));
  const intent: Intent = { tool, args };
  if (needsConfirm) {
    return { kind: "confirm", intent, contract, idempotencyKey: canonicalKey(tool, args, "confirm") };
  }
  return { kind: "execute", intent, contract };
}

export interface ExecutionResult {
  ok: boolean;
  output?: ToolOutput;
  error?: { kind: ActionErrorKind; message: string };
}

/**
 * اجرای نهایی یک عملیات با:
 * - بررسی مجدد مجوز و اعتبارسنجی ورودی
 * - محافظ Idempotency برای عملیات غیرتکرارپذیر
 * - Timeout
 * - راستی‌آزمایی نتیجه (صرف ارسال درخواست به‌عنوان موفقیت گزارش نمی‌شود)
 */
export async function executeAction(params: {
  tool: string;
  args: Record<string, unknown>;
  ctx: PageContext;
  guard: IdempotencyGuard;
  runner: (tool: string, args: Record<string, unknown>) => Promise<ToolOutput>;
  idempotencyScope?: string;
  timeoutMs?: number;
  now?: () => number;
}): Promise<ExecutionResult> {
  const { tool, args, ctx, guard, runner } = params;
  const auth = canRoleExecute(tool, ctx.role, ctx.proVerified);
  if (!auth.allowed) {
    return { ok: false, error: { kind: auth.code ?? "permission", message: auth.reason ?? "اجرای این عملیات مجاز نیست." } };
  }
  const contract = getActionContract(tool)!;
  const valErr = validateActionArgs(contract, args);
  if (valErr) {
    return { ok: false, error: { kind: "validation", message: valErr } };
  }

  const key = !contract.idempotent ? canonicalKey(tool, args, params.idempotencyScope ?? "exec") : null;
  if (key) {
    const acq = guard.acquire(key, params.now?.());
    if (!acq.ok) {
      return {
        ok: false,
        error: {
          kind: "duplicate",
          message: acq.reason === "in_flight" ? "این عملیات هم‌اکنون در حال اجراست؛ لطفاً صبر کنید." : "این عملیات لحظاتی پیش انجام شده است؛ برای جلوگیری از تکرار دوباره اجرا نشد.",
        },
      };
    }
  }

  const ms = params.timeoutMs ?? (contract.category === "ai" ? 60_000 : 25_000);
  try {
    const output = await withTimeout(runner(tool, args), ms, contract.titleFa);
    const verifiedOk = output.data?.ok !== false;
    if (key) guard.complete(key, verifiedOk, params.now?.());
    return { ok: verifiedOk, output };
  } catch (e) {
    if (key) guard.complete(key, false, params.now?.());
    return { ok: false, error: classifyError(e) };
  }
}
