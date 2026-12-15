import {
  API_BASE, API_ORIGIN, apiConfigured, apiRequest, emitAuthEvent, friendlyError, getSessionToken,
  isOnline, onApiAuthEvent, setCsrfToken, setSessionToken, websocketUrl, type ApiResult,
} from "./api/client";

/**
 * لایه‌ی دسترسی داده‌ی فرانت‌اند به بک‌اند مستقل (Fastify + MySQL).
 * این ماژول جایگزین کامل کلاینت سرور اختصاصی شده است: همان رابط برنامه‌نویسی آشنا
 * (from/select/eq/order/rpc/auth/storage/channel) اما تمام درخواست‌ها به API خودمان می‌رود
 * و همه‌ی مجوزها در سمت سرور بررسی می‌شوند. مرورگر هرگز به دیتابیس وصل نمی‌شود.
 */

export const backendConfigured = apiConfigured;
export const apiBaseUrl = API_BASE;
export const apiHost = (() => {
  try { return API_ORIGIN ? new URL(API_ORIGIN).host : (typeof window !== "undefined" ? window.location.host : null); } catch { return null; }
})();
export { friendlyError, isOnline };

type Row = any;
/* پاسخ جدول‌ها ساختار پویا دارد؛ مثلایپ عمومی برای سازگاری با مصرف‌کنندگان فعلی */
type AnyRow = any;
export interface DbError { message: string; code?: string; details?: string; hint?: string }
export interface DbResult<T> { data: T; error: DbError | null; count: number | null }

type FilterOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "in" | "is" | "not" | "contains";
interface Filter { col: string; op: FilterOp; value: unknown; notOp?: string }

interface QueryState {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  columns?: string;
  values?: Row | Row[];
  filters: Filter[];
  orExpr?: string;
  order: { col: string; ascending: boolean }[];
  limit?: number;
  offset?: number;
  single?: "single" | "maybe";
  onConflict?: string;
  returning: boolean;
  withCount?: boolean;
  head?: boolean;
}

/** سازنده‌ی کوئری با همان زنجیره‌ی آشنا؛ اجرا فقط هنگام await شدن انجام می‌شود */
class QueryBuilder<T = AnyRow[]> implements PromiseLike<DbResult<T>> {
  constructor(private state: QueryState) {}

  private clone(patch: Partial<QueryState>): QueryBuilder<T> {
    return new QueryBuilder<T>({ ...this.state, ...patch });
  }

  select(columns = "*", options?: { count?: string; head?: boolean }): QueryBuilder<T> {
    const withCount = options?.count === "exact";
    const head = options?.head === true;
    if (this.state.op === "select") return this.clone({ columns, withCount, head });
    return this.clone({ returning: true, columns, withCount, head });
  }
  insert(values: AnyRow | AnyRow[]): QueryBuilder<T> { return this.clone({ op: "insert", values }); }
  update(values: AnyRow): QueryBuilder<T> { return this.clone({ op: "update", values }); }
  upsert(values: AnyRow | AnyRow[], opts?: { onConflict?: string; ignoreDuplicates?: boolean; defaultToNull?: boolean }): QueryBuilder<T> {
    return this.clone({ op: "upsert", values, onConflict: opts?.onConflict });
  }
  delete(): QueryBuilder<T> { return this.clone({ op: "delete" }); }

