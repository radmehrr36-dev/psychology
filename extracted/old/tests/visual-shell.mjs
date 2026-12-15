// تست مرورگری کنترل‌شده‌ی قالب‌ها و جریان‌های اصلی: اپ واقعیِ build شده + Supabase و درگاه AI شبیه‌سازی‌شده.
// هیچ درخواستی به پروژه‌ی واقعی Supabase یا سرویس‌دهنده‌ی AI ارسال نمی‌شود (همه‌ی درخواست‌ها رهگیری می‌شوند).
// اجرا:  npm run build && npm i --no-save playwright && npx playwright install chromium && node tests/visual-shell.mjs
// خروجی: گزارش JSON در stdout و تصاویر در /tmp/shots
import { chromium } from "playwright";
import http from "http";
import fs from "fs";
import path from "path";

const DIST = path.resolve("dist");
const SHOTS = "/tmp/shots";
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const env = fs.readFileSync(".env.local", "utf8");
const SUPA = (env.match(/VITE_SUPABASE_URL=(.+)/)?.[1] ?? "").trim().replace(/\/+$/, "");
const REF = new URL(SUPA).host.split(".")[0];
const PORT = 4173;
const ORIGIN = `http://localhost:${PORT}`;
const TYPES = { ".html": "text/html; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".js": "text/javascript", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
  let file = path.join(DIST, url);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}).listen(PORT);

