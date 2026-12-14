/**
 * کلاینت مرکزی ارتباط با بک‌اند مستقل آریاسازه.
 * تمام ارتباطات از این‌جا عبور می‌کند: Base URL، نشست کوکی، CSRF، Timeout،
 * Retry کنترل‌شده، مدیریت خطای احراز هویت و قطع ارتباط، و اعتبارسنجی پاسخ.
 * هیچ کلید محرمانه‌ای در این لایه وجود ندارد.
 */

export type ApiErrorCode =
  | "network" | "timeout" | "unauthenticated" | "forbidden" | "not_found"
  | "conflict" | "duplicate" | "rate_limited" | "validation" | "unavailable" | "error";

export interface ApiFailure {
  ok: false;
  status: number;
  error: ApiErrorCode | string;
  message: string;
  fields?: Record<string, string>;
}

export type ApiResult<T> = { ok: true; data: T; status: number } | ApiFailure;

const RAW_BASE = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/$/, "");
/** در توسعه، پیش‌فرض سرور محلی بک‌اند؛ در Production همان Origin (پشت Nginx) */
export const API_ORIGIN = RAW_BASE || (import.meta.env.DEV ? "http://127.0.0.1:8080" : "");
export const API_PREFIX = "/api/v1";
export const API_BASE = `${API_ORIGIN}${API_PREFIX}`;
export const apiConfigured = true;

const CSRF_COOKIE = "aria_csrf";
const CSRF_HEADER = "x-csrf-token";
const SESSION_FLAG = "aria_session";

let csrfToken: string | null = null;
let sessionToken: string | null = null;
let online = typeof navigator === "undefined" ? true : navigator.onLine;
const listeners = new Set<(event: AuthEvent) => void>();

export type AuthEvent = "SIGNED_IN" | "SIGNED_OUT" | "TOKEN_REFRESHED" | "USER_UPDATED" | "OFFLINE" | "ONLINE";