  private filter(col: string, op: FilterOp, value: unknown): QueryBuilder<T> {
    return this.clone({ filters: [...this.state.filters, { col, op, value }] });
  }
  eq(col: string, value: unknown) { return this.filter(col, "eq", value); }
  neq(col: string, value: unknown) { return this.filter(col, "neq", value); }
  gt(col: string, value: unknown) { return this.filter(col, "gt", value); }
  gte(col: string, value: unknown) { return this.filter(col, "gte", value); }
  lt(col: string, value: unknown) { return this.filter(col, "lt", value); }
  lte(col: string, value: unknown) { return this.filter(col, "lte", value); }
  like(col: string, value: unknown) { return this.filter(col, "like", value); }
  ilike(col: string, value: unknown) { return this.filter(col, "ilike", value); }
  is(col: string, value: unknown) { return this.filter(col, "is", value); }
  in(col: string, value: unknown[]) { return this.filter(col, "in", value); }
  contains(col: string, value: unknown) { return this.filter(col, "contains", value); }
  not(col: string, op: string, value: unknown) {
    return this.clone({ filters: [...this.state.filters, { col, op: "not", value, notOp: op }] });
  }
  match(criteria: AnyRow) {
    let next: QueryBuilder<T> = this;
    for (const [col, value] of Object.entries(criteria)) next = next.eq(col, value);
    return next;
  }
  or(expr: string) { return this.clone({ orExpr: expr }); }
  filterRaw(col: string, op: string, value: unknown) { return this.filter(col, op as FilterOp, value); }
  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    return this.clone({ order: [...this.state.order, { col, ascending: opts?.ascending !== false }] });
  }
  limit(n: number) { return this.clone({ limit: n }); }
  range(from: number, to: number) { return this.clone({ offset: from, limit: Math.max(to - from + 1, 1) }); }
  single(): QueryBuilder<AnyRow> { return this.clone({ single: "single", limit: 2 }) as unknown as QueryBuilder<AnyRow>; }
  maybeSingle(): QueryBuilder<AnyRow> { return this.clone({ single: "maybe", limit: 2 }) as unknown as QueryBuilder<AnyRow>; }
  abortSignal(_signal: AbortSignal) { return this; }
  returns<U>(): QueryBuilder<U> { return this as unknown as QueryBuilder<U>; }

  private async execute(): Promise<DbResult<T>> {
    const res = await apiRequest<{ ok: boolean; data: unknown; count: number | null }>("/data/query", {
      method: "POST",
      body: {
        table: this.state.table, op: this.state.op, columns: this.state.columns, values: this.state.values,
        filters: this.state.filters, orExpr: this.state.orExpr, order: this.state.order,
        limit: this.state.limit, offset: this.state.offset, single: this.state.single, withCount: this.state.withCount, head: this.state.head,
        onConflict: this.state.onConflict, returning: this.state.returning || this.state.op === "select",
      },
      retries: this.state.op === "select" ? 1 : 0,
    });
    if (!res.ok) {
      return { data: (this.state.single ? null : []) as T, error: { message: res.message, code: String(res.error) }, count: null };
    }
    return { data: res.data.data as T, error: null, count: res.data.count ?? null };
  }

  then<TResult1 = DbResult<T>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

/* ─────────── Realtime روی WebSocket مستقل ─────────── */
type ChangeCallback = (payload: { eventType: string; new: Row; old: Row; table?: string }) => void;

interface ChannelSpec {
  name: string;
  handlers: Array<{ table: string; filter?: string; cb: ChangeCallback }>;
  subscribed: boolean;
}

let socket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let reconnectAttempt = 0;
const channels = new Map<string, ChannelSpec>();
const pollTimers = new Map<string, number>();

const TABLE_ROOM: Record<string, { kind: "user" | "counselor" | "support" | "admin"; column?: string }> = {
  counselor_messages: { kind: "counselor", column: "relationship_id" },
  counselor_sessions: { kind: "counselor", column: "relationship_id" },
  counselor_paths: { kind: "counselor", column: "relationship_id" },
  counselor_path_steps: { kind: "counselor" },
  counselor_path_exercises: { kind: "counselor" },
  counselor_exercise_submissions: { kind: "counselor", column: "relationship_id" },
  psychologist_clients: { kind: "counselor", column: "id" },
  client_consents: { kind: "counselor", column: "relationship_id" },
  counselor_session_reminders: { kind: "user" },
  notifications: { kind: "user" },
  support_messages: { kind: "support", column: "id" },
  support_replies: { kind: "support", column: "message_id" },
};

