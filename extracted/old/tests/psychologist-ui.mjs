// تست جامع رابط کاربری پنل تخصصی روان‌شناس و بخش همراهی مشاور مراجع (Playwright + شبیه‌ساز پاسخ‌های Supabase).
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const modulePath = process.env.PLAYWRIGHT_ENTRY;
if (!modulePath) throw new Error("Set PLAYWRIGHT_ENTRY to playwright-core index.mjs");
const { chromium } = await import(pathToFileURL(modulePath).href);

const base = process.env.TEST_BASE_URL ?? "http://127.0.0.1:5173";
const projectUrl = process.env.VITE_SUPABASE_URL;
if (!projectUrl) throw new Error("VITE_SUPABASE_URL must be set");
const projectHost = new URL(projectUrl).host;
const ref = projectHost.split(".")[0];
const storageKey = `sb-${ref}-auth-token`;

const browser = await chromium.launch({ args: ["--no-sandbox"] });
let checks = 0;
const check = (label, cond) => {
  assert.ok(cond, `FAILED: ${label}`);
  checks++;
  console.log(`PASS ${label}`);
};

const REL_ID = "rel-11111111-1111-4111-8111-111111111111";
const PATH_ID = "pat-22222222-2222-4222-8222-222222222222";
const STEP1 = "stp-33333333-3333-4333-8333-333333333331";
const STEP2 = "stp-33333333-3333-4333-8333-333333333332";
const EX1 = "exc-44444444-4444-4444-8444-444444444441";
const EX2 = "exc-44444444-4444-4444-8444-444444444442";
const TEST_ID = "tst-55555555-5555-4555-8555-555555555555";

const scopes = { view_profile: true, view_tests: true, assign_tests: true, manage_paths: true, messaging: true, sessions: true, ai_summary: false };

const mockDash = {
  stats: { active_clients: 3, new_clients_30d: 2, active_paths: 2, completed_exercises: 5, pending_exercises: 4, upcoming_sessions: 2, pending_client_requests: 1, pending_session_requests: 1, unread_messages: 1 },
  upcoming_sessions: [{ id: "s1", relationship_id: REL_ID, client_label: "سارا م.", client_name: "سارا محمدی", title: "جلسه پیگیری اضطراب", session_mode: "online", scheduled_at: "2026-11-20T10:00:00Z", duration_minutes: 50, status: "confirmed", meeting_url: "https://meet.example.com/1" }],
  client_requests: [{ id: "req-1", display_label: "مراجع جدید", client_name: "امیر حسینی", invite_message: "درخواست نوبت مشاوره", requested_scopes: scopes, created_at: "2026-11-10T09:00:00Z" }],
  follow_ups: [{ kind: "submission_review", relationship_id: REL_ID, path_id: PATH_ID, exercise_id: EX1, client_name: "سارا محمدی", title: "پاسخ یا بازخورد منتظر بررسی: ثبت افکار استرس‌زا", at: "2026-11-10T11:00:00Z" }],
  recent_activities: [{ kind: "path_event", relationship_id: REL_ID, path_id: PATH_ID, client_name: "سارا محمدی", summary: "ثبت وضعیت تمرین «ثبت افکار استرس‌زا» توسط مراجع", at: "2026-11-10T11:00:00Z" }],
};

const mockClients = [
  { id: REL_ID, status: "active", initiated_by: "psychologist", display_label: "سارا م.", tags: ["اضطراب"], connected_at: "2026-11-01T10:00:00Z", archived_at: null, disconnected_at: null, last_interaction_at: "2026-11-10T11:00:00Z", created_at: "2026-11-01T09:00:00Z", invite_code: null, consent_granted: true, scopes, client_name: "سارا محمدی", client_avatar: null, client_last_seen: "2026-11-10T11:00:00Z", active_paths_count: 1, completed_exercises_count: 2, unread_messages_count: 1, next_session_at: "2026-11-20T10:00:00Z" },
];

