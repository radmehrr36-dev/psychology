// آزمون بلادرنگ سرتاسری: اشتراک WebSocket مراجع ← ارسال پیام مشاور ← دریافت رویداد
const BASE = "http://127.0.0.1:8080/api/v1";
const RUN = String(Date.now()).slice(-6);
class Client {
  constructor() { this.cookies = new Map(); this.csrf = null; }
  cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  absorb(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";"); const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim(), value = pair.slice(eq + 1).trim();
      if (name === "aria_csrf") this.csrf = decodeURIComponent(value);
      this.cookies.set(name, value);
    }
  }
  async req(path, { method = "GET", body, csrf = true } = {}) {
    const h = {};
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (this.cookies.size) h["Cookie"] = this.cookieHeader();
    if (csrf && method !== "GET" && this.csrf) h["x-csrf-token"] = this.csrf;
    const res = await fetch(`${BASE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    this.absorb(res);
    return { status: res.status, body: await res.json().catch(() => null) };
  }
}
async function makeAccount(c, email, pass, fullName, kind = "user") {
  const reg = await c.req("/auth/register", { method: "POST", csrf: false, body: { kind, fullName, email, password: pass } });
  await c.req("/auth/verify", { method: "POST", csrf: false, body: { challenge: reg.body.challenge?.challenge, code: reg.body.challenge?.devCode } });
}
const admin = new Client();
await admin.req("/auth/login", { method: "POST", csrf: false, body: { identifier: "admin@ariasaze.local", password: "Admin1234!Pass" } });
const pro = new Client(); await makeAccount(pro, `rt-psy-${RUN}@example.com`, "Psy12345Pass", "مشاور بلادرنگ", "psychologist");
const cli = new Client(); await makeAccount(cli, `rt-cli-${RUN}@example.com`, "Cli12345Pass", "مراجع بلادرنگ");
const psyUserId = (await pro.req("/auth/session")).body.user.id;
const apps = await admin.req("/data/query", { method: "POST", body: { table: "psychologist_applications", op: "select", filters: [{ col: "user_id", op: "eq", value: psyUserId }] } });
await admin.req("/rpc/review_psychologist_application", { method: "POST", body: { args: { p_application_id: apps.body.data[0].id, p_decision: "approve" } } });
const invite = await pro.req("/rpc/pro_invite_client", { method: "POST", body: { args: { p_display_label: "مراجع بلادرنگ", p_identifier: `rt-cli-${RUN}@example.com` } } });
const care = await cli.req("/rpc/client_care_overview", { method: "POST", body: { args: {} } });
const relId = care.body.data.invitations[0].id;
await cli.req("/rpc/client_respond_invitation", { method: "POST", body: { args: { p_relationship_id: relId, p_accept: true } } });

const { default: WebSocket } = await import("ws");
const events = [];
const socket = new WebSocket("ws://127.0.0.1:8080/ws", { headers: { Cookie: cli.cookieHeader() } });
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("ready timeout")), 6000);
  socket.on("message", (raw) => {
    const m = JSON.parse(String(raw));
    if (m.type === "ready") { clearTimeout(t); resolve(m); }
  });
  socket.on("error", reject);
});
socket.send(JSON.stringify({ type: "subscribe", kind: "counselor", id: relId }));
socket.on("message", (raw) => { const m = JSON.parse(String(raw)); if (m.type === "event") events.push(m); });
await new Promise((r) => setTimeout(r, 400));

await pro.req("/rpc/send_counselor_message", { method: "POST", body: { args: { p_relationship_id: relId, p_body: "سلام! این یک پیام بلادرنگ است." } } });
await new Promise((r) => setTimeout(r, 800));
const got = events.find((e) => e.event === "message" && e.payload?.relationship_id === relId);
console.log(got ? "PASS رویداد message با relationship_id درست روی WebSocket مراجع دریافت شد" : `FAIL events=${JSON.stringify(events).slice(0, 300)}`);
const notif = await cli.req("/rpc/my_unread_count", { method: "POST", body: { args: {} } });
console.log(Number(notif.body.data) >= 1 ? "PASS اعلان پیام جدید برای مراجع ثبت شد" : "FAIL اعلان ثبت نشد");
socket.close();
process.exit(got && Number(notif.body.data) >= 1 ? 0 : 1);