function parseFilter(filter?: string): { column: string; value: string } | null {
  if (!filter) return null;
  const m = /^([a-z_]+)=eq\.(.+)$/i.exec(filter.trim());
  return m ? { column: m[1], value: m[2] } : null;
}

function sendSocket(msg: unknown) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

function subscribeAll() {
  for (const spec of channels.values()) {
    if (!spec.subscribed) continue;
    for (const h of spec.handlers) {
      const meta = TABLE_ROOM[h.table];
      const parsed = parseFilter(h.filter);
      if (!meta) { sendSocket({ type: "subscribe", kind: "admin", id: "all" }); continue; }
      if (meta.kind === "user") { sendSocket({ type: "subscribe", kind: "user", id: currentUserId ?? "" }); continue; }
      const id = parsed?.value ?? null;
      if (id) sendSocket({ type: "subscribe", kind: meta.kind, id });
      else {
        // بدون فیلتر: اتاق شخصی خود + اتاق مدیران (رویدادها سمت سرور نیز به اتاق کاربری طرفین fan-out می‌شوند)
        if (currentUserId) sendSocket({ type: "subscribe", kind: "user", id: currentUserId });
        sendSocket({ type: "subscribe", kind: "admin", id: "all" });
      }
    }
  }
}

function dispatchEvent(table: string | undefined, event: string, payload: Row) {
  for (const spec of channels.values()) {
    if (!spec.subscribed) continue;
    for (const h of spec.handlers) {
      if (table && h.table !== table && h.table !== "*") continue;
      const parsed = parseFilter(h.filter);
      if (parsed && payload[parsed.column] && String(payload[parsed.column]) !== parsed.value) continue;
      try { h.cb({ eventType: event || "*", new: payload, old: {}, table }); } catch { /* نادیده */ }
    }
  }
}

/** رویدادهای سرور به نام جدول نگاشت می‌شوند تا مصرف‌کنندگان فعلی بدون تغییر کار کنند */
const EVENT_TABLES: Record<string, string[]> = {
  message: ["counselor_messages"],
  read: ["counselor_messages"],
  session: ["counselor_sessions"],
  relationship: ["psychologist_clients", "client_consents"],
  counselor_path: ["counselor_paths", "counselor_path_steps", "counselor_path_exercises", "counselor_exercise_submissions"],
  notification: ["notifications"],
  notification_read: ["notifications"],
  reminder: ["counselor_session_reminders"],
  ticket: ["support_messages"],
  ticket_reply: ["support_replies", "support_messages"],
  test_result: ["test_results"],
  test_assigned: ["counselor_test_assignments"],
  plan_activity: ["user_plan_activities"],
  recommendations: ["improvement_recommendations"],
  counselor_invite: ["psychologist_clients"],
  account: ["profiles"],
};

function ensureSocket() {
  if (typeof window === "undefined") return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  try {
    socket = new WebSocket(websocketUrl());
  } catch {
    scheduleReconnect();
    return;
  }
  socket.onopen = () => {
    reconnectAttempt = 0;
    subscribeAll();
    stopAllPolling();
  };
  socket.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as { type: string; event?: string; payload?: Row };
      if (msg.type !== "event" || !msg.event) return;
      for (const table of EVENT_TABLES[msg.event] ?? []) dispatchEvent(table, "UPDATE", msg.payload ?? {});
      dispatchEvent(undefined, msg.event, msg.payload ?? {});
    } catch { /* پیام نامعتبر */ }
  };
  socket.onclose = () => {
    socket = null;
    scheduleReconnect();
    startPollingFallback();
  };
  socket.onerror = () => { try { socket?.close(); } catch { /* noop */ } };
}