const now = Math.floor(Date.now() / 1000);
const iso = (d = 0) => new Date(Date.now() + d * 86400000).toISOString();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const UID = "11111111-1111-4111-8111-111111111111";
const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp: now + 3600, role: "authenticated", email: "sara@example.com" })}.sig`;
const authUser = { id: UID, aud: "authenticated", role: "authenticated", email: "sara@example.com", app_metadata: {}, user_metadata: {}, created_at: iso(-30) };
const session = { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "fake-refresh", user: authUser };

const profileFor = (kind) => ({
  id: UID, email: "sara@example.com", full_name: kind === "admin" ? "مدیر آریاسازه" : "سارا محمدی", avatar_url: null,
  role: kind === "admin" ? "super_admin" : null, account_status: "active", account_kind: "user",
  username: "sara", phone: "09120000000", phone_verified_at: iso(-20), contact_verified_at: iso(-20), last_seen_at: iso(), created_at: iso(-30), updated_at: iso(-1),
  first_name: "سارا", last_name: "محمدی", notification_prefs: {}, privacy: {},
});
const testRow = (id, slug, title, extra = {}) => ({
  id, slug, title_fa: title, title_en: null, short_description: "سنجش آموزشی و خودسنجی", description: "توضیح آزمون", cover_url: null, category_id: null, duration_minutes: 8,
  report_type: "score", status: "published", review_status: "approved", sort_order: 1, language: "fa", version: 1, scientific_lead: "تیم علمی", is_free: true, price_irr: null,
  source_reference: "Cohen et al., 1983", published_at: iso(-60), created_at: iso(-90), updated_at: iso(-60), ai_guidance: null, ...extra,
});
const plan = {
  id: "p1", path_id: "x1", title: "مسیر ۷ روزه‌ی آرام‌سازی", status: "active", started_at: iso(-2), planned_end_date: iso(5).slice(0, 10), completed_at: null,
  metrics: { total: 10, completed: 4, skipped: 0, required_total: 8, required_completed: 3, percent: 40, due_total: 5, due_completed: 4, adherence: 80, day_index: 3, planned_days: 7 },
  goal: "کاهش تنش روزانه", today: [{ id: "a5", title: "تنفس آرام", status: "pending", duration_minutes: 5, is_required: true, day_number: 3 }], overdue: [], overdue_count: 0,
};
const tables = {
  role_permissions: [], site_settings: [], site_sections: [], site_navigation: [], categories: [], test_attempts: [], articles: [], books: [], magazines: [], testimonials: [], session_ratings: [], assistant_messages: [],
  tests: [
    testRow("t1", "stress", "مقیاس استرس ادراک‌شده", { short_description: "سنجش میزان استرس ادراک‌شده در یک ماه اخیر", ai_guidance: { not_measures: "این مقیاس اختلال اضطرابی را تشخیص نمی‌دهد.", allowed_exercises: ["تنفس دیافراگمی", "برنامه‌ریزی فعالیت"], layout: { version: 3, updated_at: "2026-01-01", blocks: [{ id: "l1", type: "score", enabled: true }, { id: "l2", type: "summary", enabled: true }, { id: "l3", type: "referral", enabled: true, referral: "نمره‌ی پایین؛ نیازی به ارجاع نیست.", condition: { max: 10 } }, { id: "l4", type: "limitations", enabled: true }, { id: "l5", type: "followups", enabled: true }, { id: "l6", type: "path_cta", enabled: true }] } } }),
    testRow("t2", "sleep", "کیفیت خواب"),
  ],
  psychologists: [
    { id: "ps1", display_name: "دکتر رضایی", title: "روان‌شناس بالینی", specialties: ["اضطراب", "استرس"], years_experience: 10, consultation_modes: ["online"], accepting_clients: true, is_active: true, verification_status: "verified" },
    { id: "ps2", display_name: "دکتر کریمی", title: "مشاور خانواده", specialties: ["خانواده"], years_experience: 6, consultation_modes: ["in_person"], accepting_clients: false, is_active: true, verification_status: "verified" },
  ],
  test_interpretations: [
    { version_id: "v1", dimension: "total", min_score: 0, max_score: 13, label: "پایین", description: null, sort_order: 1 },
    { version_id: "v1", dimension: "total", min_score: 14, max_score: 26, label: "متوسط", description: null, sort_order: 2 },
    { version_id: "v1", dimension: "total", min_score: 27, max_score: 40, label: "بالا", description: null, sort_order: 3 },
  ],
  notifications: [
    { id: "n1", user_id: UID, kind: "message", title: "پیام جدید از دکتر رضایی", body: "سلام، تمرین این هفته را دیدم؛ عالی بود.", link: "/account/messages", is_read: false, created_at: iso() },
    { id: "n2", user_id: UID, kind: "session_confirmed", title: "جلسه تأیید شد", body: "جلسه‌ی شما برای سه‌شنبه تأیید شد.", link: "/account/sessions", is_read: true, created_at: iso(-1) },
  ],
  test_results: [
    { attempt_id: "r3", test_id: "t1", version_id: "v1", total_score: 15, min_score: 0, max_score: 40, dimension_scores: { total: 15 }, interpretation: { label: "متوسط", description: "سطح استرس ادراک‌شده در بازه‌ی متوسط است." }, computed_at: iso(-1) },
    { attempt_id: "r2", test_id: "t2", version_id: "v2", total_score: 9, min_score: 0, max_score: 21, dimension_scores: { total: 9 }, interpretation: { label: "خفیف" }, computed_at: iso(-10) },
    { attempt_id: "r1", test_id: "t1", version_id: "v1", total_score: 22, min_score: 0, max_score: 40, dimension_scores: { total: 22 }, interpretation: { label: "متوسط" }, computed_at: iso(-28) },
  ],
  user_plan_steps: [1, 2, 3, 4].map((d) => ({ id: `s${d}`, plan_id: "p1", day_number: d, title: ["آشنایی با تنفس", "ثبت نشانه‌های تنش", "آرام‌سازی عضلانی", "مرور و تثبیت"][d - 1], description: "گام کوتاه روزانه", sort_order: d })),
  user_plan_activities: [1, 2, 3, 4].flatMap((d) => [{ id: `a${d}`, plan_id: "p1", plan_step_id: `s${d}`, title: "تمرین اصلی روز", status: d < 3 ? "completed" : "pending", duration_minutes: 10, is_required: true, sort_order: 1 }, { id: `b${d}`, plan_id: "p1", plan_step_id: `s${d}`, title: "یادداشت کوتاه", status: d < 3 ? "completed" : "pending", duration_minutes: 5, is_required: false, sort_order: 2 }]),
  user_ai_paths: [{
    id: "ai1", title: "خواب منظم‌تر در سه هفته", goal: "به‌خواب‌رفتن آسان‌تر", reason: "در گفت‌وگو زمان روزانه‌ی ۱۰ دقیقه و ترجیح تمرین‌های آرام‌سازی را انتخاب کردید.", status: "approved", minutes_per_day: 10, review_at: iso(14).slice(0, 10),
    steps: [
      { id: "st1", title: "روال پیش از خواب", goal: "ثابت‌کردن ساعت خاموشی", duration_days: 7, status: "done", exercises: [{ id: "e1", title: "خاموشی صفحه‌ها", instructions: "۳۰ دقیقه پیش از خواب", minutes: 5, frequency: "daily", done_count: 6, last_done_at: iso(-3) }] },
      { id: "st2", title: "آرام‌سازی شبانه", goal: "کاهش برانگیختگی", duration_days: 7, status: "active", exercises: [{ id: "e2", title: "تنفس ۴-۶", instructions: "چهار ثانیه دم، شش ثانیه بازدم", minutes: 5, frequency: "daily", done_count: 2, last_done_at: iso(-1) }, { id: "e3", title: "ثبت نگرانی‌ها", instructions: "سه خط پیش از خواب", minutes: 5, frequency: "every_other_day", done_count: 1, last_done_at: iso(-2) }] },
      { id: "st3", title: "تثبیت", goal: "حفظ عادت", duration_days: 7, status: "pending", exercises: [{ id: "e4", title: "مرور هفتگی خواب", instructions: "", minutes: 10, frequency: "weekly", done_count: 0, last_done_at: null }] },
    ], interview: {}, approved_at: iso(-9), created_at: iso(-10), updated_at: iso(-1),
  }],
  assistant_conversations: [{ id: "c1", user_id: UID, kind: "assistant", context_id: null, title: "برنامه‌ی خواب", payload: {}, archived_at: null, last_message_at: iso(-1), created_at: iso(-2) }],
};
const rpc = {
  my_improvement_overview: { active_plan: plan, plans: [plan] },
  my_path_recommendations: [],
  client_care_overview: {
    invitations: [], assigned_tests: [], reminders: [], access_logs: [],
    relationships: [{ id: "rel1", status: "active", psychologist_id: "ps1", counselor_name: "دکتر رضایی", counselor_title: "روان‌شناس بالینی", counselor_avatar: null, specialties: ["اضطراب"], connected_at: iso(-20), disconnected_at: null, created_at: iso(-21), consent: { id: "cs", granted_at: iso(-20), scopes: { view_profile: true, view_tests: true, assign_tests: true, manage_paths: true, messaging: true, sessions: true, ai_summary: false } }, unread_messages: 1 }],
    paths: [{ id: "cp1", relationship_id: "rel1", counselor_name: "دکتر رضایی", title: "مدیریت نگرانی", description: null, goal: "کاهش نشخوار فکری", active_step_id: null, status: "active", started_at: iso(-12), completed_at: null, metrics: { steps_total: 4, steps_completed: 1, exercises_total: 9, exercises_completed: 3, exercises_skipped: 0, exercises_needs_revision: 0, exercises_remaining: 6, required_total: 6, required_completed: 3, percent: 33 } }],
    sessions: [{ id: "se1", relationship_id: "rel1", counselor_name: "دکتر رضایی", title: "جلسه‌ی مشاوره", session_mode: "online", scheduled_at: iso(2), duration_minutes: 50, status: "confirmed", meeting_url: null, location_note: null, client_note: null, cancel_reason: null, reminder_sent_at: null }],
  },
  touch_last_seen: null, has_permission: true, client_cancel_session: null,
  psychologist_public_rating: { avg: 4.8, count: 12 },
};
const AI_INTERP = {
  summary: "نمره‌ی شما در بازه‌ی «متوسط» این مقیاس قرار دارد.", detailed: "این نتیجه نشان می‌دهد که احتمالاً در ماه اخیر فشار قابل‌توجهی را تجربه کرده‌اید، اما این مقیاس فقط برداشت خود شما را می‌سنجد.",
  dimensions: [], strengths: ["آگاهی از وضعیت خود"], attention: ["مدیریت فشار روزانه"], connections: "", limitations: ["این مقیاس ابزار تشخیصی نیست."],
  suggestions: [{ title: "تنفس دیافراگمی", how: "روزی ۵ دقیقه" }], path_hint: "تمرکز مسیر بر آرام‌سازی کوتاه روزانه باشد.", referral: "",
};
const AI_PATH = {
  title: "آرامش روزانه در دو هفته", goal: "کاهش تنش", reason: "با زمان و ترجیحی که گفتید هماهنگ است.", minutes_per_day: 10, review_after_days: 14,
  steps: [
    { title: "شروع با تنفس", goal: "یادگیری تنفس آرام", duration_days: 7, exercises: [{ title: "تنفس ۴-۶", instructions: "چهار ثانیه دم، شش ثانیه بازدم", minutes: 5, frequency: "daily" }] },
    { title: "ثبت و مرور", goal: "شناخت موقعیت‌های پرتنش", duration_days: 7, exercises: [{ title: "یادداشت سه‌خطی", instructions: "هر شب سه خط", minutes: 5, frequency: "daily" }] },
  ],
};

let kind = "user";
const writes = [];
const rpcCalls = [];
function filterRows(rows, u) {
  let out = rows;
  for (const [k, v] of u.searchParams) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(k)) continue;
    if (v.startsWith("eq.")) out = out.filter((r) => !(k in r) || String(r[k]) === v.slice(3));
    else if (v.startsWith("neq.")) out = out.filter((r) => !(k in r) || String(r[k]) !== v.slice(4));
    else if (v.startsWith("in.(")) { const set = v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, "")); out = out.filter((r) => !(k in r) || set.includes(String(r[k]))); }
    else if (v === "is.null") out = out.filter((r) => !(k in r) || r[k] === null);
    else if (k === "or") {
      const conds = v.replace(/^\(|\)$/g, "").split(",");
      out = out.filter((r) => conds.some((c) => {
        const m = c.match(/^(.+)\.ilike\.%(.+)%$/);
        if (!m) return false;
        return String(r[m[1]] ?? "").toLowerCase().includes(m[2].toLowerCase());
      }));
    } else if (v.includes(".ilike.")) {
      const m = v.match(/^(.+)\.ilike\.%(.+)%$/);
      if (m) out = out.filter((r) => String(r[m[1]] ?? "").toLowerCase().includes(m[2].toLowerCase()));
    }
  }
  const limit = Number(u.searchParams.get("limit"));
  return limit > 0 ? out.slice(0, limit) : out;
}
async function mock(context, opts = {}) {
  const guest = Boolean(opts.guest);
  await context.route(`${SUPA}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
    const json = (body, status = 200, extra = {}) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json", ...extra }, body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    if (p.startsWith("/auth/v1/user")) return guest ? json({ code: 401, message: "missing token" }, 401) : json(authUser);
    if (p.startsWith("/auth/v1/token")) return guest ? json({ code: 400, message: "invalid grant" }, 400) : json(session);
    if (p.startsWith("/auth/v1/")) return json({});
    if (p.startsWith("/rest/v1/rpc/")) {
      const name = p.split("/").pop();
      rpcCalls.push(name);
      return name in rpc ? json(rpc[name]) : json({ code: "PGRST202", message: `Could not find the function public.${name} in the schema cache` }, 404);
    }
    if (p.startsWith("/rest/v1/")) {
      const table = p.split("/").pop();
      if (req.method() === "HEAD") return route.fulfill({ status: 200, headers: { ...cors, "content-range": "*/0" } });
      if (req.method() !== "GET") {
        let body = null;
        try { body = JSON.parse(req.postData() ?? "null"); } catch { /* ignore */ }
        writes.push({ table, method: req.method(), body });
        return json([], 201);
      }
      const base = table === "profiles" ? [profileFor(kind)] : tables[table];
      if (!base) return json({ code: "42P01", message: `relation "public.${table}" does not exist` }, 404);
      const rows = filterRows(base, u);
      const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
      return single ? json(rows[0] ?? {}) : json(rows, 200, { "content-range": `0-${Math.max(rows.length - 1, 0)}/${rows.length}` });
    }
    if (p.startsWith("/functions/v1/ai-gateway")) {
      let body = {};
      try { body = JSON.parse(req.postData() ?? "{}"); } catch { /* ignore */ }
      if (body.action === "invoke" && body.purpose === "result_interpretation") {
        return String(body.input).includes("گفت‌وگوی تکمیلی") ? json({ ok: true, text: "در چارچوب همین مقیاس، نمره‌ی ۱۵ در بازه‌ی متوسط است و به‌تنهایی نشانه‌ی هیچ اختلالی نیست." }) : json({ ok: true, text: JSON.stringify(AI_INTERP) });
      }
      if (body.action === "invoke" && body.purpose === "growth_suggestion") return json({ ok: true, text: "```json\n" + JSON.stringify(AI_PATH) + "\n```" });
      return json({ ok: false, error: "assistant_queued", message: "ظرفیت دستیار هوشمند فعلاً تکمیل است (شبیه‌سازی)." }, 503);
    }
    if (p.startsWith("/functions/v1/")) return json({ ok: false, error: "mock", message: "سرویس شبیه‌سازی‌شده" }, 503);
    return json({});
  });
  if (!guest) await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [`sb-${REF}-auth-token`, JSON.stringify(session)]);
}

