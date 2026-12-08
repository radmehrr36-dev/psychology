import { invokeFunction } from "./gateway";

/**
 * کلاینت درگاه AI. پرامپت سیستمی، انتخاب مدل، Pool و کلید فقط در سمت سرور (ai-gateway) انجام می‌شود؛
 * مرورگر فقط «نوع درخواست» مجاز و متن ورودی را می‌فرستد. هیچ کلیدی در فرانت‌اند نیست.
 */
export type AiPurpose = "dossier_summary" | "result_interpretation" | "growth_suggestion" | "pro_plan";

export interface AiInvokeResult {
  ok: boolean;
  text?: string;
  queued?: boolean;
  queueId?: string | null;
  error?: string;
  message?: string;
  steps?: Array<{ model: string; status: string }>;
}

interface InvokeOk {
  ok: boolean;
  text?: string;
  queued?: boolean;
  queue_id?: string | null;
  message?: string;
  steps?: Array<{ model: string; status: string }>;
}

export async function invokeAi(purpose: AiPurpose, input: string, opts?: { relationshipId?: string }): Promise<AiInvokeResult> {
  const text = input.trim();
  if (text.length < 2) return { ok: false, message: "متن درخواست کوتاه است." };
  const res = await invokeFunction<InvokeOk>("ai-gateway", {
    action: "invoke",
    purpose,
    input: text.slice(0, 8000),
    ...(opts?.relationshipId ? { relationship_id: opts.relationshipId } : {}),
  });
  if (!res.ok) return { ok: false, error: res.error, message: res.message, queued: res.error === "queued" };
  const d = res.data;
  if (d.queued) return { ok: false, queued: true, queueId: d.queue_id ?? null, message: d.message };
  return { ok: Boolean(d.ok), text: d.text, steps: d.steps, message: d.message };
}

/** بررسی نتیجه‌ی درخواستی که قبلاً در صف قرار گرفته بود (فقط مالک درخواست) */
export async function fetchQueuedResult(queueId: string): Promise<{ ok: boolean; status?: string; text?: string | null; message?: string }> {
  const res = await invokeFunction<{ ok: boolean; status: string; text: string | null }>("ai-gateway", { action: "queue_result", queue_id: queueId });
  if (!res.ok) return { ok: false, message: res.message };
  return { ok: true, status: res.data.status, text: res.data.text };
}

export interface LiveTokenResult {
  ok: boolean;
  token?: string;
  model?: string;
  apiVersion?: string;
  expiresAt?: string;
  queued?: boolean;
  message?: string;
}

/** دریافت توکن موقت و محدود Gemini Live (کلید اصلی هرگز به مرورگر نمی‌رسد) */
export async function requestLiveToken(voice: boolean): Promise<LiveTokenResult> {
  const res = await invokeFunction<{ ok: boolean; token: string; model: string; api_version: string; expires_at: string }>("ai-gateway", { action: "live_token", voice });
  if (!res.ok) return { ok: false, queued: res.error === "assistant_queued", message: res.message };
  return { ok: true, token: res.data.token, model: res.data.model, apiVersion: res.data.api_version, expiresAt: res.data.expires_at };
}

/* ───────── عملیات مدیریتی (مجوز در سرور بررسی می‌شود) ───────── */
export interface QueueRow {
  id: string;
  subsystem_key: string;
  status: string;
  attempts: number;
  last_error: string | null;
  next_run_at: string | null;
  created_at: string;
}

export async function adminQueueStatus(subsystem?: string) {
  const res = await invokeFunction<{ ok: boolean; queue: QueueRow[] }>("ai-gateway", { action: "queue_status", ...(subsystem ? { subsystem } : {}) });
  return res.ok ? { ok: true as const, queue: res.data.queue } : { ok: false as const, message: res.message, status: res.status };
}

export async function adminQueueAction(action: "queue_retry" | "queue_expire", id: string) {
  const res = await invokeFunction<{ ok: boolean }>("ai-gateway", { action, id });
  return res.ok ? { ok: true as const } : { ok: false as const, message: res.message };
}

export async function adminProcessQueue(max = 10) {
  const res = await invokeFunction<{ ok: boolean; summary: Record<string, number> }>("ai-gateway", { action: "process_queue", max });
  return res.ok ? { ok: true as const, summary: res.data.summary } : { ok: false as const, message: res.message };
}

export interface CredentialTestResult {
  ok: boolean;
  model?: string;
  latency_ms?: number;
  error_kind?: string;
  http_status?: number | null;
  message?: string;
}

export async function adminTestCredential(credentialId: string, poolId: string): Promise<CredentialTestResult> {
  const res = await invokeFunction<CredentialTestResult>("ai-gateway", { action: "test_credential", credential_id: credentialId, pool_id: poolId });
  return res.ok ? res.data : { ok: false, message: res.message };
}
