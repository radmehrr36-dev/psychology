// Supabase Edge Function: ai-gateway — درگاه ترتیبی و کنترل‌شده‌ی سه زیرسیستم هوش مصنوعی
// Deploy: supabase functions deploy ai-gateway
// Secrets: نام هر secret_ref (مثل GOOGLE__GEMINI_LIVE__1) را با supabase secrets set مقداردهی کنید.
// هیچ کلیدی هرگز به فرانت‌اند بازگردانده نمی‌شود.
//
// قرارداد:
//   POST { action: "invoke", subsystem: "assistant"|"test_interpret"|"ai_counsel",
//          prompt: string, context?: object, max_tokens?: number }
//   POST { action: "queue_status", subsystem?: string }
// رفتار: اجرای ترتیبی Poolها طبق execution_order، چرخش Round-Robin اتمیک در دیتابیس،
// توقف ۱۲ ساعته در RateLimit، صف در صورت نبود API سالم، بدون مدل جایگزین برای assistant.

import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const clean = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SUBSYSTEMS = ["assistant", "test_interpret", "ai_counsel"] as const;
type Subsystem = (typeof SUBSYSTEMS)[number];

const MODEL_ENDPOINT: Record<string, { url: (secret: string) => string; kind: "gemini" | "groq" }> = {
  "gemini-live": { kind: "gemini", url: () => "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-live-001:generateContent" },
  "flash-lite": { kind: "gemini", url: () => "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite:generateContent" },
  "gpt-oss-120b": { kind: "groq", url: () => "https://api.groq.com/openai/v1/chat/completions" },
  "gpt-oss-20b": { kind: "groq", url: () => "https://api.groq.com/openai/v1/chat/completions" },
};
const GROQ_MODEL_ID: Record<string, string> = {
  "gpt-oss-120b": "openai/gpt-oss-120b",
  "gpt-oss-20b": "openai/gpt-oss-20b",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callUpstream(model: string, secret: string, prompt: string, systemPrompt: string | null, maxTokens: number): Promise<{ text: string }> {
  const ep = MODEL_ENDPOINT[model];
  if (!ep) throw Object.assign(new Error("unknown_model"), { code: "config_error" });
  if (ep.kind === "gemini") {
    const res = await fetch(`${ep.url(secret)}?key=${encodeURIComponent(secret)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: Math.min(Math.max(maxTokens, 256), 4096), temperature: 0.6 },
      }),
    });
    if (res.status === 429) throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
    if (res.status === 400 && (await res.clone().text()).includes("API key")) throw Object.assign(new Error("bad key"), { code: "auth_error", status: 400 });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error("unauthorized"), { code: "auth_error", status: res.status });
    if (res.status === 404) throw Object.assign(new Error("model_not_found"), { code: "auth_error", status: 404 });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      if (/quota|rate|429|resource_exhausted/i.test(t)) throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
      throw Object.assign(new Error(`upstream_${res.status}`), { code: "upstream_error", status: res.status });
    }
    const j = await res.json();
    const text = (j?.candidates ?? []).map((c: { content?: { parts?: Array<{ text?: string }> } }) => (c.content?.parts ?? []).map((p) => p.text ?? "").join("")).join("\n").trim();
    if (!text) throw Object.assign(new Error("empty_response"), { code: "content_error" });
    return { text };
  }
  const res = await fetch(ep.url(secret), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      model: GROQ_MODEL_ID[model],
      messages: [
        ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
        { role: "user", content: prompt },
      ],
      max_tokens: Math.min(Math.max(maxTokens, 256), 4096),
      temperature: 0.6,
    }),
  });
  if (res.status === 429) throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
  if (res.status === 401) throw Object.assign(new Error("unauthorized"), { code: "auth_error", status: 401 });
  if (res.status === 404) throw Object.assign(new Error("model_not_found"), { code: "auth_error", status: 404 });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    if (/rate|quota|429/i.test(t)) throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
    throw Object.assign(new Error(`upstream_${res.status}`), { code: "upstream_error", status: res.status });
  }
  const j = await res.json();
  const text = String(j?.choices?.[0]?.message?.content ?? "").trim();
  if (!text) {
    const errMsg = String(j?.error?.message ?? "");
    if (/rate|quota/i.test(errMsg)) throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
    throw Object.assign(new Error("empty_response"), { code: "content_error" });
  }
  return { text };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return clean(405, { error: "method_not_allowed", message: "متد نامعتبر است." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) return clean(500, { error: "server_not_configured", message: "سرور هوش مصنوعی پیکربندی نشده است." });

  const authHeader = req.headers.get("Authorization") ?? "";
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData } = await caller.auth.getUser();
  if (!userData?.user) return clean(401, { error: "unauthenticated", message: "وارد حساب کاربری شوید." });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return clean(400, { error: "invalid_json", message: "بدنه‌ی درخواست نامعتبر است." }); }
  const action = String(body.action ?? "invoke");

  if (action === "queue_status") {
    const subsystem = typeof body.subsystem === "string" ? body.subsystem : null;
    let q = admin.from("ai_request_queue").select("id,subsystem_key,status,attempts,created_at").order("created_at", { ascending: false }).limit(50);
    if (subsystem) q = q.eq("subsystem_key", subsystem);
    const { data } = await q;
    return clean(200, { ok: true, queue: data ?? [] });
  }

  if (action !== "invoke") return clean(400, { error: "unknown_action", message: "عملیات نامعتبر است." });
  const subsystem = String(body.subsystem ?? "") as Subsystem;
  const prompt = String(body.prompt ?? "").trim();
  if (!SUBSYSTEMS.includes(subsystem)) return clean(400, { error: "bad_subsystem", message: "زیرسیستم نامعتبر است." });
  if (prompt.length < 2 || prompt.length > 12000) return clean(400, { error: "bad_prompt", message: "متن درخواست باید بین ۲ تا ۱۲۰۰۰ حرف باشد." });
  const maxTokens = typeof body.max_tokens === "number" ? body.max_tokens : 1200;

  const { data: sys } = await admin.from("ai_subsystems").select("*").eq("key", subsystem).single();
  if (!sys || sys.is_enabled === false) return clean(503, { error: "subsystem_disabled", message: "این سرویس هوشمند فعلاً غیرفعال است." });

  const order: string[] = Array.isArray(sys.execution_order) && sys.execution_order.length > 0
    ? sys.execution_order.map(String)
    : subsystem === "assistant" ? ["gemini-live"] : ["flash-lite", "gpt-oss-120b", "gpt-oss-20b"];

  const { data: pools } = await admin.from("ai_pools").select("id,provider,model,display_name,is_active").eq("subsystem_key", subsystem).eq("is_active", true);
  const poolByModel = new Map((pools ?? []).map((p: { model: string } & Record<string, unknown>) => [String(p.model), p] as const));

  const errors: Array<{ model: string; error: string }> = [];
  // اجرای ترتیبی و کنترل‌شده — هرگز موازی
  for (const model of order) {
    if (subsystem === "assistant" && model !== "gemini-live") continue; // انحصار Gemini Live برای دستیار
    const pool = poolByModel.get(model) as { id: string; provider: string; model: string } | undefined;
    if (!pool) continue;
    // تلاش روی حداکثر ۴ جایگاه چرخشی این Pool (ترتیبی)
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: slot } = await admin.rpc("ai_acquire_slot", { p_pool_id: pool.id });
      const cred = Array.isArray(slot) ? slot[0] : slot;
      if (!cred?.credential_id) break; // جایگاه سالمی در این Pool نیست → Pool بعدی
      const secret = (Deno.env.get(String(cred.secret_ref).toUpperCase().replace(/[^A-Z0-9]+/g, "_")) ?? Deno.env.get(String(cred.secret_ref)) ?? "").trim();
      const started = Date.now();
      if (!secret) {
        await admin.rpc("ai_report_result", { p_credential_id: cred.credential_id, p_status: "error", p_error: "secret_missing" });
        await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, pool_id: pool.id, credential_id: cred.credential_id, model, status: "error", latency_ms: Date.now() - started, prompt_chars: prompt.length, error_code: "secret_missing", user_id: userData.user.id });
        errors.push({ model, error: "secret_missing" });
        continue;
      }
      let lastErr: { code?: string } | null = null;
      const retries = Math.min(Math.max(Number(sys.max_retries ?? 2), 0), 5);
      for (let r = 0; r <= retries; r++) {
        try {
          const out = await callUpstream(model, secret, prompt, typeof sys.system_prompt === "string" ? sys.system_prompt : null, maxTokens);
          await admin.rpc("ai_report_result", { p_credential_id: cred.credential_id, p_status: "ok" });
          await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, pool_id: pool.id, credential_id: cred.credential_id, model, status: "ok", latency_ms: Date.now() - started, prompt_chars: prompt.length, user_id: userData.user.id });
          return clean(200, { ok: true, text: out.text, model, note: "پاسخ هوش مصنوعی جایگزین تشخیص یا درمان تخصصی نیست." });
        } catch (e) {
          lastErr = e as { code?: string; status?: number };
          const code = (lastErr as { code?: string })?.code ?? "upstream_error";
          if (code === "content_error") break; // خطای محتوایی ≠ RateLimit؛ تلاش مجدد بی‌فایده
          if (code === "auth_error") break;
          if (code === "rate_limited") break;
          if (r < retries) await sleep(600 * (r + 1));
        }
      }
      const code = lastErr?.code ?? "upstream_error";
      if (code === "rate_limited") {
        await admin.rpc("ai_report_result", { p_credential_id: cred.credential_id, p_status: "rate_limited", p_error: "rate_limited" });
        await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, pool_id: pool.id, credential_id: cred.credential_id, model, status: "rate_limited", latency_ms: Date.now() - started, prompt_chars: prompt.length, error_code: "rate_limited", user_id: userData.user.id });
        errors.push({ model, error: "rate_limited" });
        continue; // جایگاه بعدی همین Pool (چرخش ادامه دارد)
      }
      if (code === "auth_error") {
        await admin.rpc("ai_report_result", { p_credential_id: cred.credential_id, p_status: "auth_error", p_error: "auth_error" });
        await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, pool_id: pool.id, credential_id: cred.credential_id, model, status: "auth_error", latency_ms: Date.now() - started, prompt_chars: prompt.length, error_code: "auth_error", user_id: userData.user.id });
        errors.push({ model, error: "auth_error" });
        continue;
      }
      if (code === "content_error") {
        await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, pool_id: pool.id, credential_id: cred.credential_id, model, status: "error", latency_ms: Date.now() - started, prompt_chars: prompt.length, error_code: "content_error", user_id: userData.user.id });
        return clean(200, { ok: true, text: "پاسخ مناسبی تولید نشد. لطفاً سؤال را شفاف‌تر بپرسید.", model, fallback: true });
      }
      await admin.rpc("ai_report_result", { p_credential_id: cred.credential_id, p_status: "error", p_error: code });
      await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, pool_id: pool.id, credential_id: cred.credential_id, model, status: "error", latency_ms: Date.now() - started, prompt_chars: prompt.length, error_code: code, user_id: userData.user.id });
      errors.push({ model, error: code });
    }
  }

  // همه‌ی APIها موقتاً ناسالم → صف + پیام انتظار (بدون مدل جایگزین برای assistant)
  await admin.from("ai_request_queue").insert({ subsystem_key: subsystem, payload: { prompt: prompt.slice(0, 4000) }, status: "queued", user_id: userData.user.id });
  await admin.from("ai_request_logs").insert({ subsystem_key: subsystem, model: null, status: "queued", prompt_chars: prompt.length, error_code: "all_pools_exhausted", user_id: userData.user.id });
  if (subsystem === "assistant") {
    return clean(503, { error: "assistant_queued", message: "ظرفیت دستیار هوشمند فعلاً تکمیل است؛ درخواست شما در صف قرار گرفت و مدیر مطلع شد. از مدل جایگزین استفاده نمی‌شود.", queued: true });
  }
  return clean(503, { error: "all_pools_exhausted", message: "همه‌ی APIهای این بخش موقتاً در دسترس نیستند؛ درخواست در صف قرار گرفت.", queued: true, details: errors.slice(0, 6) });
});