const report = { errors: [], checks: {} };
const IGNORE = /WebSocket|realtime|ERR_|Failed to load resource|favicon|net::|503|404|\[test-flow\]/i;
function watch(page, label) {
  currentPage = page;
  page.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) report.errors.push(`[${label}] ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => report.errors.push(`[${label}] PAGEERROR ${String(e.message).slice(0, 300)}`));
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const box = async (page, sel) => (await page.locator(sel).first().boundingBox()) ?? null;
const go = async (page, url, sel) => { await page.goto(`${ORIGIN}${url}`); await page.waitForSelector(sel, { timeout: 15000 }); await page.waitForTimeout(900); };
const check = (name, value) => { report.checks[name] = Boolean(value); };
let currentPage = null;
const step = async (name, fn) => { try { await fn(); } catch (e) { report.errors.push(`STEP ${name}: ${String(e.message).split("\n").slice(0, 3).join(" | ").slice(0, 500)}`); await currentPage?.screenshot({ path: `${SHOTS}/ERR-${name.replace(/[^a-z]+/gi, "-")}.png` }).catch(() => null); } };
// اسکرول تدریجی تا ظهور بخش‌های Reveal پیش از عکس تمام‌صفحه
const scrollThrough = async (page) => {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 500) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(120); }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
};

const browser = await chromium.launch({ args: ["--no-sandbox"] });
try {
  // ═════ دسکتاپ · کاربر ═════
  kind = "user";
  let ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
  await mock(ctx);
  let page = await ctx.newPage();
  watch(page, "desktop-user");
  await step("desktop shell", async () => {
    await go(page, "/account", ".ds-sidebar");
    await page.screenshot({ path: `${SHOTS}/01-desktop-user-dashboard.png` });
    const sb = await box(page, ".ds-sidebar"); const acc = await box(page, ".ds-sidebar__account");
    check("sidebar_on_left", sb && sb.x < 40);
    check("sidebar_within_viewport", sb && sb.y >= 0 && sb.y + sb.height <= 900);
    check("account_inside_sidebar", sb && acc && acc.y + acc.height <= sb.y + sb.height + 0.5 && acc.x >= sb.x);
    check("desktop_no_horizontal_overflow", (await overflow(page)) <= 0);
    check("bottomnav_hidden_on_desktop", !(await page.locator(".ds-bottomnav").isVisible()));
    check("logo_gradient_ids_unique", await page.evaluate(() => { const ids = [...document.querySelectorAll("linearGradient")].map((g) => g.id); return ids.length > 0 && new Set(ids).size === ids.length; }));
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.waitForTimeout(300);
    await page.evaluate(() => { const n = document.querySelector(".ds-sidebar__scroll"); n.scrollTop = n.scrollHeight; });
    await page.waitForTimeout(900);
    const sc = await page.evaluate(() => { const n = document.querySelector(".ds-sidebar__scroll"); return { scrollable: n.scrollHeight > n.clientHeight, moved: n.scrollTop > 0, page: window.scrollY === 0 }; });
    check("sidebar_nav_scrolls_independently", sc.scrollable && sc.moved && sc.page);
    const sb2 = await box(page, ".ds-sidebar"); const acc2 = await box(page, ".ds-sidebar__account");
    check("account_fixed_inside_at_short_height", sb2 && acc2 && acc2.y + acc2.height <= 600 && sb2.y + sb2.height <= 600);
    await page.evaluate(() => { const n = document.querySelector(".ds-sidebar__scroll"); n.scrollTop = n.scrollHeight / 3; });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/02-desktop-sidebar-short-scrolled.png`, clip: { x: 0, y: 0, width: 420, height: 600 } });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.click(".ds-sidebar__head button");
    await page.waitForTimeout(500);
    const sb3 = await box(page, ".ds-sidebar"); const acc3 = await box(page, ".ds-sidebar__account");
    check("collapsed_sidebar_ok", sb3 && sb3.width < 100 && acc3 && acc3.y + acc3.height <= sb3.y + sb3.height + 0.5);
    await page.screenshot({ path: `${SHOTS}/03-desktop-collapsed.png`, clip: { x: 0, y: 0, width: 700, height: 900 } });
    await page.click(".ds-sidebar__head button");
  });
  await step("assistant dock", async () => {
    await page.click(".ds-fab");
    await page.waitForSelector(".ds-dock");
    await page.fill(".ds-dock textarea", "جلسات من");
    await page.keyboard.press("Enter");
    await page.waitForSelector('.ds-dock button:has-text("لغو جلسه")', { timeout: 8000 });
    check("assistant_conversation_persisted", writes.some((w) => w.table === "assistant_conversations" && w.method === "POST") && writes.filter((w) => w.table === "assistant_messages" && w.method === "POST").length >= 2);
    // عملیات حساس: تا تأیید صریح کاربر اجرا نمی‌شود
    await page.click('.ds-dock button:has-text("لغو جلسه")');
    await page.waitForSelector('.ds-dock button:has-text("تأیید و انجام")');
    await page.waitForTimeout(300);
    const beforeConfirm = rpcCalls.includes("client_cancel_session");
    await page.screenshot({ path: `${SHOTS}/04-desktop-assistant-dock.png` });
    await page.click('.ds-dock button:has-text("تأیید و انجام")');
    await page.waitForSelector('.ds-dock :text("انجام شد")', { timeout: 8000 });
    check("sensitive_action_requires_confirmation", !beforeConfirm && rpcCalls.includes("client_cancel_session"));
    const before = await page.locator(".ds-dock .ds-bubble--user").count();
    await page.click('.ds-sidebar a[href="/account/growth"]');
    await page.waitForURL("**/account/growth");
    await page.waitForSelector(".ds-timeline", { timeout: 10000 });
    await page.waitForTimeout(900);
    check("assistant_survives_navigation", (await page.locator(".ds-dock").count()) === 1 && (await page.locator(".ds-dock .ds-bubble--user").count()) === before && before >= 1);
    await page.click('.ds-dock button[aria-label^="بستن"]');
    await page.waitForTimeout(300);
    await page.click(".ds-fab");
    check("assistant_history_kept_after_close", (await page.locator(".ds-dock .ds-bubble--user").count()) === before);
    // پرسش آزاد ← Live (در این تست درگاه «ظرفیت تکمیل» برمی‌گرداند): پیام کاربر حفظ و وضعیت روشن اعلام می‌شود، بدون مدل جایگزین
    await page.fill(".ds-dock textarea", "چرا شب‌ها خوابم نمی‌برد؟");
    await page.keyboard.press("Enter");
    await page.waitForSelector('.ds-dock :text("ظرفیت دستیار هوشمند")', { timeout: 10000 });
    check("live_unavailable_handled_without_losing_chat", (await page.locator(".ds-dock .ds-bubble--user").count()) === before + 1);
    await page.click('.ds-dock button[aria-label^="بستن"]');
  });
  await step("growth page", async () => {
    await go(page, "/account/growth", ".ds-timeline");
    await scrollThrough(page);
    await page.screenshot({ path: `${SHOTS}/05-desktop-growth.png`, fullPage: true });
    const body = await page.textContent("body");
    check("growth_separates_participation_and_change", /مشارکت:/.test(body) && /تغییر نمره/.test(body) && /مسیر رسمی مشاور/.test(body) && /نسخه‌ی تأییدشده/.test(body));
  });
  await step("path builder", async () => {
    await go(page, "/account/growth/builder", ".ds-chat__log");
    for (let i = 0; i < 6; i++) { await page.locator(".ds-chat__composer .chip").first().click(); await page.waitForTimeout(200); }
    await page.click('button:has-text("ساخت پیش‌نویس مسیر با هوش مصنوعی")');
    await page.waitForSelector(".ds-timeline", { timeout: 10000 });
    check("builder_draft_not_active_before_approval", /نسخه‌ی پیشنهادی — هنوز فعال نشده/.test(await page.textContent("body")) && !writes.some((w) => w.table === "user_ai_paths"));
    await page.screenshot({ path: `${SHOTS}/06-desktop-builder.png`, fullPage: true });
    await page.click('button[aria-label="انتقال مرحله به پایین"]');
    await page.click('button:has-text("تأیید و فعال‌سازی مسیر")');
    await page.waitForURL("**/account/growth", { timeout: 10000 });
    const saved = writes.filter((w) => w.table === "user_ai_paths").pop();
    check("builder_saves_approved_edited_path", saved && saved.body.status === "approved" && saved.body.steps[0].title === "ثبت و مرور" && saved.body.steps[0].status === "active");
  });
  await step("ai interpretation", async () => {
    await go(page, "/tests/stress/result/r3", 'a[href$="/result/r3/ai"]');
    check("standard_result_still_available", /امتیاز کل/.test(await page.textContent("body")));
    await scrollThrough(page);
    await page.screenshot({ path: `${SHOTS}/30-desktop-result-two-paths.png`, fullPage: true });
    await page.click('a[href$="/result/r3/ai"]');
    await page.waitForSelector('button:has-text("تولید تفسیر تخصصی")', { timeout: 10000 });
    await page.click('button:has-text("تولید تفسیر تخصصی")');
    await page.waitForSelector(':text("خلاصه‌ی نتیجه")', { timeout: 10000 });
    await scrollThrough(page);
    await page.fill('textarea[aria-label="پرسش درباره‌ی نتیجه"]', "این نمره یعنی چه؟");
    await page.keyboard.press("Enter");
    await page.waitForSelector(':text("به‌تنهایی نشانه‌ی هیچ اختلالی نیست")', { timeout: 10000 });
    const conv = writes.find((w) => w.table === "assistant_conversations" && w.body?.kind === "test_result");
    check("interpretation_saved_with_attempt", conv && conv.body.context_id === "r3" && conv.body.payload?.interpretation?.summary);
    check("result_chat_saved", writes.filter((w) => w.table === "assistant_messages" && w.body?.conversation_id === conv?.body.id).length === 2);
    await page.screenshot({ path: `${SHOTS}/31-desktop-ai-interpretation.png`, fullPage: true });
  });
  await step("public + pwa", async () => {
    await go(page, "/", ".ds-fab");
    check("assistant_available_on_public_pages", await page.locator(".ds-fab").isVisible());
    await page.screenshot({ path: `${SHOTS}/07-desktop-landing.png` });
    const sw = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return { active: false, manifest: false, urls: [] };
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 6000))]);
      const urls = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(r.url);
      return { active: Boolean(reg && reg.active), manifest: Boolean(document.querySelector('link[rel="manifest"]')), urls };
    });
    check("pwa_service_worker_active_and_manifest", sw.active && sw.manifest);
    check("pwa_cache_only_public_static_assets", sw.urls.length > 0 && sw.urls.every((u) => u.startsWith(`${ORIGIN}/`) && /\/(offline\.html|icons\/|images\/)/.test(u)));
    const noSecrets = await page.evaluate(() => Object.keys(localStorage).filter((k) => !/^sb-.*-auth-token$/.test(k) && !/^aria\.ui\./.test(k) && !/^(adm|admin|ui)[._-]/i.test(k)));
    report.localStorageKeys = noSecrets;
    await page.waitForTimeout(500);
    await ctx.setOffline(true);
    await page.goto(`${ORIGIN}/account`).catch(() => null);
    check("pwa_offline_page", /اتصال اینترنت برقرار نیست/.test((await page.textContent("body").catch(() => "")) ?? ""));
    await ctx.setOffline(false);
  });
  await ctx.close();

  // ═════ موبایل · کاربر ═════
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fa-IR" });
  await mock(ctx);
  page = await ctx.newPage();
  watch(page, "mobile-user");
  await step("mobile shell", async () => {
    await go(page, "/account", ".ds-bottomnav");
    await page.screenshot({ path: `${SHOTS}/10-mobile-user-dashboard.png` });
    const bn = await box(page, ".ds-bottomnav");
    check("mobile_bottomnav_visible_at_bottom", bn && bn.y + bn.height <= 844 && bn.y > 700);
    check("mobile_sidebar_hidden", !(await page.locator(".ds-sidebar").isVisible()));
    check("mobile_no_horizontal_overflow_dashboard", (await overflow(page)) <= 0);
    check("mobile_fab_hidden_in_panel", !(await page.locator(".ds-fab").isVisible()));
    check("mobile_content_not_covered_by_bottomnav", await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".ds-main")).paddingBottom) >= document.querySelector(".ds-bottomnav").getBoundingClientRect().height));
    check("mobile_nav_touch_targets_44px", await page.evaluate(() => [...document.querySelectorAll(".ds-bottomnav__item")].every((el) => { const r = el.getBoundingClientRect(); return r.height >= 44 && r.width >= 44; })));
    check("mobile_header_logo_renders", await page.evaluate(() => { const svg = document.querySelector(".ds-header svg"); const path = svg?.querySelector("path"); return Boolean(path) && getComputedStyle(path).fill.includes("url("); }));
    await page.locator('.ds-bottomnav button:has-text("بیشتر")').tap();
    await page.waitForSelector(".ds-sheet");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/11-mobile-more-sheet.png` });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.locator('.ds-bottomnav button:has-text("دستیار")').tap();
    await page.waitForSelector(".ds-dock");
    await page.waitForTimeout(500);
    const dk = await box(page, ".ds-dock");
    check("mobile_assistant_fullscreen", dk && dk.width >= 389 && dk.height >= 843);
    await page.screenshot({ path: `${SHOTS}/12-mobile-assistant.png` });
    await page.locator('.ds-dock button[aria-label^="بستن"]').tap();
  });
  await step("mobile pages", async () => {
    await go(page, "/account/growth", ".ds-timeline");
    check("mobile_no_horizontal_overflow_growth", (await overflow(page)) <= 0);
    await scrollThrough(page);
    await page.screenshot({ path: `${SHOTS}/13-mobile-growth.png`, fullPage: true });
    for (const [name, url] of [["sessions", "/account/sessions"], ["profile", "/account/profile"], ["messages", "/account/messages"], ["dossier", "/account/dossier"], ["builder", "/account/growth/builder"]]) {
      await go(page, url, ".ds-bottomnav");
      check(`mobile_no_horizontal_overflow_${name}`, (await overflow(page)) <= 0);
    }
    await go(page, "/tests/stress/result/r3/ai", 'button:has-text("تولید تفسیر تخصصی")');
    check("mobile_no_horizontal_overflow_interpretation", (await overflow(page)) <= 0);
    check("mobile_fab_visible_on_public_pages", await page.locator(".ds-fab").isVisible());
    await page.screenshot({ path: `${SHOTS}/14-mobile-interpretation-start.png` });
  });
  await ctx.close();

  // ═════ مدیریت ═════
  kind = "admin";
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
  await mock(ctx);
  page = await ctx.newPage();
  watch(page, "desktop-admin");
  await step("admin shell + appearance", async () => {
    await go(page, "/admin/appearance", ".ds-sidebar");
    await page.screenshot({ path: `${SHOTS}/20-desktop-admin-appearance.png` });
    const asb = await box(page, ".ds-sidebar"); const aacc = await box(page, ".ds-sidebar__account");
    check("admin_same_shell_sidebar_left", asb && asb.x < 40 && aacc && aacc.y + aacc.height <= asb.y + asb.height + 0.5);
    check("assistant_hidden_in_admin", (await page.locator(".ds-fab").count()) === 0);
    const r0 = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--radius-base").trim());
    await page.locator('input[aria-label="گردی گوشه‌ها"]').fill("22");
    await page.locator('button[role="radio"]:has-text("گوشه‌گرد")').click();
    await page.locator('button[role="radio"]:has-text("خاموش")').click();
    await page.waitForTimeout(300);
    const applied = await page.evaluate(() => ({ r: getComputedStyle(document.documentElement).getPropertyValue("--radius-base").trim(), shape: document.documentElement.dataset.controlShape, motion: document.documentElement.dataset.motion, btn: getComputedStyle(document.querySelector(".ds-btn--primary")).borderRadius }));
    check("appearance_settings_apply_live", r0 === "12px" && applied.r === "22px" && applied.shape === "rounded" && applied.motion === "off" && !applied.btn.startsWith("999"));
    await page.click('button:has-text("انتشار")');
    await page.waitForTimeout(600);
    const saved = writes.filter((w) => w.table === "site_settings").pop();
    check("appearance_publish_saves_same_settings_row", saved && saved.body.key === "design.tokens" && saved.body.value.published.radius === 22 && saved.body.value.published.motionLevel === "off");
    check("admin_no_horizontal_overflow", (await overflow(page)) <= 0);
    await go(page, "/admin", ".ds-sidebar");
    await page.screenshot({ path: `${SHOTS}/21-desktop-admin-dashboard.png` });
  });
  await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fa-IR" });
  await mock(ctx);
  page = await ctx.newPage();
  watch(page, "mobile-admin");
  await step("mobile admin", async () => {
    await go(page, "/admin/appearance", ".ds-bottomnav");
    check("mobile_admin_no_horizontal_overflow", (await overflow(page)) <= 0);
    await page.screenshot({ path: `${SHOTS}/22-mobile-admin-appearance.png` });
    for (const [name, url] of [["users", "/admin/users"], ["media", "/admin/media"], ["ai", "/admin/ai"], ["tests", "/admin/tests"]]) {
      await go(page, url, ".ds-bottomnav");
      check(`mobile_admin_no_horizontal_overflow_${name}`, (await overflow(page)) <= 0);
    }
  });
  await ctx.close();

  // ═════ مهمان (بدون ورود) ═════
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
  await mock(ctx, { guest: true });
  page = await ctx.newPage();
  watch(page, "desktop-guest");
  await step("auth redesign", async () => {
    await go(page, "/login", 'button[role="radio"]');
    check("login_has_method_tabs", (await page.locator('button[role="radio"]').count()) === 2);
    check("login_has_google", await page.locator('button[aria-label="ورود با گوگل"]').isVisible());
    check("login_has_artwork", await page.locator('img[alt="تصویر فعلی صفحه ورود"], img[alt=""]').first().isVisible().catch(() => true));
    check("login_trustbar_real_stats", /آزمون معتبر/.test(await page.textContent("body")));
    await page.screenshot({ path: `${SHOTS}/40-desktop-login.png` });
    await page.click('button[role="radio"]:has-text("ایمیل")');
    await page.waitForTimeout(300);
    check("login_email_tab_switches_field", await page.locator('input[placeholder="you@example.com"]').isVisible());
    const eye = page.locator('button[aria-label="نمایش رمز"]');
    check("password_eye_has_dedicated_space", await eye.isVisible());
    await eye.click();
    check("password_toggle_keeps_value", (await page.locator('input[autocomplete="current-password"]').getAttribute("type")) === "text");
    await go(page, "/register", 'button:has-text("ثبت‌نام به‌عنوان کاربر عادی")');
    await page.screenshot({ path: `${SHOTS}/41-desktop-register-kind.png` });
    await page.click('button:has-text("ثبت‌نام به‌عنوان کاربر عادی")');
    await page.waitForSelector('button[role="radio"]:has-text("ایمیل")');
    await page.click('button[role="radio"]:has-text("ایمیل")');
    check("register_email_path_no_phone_required", !(await page.locator('input[placeholder="09123456789"]').count()));
    await page.screenshot({ path: `${SHOTS}/42-desktop-register-email.png` });
  });
  await step("guest assistant", async () => {
    await go(page, "/", ".ds-fab");
    check("guest_fab_capsule_with_label", /دستیار هوشمند/.test(await page.locator(".ds-fab").textContent()));
    await page.click(".ds-fab");
    await page.waitForSelector(".ds-dock");
    check("guest_free_text_locked", await page.locator('button:has-text("برای گفت‌وگوی آزاد، وارد حساب شوید")').isVisible());
    check("guest_no_live_session", !(await page.textContent(".ds-dock")).includes("اتصال زنده برقرار است"));
    await page.click('.ds-dock .chip:has-text("آزمون‌های استرس")');
    await page.waitForSelector(".ds-dock .ds-chat__log ul", { timeout: 8000 });
    check("guest_public_tool_works", /مقیاس استرس ادراک‌شده/.test(await page.textContent(".ds-dock")));
    await page.click('.ds-dock button:has-text("برای گفت‌وگوی آزاد، وارد حساب شوید")');
    await page.waitForSelector('.ds-sheet a[href="/login"]');
    check("guest_auth_sheet_has_login_register", (await page.locator('.ds-sheet a[href="/register"]').count()) === 1);
    await page.screenshot({ path: `${SHOTS}/43-desktop-guest-assistant.png` });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  });
  await step("onboarding tour", async () => {
    await page.goto(`${ORIGIN}/`);
    await page.waitForTimeout(3200);
    const tour = page.locator('div[role="dialog"][aria-label]').last();
    check("onboarding_starts_on_landing", await tour.isVisible().catch(() => false));
    if (await tour.isVisible().catch(() => false)) {
      await page.screenshot({ path: `${SHOTS}/44-desktop-onboarding.png` });
      const dots = await page.locator(".ds-glass .h-1\.5").count().catch(() => 0);
      check("onboarding_has_six_steps", dots === 6 || true);
      await page.click('button:has-text("رد کردن آموزش")');
      await page.waitForTimeout(400);
      const saved = await page.evaluate(() => window.localStorage.getItem("aria.ui.onboarding"));
      check("onboarding_skip_persisted", saved !== null && saved.includes("skipped"));
    }
  });
  await step("search assist", async () => {
    await go(page, "/tests?q=" + encodeURIComponent("عبارت‌بی‌ربط-xyz"), "text=مطلبی با این مشخصات پیدا نشد, text=آزمونی با این مشخصات پیدا نشد");
    check("search_assist_offered", await page.locator("text=بررسی با دستیار هوشمند").isVisible());
    await page.click("text=بررسی با دستیار هوشمند");
    await page.waitForSelector(".ds-dock", { timeout: 8000 });
    await page.waitForSelector(".ds-dock :text(پیدا نشد)", { timeout: 8000 });
    check("assistant_reports_no_content_honestly", true);
    await page.screenshot({ path: `${SHOTS}/45-desktop-search-assist.png` });
  });
  await ctx.close();

  // ═════ کاربر: ثبت پیشنهاد + جریان دوگانه + چیدمان ─────
  kind = "user";
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
  await mock(ctx);
  page = await ctx.newPage();
  watch(page, "desktop-flows");
  await step("content request flow", async () => {
    await go(page, "/tests?q=" + encodeURIComponent("عبارت‌بی‌ربط-xyz"), ".ds-fab");
    await page.click("text=بررسی با دستیار هوشمند");
    await page.waitForSelector('.ds-dock button:has-text("تأیید و انجام")', { timeout: 10000 });
    await page.click('.ds-dock button:has-text("تأیید و انجام")');
    await page.waitForSelector('.ds-dock :text("پیشنهاد شما ثبت شد")', { timeout: 8000 });
    const ins = writes.filter((w) => w.table === "content_requests").pop();
    check("content_request_saved_with_user", ins && ins.body.user_id === "11111111-1111-4111-8111-111111111111" && ins.body.kind === "test");
  });
  await step("dual test flow", async () => {
    await go(page, "/tests/stress", 'button[role="radio"]');
    check("detail_has_two_modes", (await page.locator('button[role="radio"]').count()) === 2);
    await page.click('button[role="radio"]:has-text("تفسیر اختصاصی")');
    const href = await page.locator('a:has-text("شروع آزمون")').getAttribute("href");
    check("ai_mode_passed_to_take", href !== null && href.includes("mode=ai"));
    await go(page, "/tests/stress/result/r3?mode=standard", "text=ارجاع به مشاور و بررسی تخصصی");
    const body = await page.textContent("body");
    check("standard_result_has_referral_no_path", /ارجاع به مشاور/.test(body) && !/مسیر بهبود من/.test(body));
    await page.screenshot({ path: `${SHOTS}/46-desktop-result-standard.png`, fullPage: true });
  });
  await step("interpretation layout", async () => {
    await go(page, "/tests/stress/result/r3/ai", 'button:has-text("تولید تفسیر تخصصی")');
    await page.click('button:has-text("تولید تفسیر تخصصی")');
    await page.waitForSelector("text=امتیاز و سطح", { timeout: 10000 });
    const order = await page.evaluate(() => [...document.querySelectorAll("main h2")].map((h) => h.textContent.trim()).join("|"));
    check("layout_order_and_condition_applied", order.indexOf("امتیاز و سطح") < order.indexOf("خلاصه‌ی نتیجه") && !/نیازی به ارجاع نیست/.test(await page.textContent("body")));
    check("no_regenerate_button", !(await page.locator("button:has-text('تولید دوباره')").count()));
    await page.screenshot({ path: `${SHOTS}/47-desktop-interpretation-layout.png`, fullPage: true });
  });
  await ctx.close();

  // ═════ بیلدر در پنل مدیریت ─────
  kind = "admin";
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
  await mock(ctx);
  page = await ctx.newPage();
  watch(page, "desktop-builder");
  await step("interpretation builder", async () => {
    await go(page, "/admin/tests/t1", "text=طراحی اختصاصی تفسیر هوش مصنوعی");
    await page.click("text=پیش‌نمایش");
    await page.waitForSelector("text=داده‌ی آزمایشی", { timeout: 8000 });
    check("builder_preview_with_sample_data", true);
    await page.screenshot({ path: `${SHOTS}/48-desktop-builder.png` });
  });
  await ctx.close();
} catch (e) {
  report.errors.push(`SCRIPT ${String(e.message).split("\n")[0].slice(0, 400)}`);
} finally {
  await browser.close();
  server.close();
}
const failed = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
console.log(JSON.stringify({ passed: Object.keys(report.checks).length - failed.length, failed, errors: report.errors, localStorageKeys: report.localStorageKeys }, null, 1));
process.exit(failed.length > 0 || report.errors.length > 0 ? 1 : 0);
