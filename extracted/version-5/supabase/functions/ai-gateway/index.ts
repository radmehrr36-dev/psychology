// Supabase Edge Function: ai-gateway
// ─────────────────────────────────────────────────────────────────────────────
// درگاه امن و ترتیبی سه زیرسیستم هوش مصنوعی آریاسازه:
//   assistant      → فقط Gemini Live (gemini-4-live) از طریق توکن موقت؛ بدون هیچ مدل جایگزین
//   test_interpret → Flash-Lite / GPT-OSS-120B / GPT-OSS-20B طبق execution_order و execution_strategy
//   ai_counsel     → همان خانواده‌ها با Pool و چرخش مستقل
//
// ⚠️ این فایل فقط سورس است و توسط مسئول پروژه Deploy می‌شود:
//     supabase functions deploy ai-gateway
// متغیرهای محیطی لازم (Secrets تابع؛ توسط مسئول پروژه):
//     SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY  (پیش‌فرض Supabase)
//     ALLOWED_ORIGINS        فهرست Originهای مجاز با کاما (مثال: https://ariasaze.ir,https://www.ariasaze.ir)
//     GEMINI_LIVE_API_VERSION  اختیاری؛ پیش‌فرض v1alpha (هماهنگ با @google/genai برای توکن موقت)
// کلیدهای سرویس‌دهنده فقط در Supabase Vault هستند و با ai_get_secret (فقط service_role) خوانده می‌شوند.
//
// عملیات:
//   invoke            { subsystem: test_interpret|ai_counsel, purpose, input, relationship_id? }   ← کاربر وارد شده
//   live_token        { voice?: boolean }                                                          ← کاربر وارد شده
//   queue_result      { queue_id }                                                                 ← مالک درخواست
//   queue_status      { subsystem? }                         ← has_permission(settings, read)
//   test_credential   { credential_id, pool_id }             ← has_permission(settings, api)
//   queue_retry       { id }   queue_expire { id }           ← has_permission(settings, api)
//   process_queue     { max? }                               ← has_permission(settings, api)
// ─────────────────────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { GoogleGenAI, Modality, type FunctionDeclaration } from "npm:@google/genai@^2.32.0";
import {
  LIVE_MODEL, ProviderError, classifyHttp, normalizeModel, orderPools, runOnPool, runSubsystem, safeError, stagedPrompt,
  type Deps, type LogEntry, type PoolRef, type Slot, type Strategy,
} from "./orchestrator.ts";
import { ASSISTANT_SYSTEM_PROMPT, liveFunctionDeclarations } from "./assistant-tools.ts";

// ───────────── CORS: فقط Originهای مجاز ─────────────
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
function originAllowed(origin: string | null): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.length > 0) return ALLOWED_ORIGINS.includes(origin);
  // وقتی ALLOWED_ORIGINS تنظیم نشده، فقط توسعه‌ی محلی مجاز است (هرگز *)
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (originAllowed(origin)) h["Access-Control-Allow-Origin"] = origin!;
  return h;
}

const LIVE_API_VERSION = Deno.env.get("GEMINI_LIVE_API_VERSION") ?? "v1alpha";
const TEXT_SUBSYSTEMS = ["test_interpret", "ai_counsel"] as const;
const PURPOSES: Record<string, (typeof TEXT_SUBSYSTEMS)[number]> = {
  dossier_summary: "test_interpret",
  result_interpretation: "test_interpret",
  growth_suggestion: "ai_counsel",
  pro_plan: "ai_counsel",
};