export function onApiAuthEvent(fn: (event: AuthEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitAuthEvent(event: AuthEvent): void {
  for (const fn of listeners) {
    try { fn(event); } catch { /* نادیده */ }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => { online = true; emitAuthEvent("ONLINE"); });
  window.addEventListener("offline", () => { online = false; emitAuthEvent("OFFLINE"); });
}

export const isOnline = () => online;

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function hasSessionCookie(): boolean {
  return Boolean(readCookie(SESSION_FLAG)) || Boolean(sessionToken);
}

function currentCsrf(): string | null {
  return csrfToken ?? readCookie(CSRF_COOKIE);
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
  signal?: AbortSignal;
  /** درخواست‌های خواندنی که می‌توانند در صورت تکرار، کش شوند */
  dedupeKey?: string;
  raw?: boolean;
}

const inflight = new Map<string, Promise<ApiResult<unknown>>>();

function normalizeError(status: number, payload: unknown): ApiFailure {
  const p = (payload ?? {}) as { error?: string; message?: string; fields?: Record<string, string> };
  const map: Record<number, string> = {
    401: "برای ادامه وارد حساب کاربری شوید.",
    403: "شما مجوز انجام این عملیات را ندارید.",
    404: "مورد درخواستی یافت نشد.",
    409: "این عملیات با وضعیت فعلی داده‌ها تداخل دارد.",
    413: "حجم داده‌ی ارسالی بیش از حد مجاز است.",
    429: "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد تلاش کنید.",
    503: "سرویس در حال حاضر در دسترس نیست.",
  };
  return {
    ok: false,
    status,
    error: p.error ?? (status === 401 ? "unauthenticated" : status === 403 ? "forbidden" : "error"),
    message: p.message ?? map[status] ?? "انجام عملیات ناموفق بود. لطفاً دوباره تلاش کنید.",
    fields: p.fields,
  };
}

const NETWORK_FAILURE: ApiFailure = {
  ok: false, status: 0, error: "network",
  message: "ارتباط با سرور برقرار نشد. اتصال اینترنت یا وضعیت سرور را بررسی کنید.",
};

const TIMEOUT_FAILURE: ApiFailure = {
  ok: false, status: 0, error: "timeout",
  message: "پاسخ‌گویی سرور بیش از حد طول کشید. دوباره تلاش کنید.",
};

/** ارسال درخواست با Timeout، Retry فقط روی خطای شبکه و حذف درخواست‌های تکراری هم‌زمان */
export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<ApiResult<T>> {
  const method = opts.method ?? "GET";
  const url = path.startsWith("http") ? path : `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
  const dedupeKey = opts.dedupeKey ?? (method === "GET" ? `GET:${url}` : null);

  if (dedupeKey) {
    const existing = inflight.get(dedupeKey);
    if (existing) return existing as Promise<ApiResult<T>>;
  }

  const run = (async (): Promise<ApiResult<T>> => {
    const maxRetries = opts.retries ?? (method === "GET" ? 2 : 0);
    let attempt = 0;
    for (;;) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? (method === "GET" ? 20_000 : 45_000));
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener("abort", onAbort);
      try {
        const headers: Record<string, string> = { Accept: "application/json" };
        if (opts.body !== undefined) headers["Content-Type"] = "application/json";
        const csrf = currentCsrf();
        if (csrf && method !== "GET") headers[CSRF_HEADER] = csrf;
        if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;

        const res = await fetch(url, {
          method,
          headers,
          credentials: "include",
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          signal: controller.signal,
        });

        const text = await res.text();
        let payload: unknown = null;
        if (text) {
          try { payload = JSON.parse(text); } catch { payload = { message: text.slice(0, 200) }; }
        }

        if (!res.ok) {
          const failure = normalizeError(res.status, payload);
          if (res.status === 401) emitAuthEvent("SIGNED_OUT");
          if (res.status >= 500 && attempt < maxRetries) {
            attempt += 1;
            await sleep(300 * 2 ** attempt);
            continue;
          }
          return failure;
        }
        online = true;
        return { ok: true, data: payload as T, status: res.status };
      } catch (e) {
        const aborted = (e as Error)?.name === "AbortError";
        if (aborted && opts.signal?.aborted) return { ok: false, status: 0, error: "error", message: "درخواست لغو شد." };
        if (attempt < maxRetries) {
          attempt += 1;
          await sleep(300 * 2 ** attempt);
          continue;
        }
        return aborted ? TIMEOUT_FAILURE : NETWORK_FAILURE;
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
      }
    }
  })();

  if (dedupeKey) {
    inflight.set(dedupeKey, run as Promise<ApiResult<unknown>>);
    void run.finally(() => inflight.delete(dedupeKey));
  }
  return run;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** پیام فارسی قابل‌نمایش برای هر خطا (بدون افشای جزئیات فنی) */
export function friendlyError(error: unknown): string {
  if (!error) return "انجام عملیات ناموفق بود. لطفاً دوباره تلاش کنید.";
  if (typeof error === "string") return error;
  const e = error as { message?: string; error?: string; code?: string };
  const raw = String(e.message ?? "");
  if (/[\u0600-\u06FF]/.test(raw)) return raw;
  if (e.error === "unauthenticated" || /JWT|token|session/i.test(raw)) return "نشست شما منقضی شده است. دوباره وارد شوید.";
  if (e.error === "forbidden" || /permission|42501/i.test(raw)) return "شما مجوز انجام این عملیات را ندارید.";
  if (e.error === "duplicate" || /duplicate|unique/i.test(raw)) return "این مقدار تکراری است. مقدار دیگری وارد کنید.";
  if (e.error === "network" || /Failed to fetch|NetworkError/i.test(raw)) return NETWORK_FAILURE.message;
  if (e.error === "timeout") return TIMEOUT_FAILURE.message;
  return raw || "انجام عملیات ناموفق بود. لطفاً دوباره تلاش کنید.";
}

export function websocketUrl(): string {
  const base = API_ORIGIN || (typeof window !== "undefined" ? window.location.origin : "");
  const url = new URL(base || "http://127.0.0.1:8080");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  url.search = sessionToken ? `?ticket=${encodeURIComponent(sessionToken)}` : "";
  return url.toString();
}