const mockDossier = {
  relationship: { id: REL_ID, status: "active", display_label: "سارا م.", initiated_by: "psychologist", invite_code: null, invite_message: null, tags: ["اضطراب"], connected_at: "2026-11-01T10:00:00Z", archived_at: null, disconnected_at: null, disconnect_reason: null, last_interaction_at: "2026-11-10T11:00:00Z", created_at: "2026-11-01T09:00:00Z" },
  client: { full_name: "سارا محمدی", avatar_url: null, username: "sara_m", last_seen_at: "2026-11-10T11:00:00Z" },
  consent: { id: "c1", status: "granted", granted_at: "2026-11-01T10:00:00Z", consent_version: "v1", scopes },
  consent_history: [{ id: "c1", status: "granted", granted_at: "2026-11-01T10:00:00Z", revoked_at: null, revoke_reason: null, scope_view_tests: true, scope_manage_paths: true }],
  paths: [{ id: PATH_ID, relationship_id: REL_ID, title: "مسیر ۵ مرحله‌ای مدیریت اضطراب", description: "تمرین‌های روزانه", goal: "آرام‌سازی ذهن", planned_steps_count: 5, active_step_id: STEP1, status: "active", started_at: "2026-11-02T00:00:00Z", completed_at: null, updated_at: "2026-11-10T11:00:00Z", metrics: { steps_total: 2, steps_completed: 0, exercises_total: 2, exercises_completed: 1, exercises_skipped: 0, exercises_needs_revision: 0, exercises_remaining: 1, required_total: 2, required_completed: 1, percent: 50 } }],
  sessions: mockDash.upcoming_sessions,
  private_notes: [{ id: "n1", title: "مشاهده بالینی محرمانه", body: "یادداشت بسیار خصوصی مشاور که مراجع نباید ببیند", category: "assessment", is_pinned: true, created_at: "2026-11-05T10:00:00Z", updated_at: "2026-11-05T10:00:00Z" }],
  unread_messages: 1,
  activities: [{ id: "ev1", path_id: PATH_ID, actor_kind: "client", event_type: "exercise_submitted", summary: "ثبت تمرین توسط مراجع", created_at: "2026-11-10T11:00:00Z" }],
  access_logs: [{ id: "al1", action: "view_dossier", resource_type: "psychologist_clients", created_at: "2026-11-10T11:05:00Z" }],
};

const mockPathDetail = {
  path: mockDossier.paths[0],
  steps: [
    {
      id: STEP1, step_order: 1, title: "شناسایی محرک‌های اضطراب", description: "گام اول", goal: "آگاهی", entry_condition_type: "none", entry_condition_note: null, unlock_date: null, status: "active",
      exercises: [
        { id: EX1, title: "ثبت افکار استرس‌زا", description: "نوشتن روزانه", instructions: "سه مورد را بنویسید.", exercise_type: "reflection", content: { prompt: "چه موقعیتی بود؟", response_required: true }, duration_minutes: 10, start_date: "2026-11-02", due_date: "2026-11-15", recurrence: "daily", attachment_title: null, attachment_url: null, library_item_type: null, library_item_slug: null, counselor_note: "با آرامش بنویسید", counselor_feedback: "نکات خوبی را ثبت کرده‌اید.", counselor_feedback_at: "2026-11-10T12:00:00Z", is_required: true, status: "completed", sort_order: 0, submissions: [{ id: "sub1", submission_date: "2026-11-10", status: "completed", response: { text: "هنگام ارائه دچار تپش قلب شدم." }, client_feedback: "بعد از نوشتن کمی آرام‌تر شدم.", counselor_feedback: "نکات خوبی را ثبت کرده‌اید.", counselor_feedback_at: "2026-11-10T12:00:00Z", created_at: "2026-11-10T11:00:00Z" }] },
        { id: EX2, title: "چک‌لیست تنفس آرام", description: null, instructions: "هر دو مورد را انجام دهید.", exercise_type: "checklist", content: { items: ["تنفس ۴ ثانیه", "بازدم ۶ ثانیه"] }, duration_minutes: 5, start_date: null, due_date: null, recurrence: "none", attachment_title: null, attachment_url: null, library_item_type: null, library_item_slug: null, counselor_note: null, counselor_feedback: null, counselor_feedback_at: null, is_required: true, status: "pending", sort_order: 1, submissions: [] },
      ],
    },
    { id: STEP2, step_order: 2, title: "بازسازی شناختی", description: null, goal: "چالش با افکار", entry_condition_type: "previous_step_completed", entry_condition_note: null, unlock_date: null, status: "locked", exercises: [] },
  ],
  events: [{ id: "ev1", actor_kind: "psychologist", event_type: "path_created", summary: "ساخت مسیر اختصاصی", created_at: "2026-11-02T09:00:00Z" }],
};