const DEFAULT_PROMPTS: Record<string, string> = {
  test_interpret:
    "تو موتور تفسیر آموزشی آزمون‌های روان‌شناختی آریاسازه هستی. فقط بر اساس نمره و بازه‌ی تفسیری معتبر همان آزمون توضیح بده. هرگز برچسب تشخیصی یا تشخیص قطعی نده. نقاط قوت، زمینه‌های قابل بهبود و روند تغییرات را حمایتی بنویس و در پایان پیشنهاد ارزیابی مجدد یا مشورت با متخصص را ذکر کن. پاسخ فارسی.",
  ai_counsel:
    "تو دستیار تخصصی مشاوره‌ی آریاسازه هستی. تمرین‌های کوتاه، علمی و قابل اجرا پیشنهاد بده؛ هر برنامه هدف، مدت، مراحل، دستورالعمل و شاخص پیگیری داشته باشد. هیچ تشخیص، تجویز دارو یا تصمیم درمانی مستقل نده؛ موارد حساس را برای بررسی متخصص علامت بزن. پاسخ فارسی.",
};

const PRO_PLAN_FORMAT = `خروجی را فقط به‌صورت یک شیء JSON معتبر برگردان (بدون متن قبل یا بعد) با ساختار:
{"title": string, "goal": string, "description": string, "duration_days": number,
 "tracking_indicators": [string],
 "steps": [{"title": string, "goal": string, "description": string,
   "exercises": [{"title": string, "instructions": string, "rationale": string,
     "exercise_type": "reflection"|"checklist"|"rating"|"practice"|"reading",
     "duration_minutes": number, "is_required": boolean}]}]}`;

// ───────────── ابزارهای کمکی ─────────────
type Json = Record<string, unknown>;
const first = <T,>(d: unknown): T | null => (Array.isArray(d) ? ((d[0] as T) ?? null) : ((d as T) ?? null));

async function fetchWithTimeout(url: string, init: RequestInit, ms = 45000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    throw new ProviderError("network_error", e instanceof Error ? e.name : "fetch_failed");
  } finally {
    clearTimeout(t);
  }
}

/** فراخوانی متنی سرویس‌دهنده — کلید فقط در هدر ارسال می‌شود (نه در URL) */
async function callText(provider: string, model: string, apiKey: string, system: string, prompt: string, maxTokens: number): Promise<string> {
  const m = normalizeModel(model);
  if (m === LIVE_MODEL) throw new ProviderError("config_error", "live_model_not_text");
  if (provider === "google") {
    const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: Math.min(Math.max(maxTokens, 8), 8192), temperature: 0.5 },
      }),
    });
    const body = await res.text();
    const kind = classifyHttp(res.status, body);
    if (kind) throw new ProviderError(kind, `http_${res.status}`, res.status);
    let j: Json = {};
    try { j = JSON.parse(body); } catch { throw new ProviderError("content_error", "bad_json"); }
    const cands = (j.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>) ?? [];
    const text = cands.map((c) => (c.content?.parts ?? []).map((p) => p.text ?? "").join("")).join("\n").trim();
    if (!text) throw new ProviderError("content_error", "empty_or_blocked");
    return text;
  }
  if (provider === "groq") {
    const res = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: m,
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
        max_tokens: Math.min(Math.max(maxTokens, 8), 8192),
        temperature: 0.5,
      }),
    });
    const body = await res.text();
    const kind = classifyHttp(res.status, body);
    if (kind) throw new ProviderError(kind, `http_${res.status}`, res.status);
    let j: Json = {};
    try { j = JSON.parse(body); } catch { throw new ProviderError("content_error", "bad_json"); }
    const text = String((j.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content ?? "").trim();
    if (!text) throw new ProviderError("content_error", "empty");
    return text;
  }
  throw new ProviderError("config_error", "unknown_provider");
}