function scheduleReconnect() {
  if (reconnectTimer !== null) return;
  const delay = Math.min(1000 * 2 ** reconnectAttempt, 30_000);
  reconnectAttempt += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if ([...channels.values()].some((c) => c.subscribed)) ensureSocket();
  }, delay);
}

/** Fallback کنترل‌شده وقتی WebSocket در دسترس نیست */
function startPollingFallback() {
  for (const spec of channels.values()) {
    if (!spec.subscribed || pollTimers.has(spec.name)) continue;
    const timer = window.setInterval(() => {
      if (!isOnline()) return;
      for (const h of spec.handlers) {
        try { h.cb({ eventType: "POLL", new: {}, old: {}, table: h.table }); } catch { /* نادیده */ }
      }
    }, 20_000);
    pollTimers.set(spec.name, timer);
  }
}

function stopAllPolling() {
  for (const t of pollTimers.values()) window.clearInterval(t);
  pollTimers.clear();
}

class RealtimeChannel {
  private spec: ChannelSpec;
  constructor(name: string) {
    this.spec = channels.get(name) ?? { name, handlers: [], subscribed: false };
    channels.set(name, this.spec);
  }
  on(_type: string, config: { table?: string; filter?: string; event?: string; schema?: string }, cb: ChangeCallback): RealtimeChannel {
    this.spec.handlers.push({ table: config.table ?? "*", filter: config.filter, cb });
    return this;
  }
  subscribe(cb?: (status: string) => void): RealtimeChannel {
    this.spec.subscribed = true;
    // ابتدا شناسه‌ی کاربر از نشست گرفته می‌شود تا عضویت اتاق شخصی ممکن باشد
    void fetchSession().then(() => {
      ensureSocket();
      subscribeAll();
      cb?.("SUBSCRIBED");
    });
    return this;
  }
  unsubscribe(): void {
    this.spec.subscribed = false;
    channels.delete(this.spec.name);
    const timer = pollTimers.get(this.spec.name);
    if (timer) { window.clearInterval(timer); pollTimers.delete(this.spec.name); }
  }
  send(_payload: unknown): Promise<string> { return Promise.resolve("ok"); }
}

/* ─────────── Auth ─────────── */
export interface BackendUser {
  id: string;
  email: string | null;
  phone?: string | null;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  identities?: Array<{ provider: string; id?: string }>;
  email_confirmed_at?: string | null;
  phone_confirmed_at?: string | null;
  created_at?: string;
}
export interface BackendSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
  user: BackendUser;
}

let currentUserId: string | null = null;
let cachedSession: BackendSession | null = null;
let sessionPromise: Promise<BackendSession | null> | null = null;

function toSession(user: Row | null, token: string | null): BackendSession | null {
  if (!user) return null;
  currentUserId = String(user.id);
  return {
    access_token: token ?? "",
    refresh_token: "",
    expires_at: null,
    user: {
      id: String(user.id),
      email: (user.email as string) ?? null,
      phone: (user.phone as string) ?? null,
      user_metadata: { full_name: user.full_name ?? null, avatar_url: user.avatar_url ?? null },
      app_metadata: { role: user.role ?? null, account_kind: user.account_kind ?? "user" },
      identities: [],
      email_confirmed_at: (user.email_verified_at as string) ?? null,
      phone_confirmed_at: (user.phone_verified_at as string) ?? null,
      created_at: (user.created_at as string) ?? undefined,
    },
  };
}

async function fetchSession(force = false): Promise<BackendSession | null> {
  if (!force && cachedSession) return cachedSession;
  if (!force && sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    const res = await apiRequest<{ ok: boolean; session: { csrf_token: string } | null; user: Row | null }>("/auth/session", { dedupeKey: "auth-session" });
    if (!res.ok || !res.data.user) {
      cachedSession = null;
      currentUserId = null;
      setCsrfToken(null);
      return null;
    }
    setCsrfToken(res.data.session?.csrf_token ?? null);
    cachedSession = toSession(res.data.user, getSessionToken());
    return cachedSession;
  })().finally(() => { sessionPromise = null; });
  return sessionPromise;
}