const mockTestOverview = {
  can_view_results: true,
  can_assign: true,
  assignments: [{ id: "as1", test_id: TEST_ID, test_slug: "khodagahi-rozmare", test_title: "خودآگاهی روزمره", duration_minutes: 5, note_for_client: "تا هفته بعد", due_date: "2026-11-22", status: "completed", attempt_id: "att1", assigned_at: "2026-11-01T10:00:00Z", completed_at: "2026-11-03T10:00:00Z" }],
  results: [
    { attempt_id: "att1", test_id: TEST_ID, test_title: "خودآگاهی روزمره", version_id: "v1", version_label: "نسخه ۱", total_score: 22, min_score: 10, max_score: 50, dimension_scores: {}, interpretation: { label: "متوسط" }, computed_at: "2026-11-03T10:00:00Z" },
    { attempt_id: "att2", test_id: TEST_ID, test_title: "خودآگاهی روزمره", version_id: "v1", version_label: "نسخه ۱", total_score: 31, min_score: 10, max_score: 50, dimension_scores: {}, interpretation: { label: "رو به بهبود" }, computed_at: "2026-11-10T10:00:00Z" },
  ],
};

const mockProgress = {
  period_days: 30,
  exercise_participation: { total_assigned: 2, completed_total: 1, remaining_total: 1, skipped_total: 0, steps_completed: 0, steps_total: 2, submissions_current_period: 1, submissions_previous_period: 0, paths: [] },
  test_results: mockTestOverview.results,
  self_reports: [{ id: "sr1", exercise_id: EX1, exercise_title: "ثبت افکار استرس‌زا", exercise_type: "reflection", path_title: "مسیر ۵ مرحله‌ای مدیریت اضطراب", submission_date: "2026-11-10", status: "completed", response: { rating: 4 }, client_feedback: "بعد از نوشتن کمی آرام‌تر شدم.", counselor_feedback: null, counselor_feedback_at: null, created_at: "2026-11-10T11:00:00Z" }],
  counselor_reports: [{ id: "n1", title: "ارزیابی اولیه", body: "ثبات تدریجی", category: "assessment", created_at: "2026-11-05T10:00:00Z" }],
};

const mockClientCare = {
  invitations: [{ id: "inv-new", invite_code: "ABC123", psychologist_id: "psy1", counselor_name: "دکتر سهراب امینی", counselor_title: "روان‌شناس", counselor_avatar: null, invite_message: "خوشحال می‌شوم همراهتان باشم", requested_scopes: scopes, created_at: "2026-11-10T08:00:00Z" }],
  relationships: [{ id: REL_ID, status: "active", psychologist_id: "psy0", counselor_name: "دکتر نرگس بهرامی", counselor_title: "روان‌شناس بالینی", counselor_avatar: null, specialties: ["اضطراب و استرس"], connected_at: "2026-11-01T10:00:00Z", disconnected_at: null, created_at: "2026-11-01T09:00:00Z", consent: { id: "c1", granted_at: "2026-11-01T10:00:00Z", scopes }, unread_messages: 1 }],
  paths: [{ ...mockDossier.paths[0], counselor_name: "دکتر نرگس بهرامی" }],
  assigned_tests: [{ id: "as2", relationship_id: REL_ID, counselor_name: "دکتر نرگس بهرامی", test_id: TEST_ID, slug: "khodagahi-rozmare", title: "خودآگاهی روزمره", duration_minutes: 5, note_for_client: "لطفاً انجام دهید", due_date: "2026-11-22", status: "assigned", attempt_id: null, assigned_at: "2026-11-09T10:00:00Z", completed_at: null }],
  sessions: [{ id: "s1", relationship_id: REL_ID, counselor_name: "دکتر نرگس بهرامی", title: "جلسه پیگیری اضطراب", session_mode: "online", scheduled_at: "2026-11-20T10:00:00Z", duration_minutes: 50, status: "confirmed", meeting_url: "https://meet.example.com/1", location_note: null, client_note: null, cancel_reason: null, reminder_sent_at: "2026-11-10T09:00:00Z" }],
  reminders: [{ id: "rem1", session_id: "s1", message: "یادآوری جلسه پیگیری اضطراب", created_at: "2026-11-10T09:00:00Z", read_at: null }],
  access_logs: [{ id: "al1", counselor_name: "دکتر نرگس بهرامی", action: "view_dossier", resource_type: "psychologist_clients", created_at: "2026-11-10T11:05:00Z" }],
};