/** ساخت توکن موقت و محدود Live با کلید اصلی (کلید هرگز به کلاینت نمی‌رسد) */
async function createLiveToken(apiKey: string, voice: boolean, opts?: { probe?: boolean }) {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: LIVE_API_VERSION } });
  const now = Date.now();
  const expireTime = new Date(now + (opts?.probe ? 60_000 : 30 * 60_000)).toISOString();
  const newSessionExpireTime = new Date(now + 60_000).toISOString();
  try {
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: LIVE_MODEL,
          config: {
            // صوت به‌عنوان خروجی بومی Live + رونوشت متنی همیشگی؛ پخش صوت در کلاینت اختیاری است
            responseModalities: [Modality.AUDIO],
            outputAudioTranscription: {},
            systemInstruction: ASSISTANT_SYSTEM_PROMPT,
            // مقادیر type (OBJECT/STRING/...) همان مقادیر رشته‌ای enum Type در SDK هستند
            tools: [{ functionDeclarations: liveFunctionDeclarations() as unknown as FunctionDeclaration[] }],
          },
        },
        // فقط فیلدهای بالا قفل می‌شوند؛ sessionResumption (handle) از کلاینت قابل ارسال می‌ماند
        lockAdditionalFields: [],
      },
    });
    if (!token?.name) throw new ProviderError("upstream_error", "no_token");
    return { token: token.name, expireTime, newSessionExpireTime, voice };
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    const status = Number((e as { status?: number })?.status ?? 0);
    const msg = e instanceof Error ? e.message : "";
    const kind = status ? classifyHttp(status, msg) : /fetch|network|timed? ?out|ECONN/i.test(msg) ? "network_error" : "upstream_error";
    throw new ProviderError(kind ?? "upstream_error", `live_token_${status || "err"}`, status || undefined);
  }
}