export function invalidateSessionCache(): void {
  cachedSession = null;
  sessionPromise = null;
}

onApiAuthEvent((event) => {
  if (event === "SIGNED_OUT") {
    cachedSession = null;
    currentUserId = null;
  }
  if (event === "SIGNED_IN" && [...channels.values()].some((c) => c.subscribed)) {
    void fetchSession().then(() => { ensureSocket(); subscribeAll(); });
  }
});

const auth = {
  async getSession(): Promise<{ data: { session: BackendSession | null }; error: DbError | null }> {
    const session = await fetchSession();
    return { data: { session }, error: null };
  },
  async getUser(): Promise<{ data: { user: BackendUser | null }; error: DbError | null }> {
    const session = await fetchSession();
    return { data: { user: session?.user ?? null }, error: null };
  },
  onAuthStateChange(cb: (event: string, session: BackendSession | null) => void) {
    const off = onApiAuthEvent((event) => {
      if (event === "OFFLINE" || event === "ONLINE") return;
      void fetchSession(true).then((s) => cb(event, s));
    });
    void fetchSession().then((s) => cb(s ? "SIGNED_IN" : "SIGNED_OUT", s));
    return { data: { subscription: { unsubscribe: () => off() } } };
  },
  async signInWithPassword(creds: { email?: string; phone?: string; password: string }) {
    const identifier = creds.email ?? creds.phone ?? "";
    const res = await apiRequest<{ ok: boolean; user: Row; csrf_token: string; session_token: string; needsVerification?: boolean }>("/auth/login", {
      method: "POST", body: { identifier, password: creds.password },
    });
    if (!res.ok) return { data: { session: null, user: null }, error: { message: res.message, code: String(res.error) } };
    setCsrfToken(res.data.csrf_token);
    setSessionToken(res.data.session_token);
    invalidateSessionCache();
    const session = toSession(res.data.user, res.data.session_token);
    cachedSession = session;
    emitAuthEvent("SIGNED_IN");
    return { data: { session, user: session?.user ?? null }, error: null };
  },
  async signUp(input: { email?: string; password: string; options?: { data?: Record<string, unknown>; emailRedirectTo?: string } }) {
    const res = await apiRequest<{ ok: boolean; challenge: { challenge: string; expiresIn: number; resendAfter: number } }>("/auth/register", {
      method: "POST",
      body: { kind: "user", fullName: String(input.options?.data?.full_name ?? "کاربر آریاسازه"), email: input.email, password: input.password },
    });
    if (!res.ok) return { data: { user: null, session: null }, error: { message: res.message, code: String(res.error) } };
    return { data: { user: null, session: null, challenge: res.data.challenge } as never, error: null };
  },
  async signInWithOAuth(opts: { provider: string; options?: { redirectTo?: string; queryParams?: Record<string, string>; prompt?: string } }) {
    const next = opts.options?.redirectTo ? new URL(opts.options.redirectTo).searchParams.get("next") ?? "" : "";
    if (typeof window !== "undefined") {
      window.location.href = `${API_BASE}/auth/oauth/google/start?mode=login${next ? `&next=${encodeURIComponent(next)}` : ""}`;
    }
    return { data: { url: `${API_BASE}/auth/oauth/google/start`, provider: opts.provider }, error: null as DbError | null };
  },
  async linkIdentity(_opts: { provider: string; options?: { redirectTo?: string; queryParams?: Record<string, string> } }) {
    const res = await apiRequest<{ ok: boolean; url: string }>("/auth/oauth/google/link", { method: "POST", body: {} });
    if (!res.ok) return { data: null, error: { message: res.message, code: String(res.error) } };
    if (typeof window !== "undefined") window.location.href = res.data.url;
    return { data: { url: res.data.url }, error: null as DbError | null };
  },
  async signInWithOtp(_input: { email?: string; phone?: string; options?: Record<string, unknown> }) {
    return { data: null, error: { message: "ورود با کد یک‌بارمصرف از مسیر ثبت‌نام و تأیید انجام می‌شود." } };
  },
  async resend(_input: unknown) {
    return { data: null, error: null };
  },
  async setSession(_tokens: { access_token: string; refresh_token?: string }) {
    setSessionToken(_tokens.access_token);
    invalidateSessionCache();
    const session = await fetchSession(true);
    return { data: { session, user: session?.user ?? null }, error: session ? null : { message: "نشست معتبر نیست." } };
  },
  async refreshSession() {
    invalidateSessionCache();
    const session = await fetchSession(true);
    return { data: { session }, error: null };
  },
  async listSessions(): Promise<{ data: Array<{ id: string; current: boolean; ip: string | null; user_agent: string | null; created_at: string; expires_at: string; last_seen_at: string | null }>; error: DbError | null }> {
    const res = await apiRequest<{ ok: boolean; sessions: Array<{ id: string; current: boolean; ip: string | null; user_agent: string | null; created_at: string; expires_at: string; last_seen_at: string | null }> }>("/auth/sessions");
    if (!res.ok) return { data: [], error: { message: res.message, code: String(res.error) } };
    return { data: res.data.sessions ?? [], error: null };
  },
  async revokeSession(id: string): Promise<{ error: DbError | null }> {
    const res = await apiRequest("/auth/sessions/revoke", { method: "POST", body: { id } });
    if (!res.ok) return { error: { message: res.message, code: String(res.error) } };
    return { error: null };
  },
  async signOut(opts?: { scope?: string }) {
    const res = await apiRequest("/auth/logout", { method: "POST", body: { scope: opts?.scope === "global" ? "global" : "local" } });
    if (!res.ok) {
      // خطای شبکه/سرور هرگز به‌عنوان خروج موفق گزارش نمی‌شود
      return { error: { message: res.message, code: String(res.error) } };
    }
    setSessionToken(null);
    setCsrfToken(null);
    invalidateSessionCache();
    currentUserId = null;
    emitAuthEvent("SIGNED_OUT");
    return { error: null };
  },
  async updateUser(patch: { password?: string; data?: Record<string, unknown>; email?: string }) {
    if (patch.password) {
      const res = await apiRequest("/auth/password/change", { method: "POST", body: { password: patch.password } });
      if (!res.ok) return { data: { user: null }, error: { message: res.message, code: String(res.error) } };
    }
    if (patch.data && currentUserId) {
      const values: Row = {};
      if ("full_name" in patch.data) values.full_name = patch.data.full_name;
      if ("avatar_url" in patch.data) values.avatar_url = patch.data.avatar_url;
      if (Object.keys(values).length) await backend.from("users").update(values).eq("id", currentUserId);
    }
    invalidateSessionCache();
    const session = await fetchSession(true);
    emitAuthEvent("USER_UPDATED");
    return { data: { user: session?.user ?? null }, error: null };
  },
  async resetPasswordForEmail(email: string, _opts?: { redirectTo?: string }) {
    const res = await apiRequest("/auth/password/reset-request", { method: "POST", body: { email } });
    return { data: res.ok ? {} : null, error: res.ok ? null : { message: res.message } };
  },
};

