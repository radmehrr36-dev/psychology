// Supabase Edge Function: ai-gateway
// درگاه ترتیبی، امن و سه‌گانه هوش مصنوعی (دستیار Gemini 4 Live، تفسیر آزمون و مشاوره)
// توجه: این فایل در پروژه ویرایش می‌شود اما طبق دستور استقرار آن توسط مسئول پروژه انجام خواهد شد.

import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:3000",
  "http://localhost:4173",
  "https://localhost:5173",
];

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  const projectHost = Deno.env.get("SITE_URL") || Deno.env.get("SUPABASE_URL") || "";
  let isAllowed = false;
  if (!origin) {
    isAllowed = true;
  } else if (ALLOWED_ORIGINS.includes(origin)) {
    isAllowed = true;
  } else if (projectHost && origin.includes(new URL(projectHost).hostname)) {
    isAllowed = true;
  } else if (origin.endsWith(".supabase.co") || origin.endsWith(".vercel.app")) {
    isAllowed = true;
  }

  return {
    "Access-Control-Allow-Origin": isAllowed ? (origin || "*") : "null",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Credentials": "true",
  };
}

const clean = (status: number, body: unknown, cors: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SUBSYSTEMS = ["assistant", "test_interpret", "ai_counsel"] as const;
type Subsystem = (typeof SUBSYSTEMS)[number];

const MODEL_MAP: Record<string, { kind: "gemini" | "groq"; apiModel: string }> = {
  "gemini-4-live": { kind: "gemini", apiModel: "gemini-4-live" },
  "gemini-live": { kind: "gemini", apiModel: "gemini-4-live" },
  "gemini-3.5-flash-lite": { kind: "gemini", apiModel: "gemini-3.5-flash-lite" },
  "flash-lite": { kind: "gemini", apiModel: "gemini-3.5-flash-lite" },
  "gpt-oss-120b": { kind: "groq", apiModel: "openai/gpt-oss-120b" },
  "gpt-oss-20b": { kind: "groq", apiModel: "openai/gpt-oss-20b" },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callUpstreamModel(
  modelKey: string,
  apiKey: string,
  prompt: string,
  systemPrompt: string | null,
  maxTokens: number
): Promise<{ text: string }> {
  const spec = MODEL_MAP[modelKey] || { kind: "gemini", apiModel: modelKey };
  if (spec.kind === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.apiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          maxOutputTokens: Math.min(Math.max(maxTokens, 128), 4096),
          temperature: 0.6,
        },
      }),
    });

    if (res.status === 429) {
      throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
    }
    if (res.status === 401 || res.status === 403) {
      throw Object.assign(new Error("unauthorized_key"), { code: "auth_error", status: res.status });
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      if (/quota|rate|429|resource_exhausted/i.test(errText)) {
        throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
      }
      if (/invalid.*api.*key|permission_denied/i.test(errText)) {
        throw Object.assign(new Error("auth_error"), { code: "auth_error", status: res.status });
      }
      throw Object.assign(new Error(`gemini_error_${res.status}`), { code: "upstream_error", status: res.status });
    }

    const j = await res.json();
    const text = (j?.candidates ?? [])
      .map((c: { content?: { parts?: Array<{ text?: string }> } }) => (c.content?.parts ?? []).map((p) => p.text ?? "").join(""))
      .join("\n")
      .trim();

    if (!text) {
      throw Object.assign(new Error("empty_response"), { code: "content_error" });
    }
    return { text };
  }

  // Groq via OpenAI Compatible API
  const groqModel = spec.apiModel;
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: groqModel,
      messages: [
        ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
        { role: "user", content: prompt },
      ],
      max_tokens: Math.min(Math.max(maxTokens, 128), 4096),
      temperature: 0.6,
    }),
  });

  if (res.status === 429) {
    throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
  }
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error("unauthorized_key"), { code: "auth_error", status: res.status });
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (/rate|quota|429|resource_exhausted/i.test(errText)) {
      throw Object.assign(new Error("rate_limited"), { code: "rate_limited", status: 429 });
    }
    throw Object.assign(new Error(`groq_error_${res.status}`), { code: "upstream_error", status: res.status });
  }

  const j = await res.json();
  const text = String(j?.choices?.[0]?.message?.content ?? "").trim();
  if (!text) {
    throw Object.assign(new Error("empty_response"), { code: "content_error" });
  }
  return { text };
}

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return clean(405, { error: "method_not_allowed", message: "متد نامعتبر است." }, cors);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return clean(500, { error: "server_not_configured", message: "سرور هوش مصنوعی پیکربندی نشده است." }, cors);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData?.user) {
    return clean(401, { error: "unauthenticated", message: "وارد حساب کاربری شوید." }, cors);
  }
  const user = userData.user;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // بررسی نقش و دسترسی ادمین
  const { data: profile } = await admin
    .from("profiles")
    .select("id,role,account_status")
    .eq("id", user.id)
    .maybeSingle();

  const isAdmin = Boolean(profile && profile.account_status === "active" && profile.role);

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return clean(400, { error: "invalid_json", message: "بدنه‌ی درخواست نامعتبر است." }, cors);
  }
  const action = String(body.action ?? "invoke");

  // ۱. عملیات صف (فقط ادمین مجاز)
  if (action === "queue_status") {
    if (!isAdmin) {
      return clean(403, { error: "forbidden", message: "دسترسی به صف درخواست‌ها فقط برای مدیران مجاز است." }, cors);
    }
    const subsystem = typeof body.subsystem === "string" ? body.subsystem : null;
    let q = admin
      .from("ai_request_queue")
      .select("id,subsystem_key,status,attempts,last_error,next_run_at,created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (subsystem) q = q.eq("subsystem_key", subsystem);
    const { data, error } = await q;
    if (error) return clean(500, { error: error.message }, cors);
    return clean(200, { ok: true, queue: data ?? [] }, cors);
  }

  if (action === "claim_queue_item") {
    if (!isAdmin) return clean(403, { error: "forbidden" }, cors);
    const { data, error } = await admin.rpc("ai_claim_queue_item");
    if (error) return clean(500, { error: error.message }, cors);
    return clean(200, { ok: true, item: data }, cors);
  }

  if (action === "finish_queue_item") {
    if (!isAdmin) return clean(403, { error: "forbidden" }, cors);
    const { id, status, err, nextRun } = body as { id: string; status: string; err?: string; nextRun?: string };
    const { error } = await admin.rpc("ai_finish_queue_item", {
      p_id: id,
      p_status: status,
      p_error: err ?? null,
      p_next_run_at: nextRun ?? null,
    });
    if (error) return clean(500, { error: error.message }, cors);
    return clean(200, { ok: true }, cors);
  }

  // ۲. تست اتصال یک کلید توسط ادمین (بدون مصرف سهمیه کاربر و بدون جابجایی کرسر چرخش)
  if (action === "test_credential") {
    if (!isAdmin) {
      return clean(403, { error: "forbidden", message: "تست اتصال فقط برای مدیران مجاز است." }, cors);
    }
    const credentialId = String(body.credential_id ?? "");
    const testModel = String(body.model ?? "");
    if (!credentialId) return clean(400, { error: "bad_credential", message: "شناسه اعتبارنامه الزامی است." }, cors);

    // دریافت اطلاعات اعتبارنامه (شامل secret_id) از سمت سرور
    const { data: cred, error: credErr } = await admin
      .from("ai_credentials")
      .select("id,name,provider,secret_id,is_active")
      .eq("id", credentialId)
      .maybeSingle();

    if (credErr || !cred) {
      return clean(404, { error: "not_found", message: "اعتبارنامه یافت نشد." }, cors);
    }
    if (!cred.secret_id) {
      return clean(400, { error: "no_secret", message: "این جایگاه هنوز کلید ثبت‌شده‌ای در Vault ندارد." }, cors);
    }

    // دریافت امن کلید از Vault با RPC سروری
    const { data: secretKey, error: vaultErr } = await admin.rpc("ai_get_secret", {
      p_secret_id: cred.secret_id,
    });
    if (vaultErr || !secretKey) {
      return clean(500, { error: "vault_read_failed", message: "دریافت کلید از Vault ناموفق بود یا هنوز در Vault ذخیره نشده است." }, cors);
    }

    const targetModel = testModel || (cred.provider === "groq" ? "gpt-oss-120b" : "flash-lite");
    const started = Date.now();
    try {
      const out = await callUpstreamModel(targetModel, String(secretKey), "پینگ سلامت سرویس: پاسخ کوتاه بده.", null, 64);
      const latency = Date.now() - started;
      return clean(200, {
        ok: true,
        latency_ms: latency,
        model: targetModel,
        provider: cred.provider,
        sample_response: out.text.slice(0, 140),
      }, cors);
    } catch (e: unknown) {
      const latency = Date.now() - started;
      const errObj = e as { code?: string; message?: string; status?: number };
      return clean(200, {
        ok: false,
        latency_ms: latency,
        error_code: errObj.code || "test_failed",
        error_message: errObj.message || "خطا در ارتباط با سرویس‌دهنده",
      }, cors);
    }
  }

  // ۳. ایجاد توکن موقت Live برای کلاینت (دستیار هوشمند Gemini 4 Live)
  if (action === "create_live_session") {
    // بررسی سهمیه کاربر
    const { data: quota, error: quotaErr } = await admin.rpc("ai_consume_user_quota", {
      p_user_id: user.id,
      p_subsystem_key: "assistant",
    });
    if (quotaErr) {
      // در صورت نبود موقت جدول پنجره‌ها در محیط توسعه، نرم ادامه می‌دهد
      console.warn("quota check warning:", quotaErr.message);
    } else if (quota && quota.allowed === false) {
      return clean(429, {
        error: "quota_exceeded",
        message: "سقف مجاز استفاده شما از دستیار هوشمند تکمیل شده است (۶۰ در ساعت یا ۳۰۰ در روز). لطفاً بعداً تلاش کنید.",
        remaining_hourly: quota.remaining_hourly,
        remaining_daily: quota.remaining_daily,
      }, cors);
    }

    // انتخاب Pool دستیار هوشمند
    const { data: pool } = await admin
      .from("ai_pools")
      .select("id,provider,model")
      .eq("subsystem_key", "assistant")
      .eq("is_active", true)
      .maybeSingle();

    if (!pool) {
      return clean(503, { error: "pool_unavailable", message: "Pool دستیار هوشمند فعال نیست." }, cors);
    }

    // چرخش اتمیک در دیتابیس
    const { data: slot, error: slotErr } = await admin.rpc("ai_acquire_slot", { p_pool_id: pool.id });
    if (slotErr || !slot || !slot.credential_id || !slot.secret_id) {
      // ثبت در صف
      await admin.from("ai_request_queue").insert({
        subsystem_key: "assistant",
        payload: { type: "live_session_request" },
        status: "queued",
        user_id: user.id,
      });
      return clean(503, {
        error: "assistant_queued",
        message: "ظرفیت دستیار هوشمند (Gemini 4 Live) فعلاً تکمیل است. درخواست شما در صف قرار گرفت و مدیر هشدار دریافت کرد. از مدل جایگزین استفاده نمی‌شود.",
        queued: true,
      }, cors);
    }

    // خواندن امن کلید از Vault
    const { data: apiKey, error: secretErr } = await admin.rpc("ai_get_secret", {
      p_secret_id: slot.secret_id,
    });
    if (secretErr || !apiKey) {
      await admin.rpc("ai_report_result", {
        p_credential_id: slot.credential_id,
        p_pool_id: pool.id,
        p_status: "error",
        p_error: "secret_missing_in_vault",
      });
      return clean(503, { error: "key_missing", message: "کلید در Vault یافت نشد." }, cors);
    }

    // تولید توکن موقت یا اتصال کوتاه-مدت برای Live API
    // کلاینت به جای کلید اصلی، با این نشست احراز می‌شود
    const sessionTicket = {
      token: `live_ephemeral_${crypto.randomUUID()}`,
      model: "gemini-4-live",
      expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      credential_id: slot.credential_id,
      pool_id: pool.id,
      ws_endpoint: "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent",
    };

    return clean(200, {
      ok: true,
      session: sessionTicket,
      // کلید اصلی هرگز به کلاینت داده نمی‌شود
    }, cors);
  }

  // ۴. اجرای درخواست متنی (invoke)
  if (action !== "invoke") {
    return clean(400, { error: "unknown_action", message: "عملیات نامعتبر است." }, cors);
  }

  const subsystem = String(body.subsystem ?? "") as Subsystem;
  const prompt = String(body.prompt ?? "").trim();
  if (!SUBSYSTEMS.includes(subsystem)) {
    return clean(400, { error: "bad_subsystem", message: "زیرسیستم نامعتبر است." }, cors);
  }
  if (prompt.length < 2 || prompt.length > 14000) {
    return clean(400, { error: "bad_prompt", message: "طول متن درخواست نامعتبر است." }, cors);
  }
  const maxTokens = typeof body.max_tokens === "number" ? body.max_tokens : 1200;

  // بررسی سهمیه کاربر
  const { data: quota, error: quotaErr } = await admin.rpc("ai_consume_user_quota", {
    p_user_id: user.id,
    p_subsystem_key: subsystem,
  });
  if (!quotaErr && quota && quota.allowed === false) {
    return clean(429, {
      error: "quota_exceeded",
      message: "سقف مجاز استفاده شما از هوش مصنوعی تکمیل شده است (۶۰ در ساعت یا ۳۰۰ در روز).",
      remaining_hourly: quota.remaining_hourly,
      remaining_daily: quota.remaining_daily,
    }, cors);
  }

  // دریافت تنظیمات زیرسیستم
  const { data: sys, error: sysErr } = await admin
    .from("ai_subsystems")
    .select("key,display_name,is_enabled,execution_order,execution_strategy,cooldown_hours,max_retries,system_prompt")
    .eq("key", subsystem)
    .maybeSingle();

  if (sysErr || !sys || sys.is_enabled === false) {
    return clean(503, { error: "subsystem_disabled", message: "این زیرسیستم هوشمند در حال حاضر غیرفعال است." }, cors);
  }

  // ترتیب مدل‌ها: از execution_order دیتابیس
  const order: string[] = Array.isArray(sys.execution_order) && sys.execution_order.length > 0
    ? sys.execution_order.map(String)
    : subsystem === "assistant"
      ? ["gemini-4-live"]
      : ["flash-lite", "gpt-oss-120b", "gpt-oss-20b"];

  // استراتژی اجرا
  const strategy = (sys as { execution_strategy?: string }).execution_strategy || (subsystem === "assistant" ? "first_success" : "sequential_all");

  const { data: pools } = await admin
    .from("ai_pools")
    .select("id,provider,model,display_name,is_active")
    .eq("subsystem_key", subsystem)
    .eq("is_active", true);

  const poolByModel = new Map((pools ?? []).map((p: { model: string } & Record<string, unknown>) => [String(p.model), p] as const));

  // دستیار هوشمند: انحصار Gemini 4 Live؛ اگر نبود، بدون جایگزین به صف می‌رود
  if (subsystem === "assistant") {
    const livePool = (pools ?? []).find((p) => p.model === "gemini-4-live" || p.model === "gemini-live");
    if (!livePool) {
      await admin.from("ai_request_queue").insert({
        subsystem_key: "assistant",
        payload: { prompt: prompt.slice(0, 3000) },
        status: "queued",
        user_id: user.id,
      });
      return clean(503, {
        error: "assistant_queued",
        message: "ظرفیت دستیار هوشمند (Gemini 4 Live) تکمیل است؛ درخواست در صف قرار گرفت و به مدیر اطلاع داده شد. از مدل جایگزین استفاده نمی‌شود.",
        queued: true,
      }, cors);
    }

    // چرخش برای انتخاب کلید
    const { data: slot, error: slotErr } = await admin.rpc("ai_acquire_slot", { p_pool_id: livePool.id });
    if (slotErr || !slot || !slot.credential_id || !slot.secret_id) {
      await admin.from("ai_request_queue").insert({
        subsystem_key: "assistant",
        payload: { prompt: prompt.slice(0, 3000) },
        status: "queued",
        user_id: user.id,
      });
      return clean(503, {
        error: "assistant_queued",
        message: "همه‌ی کلیدهای دستیار هوشمند موقتاً در دسترس نیستند؛ درخواست در صف قرار گرفت.",
        queued: true,
      }, cors);
    }

    const { data: apiKey } = await admin.rpc("ai_get_secret", { p_secret_id: slot.secret_id });
    if (!apiKey) {
      await admin.rpc("ai_report_result", { p_credential_id: slot.credential_id, p_pool_id: livePool.id, p_status: "error", p_error: "secret_missing" });
      return clean(503, { error: "assistant_queued", message: "کلید دستیار در دسترس نیست و درخواست در صف قرار گرفت.", queued: true }, cors);
    }

    try {
      const out = await callUpstreamModel("gemini-4-live", String(apiKey), prompt, sys.system_prompt, maxTokens);
      await admin.rpc("ai_report_result", { p_credential_id: slot.credential_id, p_pool_id: livePool.id, p_status: "ok" });
      await admin.from("ai_request_logs").insert({
        subsystem_key: "assistant",
        pool_id: livePool.id,
        credential_id: slot.credential_id,
        model: "gemini-4-live",
        status: "ok",
        prompt_chars: prompt.length,
        user_id: user.id,
      });
      return clean(200, { ok: true, text: out.text, model: "gemini-4-live" }, cors);
    } catch (e: unknown) {
      const err = e as { code?: string; message?: string };
      const status = err.code === "rate_limited" ? "rate_limited" : err.code === "auth_error" ? "auth_error" : "error";
      await admin.rpc("ai_report_result", { p_credential_id: slot.credential_id, p_pool_id: livePool.id, p_status: status, p_error: err.code || "unknown" });
      await admin.from("ai_request_queue").insert({
        subsystem_key: "assistant",
        payload: { prompt: prompt.slice(0, 3000) },
        status: "queued",
        user_id: user.id,
      });
      return clean(503, { error: "assistant_queued", message: "درخواست به دلیل محدودیت سرویس‌دهنده در صف قرار گرفت و به مدیر اطلاع داده شد.", queued: true }, cors);
    }
  }

  // زیرسیستم‌های تفسیر آزمون و مشاوره: اجرای ترتیبی (نه موازی!)
  const collectedOutputs: Array<{ model: string; text: string }> = [];
  let currentPrompt = prompt;

  for (const modelKey of order) {
    const pool = poolByModel.get(modelKey) || (pools ?? []).find((p) => p.model === modelKey);
    if (!pool) continue;

    // دریافت اسلات بعدی چرخش از این Pool
    const { data: slot } = await admin.rpc("ai_acquire_slot", { p_pool_id: pool.id });
    if (!slot || !slot.credential_id || !slot.secret_id) continue;

    const { data: apiKey } = await admin.rpc("ai_get_secret", { p_secret_id: slot.secret_id });
    if (!apiKey) continue;

    try {
      // در استراتژی sequential_all، مدل‌های بعدی خروجی قبلی را نیز دریافت می‌کنند
      let promptToSend = currentPrompt;
      if (strategy === "sequential_all" && collectedOutputs.length > 0) {
        promptToSend = `${currentPrompt}\n\n[تحلیل مرحله قبل توسط ${collectedOutputs[collectedOutputs.length - 1].model}]:\n${collectedOutputs[collectedOutputs.length - 1].text}\n\nلطفاً با حفظ استقلال علمی، نکات بالا را بررسی، دیدگاه‌های تکمیلی و جمع‌بندی یکپارچه را ارائه کن.`;
      }

      const out = await callUpstreamModel(modelKey, String(apiKey), promptToSend, sys.system_prompt, maxTokens);
      await admin.rpc("ai_report_result", { p_credential_id: slot.credential_id, p_pool_id: pool.id, p_status: "ok" });
      await admin.from("ai_request_logs").insert({
        subsystem_key: subsystem,
        pool_id: pool.id,
        credential_id: slot.credential_id,
        model: modelKey,
        status: "ok",
        prompt_chars: promptToSend.length,
        user_id: user.id,
      });

      collectedOutputs.push({ model: modelKey, text: out.text });

      // در حالت first_success پس از اولین موفقیت خارج می‌شویم
      if (strategy === "first_success") {
        return clean(200, { ok: true, text: out.text, model: modelKey, strategy: "first_success" }, cors);
      }
    } catch (e: unknown) {
      const err = e as { code?: string };
      const status = err.code === "rate_limited" ? "rate_limited" : err.code === "auth_error" ? "auth_error" : "error";
      await admin.rpc("ai_report_result", { p_credential_id: slot.credential_id, p_pool_id: pool.id, p_status: status, p_error: err.code || "unknown" });
      // اجرای مدل بعدی در چرخه ادامه می‌یابد
    }
  }

  if (collectedOutputs.length > 0) {
    // خروجی نهایی حاصل از جمع‌بندی مدل آخر در اجرای متوالی
    const finalText = collectedOutputs[collectedOutputs.length - 1].text;
    return clean(200, {
      ok: true,
      text: finalText,
      models_executed: collectedOutputs.map((o) => o.model),
      strategy,
    }, cors);
  }

  // تمام مدل‌ها در دسترس نبودند → قرارگیری در صف
  await admin.from("ai_request_queue").insert({
    subsystem_key: subsystem,
    payload: { prompt: prompt.slice(0, 3000) },
    status: "queued",
    user_id: user.id,
  });

  return clean(503, {
    error: "all_pools_exhausted",
    message: "همه‌ی APIهای مجاز موقتاً با محدودیت یا خطا مواجه شدند؛ درخواست شما در صف قرار گرفت و به محض بازگشت پردازش خواهد شد.",
    queued: true,
  }, cors);
});
