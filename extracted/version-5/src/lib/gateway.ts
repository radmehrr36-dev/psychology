import { apiRequest, setCsrfToken, setSessionToken, type ApiResult } from "./api/client";
import { invalidateSessionCache } from "./backend";

/**
 * درگاه ارتباط با سرویس‌های بک‌اند مستقل.
 * جایگزین مستقیم Edge Functionهای سرور اختصاصی شده است: auth-gateway، ai-gateway، support-ai و admin
 * همگی روی سرور اختصاصی (Fastify) اجرا می‌شوند.
 */

export interface GatewayFailure {
  ok: false;
  status: number;
  error: string;
  message: string;
  fields?: Record<string, string>;
}

export type GatewayResult<T> = { ok: true; data: T } | GatewayFailure;

export interface ChallengeInfo {
  challenge: string;
  expiresIn: number;
  resendAfter: number;
}

interface AuthRegisterBody {
  action: "register";
  kind?: "user" | "psychologist" | "support_specialist";
  fullName?: string;
  email?: string;
  phone?: string;
  username?: string;
  password?: string;
}

/** مسیرهای اختصاصی احراز هویت؛ سایر اکشن‌ها به درگاه سرویس مربوطه می‌روند */
async function authGateway<T>(body: Record<string, unknown>): Promise<GatewayResult<T> | null> {
  const action = String(body.action ?? "");

  if (action === "register") {
    const b = body as unknown as AuthRegisterBody;
    const res = await apiRequest<{ ok: boolean; challenge: ChallengeInfo }>("/auth/register", {
      method: "POST",
      body: { kind: b.kind ?? "user", fullName: b.fullName, email: b.email, phone: b.phone, username: b.username, password: b.password },
    });
    return res.ok
      ? { ok: true, data: res.data.challenge as unknown as T }
      : { ok: false, status: res.status, error: String(res.error), message: res.message, fields: res.fields };
  }

  if (action === "verify") {
    const res = await apiRequest<{ ok: boolean; user: Record<string, unknown>; csrf_token: string; session_token: string }>("/auth/verify", {
      method: "POST",
      body: { challenge: body.challenge, code: body.code, purpose: body.purpose ?? "register" },
    });
    if (!res.ok) return { ok: false, status: res.status, error: String(res.error), message: res.message, fields: res.fields };
    setCsrfToken(res.data.csrf_token);
    setSessionToken(res.data.session_token);
    invalidateSessionCache();
    return { ok: true, data: { ok: true, session: { access_token: res.data.session_token, refresh_token: "", user: res.data.user }, accountKind: res.data.user?.account_kind, accountStatus: res.data.user?.account_status } as unknown as T };
  }

  if (action === "resend") {
    const res = await apiRequest<ChallengeInfo>("/auth/resend", { method: "POST", body: { challenge: body.challenge } });
    return res.ok
      ? { ok: true, data: res.data as unknown as T }
      : { ok: false, status: res.status, error: String(res.error), message: res.message };
  }

  if (action === "login") {
    const res = await apiRequest<{ ok: boolean; user?: Record<string, unknown>; csrf_token?: string; session_token?: string; needsVerification?: boolean; challenge?: string; expiresIn?: number; resendAfter?: number }>(
      "/auth/login",
      { method: "POST", body: { identifier: body.identifier, password: body.password } }
    );
    if (!res.ok) return { ok: false, status: res.status, error: String(res.error), message: res.message, fields: res.fields };
    if (res.data.needsVerification) {
      const ch = res.data.challenge as unknown as { challenge?: string; expiresIn?: number; resendAfter?: number } | string | undefined;
      const challenge = typeof ch === "string"
        ? { challenge: ch, expiresIn: 120, resendAfter: 45 }
        : { challenge: String(ch?.challenge ?? ""), expiresIn: ch?.expiresIn ?? 120, resendAfter: ch?.resendAfter ?? 45 };
      return { ok: true, data: { needsVerification: true, challenge, purpose: "login" } as unknown as T };
    }
    setCsrfToken(res.data.csrf_token ?? null);
    setSessionToken(res.data.session_token ?? null);
    return {
      ok: true,
      data: { session: { access_token: res.data.session_token, refresh_token: "", user: res.data.user }, accountKind: res.data.user?.account_kind, accountStatus: res.data.user?.account_status } as unknown as T,
    };
  }

  if (action === "session_status") {
    const res = await apiRequest<{ ok: boolean; phoneVerificationRequired: boolean }>("/auth/session-status");
    return res.ok
      ? { ok: true, data: { ok: true, phoneVerificationRequired: res.data.phoneVerificationRequired } as unknown as T }
      : { ok: false, status: res.status, error: String(res.error), message: res.message };
  }

  if (action === "reset_request") {
    const res = await apiRequest<{ ok: boolean; challenge?: string; expiresIn?: number; resendAfter?: number }>("/auth/password/reset-request", { method: "POST", body: { email: body.email } });
    return res.ok ? { ok: true, data: res.data as unknown as T } : { ok: false, status: res.status, error: String(res.error), message: res.message };
  }

  if (action === "reset_confirm") {
    const res = await apiRequest<{ ok: boolean }>("/auth/password/reset", { method: "POST", body: { challenge: body.challenge, code: body.code, password: body.password } });
    return res.ok ? { ok: true, data: res.data as unknown as T } : { ok: false, status: res.status, error: String(res.error), message: res.message };
  }

  return null;
}

export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<GatewayResult<T>> {
  if (name === "auth-gateway") {
    const handled = await authGateway<T>(body);
    if (handled) return handled;
  }

  const path = name === "auth-gateway" ? "/functions/auth-gateway" : `/functions/${encodeURIComponent(name)}`;
  const res: ApiResult<T> = await apiRequest<T>(path, { method: "POST", body, timeoutMs: name === "ai-gateway" ? 90_000 : 30_000 });
  if (!res.ok) {
    return { ok: false, status: res.status, error: String(res.error), message: res.message, fields: res.fields };
  }
  return { ok: true, data: res.data };
}
