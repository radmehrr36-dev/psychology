# تغییرات پیشنهادی Edge Function `ai-gateway` (اعمال و Deploy نشده)

مطابق اصل ۷، سورس مستقرشده‌ی `supabase/functions/ai-gateway/` در این مرحله **تغییر داده نشده است**.
تمام عملیات قطعی دستیار مشاور و تولید پیش‌نویس برنامه (`invokeAi("pro_plan", ...)`) هم‌اکنون با نسخه‌ی فعلی `ai-gateway` و RPCهای موجود کار می‌کنند.
برای فعال‌شدن **Function Calling زنده‌ی Gemini Live مخصوص مشاور** و رفع یک ناهماهنگی موجود در پردازش صف، تغییرات زیر پس از تأیید مسئول پروژه در `ai-gateway` اعمال و با `supabase functions deploy ai-gateway` مستقر شوند:

---

## ۱) رفع ناهماهنگی وضعیت رضایت‌نامه در پردازش صف (`index.ts` خط ۳۰۰)

در `supabase/migrations/20261112000000_psychologist_practice.sql` خط ۲۱۸، ستون `client_consents.status` فقط مقادیر `'granted'` و `'revoked'` را می‌پذیرد.
اما در `supabase/functions/ai-gateway/index.ts` خط ۳۰۰ (شاخه‌ی `viaService` برای پردازش آیتم‌های صف `pro_plan`) نوشته شده است:

```ts
.eq("status", "active")
```

**اصلاح پیشنهادی:**

```ts
const { data: consent } = await admin
  .from("client_consents")
  .select("scope_manage_paths,revoked_at")
  .eq("relationship_id", relationshipId)
  .eq("status", "granted")
  .is("revoked_at", null)
  .maybeSingle();
```

بدون این اصلاح، درخواست‌های `pro_plan` که در صف قرار بگیرند هنگام اجرای `process_queue` با خطای `consent_or_relationship_invalid` رد می‌شوند (درخواست‌های مستقیم از `caller.rpc("pro_client_dossier")` استفاده می‌کنند و این مشکل را ندارند).

---

## ۲) صدور توکن موقت Live به‌صورت نقش‌محور در سمت سرور (`index.ts` → `case "live_token"`)

**اصل امنیتی:** هرگز نقش ارسالی از مرورگر پذیرفته نشود؛ نقش واقعی فقط از جدول `profiles` و تابع `is_verified_psychologist()` با JWT خود کاربر خوانده شود.

```ts
const { data: prof } = await admin
  .from("profiles")
  .select("account_kind,role,account_status")
  .eq("id", userId)
  .maybeSingle();

if (!prof || prof.role || prof.account_status !== "active") {
  return reply(403, { error: "forbidden", message: "دستیار زنده برای این نوع حساب فعال نیست." });
}

let liveMode: "user" | "psychologist" | "psychologist_unverified" = "user";
if (prof.account_kind === "psychologist") {
  const { data: isVer } = await caller.rpc("is_verified_psychologist");
  liveMode = isVer === true ? "psychologist" : "psychologist_unverified";
} else if (prof.account_kind !== "user") {
  return reply(403, { error: "forbidden", message: "دستیار زنده برای این نقش فعال نیست." });
}
```

و در `createLiveToken(apiKey, voice, { probe, mode })`:
- `systemInstruction`: بر اساس `mode` (`ASSISTANT_SYSTEM_PROMPT` برای `user`، `PRO_ASSISTANT_SYSTEM_PROMPT` برای `psychologist`).
- `tools`: بر اساس `mode` (`liveFunctionDeclarations(mode)`):
  - `user`: فقط ابزارهای عمومی + ابزارهای کاربر عادی (هیچ ابزار مشاوری در توکن قفل نمی‌شود).
  - `psychologist`: فقط ابزارهای عمومی + ابزارهای اختصاصی مشاور (هیچ ابزار `my_*` / `client_*` کاربر عادی در توکن قفل نمی‌شود).
  - `psychologist_unverified`: فقط ابزارهای عمومی جست‌وجو و `open_page`.

---

## ۳) افزودن اعلان ابزارهای مشاور به `assistant-tools.ts`

نام‌ها دقیقاً با `src/assistant/registry.ts` و `src/assistant/proTools.ts` یکسان است:

- `pro_dashboard_summary`
- `list_pro_clients` (`{ status? }`)
- `search_pro_clients` (`{ query, status?, open_if_single?, select_if_single? }`)
- `select_pro_client` (`{ relationship_id }`)
- `clear_selected_client`
- `get_selected_client_context`
- `list_client_requests`
- `respond_client_request` *(sensitive)* (`{ relationship_id, accept, note? }`)
- `list_pro_sessions` (`{ filter?, query?, date?, relationship_id?, use_selected_client? }`)
- `get_session_details` (`{ session_id }`)
- `respond_session_request` *(sensitive)* (`{ session_id, action, reason? }`)
- `propose_alternative_session` *(sensitive)* (`{ session_id, new_at, note? }`)
- `get_client_dossier_summary` (`{ relationship_id? }`)
- `get_client_test_results` (`{ relationship_id? }`)
- `list_client_exercises` (`{ relationship_id?, path_id?, filter? }`)
- `add_path_exercise` *(sensitive)* (`{ step_id, title, instructions, exercise_type?, duration_minutes?, due_date?, recurrence? }`)
- `update_path_exercise` *(sensitive)* (`{ path_id, exercise_id, title?, instructions?, start_date?, due_date?, recurrence?, duration_minutes?, status? }`)
- `generate_improvement_path` (`{ prompt, relationship_id? }`)
- `update_improvement_path_draft` (`{ instruction?, patch? }`)
- `save_improvement_path_draft` *(sensitive from model)* (`{ draft_id? }`)
- `publish_improvement_path` *(sensitive)* (`{ path_id?, draft_id? }`)
- `open_section` (`{ section_id, relationship_id? }`)

همچنین در `PRO_ASSISTANT_SYSTEM_PROMPT` قید شود:
- همیشه فارسی، حرفه‌ای، دقیق و کوتاه پاسخ بده.
- اگر مراجعی انتخاب نشده، هرگز مراجع را حدس نزن و بدون درخواست مشاور فهرست مراجعان را نشان نده.
- اگر چند مراجع هم‌نام وجود دارد، از مشاور بخواه مورد دقیق را انتخاب کند.
- مشارکت در تمرین را هرگز با بهبود واقعی وضعیت روان‌شناختی یا تغییر نتیجه آزمون یکی فرض نکن.
- هیچ برنامه بهبودی را بدون تأیید صریح مشاور منتشرشده اعلام نکن.
- هرگز یادداشت خصوصی یا نمره بدون رضایت `ai_summary` را جعل یا حدس نزن.