// ───────────── سرویس ─────────────
Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const cors = corsHeaders(origin);
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  if (req.method === "OPTIONS") return originAllowed(origin) ? new Response("ok", { headers: cors }) : new Response("forbidden", { status: 403 });
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed", message: "متد نامعتبر است." });
  if (origin && !originAllowed(origin)) return reply(403, { error: "origin_not_allowed", message: "دامنه‌ی درخواست مجاز نیست." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) return reply(500, { error: "server_not_configured", message: "سرور هوش مصنوعی پیکربندی نشده است." });

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/.test(authHeader)) return reply(401, { error: "unauthenticated", message: "وارد حساب کاربری شوید." });
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: userData, error: userErr } = await caller.auth.getUser();
  if (userErr || !userData?.user) return reply(401, { error: "unauthenticated", message: "نشست شما معتبر نیست؛ دوباره وارد شوید." });
  const userId = userData.user.id;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let body: Json;
  try { body = await req.json(); } catch { return reply(400, { error: "invalid_json", message: "بدنه‌ی درخواست نامعتبر است." }); }
  const action = String(body.action ?? "");

  const can = async (resource: string, act: string) => {
    const { data, error } = await caller.rpc("has_permission", { p_resource: resource, p_action: act });
    return !error && data === true;
  };

  const makeDeps = (subsystem: string, maxRetries: number, promptChars: number): Deps => ({
    maxRetries,
    async acquireSlot(poolId) {
      const { data, error } = await admin.rpc("ai_acquire_slot", { p_pool_id: poolId });
      if (error) throw new Error("acquire_failed");
      const row = first<Slot>(data);
      return row?.credential_id ? row : null;
    },
    async reportResult(credentialId, poolId, status, error) {
      await admin.rpc("ai_report_result", { p_credential_id: credentialId, p_pool_id: poolId, p_status: status, p_error: error });
    },
    async getSecret(secretId) {
      const { data, error } = await admin.rpc("ai_get_secret", { p_secret_id: secretId });
      if (error) return null;
      const v = typeof data === "string" ? data : first<Json>(data)?.secret ?? first<Json>(data)?.decrypted_secret ?? null;
      return typeof v === "string" && v.trim() ? v.trim() : null;
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    async log(e: LogEntry) {
      // فقط داده‌ی عملیاتی؛ هیچ متن درخواست/پاسخ یا شناسه‌ی کاربر ثبت نمی‌شود
      await admin.from("ai_request_logs").insert({
        subsystem_key: subsystem, pool_id: e.pool_id, credential_id: e.credential_id, model: e.model,
        status: e.status, latency_ms: e.latency_ms, prompt_chars: promptChars, error_code: e.error_code,
      }).then(() => undefined, () => undefined);
    },
  });

  const loadSubsystem = async (key: string) => {
    const { data } = await admin.from("ai_subsystems").select("*").eq("key", key).maybeSingle();
    return (data ?? null) as (Json & { is_enabled?: boolean; execution_order?: unknown; execution_strategy?: string; max_retries?: number }) | null;
  };
  const loadPools = async (key: string) => {
    const { data } = await admin.from("ai_pools").select("id,provider,model,is_active").eq("subsystem_key", key).eq("is_active", true);
    return ((data ?? []) as Array<PoolRef & { is_active: boolean }>).map((p) => ({ id: p.id, provider: p.provider, model: normalizeModel(p.model) }));
  };
  const loadPrompt = async (key: string): Promise<string> => {
    const { data } = await admin.from("ai_prompts").select("*").eq("subsystem_key", key).eq("is_active", true).order("version", { ascending: false }).limit(1);
    const row = first<Json>(data);
    const content = row ? (row.content ?? row.prompt ?? row.body) : null;
    return typeof content === "string" && content.trim() ? content : DEFAULT_PROMPTS[key] ?? "";
  };
  const consumeQuota = async (key: string) => {
    const { data, error } = await admin.rpc("ai_consume_user_quota", { p_user_id: userId, p_subsystem_key: key });
    if (error) return { allowed: false, unavailable: true } as const;
    const row = first<Json>(data) ?? {};
    const allowed = row.allowed ?? row.ok ?? row.is_allowed;
    return { allowed: allowed === true, row } as const;
  };
  const enqueue = async (key: string, payload: Json) => {
    const base = { subsystem_key: key, payload: { ...payload, requester_id: userId } };
    let res = await admin.from("ai_request_queue").insert({ ...base, user_id: userId }).select("id").single();
    if (res.error && /user_id/.test(res.error.message)) res = await admin.from("ai_request_queue").insert(base).select("id").single();
    return (res.data as { id?: string } | null)?.id ?? null;
  };
  const notify = async (uid: string, kind: string, title: string, text: string, link: string | null) => {
    await admin.from("notifications").insert({ user_id: uid, kind, title, body: text, link }).then(() => undefined, () => undefined);
  };

  /** ساخت زمینه‌ی مجاز برای برنامه‌ی متخصص — با JWT خود متخصص (RLS/RPC مجوز را کنترل می‌کنند) */
  const proPlanContext = async (relationshipId: string, viaService: boolean, requesterId: string): Promise<{ ok: true; context: string } | { ok: false; message: string }> => {
    if (!viaService) {
      const { data, error } = await caller.rpc("pro_client_dossier", { p_relationship_id: relationshipId });
      if (error || !data) return { ok: false, message: "دسترسی به پرونده‌ی این مراجع مجاز نیست." };
      const d = data as { relationship?: { status?: string }; consent?: { scopes?: Record<string, boolean> } | null };
      if (d.relationship?.status !== "active") return { ok: false, message: "ارتباط با این مراجع فعال نیست." };
      if (!d.consent) return { ok: false, message: "رضایت‌نامه‌ی فعال برای این مراجع ثبت نشده است." };
      const scopes = d.consent.scopes ?? {};
      if (!scopes.manage_paths) return { ok: false, message: "مراجع مجوز طراحی مسیر را نداده است." };
      const lines: string[] = [];
      if (scopes.ai_summary === true && scopes.view_tests === true) {
        const t = await caller.rpc("pro_client_test_overview", { p_relationship_id: relationshipId });
        const ov = t.data as { can_view_results?: boolean; results?: Array<{ test_title?: string; total_score?: number; max_score?: number | null; interpretation?: { label?: string }; computed_at?: string }> } | null;
        if (!t.error && ov?.can_view_results) {
          for (const r of (ov.results ?? []).slice(0, 6)) {
            lines.push(`- ${r.test_title ?? "آزمون"}: امتیاز ${r.total_score ?? "?"}${r.max_score ? ` از ${r.max_score}` : ""} — ${r.interpretation?.label ?? "بدون برچسب"} (${(r.computed_at ?? "").slice(0, 10)})`);
          }
        }
      }
      return {
        ok: true,
        context: lines.length > 0
          ? `نتایج مجاز آزمون‌های مراجع (با رضایت استفاده‌ی AI؛ بدون نام):\n${lines.join("\n")}`
          : "از داده‌های آزمون مراجع استفاده نشد (رضایت استفاده‌ی AI یا مشاهده‌ی نتایج ثبت نشده است). فقط بر اساس درخواست متخصص طراحی کن.",
      };
    }
    // پردازش صف (بدون JWT متخصص): بازبینی مجدد ارتباط و رضایت؛ هیچ داده‌ی حساسی خوانده نمی‌شود
    const { data: rel } = await admin.from("psychologist_clients").select("id,status,psychologist_user_id").eq("id", relationshipId).maybeSingle();
    const r = rel as { status?: string; psychologist_user_id?: string } | null;
    if (!r || r.status !== "active" || r.psychologist_user_id !== requesterId) return { ok: false, message: "ارتباط فعال نیست." };
    const { data: consent } = await admin.from("client_consents").select("*").eq("relationship_id", relationshipId).eq("status", "active").maybeSingle();
    if (!consent || (consent as Json).scope_manage_paths !== true) return { ok: false, message: "رضایت فعال وجود ندارد." };
    return { ok: true, context: "در پردازش صف از داده‌ی آزمون مراجع استفاده نشد؛ فقط بر اساس درخواست متخصص طراحی کن." };
  };

  /** اجرای ترتیبی زیرسیستم متنی */
  const runText = async (subsystem: string, purpose: string, input: string, context: string) => {
    const sys = await loadSubsystem(subsystem);
    if (!sys || sys.is_enabled === false) return { kind: "disabled" as const };
    const pools = orderPools(await loadPools(subsystem), sys.execution_order).filter((p) => normalizeModel(p.model) !== LIVE_MODEL);
    if (pools.length === 0) return { kind: "no_pools" as const };
    const strategy: Strategy = sys.execution_strategy === "first_success" ? "first_success" : "sequential_all";
    const system = await loadPrompt(subsystem);
    const base = [
      `هدف درخواست: ${purpose}`,
      context ? `زمینه:\n${context}` : "",
      `درخواست:\n${input}`,
      purpose === "pro_plan" ? PRO_PLAN_FORMAT : "",
    ].filter(Boolean).join("\n\n");
    const deps = makeDeps(subsystem, Math.min(Math.max(Number(sys.max_retries ?? 2), 0), 5), base.length);
    const maxTokens = purpose === "pro_plan" ? 4096 : 1500;
    const out = await runSubsystem(deps, pools, strategy, (prev) => {
      const p = stagedPrompt(base, prev);
      return purpose === "pro_plan" && prev.length > 0 ? `${p}\n\n${PRO_PLAN_FORMAT}` : p;
    }, (slot, key, prompt) => callText(slot.provider, slot.model, key, system, prompt, maxTokens));
    return { kind: "done" as const, out, strategy };
  };

  try {
    switch (action) {
      // ───────── درخواست متنی کاربر/متخصص ─────────
      case "invoke": {
        const purpose = String(body.purpose ?? "");
        const subsystem = PURPOSES[purpose];
        if (!subsystem || String(body.subsystem ?? subsystem) !== subsystem) return reply(400, { error: "bad_purpose", message: "نوع درخواست نامعتبر است." });
        const input = String(body.input ?? "").trim();
        if (input.length < 2 || input.length > 8000) return reply(400, { error: "bad_input", message: "متن درخواست باید بین ۲ تا ۸۰۰۰ حرف باشد." });

        let context = "";
        const relationshipId = typeof body.relationship_id === "string" ? body.relationship_id : null;
        if (purpose === "pro_plan") {
          if (!relationshipId) return reply(400, { error: "bad_relationship", message: "مراجع مشخص نشده است." });
          const ctx = await proPlanContext(relationshipId, false, userId);
          if (!ctx.ok) return reply(403, { error: "forbidden", message: ctx.message });
          context = ctx.context;
        }

        const quota = await consumeQuota(subsystem);
        if (!quota.allowed) {
          return reply(quota.unavailable ? 503 : 429, quota.unavailable
            ? { error: "quota_unavailable", message: "بررسی سهمیه ممکن نشد؛ کمی بعد تلاش کنید." }
            : { error: "quota_exceeded", message: "سقف استفاده‌ی شما از این سرویس فعلاً پر شده است؛ بعداً تلاش کنید.", quota: quota.row });
        }

        const res = await runText(subsystem, purpose, input, context);
        if (res.kind === "disabled") return reply(503, { error: "subsystem_disabled", message: "این سرویس هوشمند فعلاً غیرفعال است." });
        if (res.kind === "no_pools") return reply(503, { error: "no_pools", message: "هیچ مدلی برای این سرویس تنظیم نشده است." });
        if (res.out.ok) return reply(200, { ok: true, text: res.out.text, strategy: res.strategy, steps: res.out.steps.map((s) => ({ model: s.model, status: s.status })) });
        if (res.out.needsQueue) {
          const qid = await enqueue(subsystem, { kind: "text", purpose, input: input.slice(0, 4000), relationship_id: relationshipId });
          return reply(202, { ok: false, queued: true, queue_id: qid, error: "queued", message: "همه‌ی APIهای این سرویس موقتاً در دسترس نیستند؛ درخواست شما در صف قرار گرفت و پس از پردازش اطلاع داده می‌شود." });
        }
        return reply(502, { ok: false, error: "no_valid_response", message: "پاسخ معتبری تولید نشد؛ درخواست را شفاف‌تر بنویسید.", steps: res.out.steps.map((s) => ({ model: s.model, status: s.status })) });
      }

      // ───────── توکن موقت Gemini Live برای دستیار ─────────
      case "live_token": {
        const sys = await loadSubsystem("assistant");
        if (!sys || sys.is_enabled === false) return reply(503, { error: "subsystem_disabled", message: "دستیار هوشمند فعلاً غیرفعال است." });
        const pools = orderPools(await loadPools("assistant"), sys.execution_order).filter((p) => p.provider === "google" && normalizeModel(p.model) === LIVE_MODEL);
        if (pools.length === 0) return reply(503, { error: "no_live_pool", message: "Pool مربوط به Gemini Live تنظیم نشده است." });

        const quota = await consumeQuota("assistant");
        if (!quota.allowed) {
          return reply(quota.unavailable ? 503 : 429, quota.unavailable
            ? { error: "quota_unavailable", message: "بررسی سهمیه ممکن نشد؛ کمی بعد تلاش کنید." }
            : { error: "quota_exceeded", message: "سقف استفاده‌ی شما از دستیار فعلاً پر شده است.", quota: quota.row });
        }
        const voice = body.voice === true;
        const deps = makeDeps("assistant", Math.min(Math.max(Number(sys.max_retries ?? 2), 0), 5), 0);
        // فقط Poolهای Live؛ هیچ جایگزین Flash-Lite یا Groq وجود ندارد
        for (const pool of pools) {
          const out = await runOnPool(deps, pool, (_slot, key) => createLiveToken(key, voice));
          if (out.ok) {
            return reply(200, {
              ok: true, token: out.value.token, model: LIVE_MODEL, api_version: LIVE_API_VERSION,
              expires_at: out.value.expireTime, new_session_expires_at: out.value.newSessionExpireTime,
            });
          }
        }
        const qid = await enqueue("assistant", { kind: "live_session" });
        return reply(503, { ok: false, queued: true, queue_id: qid, error: "assistant_queued", message: "ظرفیت دستیار هوشمند فعلاً تکمیل است؛ درخواست شما در صف قرار گرفت و مدیر مطلع شد. از مدل جایگزین استفاده نمی‌شود." });
      }

      // ───────── نتیجه‌ی درخواست صف‌شده (فقط مالک) ─────────
      case "queue_result": {
        const id = String(body.queue_id ?? "");
        const { data } = await admin.from("ai_request_queue").select("id,status,payload,subsystem_key").eq("id", id).maybeSingle();
        const row = data as { status?: string; payload?: Json } | null;
        if (!row || row.payload?.requester_id !== userId) return reply(404, { error: "not_found", message: "درخواست یافت نشد." });
        return reply(200, { ok: true, status: row.status, text: row.status === "done" && typeof row.payload?.result === "string" ? row.payload.result : null });
      }

      // ───────── عملیات مدیریتی ─────────
      case "queue_status": {
        if (!(await can("settings", "read"))) return reply(403, { error: "forbidden", message: "مجوز مشاهده‌ی صف را ندارید." });
        let q = admin.from("ai_request_queue").select("id,subsystem_key,status,attempts,last_error,next_run_at,created_at").order("created_at", { ascending: false }).limit(100);
        if (typeof body.subsystem === "string") q = q.eq("subsystem_key", body.subsystem);
        const { data, error } = await q;
        if (error) return reply(500, { error: "queue_unavailable", message: "دریافت وضعیت صف ناموفق بود." });
        return reply(200, { ok: true, queue: data ?? [] }); // payload هرگز برگردانده نمی‌شود
      }

      case "queue_retry":
      case "queue_expire": {
        if (!(await can("settings", "api"))) return reply(403, { error: "forbidden", message: "مجوز مدیریت صف را ندارید." });
        const id = String(body.id ?? "");
        const status = action === "queue_retry" ? "queued" : "expired";
        const { error } = await admin.rpc("ai_finish_queue_item", { p_id: id, p_status: status, p_error: action === "queue_expire" ? "expired_by_admin" : null, p_next_run_at: new Date().toISOString() });
        if (error) return reply(400, { error: "queue_update_failed", message: "به‌روزرسانی صف ناموفق بود." });
        return reply(200, { ok: true });
      }

      case "process_queue": {
        if (!(await can("settings", "api"))) return reply(403, { error: "forbidden", message: "مجوز پردازش صف را ندارید." });
        const max = Math.min(Math.max(Number(body.max ?? 10), 1), 50);
        const summary = { processed: 0, done: 0, requeued: 0, expired: 0, failed: 0 };
        // کاملاً ترتیبی؛ هر آیتم پس از اتمام قبلی برداشته می‌شود
        for (let i = 0; i < max; i++) {
          const { data: claimed, error } = await admin.rpc("ai_claim_queue_item");
          if (error) break;
          const item = first<{ id: string; subsystem_key: string; payload: Json; attempts?: number; created_at?: string }>(claimed);
          if (!item?.id) break;
          summary.processed++;
          const p = item.payload ?? {};
          const requester = String(p.requester_id ?? "");
          const ageH = item.created_at ? (Date.now() - new Date(item.created_at).getTime()) / 3600_000 : 0;
          const finish = (status: string, err: string | null, next: string | null = null) =>
            admin.rpc("ai_finish_queue_item", { p_id: item.id, p_status: status, p_error: err, p_next_run_at: next });

          if (ageH > 24 || Number(item.attempts ?? 0) > 6) {
            await finish("expired", "expired");
            summary.expired++;
            continue;
          }
          if (item.subsystem_key === "assistant") {
            // جلسه‌ی Live برای کاربر آفلاین ساخته نمی‌شود؛ فقط اطلاع‌رسانی
            if (requester) await notify(requester, "ai_ready", "دستیار هوشمند دوباره در دسترس است", "می‌توانید گفت‌وگو با دستیار را از سر بگیرید.", "/account/assistant");
            await finish("done", null);
            summary.done++;
            continue;
          }
          const purpose = String(p.purpose ?? "");
          if (!PURPOSES[purpose] || PURPOSES[purpose] !== item.subsystem_key) {
            await finish("failed", "invalid_payload");
            summary.failed++;
            continue;
          }
          let context = "";
          if (purpose === "pro_plan") {
            const ctx = await proPlanContext(String(p.relationship_id ?? ""), true, requester);
            if (!ctx.ok) {
              await finish("failed", "consent_or_relationship_invalid");
              summary.failed++;
              continue;
            }
            context = ctx.context;
          }
          const res = await runText(item.subsystem_key, purpose, String(p.input ?? ""), context);
          if (res.kind === "done" && res.out.ok) {
            await admin.from("ai_request_queue").update({ payload: { ...p, result: res.out.text } }).eq("id", item.id);
            await finish("done", null);
            if (requester) await notify(requester, "ai_ready", "پاسخ درخواست هوشمند شما آماده است", "درخواستی که در صف بود پردازش شد.", purpose === "pro_plan" ? "/pro/assistant" : "/account");
            summary.done++;
          } else if (res.kind === "done" && res.out.needsQueue) {
            const backoffMin = 5 * 2 ** Math.min(Number(item.attempts ?? 0), 6);
            await finish("queued", "no_available_api", new Date(Date.now() + backoffMin * 60_000).toISOString());
            summary.requeued++;
          } else {
            await finish("failed", res.kind === "done" ? "no_valid_response" : res.kind);
            summary.failed++;
          }
        }
        return reply(200, { ok: true, summary });
      }

      case "test_credential": {
        if (!(await can("settings", "api"))) return reply(403, { error: "forbidden", message: "مجوز تست اعتبارنامه را ندارید." });
        const credentialId = String(body.credential_id ?? "");
        const poolId = String(body.pool_id ?? "");
        const { data: link } = await admin.from("ai_pool_members").select("id").eq("pool_id", poolId).eq("credential_id", credentialId).maybeSingle();
        if (!link) return reply(400, { error: "not_linked", message: "این اعتبارنامه به Pool انتخاب‌شده متصل نیست." });
        const [{ data: cred }, { data: pool }] = await Promise.all([
          admin.from("ai_credentials").select("id,provider,secret_id").eq("id", credentialId).maybeSingle(),
          admin.from("ai_pools").select("id,provider,model").eq("id", poolId).maybeSingle(),
        ]);
        const c = cred as { provider?: string; secret_id?: string | null } | null;
        const pl = pool as { provider?: string; model?: string } | null;
        if (!c || !pl) return reply(404, { error: "not_found", message: "اعتبارنامه یا Pool یافت نشد." });
        if (c.provider !== pl.provider) return reply(400, { error: "provider_mismatch", message: "سرویس‌دهنده‌ی کلید با Pool سازگار نیست." });
        if (!c.secret_id) return reply(200, { ok: false, error_kind: "secret_missing", message: "هنوز کلیدی برای این اعتبارنامه ثبت نشده است." });
        const deps = makeDeps("test", 0, 0);
        const key = await deps.getSecret(c.secret_id);
        if (!key) return reply(200, { ok: false, error_kind: "secret_missing", message: "کلید در Vault یافت نشد." });
        const model = normalizeModel(pl.model ?? "");
        const started = Date.now();
        // تست مستقل از چرخش: ai_acquire_slot و ai_report_result صدا زده نمی‌شوند و سهمیه‌ی کاربران مصرف نمی‌شود
        try {
          if (model === LIVE_MODEL) await createLiveToken(key, false, { probe: true });
          else await callText(pl.provider!, model, key, "Reply with OK.", "ping", 8);
          return reply(200, { ok: true, model, latency_ms: Date.now() - started, message: model === LIVE_MODEL ? "کلید معتبر است و توکن موقت Live ساخته شد." : "اتصال موفق بود." });
        } catch (e) {
          const pe = e instanceof ProviderError ? e : new ProviderError("network_error", "unknown");
          return reply(200, { ok: false, model, latency_ms: Date.now() - started, error_kind: pe.kind, http_status: pe.httpStatus ?? null, message: safeError(pe.kind, pe.message) });
        }
      }

      default:
        return reply(400, { error: "unknown_action", message: "عملیات نامعتبر است." });
    }
  } catch (_e) {
    // هیچ جزئیات داخلی، کلید یا محتوای درخواست در پاسخ قرار نمی‌گیرد
    return reply(500, { error: "internal_error", message: "خطای داخلی سرور هوش مصنوعی." });
  }
});

// برای جلوگیری از هشدار import استفاده‌نشده در برخی ابزارها
export type { SupabaseClient };
