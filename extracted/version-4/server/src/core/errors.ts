/** خطاهای استاندارد API با پیام فارسی و بدون افشای جزئیات داخلی */
export type ErrorCode =
  | "bad_request" | "validation" | "unauthenticated" | "forbidden" | "not_found"
  | "conflict" | "duplicate" | "rate_limited" | "payload_too_large" | "unavailable"
  | "queued" | "upstream_error" | "internal_error";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400, validation: 422, unauthenticated: 401, forbidden: 403, not_found: 404,
  conflict: 409, duplicate: 409, rate_limited: 429, payload_too_large: 413,
  unavailable: 503, queued: 202, upstream_error: 502, internal_error: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly meta?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, opts?: { fields?: Record<string, string>; meta?: Record<string, unknown> }) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.fields = opts?.fields;
    this.meta = opts?.meta;
  }
}

export const badRequest = (m: string, fields?: Record<string, string>) => new AppError("bad_request", m, { fields });
export const invalid = (m: string, fields?: Record<string, string>) => new AppError("validation", m, { fields });
export const unauthenticated = (m = "برای ادامه وارد حساب کاربری شوید.") => new AppError("unauthenticated", m);
export const forbidden = (m = "شما مجوز انجام این عملیات را ندارید.") => new AppError("forbidden", m);
export const notFound = (m = "مورد درخواستی یافت نشد.") => new AppError("not_found", m);
export const conflict = (m: string) => new AppError("conflict", m);
export const rateLimited = (m = "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد تلاش کنید.") => new AppError("rate_limited", m);
export const unavailable = (m = "این سرویس در حال حاضر در دسترس نیست.") => new AppError("unavailable", m);

const SECRET_RE = /(AIza[0-9A-Za-z_-]{8,}|gsk_[0-9A-Za-z_-]{8,}|sk-[0-9A-Za-z_-]{8,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?:password|secret|api[_-]?key|token)\s*[:=]\s*\S+)/gi;

export function redact(input: string): string {
  return input.replace(SECRET_RE, "[محرمانه]");
}

/** تبدیل خطای MySQL به پیام قابل‌فهم بدون افشای ساختار */
export function fromDatabaseError(e: unknown): AppError {
  const err = e as { code?: string; errno?: number; message?: string };
  switch (err?.code) {
    case "ER_DUP_ENTRY":
      return new AppError("duplicate", "این مقدار قبلاً ثبت شده است. مقدار دیگری وارد کنید.");
    case "ER_NO_REFERENCED_ROW_2":
    case "ER_ROW_IS_REFERENCED_2":
      return conflict("این رکورد به داده‌های دیگری وابسته است و قابل تغییر یا حذف نیست.");
    case "ER_LOCK_DEADLOCK":
    case "ER_LOCK_WAIT_TIMEOUT":
      return conflict("عملیات هم‌زمان دیگری در حال انجام است. دوباره تلاش کنید.");
    case "ER_DATA_TOO_LONG":
      return invalid("مقدار واردشده طولانی‌تر از حد مجاز است.");
    case "ER_BAD_NULL_ERROR":
      return invalid("فیلدهای الزامی کامل نشده‌اند.");
    case "ECONNREFUSED":
    case "PROTOCOL_CONNECTION_LOST":
      return unavailable("ارتباط با پایگاه داده برقرار نشد.");
    default:
      return new AppError("internal_error", "انجام عملیات ناموفق بود. لطفاً دوباره تلاش کنید.");
  }
}

export function errorBody(e: unknown): { status: number; body: Record<string, unknown> } {
  if (e instanceof AppError) {
    return { status: e.status, body: { ok: false, error: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}), ...(e.meta ?? {}) } };
  }
  // خطاهای داخلی Fastify (بدنه نامعتبر، حجم زیاد، JSON خراب)
  const fe = e as { statusCode?: number; code?: string };
  if (fe?.statusCode === 400 || fe?.code === "FST_ERR_CTP_INVALID_JSON" || fe?.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") {
    return { status: 400, body: { ok: false, error: "bad_request", message: "بدنه‌ی درخواست نامعتبر است." } };
  }
  if (fe?.statusCode === 413 || fe?.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
    return { status: 413, body: { ok: false, error: "payload_too_large", message: "حجم داده‌ی ارسالی بیش از حد مجاز است." } };
  }
  if (fe?.statusCode === 429) {
    return { status: 429, body: { ok: false, error: "rate_limited", message: "تعداد درخواست‌ها بیش از حد مجاز است." } };
  }
  const dbErr = fromDatabaseError(e);
  return { status: dbErr.status, body: { ok: false, error: dbErr.code, message: dbErr.message } };
}
