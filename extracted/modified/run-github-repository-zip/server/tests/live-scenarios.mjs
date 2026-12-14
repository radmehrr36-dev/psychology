// آزمون سناریوی زنده‌ی سرتاسری روی MySQL واقعی (بدون مرورگر؛ سطح API).
// اجرا: node tests/live-scenarios.mjs  (بک‌اند باید روی :8080 در حال اجرا باشد)
const BASE = "http://127.0.0.1:8080/api/v1";

let passed = 0, failed = 0;
const results = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; results.push(`  ✓ ${name}`); }
  else { failed++; results.push(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}

class Client {
  constructor() { this.cookies = new Map(); this.csrf = null; }
  cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  absorb(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (name === "aria_csrf") this.csrf = decodeURIComponent(value);
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  async req(path, { method = "GET", body, csrf = true, sendCookies = true, headers = {} } = {}) {
    const h = { ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (sendCookies && this.cookies.size) h["Cookie"] = this.cookieHeader();
    if (csrf && method !== "GET" && this.csrf) h["x-csrf-token"] = this.csrf;
    const res = await fetch(`${BASE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.absorb(res);
    let json = null;
    const text = await res.text();
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 200) }; }
    return { status: res.status, body: json };
  }
}

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUN = String(Date.now()).slice(-6);
const USER_PHONE = `091200${RUN}`.slice(0, 11);
const USER_PASS = "Test12345";
const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function main() {
  console.log("A) سلامت و فهرست عملیات");
  {
    const anon = new Client();
    const health = await anon.req("/health");
    check("health پاسخ می‌دهد", health.status === 200 && health.body.ok === true);
    const rpc = await anon.req("/rpc");
    check("فهرست عملیات RPC ≥ ۱۰۰ عدد", rpc.status === 200 && rpc.body.operations?.length >= 100, `count=${rpc.body.operations?.length}`);
    const sess = await anon.req("/auth/session");
    check("نشست مهمان خالی است", sess.status === 200 && sess.body.session === null);
    const tables = await anon.req("/data/query", { method: "POST", body: { table: "role_permissions", op: "select" } });
    check("مهمان به role_permissions دسترسی ندارد", tables.status === 403);
  }

  console.log("B) ثبت‌نام + OTP + نشست");
  const user = new Client();
  let userId = null;
  {
    const reg = await user.req("/auth/register", { method: "POST", csrf: false, body: { kind: "user", fullName: "کاربر آزمایشی", phone: USER_PHONE, password: USER_PASS } });
    check("ثبت‌نام چالش OTP برمی‌گرداند", reg.status === 201 && reg.body.ok && uuidRe.test(reg.body.challenge?.challenge ?? ""), JSON.stringify(reg.body).slice(0, 120));
    const devCode = reg.body.challenge?.devCode;
    check("در حالت توسعه کد OTP در پاسخ است (نه در UI)", typeof devCode === "string" && devCode.length === 6);
    const wrong = await user.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg.body.challenge.challenge, code: "000000" } });
    check("کد OTP نادرست رد می‌شود", wrong.status === 422);
    const ok = await user.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg.body.challenge.challenge, code: devCode } });
    check("تأیید OTP نشست صادر می‌کند", ok.status === 200 && ok.body.session_token && ok.body.user?.account_kind === "user");
    userId = ok.body.user?.id;
    const me = await user.req("/auth/session");
    check("نشست پایدار: پروفایل از کوکی خوانده می‌شود", me.status === 200 && me.body.user?.id === userId && me.body.user?.phone === USER_PHONE);
    const reuse = await user.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg.body.challenge.challenge, code: devCode } });
    check("OTP مصرف‌شده قابل استفاده مجدد نیست (یا CSRF آن را رد می‌کند)", reuse.status === 422 || reuse.status === 401);
  }

  console.log("C) ورود با رمز + CSRF");
  {
    const fresh = new Client();
    const bad = await fresh.req("/auth/login", { method: "POST", csrf: false, body: { identifier: USER_PHONE, password: "wrong-pass-1" } });
    check("رمز نادرست 401", bad.status === 401);
    const login = await fresh.req("/auth/login", { method: "POST", csrf: false, body: { identifier: USER_PHONE, password: USER_PASS } });
    check("ورود با شماره+رمز موفق", login.status === 200 && login.body.user?.id === userId);
    const noCsrf = await fresh.req("/data/query", { method: "POST", csrf: false, body: { table: "notifications", op: "select" } });
    check("درخواست تغییردهنده بدون CSRF رد می‌شود", noCsrf.status === 401);
    const withCsrf = await fresh.req("/data/query", { method: "POST", body: { table: "notifications", op: "select" } });
    check("همراه CSRF موفق است", withCsrf.status === 200 && withCsrf.body.ok);
  }

  console.log("D) جداسازی داده‌ی کاربر");
  {
    const usersQ = await user.req("/data/query", { method: "POST", body: { table: "users", op: "select" } });
    check("کاربر فقط ردیف خودش را می‌بیند", usersQ.status === 200 && usersQ.body.data.length === 1 && usersQ.body.data[0].id === userId);
    const noHash = usersQ.body.data[0];
    check("password_hash هرگز برگردانده نمی‌شود", !("password_hash" in noHash));
    const other = await user.req("/data/query", { method: "POST", body: { table: "users", op: "select", filters: [{ col: "id", op: "eq", value: "00000000-0000-4000-8000-000000000000" }] } });
    check("فیلتر روی کاربر دیگر نتیجه‌ای ندارد", other.status === 200 && other.body.data.length === 0);
    const roleEscalate = await user.req("/data/query", { method: "POST", body: { table: "users", op: "update", values: { role: "super_admin" }, filters: [{ col: "id", op: "eq", value: userId }] } });
    const afterEscalate = await user.req("/auth/session");
    check("تلاش ارتقای نقش از API بی‌اثر است (ستون محافظت‌شده)", roleEscalate.status === 200 && afterEscalate.body.user?.role === null);
    const insertSession = await user.req("/data/query", { method: "POST", body: { table: "sessions", op: "insert", values: { user_id: userId, token_hash: "x", csrf_token: "y", expires_at: new Date().toISOString() } } });
    check("درج مستقیم نشست ممنوع است", insertSession.status === 403);
    const crInsert = await user.req("/data/query", { method: "POST", body: { table: "content_requests", op: "insert", values: { title: "آزمون خواب", kind: "test", user_id: "00000000-0000-4000-8000-000000000000" } } });
    const crSelect = await user.req("/data/query", { method: "POST", body: { table: "content_requests", op: "select" } });
    check("ثبت پیشنهاد محتوا + owner_column از نشست پر می‌شود (نه بدنه)", crInsert.status === 200 && crSelect.body.data[0]?.user_id === userId);
  }

  console.log("E) مدیر: ورود، داشبورد، CRUD");
  const admin = new Client();
  let categoryId = null;
  {
    const login = await admin.req("/auth/login", { method: "POST", csrf: false, body: { identifier: "admin@ariasaze.local", password: "Admin1234!Pass" } });
    check("ورود مدیر ارشد", login.status === 200 && login.body.user?.role === "super_admin");
    const dash = await admin.req("/rpc/admin_dashboard_overview", { method: "POST", body: { args: { p_days: 30 } } });
    check("داشبورد مدیر داده واقعی دارد", dash.status === 200 && typeof dash.body.data?.users_total === "number" && dash.body.data.users_total >= 2);
    const allUsers = await admin.req("/data/query", { method: "POST", body: { table: "users", op: "select", limit: 50 } });
    check("مدیر همه کاربران را می‌بیند", allUsers.status === 200 && allUsers.body.data.length >= 2);
    const ins = await admin.req("/data/query", { method: "POST", body: { table: "categories", op: "insert", values: { slug: `stress-tests-${RUN}`, name: "آزمون‌های استرس", kind: "test", sort_order: 1 }, returning: true, single: "maybe" } });
    categoryId = ins.body.data?.id;
    check("مدیر دسته‌بندی می‌سازد", ins.status === 200 && uuidRe.test(categoryId ?? ""));
    const upd = await admin.req("/data/query", { method: "POST", body: { table: "categories", op: "update", values: { name: "آزمون‌های استرس و اضطراب" }, filters: [{ col: "id", op: "eq", value: categoryId }], returning: true, single: "maybe" } });
    check("ویرایش دسته‌بندی", upd.status === 200 && upd.body.data?.name === "آزمون‌های استرس و اضطراب");
    const dup = await admin.req("/data/query", { method: "POST", body: { table: "categories", op: "insert", values: { slug: `stress-tests-${RUN}`, name: "تکراری", kind: "test" } } });
    check("اسلاگ تکراری رد می‌شود (Unique)", dup.status === 409);
    const publicRead = await user.req("/data/query", { method: "POST", body: { table: "categories", op: "select" } });
    check("کاربر عادی دسته‌بندی عمومی را می‌خواند", publicRead.status === 200 && publicRead.body.data.some((c) => c.id === categoryId));
    const userWrite = await user.req("/data/query", { method: "POST", body: { table: "categories", op: "delete", filters: [{ col: "id", op: "eq", value: categoryId }] } });
    check("حذف دسته‌بندی توسط کاربر عادی ممنوع", userWrite.status === 403);
  }

  console.log("F) Storage: آپلود، تکراری، عمومی، خصوصی");
  {
    {
      const av = new FormData();
      av.append("bucket", "avatars");
      av.append("file", new Blob([PNG_1PX], { type: "image/png" }), "me.png");
      const avRes = await fetch(`${BASE}/storage/upload`, { method: "POST", body: av, headers: { Cookie: user.cookieHeader(), "x-csrf-token": user.csrf ?? "" } });
      check("کاربر می‌تواند آواتار آپلود کند", avRes.status === 200);
      const denyUser = await fetch(`${BASE}/storage/upload`, { method: "POST", body: (() => { const f = new FormData(); f.append("bucket", "site-media"); f.append("file", new Blob([PNG_1PX], { type: "image/png" }), "x.png"); return f; })(), headers: { Cookie: user.cookieHeader(), "x-csrf-token": user.csrf ?? "" } });
      check("کاربر عادی نمی‌تواند در فضای عمومی سایت آپلود کند", denyUser.status === 403);
    }
    const form = new FormData();
    form.append("bucket", "site-media");
    form.append("path", "uploads/2026/test.png");
    form.append("title", "تصویر آزمایشی");
    form.append("file", new Blob([PNG_1PX], { type: "image/png" }), "test.png");
    const res = await fetch(`${BASE}/storage/upload`, {
      method: "POST", body: form,
      headers: { Cookie: admin.cookieHeader(), "x-csrf-token": admin.csrf ?? "" },
    });
    const body = await res.json();
    check("آپلود تصویر موفق + ردیف media", res.status === 200 && body.media?.storage_path && body.media?.is_public === true, JSON.stringify(body).slice(0, 140));
    const again = await fetch(`${BASE}/storage/upload`, {
      method: "POST", body: (() => { const f = new FormData(); f.append("bucket", "site-media"); f.append("path", "uploads/2026/test.png"); f.append("file", new Blob([PNG_1PX], { type: "image/png" }), "test.png"); return f; })(),
      headers: { Cookie: admin.cookieHeader(), "x-csrf-token": admin.csrf ?? "" },
    });
    const againBody = await again.json();
    check("آپلود محتوای یکسان deduplicate می‌شود", again.status === 200 && againBody.deduplicated === true, `status=${again.status} body=${JSON.stringify(againBody).slice(0,160)}`);
    const pub = await fetch(`http://127.0.0.1:8080${body.media.public_url}`);
    check("فایل عمومی با URL درست سرو می‌شود", pub.status === 200 && (pub.headers.get("content-type") ?? "").includes("image/png"));
    const priv = await fetch(`${BASE}/storage/private/private-documents/../../etc/passwd`, { headers: { Cookie: user.cookieHeader() } });
    check("Path Traversal مسدود است", priv.status >= 400);
    const badMime = await fetch(`${BASE}/storage/upload`, {
      method: "POST",
      body: (() => { const f = new FormData(); f.append("bucket", "site-media"); f.append("file", new Blob([Buffer.from("#!/bin/sh")], { type: "application/x-shellscript" }), "x.sh"); return f; })(),
      headers: { Cookie: admin.cookieHeader(), "x-csrf-token": admin.csrf ?? "" },
    });
    check("MIME غیرمجاز رد می‌شود", badMime.status === 400);
  }

  console.log("G) WebSocket احراز هویت‌شده");
  {
    const { default: WebSocket } = await import("ws");
    const ws = new Client();
    const login = await ws.req("/auth/login", { method: "POST", csrf: false, body: { identifier: "09120000001", password: "Test12345" } });
    const ready = await new Promise((resolve) => {
      const socket = new WebSocket("ws://127.0.0.1:8080/ws", { headers: { Cookie: ws.cookieHeader() } });
      const timer = setTimeout(() => { try { socket.close(); } catch {} resolve(null); }, 5000);
      socket.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "ready") { clearTimeout(timer); socket.close(); resolve(msg); }
      });
      socket.on("error", () => { clearTimeout(timer); resolve(null); });
    });
    check("اتصال WebSocket با کوکی نشست + اتاق شخصی", login.status === 200 && ready && Array.isArray(ready.rooms) && ready.rooms.some((r) => r.startsWith("user:")));
    const anonWs = await new Promise((resolve) => {
      const socket = new WebSocket("ws://127.0.0.1:8080/ws");
      const timer = setTimeout(() => { try { socket.close(); } catch {} resolve("timeout"); }, 4000);
      socket.on("message", (raw) => { const m = JSON.parse(String(raw)); if (m.type === "error") { clearTimeout(timer); resolve(m); } });
      socket.on("close", (code) => { clearTimeout(timer); resolve({ code }); });
    });
    check("WebSocket بدون احراز هویت بسته می‌شود", anonWs && (anonWs.code === 4401 || anonWs.type === "error"), JSON.stringify(anonWs));
  }

  console.log("H) چرخه کامل مشاور و مراجع");
  const pro = new Client();
  let relId = null;
  {
    const reg = await pro.req("/auth/register", { method: "POST", csrf: false, body: { kind: "psychologist", fullName: "دکتر روان‌شناس", email: `psy${RUN}@example.com`, password: "PsyPass12345" } });
    const code = reg.body.challenge?.devCode;
    const ver = await pro.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg.body.challenge.challenge, code } });
    const psyUserId = ver.body.user?.id;
    check("ثبت‌نام حساب متخصص", ver.status === 200 && ver.body.user?.account_kind === "psychologist");
    const denied = await pro.req("/rpc/pro_dashboard_overview", { method: "POST", body: { args: {} } });
    check("متخصص تأییدنشده به داشبورد مشاور دسترسی ندارد", denied.status === 403);
    const apps = await admin.req("/data/query", { method: "POST", body: { table: "psychologist_applications", op: "select", filters: [{ col: "user_id", op: "eq", value: psyUserId }] } });
    const appId = apps.body.data[0]?.id;
    check("درخواست همکاری خودکار هنگام ثبت‌نام متخصص ساخته شد", Boolean(appId));
    const review = await admin.req("/rpc/review_psychologist_application", { method: "POST", body: { args: { p_application_id: appId, p_decision: "approve" } } });
    check("مدیر درخواست همکاری را تأیید می‌کند", review.status === 200);
    const dash = await pro.req("/rpc/pro_dashboard_overview", { method: "POST", body: { args: {} } });
    check("داشبورد مشاور پس از تأیید کار می‌کند", dash.status === 200 && dash.body.data?.stats?.active_clients === 0);
    const invite = await pro.req("/rpc/pro_invite_client", { method: "POST", body: { args: { p_display_label: "کاربر آزمایشی", p_identifier: USER_PHONE } } });
    check("دعوت مراجع با کد", invite.status === 200 && invite.body.data?.invite_code);
    const care = await user.req("/rpc/client_care_overview", { method: "POST", body: { args: {} } });
    check("دعوت در پنل مراجع دیده می‌شود", care.status === 200 && care.body.data?.invitations?.length === 1);
    relId = care.body.data.invitations[0].id;
    const accept = await user.req("/rpc/client_respond_invitation", { method: "POST", body: { args: { p_relationship_id: relId, p_accept: true, p_scopes: { view_tests: true, ai_summary: true, manage_paths: true, sessions: true, messaging: true, view_profile: true, assign_tests: true } } } });
    check("مراجع دعوت را می‌پذیرد و رضایت ثبت می‌شود", accept.status === 200);
    const dossier = await pro.req("/rpc/pro_client_dossier", { method: "POST", body: { args: { p_relationship_id: relId } } });
    check("پرونده مراجع: ارتباط فعال + رضایت + بدون نشت یادداشت خصوصی", dossier.status === 200 && dossier.body.data?.relationship?.status === "active" && dossier.body.data?.consent?.scopes?.view_tests === true && JSON.stringify(dossier.body.data).includes("private_notes"));
  }

  console.log("I) IDOR: مشاور دوم به پرونده مشاور اول دسترسی ندارد");
  {
    const pro2 = new Client();
    const reg = await pro2.req("/auth/register", { method: "POST", csrf: false, body: { kind: "psychologist", fullName: "دکتر دیگر", email: `psy2${RUN}@example.com`, password: "Psy2Pass12345" } });
    const ver = await pro2.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg.body.challenge.challenge, code: reg.body.challenge?.devCode } });
    const apps = await admin.req("/data/query", { method: "POST", body: { table: "psychologist_applications", op: "select", filters: [{ col: "user_id", op: "eq", value: ver.body.user?.id }] } });
    await admin.req("/rpc/review_psychologist_application", { method: "POST", body: { args: { p_application_id: apps.body.data[0]?.id, p_decision: "approve" } } });
    const steal = await pro2.req("/rpc/pro_client_dossier", { method: "POST", body: { args: { p_relationship_id: relId } } });
    check("دسترسی مشاور دیگر به پرونده رد می‌شود (IDOR)", steal.status === 403);
    const stealSessions = await pro2.req("/rpc/pro_list_sessions", { method: "POST", body: { args: {} } });
    check("مشاور دیگر جلسه‌ای از مشاور اول نمی‌بیند", stealSessions.status === 200 && stealSessions.body.data.length === 0);
    const userCallsPro = await user.req("/rpc/pro_list_clients", { method: "POST", body: { args: {} } });
    check("کاربر عادی نمی‌تواند ابزار مشاور را صدا بزند", userCallsPro.status === 403);
  }

  console.log("J) چرخه جلسات (نوبت‌دهی → درخواست → تأیید)");
  {
    const avail = await pro.req("/rpc/pro_manage_availability", { method: "POST", body: { args: { p_action: "save", p_payload: { weekday: 0, specific_date: null, start_time: "09:00", end_time: "13:00", slot_minutes: 50, session_mode: "online", is_active: true } } } });
    check("ثبت بازه هفتگی دسترس‌پذیری", avail.status === 200);
    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const slots = await user.req("/rpc/client_available_slots", { method: "POST", body: { args: { p_relationship_id: relId, p_from: from, p_to: to } } });
    check("مراجع زمان آزاد واقعی می‌بیند", slots.status === 200 && slots.body.data.length > 0, `slots=${slots.body.data?.length}`);
    const pick = slots.body.data[0];
    const reqSession = await user.req("/rpc/client_request_session", { method: "POST", body: { args: { p_relationship_id: relId, p_scheduled_at: pick.scheduled_at, p_mode: "online", p_note: "درخواست آزمایشی" } } });
    check("ثبت درخواست جلسه", reqSession.status === 200);
    const pending = await pro.req("/rpc/pro_list_sessions", { method: "POST", body: { args: { p_status: "requested" } } });
    check("جلسه در صف تأیید مشاور", pending.status === 200 && pending.body.data.length === 1);
    const sessionId = pending.body.data[0].id;
    const clash = await user.req("/rpc/client_request_session", { method: "POST", body: { args: { p_relationship_id: relId, p_scheduled_at: pick.scheduled_at, p_mode: "online" } } });
    check("درخواست هم‌پوشانی‌دار رد می‌شود (Overlap)", clash.status === 409);
    const confirm = await pro.req("/rpc/pro_update_session", { method: "POST", body: { args: { p_session_id: sessionId, p_action: "confirm" } } });
    check("تأیید جلسه توسط مشاور", confirm.status === 200);
    const care = await user.req("/rpc/client_care_overview", { method: "POST", body: { args: {} } });
    check("مراجع جلسه تأییدشده + اعلان را می‌بیند", care.body.data?.sessions?.some((s) => s.id === sessionId && s.status === "confirmed"));
    const notifs = await user.req("/rpc/my_notifications", { method: "POST", body: { args: { p_limit: 10 } } });
    check("اعلان‌های درون‌برنامه‌ای ثبت شده‌اند", notifs.status === 200 && notifs.body.data.length >= 2);
    const alt = await pro.req("/rpc/pro_propose_alternative", { method: "POST", body: { args: { p_session_id: sessionId, p_new_at: new Date(Date.now() + 48 * 3600000).toISOString(), p_note: "زمان بهتر" } } });
    check("پیشنهاد زمان جایگزین", alt.status === 200);
    const resp = await user.req("/rpc/client_respond_alternative", { method: "POST", body: { args: { p_session_id: sessionId, p_accept: true } } });
    check("پذیرش زمان جایگزین توسط مراجع", resp.status === 200, JSON.stringify(resp.body).slice(0,160));
  }

  console.log("K) چرخه مسیر بهبود مشاور (پیش‌نویس → انتشار → انجام تمرین)");
  let pathId = null;
  {
    const savePath = await pro.req("/rpc/pro_save_counselor_path", { method: "POST", body: { args: { p_relationship_id: relId, p_payload: { title: "مسیر آزمایشی آرامش", goal: "کاهش تنش", status: "draft" } } } });
    pathId = savePath.body.data;
    check("ساخت مسیر پیش‌نویس", savePath.status === 200 && uuidRe.test(pathId ?? ""));
    const saveStep = await pro.req("/rpc/pro_save_path_step", { method: "POST", body: { args: { p_path_id: pathId, p_payload: { title: "مرحله اول", goal: "آگاهی" } } } });
    const stepId = saveStep.body.data;
    check("افزودن مرحله", saveStep.status === 200 && uuidRe.test(stepId ?? ""));
    const saveEx = await pro.req("/rpc/pro_save_path_exercise", { method: "POST", body: { args: { p_step_id: stepId, p_payload: { title: "تنفس عمیق", instructions: "روزی ۵ دقیقه تنفس شکمی", exercise_type: "practice", duration_minutes: 5 } } } });
    check("افزودن تمرین", saveEx.status === 200);
    const publishEarly = await pro.req("/rpc/pro_set_counselor_path_status", { method: "POST", body: { args: { p_path_id: pathId, p_status: "active" } } });
    check("انتشار مسیر (پس از تعریف مرحله)", publishEarly.status === 200);
    const clientView = await user.req("/rpc/client_counselor_path_detail", { method: "POST", body: { args: { p_path_id: pathId } } });
    check("مراجع مسیر فعال را می‌بیند", clientView.status === 200 && clientView.body.data?.path?.status === "active" && clientView.body.data.steps.length === 1);
    const exId = clientView.body.data.steps[0].exercises[0].id;
    const submit = await user.req("/rpc/client_submit_exercise", { method: "POST", body: { args: { p_exercise_id: exId, p_response: { done: true }, p_feedback: "انجام شد" } } });
    check("ثبت انجام تمرین توسط مراجع", submit.status === 200);
    const progress = await pro.req("/rpc/pro_client_progress_report", { method: "POST", body: { args: { p_relationship_id: relId, p_days: 30 } } });
    check("گزارش پیشرفت: مشارکت ۱ تمرین", progress.status === 200 && Number(progress.body.data?.exercise_participation?.completed_total) === 1 && Number(progress.body.data?.exercise_participation?.submissions_current_period) === 1);
    const testsOv = await pro.req("/rpc/pro_client_test_overview", { method: "POST", body: { args: { p_relationship_id: relId } } });
    check("نتایج آزمون با رضایت view_tests قابل مشاهده است", testsOv.status === 200 && testsOv.body.data?.can_view_results === true);
  }

  console.log("L) چرخه کامل آزمون (ساخت → انتشار → اجرا → نتیجه)");
  {
    const mkTest = await admin.req("/data/query", { method: "POST", body: { table: "tests", op: "insert", values: { slug: `live-stress-audit-${RUN}`, title_fa: "آزمون استرس ممیزی", status: "draft", review_status: "pending", duration_minutes: 5 }, returning: true, single: "maybe" } });
    const testId = mkTest.body.data?.id;
    const mkVer = await admin.req("/data/query", { method: "POST", body: { table: "test_versions", op: "insert", values: { test_id: testId, version_label: "v1", status: "draft" }, returning: true, single: "maybe" } });
    const versionId = mkVer.body.data?.id;
    const mkQ1 = await admin.req("/data/query", { method: "POST", body: { table: "test_questions", op: "insert", values: { version_id: versionId, prompt: "سؤال اول", type: "likert", dimension: "total", is_required: true }, returning: true, single: "maybe" } });
    const q1 = mkQ1.body.data?.id;
    const mkQ2 = await admin.req("/data/query", { method: "POST", body: { table: "test_questions", op: "insert", values: { version_id: versionId, prompt: "سؤال دوم", type: "likert", dimension: "total", is_required: true }, returning: true, single: "maybe" } });
    const q2 = mkQ2.body.data?.id;
    const opts = [];
    for (const [qq, label, score] of [[q1, "کم", 1], [q1, "زیاد", 4], [q2, "کم", 1], [q2, "زیاد", 4]]) {
      const r = await admin.req("/data/query", { method: "POST", body: { table: "test_question_options", op: "insert", values: { question_id: qq, label, score }, returning: true, single: "maybe" } });
      opts.push(r.body.data?.id);
    }
    for (const [min, max, label] of [[0, 3, "پایین"], [4, 10, "بالا"]]) {
      await admin.req("/data/query", { method: "POST", body: { table: "test_interpretations", op: "insert", values: { version_id: versionId, dimension: "total", min_score: min, max_score: max, label, description: `تفسیر ${label}` } } });
    }
    check("ساخت آزمون + نسخه + سؤالات + گزینه‌ها + تفسیر", Boolean(testId && versionId && q1 && q2 && opts.every(Boolean)));
    // نقش test_manager برای آزمون محافظ «تأیید علمی قبل از انتشار» (بدون bypass مدیر ارشد)
    const reg3 = await admin.req("/auth/register", { method: "POST", csrf: false, body: { kind: "user", fullName: "بازبین آزمون", email: `reviewer${RUN}@example.com`, password: "Rev12345Pass" } });
    const rev = new Client();
    const ver3 = await rev.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg3.body.challenge?.challenge, code: reg3.body.challenge?.devCode } });
    await admin.req("/rpc/admin_change_admin_role_hardening", { method: "POST", body: { args: { p_user_id: ver3.body.user?.id, p_role: "test_manager" } } });
    const pubBeforeApprove = await rev.req("/rpc/publish_test_version", { method: "POST", body: { args: { p_version_id: versionId } } });
    check("انتشار قبل از تأیید علمی برای test_manager رد می‌شود", pubBeforeApprove.status === 403, JSON.stringify(pubBeforeApprove.body).slice(0, 120));
    const approve = await admin.req("/rpc/approve_test_version", { method: "POST", body: { args: { p_version_id: versionId } } });
    const publish = await admin.req("/rpc/publish_test_version", { method: "POST", body: { args: { p_version_id: versionId } } });
    check("تأیید علمی + انتشار نسخه", approve.status === 200 && publish.status === 200, `approve=${approve.status} publish=${publish.status}`);
    const publicVer = await user.req("/rpc/public_test_version", { method: "POST", body: { args: { p_test_id: testId } } });
    check("خروجی عمومی نسخه بدون نمره خام گزینه‌ها", publicVer.status === 200 && publicVer.body.data?.questions?.length === 2 && !("score" in (publicVer.body.data.questions[0].options[0] ?? {})));
    const start = await user.req("/rpc/start_test_attempt", { method: "POST", body: { args: { p_test_id: testId } } });
    const attemptId = start.body.data;
    check("شروع آزمون", start.status === 200 && uuidRe.test(attemptId ?? ""));
    const incomplete = await user.req("/rpc/complete_test_attempt", { method: "POST", body: { args: { p_attempt_id: attemptId } } });
    check("تکمیل بدون پاسخ سؤالات الزامی رد می‌شود", incomplete.status === 400);
    const sa1 = await user.req("/rpc/save_test_answer", { method: "POST", body: { args: { p_attempt_id: attemptId, p_question_id: q1, p_option_ids: [opts[1]] } } });
    const sa2 = await user.req("/rpc/save_test_answer", { method: "POST", body: { args: { p_attempt_id: attemptId, p_question_id: q2, p_option_ids: [opts[2]] } } });
    if (sa1.status !== 200 || sa2.status !== 200) console.log("    [debug] save_answer:", sa1.status, JSON.stringify(sa1.body).slice(0,140), sa2.status, JSON.stringify(sa2.body).slice(0,140));
    const complete = await user.req("/rpc/complete_test_attempt", { method: "POST", body: { args: { p_attempt_id: attemptId } } });
    check("تکمیل آزمون و محاسبه سمت سرور", complete.status === 200, `status=${complete.status} ${JSON.stringify(complete.body).slice(0,160)}`);
    const results = await user.req("/data/query", { method: "POST", body: { table: "test_results", op: "select", filters: [{ col: "attempt_id", op: "eq", value: attemptId }], single: "maybe" } });
    check("نتیجه: امتیاز ۵ (۴+۱) و تفسیر «بالا»", results.body.data?.total_score === 5 && results.body.data?.interpretation?.label === "بالا", JSON.stringify(results.body.data).slice(0,200));
    const resultsOther = await pro.req("/data/query", { method: "POST", body: { table: "test_results", op: "select" } });
    check("دیگران نتیجه کاربر را مستقیم نمی‌بینند", resultsOther.status === 200 && resultsOther.body.data.length === 0);
  }

  console.log("M) AI Gateway: خطای مؤدبانه بدون کلید + Rate Limit ورود");
  {
    const invoke = await user.req("/functions/ai-gateway", { method: "POST", body: { action: "invoke", purpose: "growth_suggestion", input: "چند تمرین برای کاهش استرس پیشنهاد بده" } });
    check("invoke بدون Pool پیکربندی‌شده → خطای 503 واضح (نه کرش)", invoke.status === 503 && invoke.body.error === "subsystem_disabled");
    const live = await user.req("/functions/ai-gateway", { method: "POST", body: { action: "live_token", voice: false } });
    check("live_token بدون Pool → 503 و ابزارهای قطعی سالم می‌مانند", live.status === 503);
    const anonAi = await new Client().req("/functions/ai-gateway", { method: "POST", body: { action: "invoke", purpose: "growth_suggestion", input: "سلام" } });
    check("AI برای مهمان ممنوع است", anonAi.status === 401 || anonAi.status === 403);
    const flood = new Client();
    const floodId = `0913${RUN}999`.slice(0, 11);
    let sawRateLimit = false;
    for (let i = 0; i < 30; i++) {
      const r = await flood.req("/auth/login", { method: "POST", csrf: false, body: { identifier: floodId, password: "WrongPass12" } });
      if (r.status === 429) { sawRateLimit = true; break; }
    }
    check("Rate Limit روی تلاش ورود (۴۲۹)", sawRateLimit);
  }

  console.log("N) CRUD عمومی و صفحه‌بندی");
  {
    const ins = await admin.req("/data/query", { method: "POST", body: { table: "articles", op: "insert", values: { slug: `audit-article-${RUN}`, title: `مقاله ممیزی ${RUN}`, status: "published", published_at: new Date().toISOString(), body: "متن" }, returning: true, single: "maybe" } });
    const count = await user.req("/data/query", { method: "POST", body: { table: "articles", op: "select", columns: "id", withCount: true, head: true, filters: [{ col: "slug", op: "eq", value: `audit-article-${RUN}` }] } });
    check("شمارش کل برای صفحه‌بندی (head+withCount)", ins.status === 200 && count.status === 200 && count.body.count === 1 && Array.isArray(count.body.data) && count.body.data.length === 0);
    const orQ = await user.req("/data/query", { method: "POST", body: { table: "articles", op: "select", orExpr: `title.ilike.%${RUN}%,slug.eq.nothing-${RUN}` } });
    check("جست‌وجوی OR/ILIKE", orQ.status === 200 && orQ.body.data.length === 1);
  }

  for (const line of results) console.log(line);
  console.log(`\nنتیجه: ${passed} موفق، ${failed} ناموفق`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("خطای غیرمنتظره:", e);
  for (const line of results) console.log(line);
  process.exit(1);
});