/* ─────────── Storage ─────────── */
function storageFrom(bucket: string) {
  return {
    async upload(path: string, file: Blob | File, _opts?: { upsert?: boolean; contentType?: string; cacheControl?: string }) {
      const form = new FormData();
      form.append("bucket", bucket);
      form.append("path", path);
      form.append("file", file, (file as File).name ?? "upload");
      const csrf = document.cookie.split("; ").find((c) => c.startsWith("aria_csrf="))?.slice("aria_csrf=".length);
      try {
        const res = await fetch(`${API_BASE}/storage/upload`, {
          method: "POST", body: form, credentials: "include",
          headers: csrf ? { "x-csrf-token": decodeURIComponent(csrf) } : undefined,
        });
        const payload = await res.json();
        if (!res.ok) return { data: null, error: { message: payload?.message ?? "آپلود ناموفق بود." } };
        return { data: { path: payload.media.storage_path }, error: null };
      } catch {
        return { data: null, error: { message: "ارتباط با سرور برقرار نشد." } };
      }
    },
    getPublicUrl(path: string) {
      return { data: { publicUrl: `${API_BASE}/storage/public/${bucket}/${path.replace(/^\/+/, "")}` } };
    },
    async createSignedUrl(path: string, expiresIn = 300) {
      const res = await apiRequest<{ ok: boolean; url: string }>("/storage/sign", { method: "POST", body: { bucket, path, ttl: expiresIn } });
      if (!res.ok) return { data: null, error: { message: res.message } };
      const url = res.data.url.startsWith("http") ? res.data.url : `${API_ORIGIN}${res.data.url}`;
      return { data: { signedUrl: url }, error: null };
    },
    async download(path: string) {
      try {
        const res = await fetch(`${API_BASE}/storage/private/${bucket}/${path}`, { credentials: "include" });
        if (!res.ok) return { data: null, error: { message: "دریافت فایل ناموفق بود." } };
        return { data: await res.blob(), error: null };
      } catch {
        return { data: null, error: { message: "ارتباط با سرور برقرار نشد." } };
      }
    },
    async remove(paths: string[]) {
      for (const p of paths) await apiRequest(`/storage/${bucket}/${p}`, { method: "DELETE" });
      return { data: paths, error: null };
    },
    async list(prefix = "", _opts?: { limit?: number; offset?: number; sortBy?: { column: string; order: string } }) {
      const res = await apiRequest<{ ok: boolean; items: Array<{ storage_path: string }> }>("/storage/list", { method: "POST", body: { bucket, prefix } });
      if (!res.ok) return { data: [], error: { message: res.message } };
      return { data: res.data.items.map((i) => ({ name: i.storage_path.split("/").pop() ?? i.storage_path })), error: null };
    },
  };
}