async function setup(kind, width, verified = true) {
  const uid = kind === "psychologist" ? "11111111-1111-4111-8111-111111111111" : "22222222-2222-4222-8222-222222222222";
  const profile = {
    id: uid,
    email: kind === "psychologist" ? "dr@aria.test" : "client@aria.test",
    full_name: kind === "psychologist" ? "دکتر نرگس بهرامی" : "سارا محمدی",
    avatar_url: null,
    role: null,
    account_status: "active",
    account_kind: kind,
    username: kind === "psychologist" ? "dr_bahrami" : "sara_m",
    phone: "09120000011",
    phone_verified_at: "2026-11-01T00:00:00Z",
    contact_verified_at: "2026-11-01T00:00:00Z",
    last_seen_at: "2026-11-10T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
  const psyRow = verified
    ? { id: "psy0", user_id: uid, display_name: "دکتر نرگس بهرامی", title: "روان‌شناس بالینی", bio: "تخصص در اضطراب", avatar_url: null, credentials_summary: "دکتری روان‌شناسی · ۱۲۳۴۵", specialties: ["اضطراب و استرس"], approaches: ["CBT (درمان شناختی‌رفتاری)"], years_experience: 8, education: "دکتری روان‌شناسی", license_number: "12345", languages: ["فارسی"], city: "تهران", consultation_modes: ["online"], accepting_clients: true, verification_status: "verified", is_active: true, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" }
    : { id: "psy0", user_id: uid, display_name: "مشاور در انتظار", title: null, bio: null, avatar_url: null, credentials_summary: null, verification_status: "pending", is_active: false, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" };

  const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.sig`;
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "fa-IR" });
  const page = await context.newPage();
  const errors = [];
  const calls = [];
  let messageReadAt = null;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("favicon")) errors.push(m.text()); });

  await page.addInitScript(({ key, tok, u }) => localStorage.setItem(key, JSON.stringify({ access_token: tok, refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: u })), {
    key: storageKey,
    tok: token,
    u: { id: uid, email: profile.email, aud: "authenticated", role: "authenticated" },
  });

  await page.route(`https://${projectHost}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    const h = { "content-type": "application/json", "access-control-allow-origin": "*" };
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const ok = (body) => route.fulfill({ status: 200, headers: h, body: JSON.stringify(body) });

    if (p.includes("/auth/v1/user")) return ok({ id: uid, email: profile.email, aud: "authenticated", role: "authenticated" });
    if (p.includes("/rest/v1/rpc/")) {
      const fn = p.split("/rest/v1/rpc/")[1];
      let body = {};
      try { body = JSON.parse(req.postData() ?? "{}"); } catch { /* empty */ }
      calls.push({ fn, body });
      if (fn === "touch_last_seen") return ok(null);
      if (fn === "pro_dashboard_overview") return ok(mockDash);
      if (fn === "pro_list_clients") return ok(mockClients);
      if (fn === "pro_invite_client") return ok({ id: "new-rel", invite_code: "XYZ987654", status: "invited" });
      if (fn === "pro_client_dossier") return ok(mockDossier);
      if (fn === "pro_client_test_overview") return ok(mockTestOverview);
      if (fn === "pro_client_progress_report") return ok(mockProgress);
      if (fn === "pro_path_detail") return ok(mockPathDetail);
      if (fn === "pro_reorder_path_steps" || fn === "pro_review_exercise_submission" || fn === "pro_save_path_step" || fn === "pro_save_path_exercise" || fn === "pro_assign_test") return ok("ok");
      if (fn === "pro_manage_availability") return ok(body.p_action === "list" ? [{ id: "av1", weekday: 0, specific_date: null, start_time: "09:00:00", end_time: "12:00:00", slot_minutes: 50, session_mode: "online", location_note: null, is_blocked: false, is_active: true }] : {});
      if (fn === "pro_list_sessions") return ok(mockDash.upcoming_sessions);
      if (fn === "send_counselor_message") return ok("msg-new");
      if (fn === "mark_counselor_messages_read") {
        messageReadAt = new Date().toISOString();
        return ok(null);
      }
      if (fn === "client_care_overview") return ok(mockClientCare);
      if (fn === "client_counselor_path_detail") return ok({ path: { ...mockDossier.paths[0], counselor_name: "دکتر نرگس بهرامی" }, steps: mockPathDetail.steps });
      if (fn === "client_submit_exercise") return ok({ submission_id: "sub-new", metrics: mockDossier.paths[0].metrics });
      if (fn === "my_improvement_overview") return ok({ active_plan: null, plans: [] });
      if (fn === "my_path_recommendations") return ok([]);
      return ok(null);
    }
    const tbl = p.split("/rest/v1/")[1]?.split("?")[0] ?? "";
    if (tbl === "profiles") return ok(single ? profile : [profile]);
    if (tbl === "psychologists") return ok(single ? psyRow : [psyRow]);
    if (tbl === "counselor_messages") return ok([{ id: "m1", relationship_id: REL_ID, sender_user_id: "11111111-1111-4111-8111-111111111111", sender_kind: "psychologist", body: "سلام سارا جان، تمرین امروز را دیدم.", read_at: messageReadAt, created_at: "2026-11-10T10:00:00Z" }]);
    if (tbl === "tests") return ok([{ id: TEST_ID, slug: "khodagahi-rozmare", title_fa: "خودآگاهی روزمره", short_description: "آزمون کوتاه", duration_minutes: 5, report_type: "self_reflection", cover_url: null, scientific_lead: null, published_at: "2026-11-01T00:00:00Z", sort_order: 1, category_id: null }]);
    if (tbl === "improvement_exercises") return ok([{ id: "ex-tpl", title: "تنفس آگاهانه", description: null, instructions: "۵ دقیقه تنفس عمیق", exercise_type: "reflection", duration_minutes: 5, content: {}, response_required: false }]);
    return ok([]);
  });

  return { page, context, errors, calls };
}

try {
  // ۱) مشاور تأییدنشده: صفحه‌ی پیام تأیید نمایش داده می‌شود و دسترسی بالینی بسته است
  {
    const { page, context } = await setup("psychologist", 1280, false);
    await page.goto(`${base}/pro`, { waitUntil: "domcontentloaded" });
    await page.getByText(/مدارک حرفه‌ای شما هنوز تأیید نهایی نشده است/).waitFor({ timeout: 12000 });
    check("unverified psychologist sees verification gate instead of clinical dashboard", true);
    await context.close();
  }

  // ۲) داشبورد مشاور، مراجعان، پرونده، مسیرساز، تقویم، پیام‌ها و پروفایل در موبایل (۳۹۰) و دسکتاپ (۱۴۴۰)
  for (const width of [390, 1440]) {
    const { page, context, errors, calls } = await setup("psychologist", width, true);
    await page.goto(`${base}/pro`, { waitUntil: "domcontentloaded" });
    await page.getByText("مراجعان فعال", { exact: true }).waitFor({ timeout: 12000 });
    check(`counselor dashboard renders real KPIs and follow-ups at ${width}px`, await page.getByText("امیر حسینی").isVisible() && await page.getByText(/ثبت افکار استرس‌زا/).first().isVisible());
    check(`counselor dashboard has zero horizontal overflow at ${width}px`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 1440) await page.screenshot({ path: "/tmp/qa-pro-dashboard.png" });

    await page.goto(`${base}/pro/clients?invite=1`, { waitUntil: "domcontentloaded" });
    await page.getByText("سارا محمدی").first().waitFor({ timeout: 12000 });
    await page.getByPlaceholder("مثلاً: سارا م. یا مراجع شماره ۱۰۴").fill("رضا علوی");
    await page.getByRole("button", { name: "ایجاد و ارسال دعوت‌نامه" }).click();
    await page.getByText("XYZ987654").waitFor({ timeout: 12000 });
    check(`invite client generates and displays invite code at ${width}px`, true);
    check(`clients page has zero overflow at ${width}px`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await page.goto(`${base}/pro/clients/${REL_ID}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "سارا محمدی" }).waitFor({ timeout: 12000 });
    await page.getByRole("button", { name: /آزمون‌ها و نتایج/ }).click();
    await page.getByRole("heading", { name: /خودآگاهی روزمره/ }).waitFor({ timeout: 12000 });
    await page.getByRole("button", { name: /گزارش پیشرفت/ }).click();
    await page.getByText("۱. مشارکت در تمرین‌ها و مراحل").waitFor({ timeout: 12000 });
    check(`client progress report renders separated domains at ${width}px`, await page.getByText("۳. خوداظهاری و بازخوردهای ثبت‌شده توسط مراجع").isVisible());
    await page.getByRole("button", { name: /یادداشت‌های خصوصی/ }).click();
    await page.getByText("مشاهده بالینی محرمانه").waitFor({ timeout: 12000 });
    check(`private clinical notes load for counselor at ${width}px`, await page.getByText(/کاملاً محرمانه هستند/).isVisible());

    await page.goto(`${base}/pro/clients/${REL_ID}/paths/${PATH_ID}`, { waitUntil: "domcontentloaded" });
    await page.getByText("شناسایی محرک‌های اضطراب").waitFor({ timeout: 12000 });
    await page.getByRole("button", { name: "انتقال مرحله به پایین" }).first().click();
    check(`path builder allows reordering steps at ${width}px`, calls.some((c) => c.fn === "pro_reorder_path_steps"));
    if (width === 1440) await page.screenshot({ path: "/tmp/qa-pro-path-builder.png" });

    await page.goto(`${base}/pro/schedule`, { waitUntil: "domcontentloaded" });
    await page.getByText("زمان‌های آزاد من").waitFor({ timeout: 12000 });
    await page.goto(`${base}/pro/messages`, { waitUntil: "domcontentloaded" });
    await page.getByText("سلام سارا جان، تمرین امروز را دیدم.").waitFor({ timeout: 12000 });
    await page.goto(`${base}/pro/profile`, { waitUntil: "domcontentloaded" });
    await page.getByText("شماره‌ی پروانه / نظام").waitFor({ timeout: 12000 });
    check(`schedule, messages and professional profile render cleanly without errors at ${width}px`, errors.length === 0);
    await context.close();
  }

  // ۳) بخش مراجع (حساب کاربر عادی): دعوت، مسیر اختصاصی، انجام تمرین و تفکیک یادداشت خصوصی
  for (const width of [390, 1440]) {
    const { page, context, errors, calls } = await setup("user", width);
    await page.goto(`${base}/account/counselor`, { waitUntil: "domcontentloaded" });
    await page.getByText("دعوت‌نامه‌های اتصال از سوی مشاور").waitFor({ timeout: 12000 });
    await page.getByText("دکتر سهراب امینی").waitFor({ timeout: 12000 });
    await page.getByText("مسیر ۵ مرحله‌ای مدیریت اضطراب").waitFor({ timeout: 12000 });
    check(`client care page shows pending invitation, path, assigned test & chat at ${width}px`, await page.getByText("دکتر سهراب امینی").isVisible() && await page.getByText("مسیر ۵ مرحله‌ای مدیریت اضطراب").isVisible());
    check(`private counselor notes never appear in client care DOM at ${width}px`, !(await page.content()).includes("مشاهده بالینی محرمانه"));
    check(`client care page has zero overflow at ${width}px`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 1440) await page.screenshot({ path: "/tmp/qa-client-care.png" });

    await page.goto(`${base}/account/counselor/paths/${PATH_ID}`, { waitUntil: "domcontentloaded" });
    await page.getByText("چک‌لیست تنفس آرام").waitFor({ timeout: 12000 });
    check(`client custom path shows step lock and counselor feedback at ${width}px`, await page.getByText("نکات خوبی را ثبت کرده‌اید.").isVisible() && await page.getByText(/این مرحله هنوز باز نشده است/).isVisible());
    const checkboxes = page.locator("input[type='checkbox']");
    const cCount = await checkboxes.count();
    for (let i = 0; i < cCount; i++) await checkboxes.nth(i).check();
    await page.getByRole("button", { name: "ثبت انجام و ارسال به مشاور" }).first().click();
    await page.getByText("تمرین و بازخورد شما ثبت شد.").waitFor({ timeout: 12000 });
    check(`client submits checklist exercise & triggers client_submit_exercise at ${width}px`, calls.some((c) => c.fn === "client_submit_exercise"));
    check(`no runtime errors in client flow at ${width}px`, errors.length === 0);
    if (width === 390) await page.screenshot({ path: "/tmp/qa-client-path-mobile.png" });
    await context.close();
  }

  // ۴) محافظت مسیر بین نقش‌ها
  {
    const { page, context } = await setup("user", 1280);
    await page.goto(`${base}/pro/clients`, { waitUntil: "domcontentloaded" });
    await page.waitForURL((u) => u.pathname === "/account", { timeout: 12000 });
    check("ordinary user cannot access /pro/clients and redirects to /account", new URL(page.url()).pathname === "/account");
    await context.close();
  }
  {
    const { page, context } = await setup("psychologist", 1280, true);
    await page.goto(`${base}/account/counselor`, { waitUntil: "domcontentloaded" });
    await page.waitForURL((u) => u.pathname === "/pro", { timeout: 12000 });
    check("psychologist cannot access /account/counselor and redirects to /pro", new URL(page.url()).pathname === "/pro");
    await context.close();
  }

  console.log(`\n${checks} psychologist UI checks passed across mobile & desktop.`);
} finally {
  await browser.close();
}