/* ─────────── رابط اصلی ─────────── */
export const backend = {
  from<T = AnyRow>(table: string): QueryBuilder<T[]> {
    // profiles در بک‌اند جدید با users ادغام شده است
    const mapped = table === "profiles" ? "users" : table;
    return new QueryBuilder<T[]>({ table: mapped, op: "select", filters: [], order: [], returning: true });
  },
  async rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<DbResult<T>> {
    const res = await apiRequest<{ ok: boolean; data: T }>(`/rpc/${encodeURIComponent(fn)}`, { method: "POST", body: { args: args ?? {} } });
    if (!res.ok) return { data: null as T, error: { message: res.message, code: String(res.error) }, count: null };
    return { data: res.data.data, error: null, count: null };
  },
  auth,
  storage: { from: storageFrom },
  functions: {
    async invoke<T = unknown>(name: string, opts?: { body?: Record<string, unknown> }): Promise<DbResult<T>> {
      const { invokeFunction } = await import("./gateway");
      const res = await invokeFunction<T>(name, opts?.body ?? {});
      if (!res.ok) {
        return { data: null as T, error: { message: res.message, code: res.error, details: String(res.status) }, count: null };
      }
      return { data: res.data, error: null, count: null };
    },
  },
  channel(name: string) { return new RealtimeChannel(name); },
  removeChannel(channel: RealtimeChannel) { channel.unsubscribe(); },
  removeAllChannels() { for (const c of channels.values()) c.subscribed = false; channels.clear(); stopAllPolling(); },
};

export function requireBackend() {
  return backend;
}

export type Backend = typeof backend;
export type { ApiResult };
