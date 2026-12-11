import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { LiveAssistant, type LiveStatus, type LiveToolCall } from "./liveSession";
import { GUEST_TOOLS, PAGE_ROUTES, SENSITIVE_TOOLS, describeSensitive, runTool, type Card } from "./tools";
import { deterministicIntent } from "./intents";
import * as store from "./store";
import { resetAiPaths } from "../growth/aiPaths";

/**
 * دستیار سراسری. این Provider بالاتر از Routes قرار دارد؛ بنابراین جابه‌جایی بین صفحات
 * نه مکالمه را از بین می‌برد و نه اتصال Live را می‌بندد. بستن پنجره‌ی چت هم پایان جلسه نیست.
 * • تاریخچه (پیام‌ها) و اتصال زنده (WebSocket) جدا مدیریت می‌شوند: اگر اتصال قطع شود، پیام‌ها می‌مانند
 *   و جلسه‌ی بعدی با همان پیام‌ها به‌عنوان زمینه ادامه می‌یابد.
 * • توکن موقت Live فقط در حافظه‌ی LiveAssistant است و هرگز ذخیره یا نمایش داده نمی‌شود.
 */
export interface ConfirmInfo {
  tool: string;
  args: Record<string, unknown>;
  lines: string[];
  state: "pending" | "done" | "rejected" | "error";
  fromModel: boolean;
  error?: string;
}
export interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  card?: Card;
  confirm?: ConfirmInfo;
  createdAt: string;
  /** پیام محلی (مثل خطای اتصال) که در تاریخچه ذخیره نمی‌شود */
  local?: boolean;
}

const WELCOME: ChatMsg = {
  id: "welcome",
  role: "assistant",
  createdAt: "",
  local: true,
  text: "سلام! من دستیار هوشمند آریاسازه‌ام. آزمون، مقاله، کتاب و متخصص واقعی را از سایت پیدا می‌کنم، نتایج، تمرین‌ها و جلساتتان را نشان می‌دهم و در رزرو یا لغو جلسه کمک می‌کنم. برای هر عملیات حساس، اول جزئیات را نشان می‌دهم و تأیید شما را می‌گیرم.",
};

const WELCOME_GUEST: ChatMsg = {
  id: "welcome-guest",
  role: "assistant",
  createdAt: "",
  local: true,
  text: "سلام! من دستیار هوشمند آریاسازه‌ام. بدون ورود هم می‌توانید با دکمه‌های آماده، آزمون‌ها، مقاله‌ها، کتاب‌ها و متخصصان را پیدا کنید. برای گفت‌وگوی آزاد، نتایج شخصی، تمرین‌ها و رزرو جلسه، وارد حساب شوید یا ثبت‌نام کنید.",
};

export type SearchKind = "test" | "book" | "article" | "magazine";

interface AssistantCtx {
  available: boolean;
  /** مهمان (بدون نشست): فقط ابزارهای عمومی، بدون پیام آزاد و بدون Live */
  isGuest: boolean;
  /** نمایش پنجره‌ی «برای استفاده کامل وارد شوید» */
  authRequired: boolean;
  setAuthRequired: (v: boolean) => void;
  /** بازکردن دستیار با عبارت جست‌وجو (از صفحات محتوا وقتی نتیجه‌ای نبود) */
  openWithSearch: (query: string, kind: SearchKind) => void;
  open: boolean;
  setOpen: (v: boolean) => void;
  size: "compact" | "large";
  setSize: (v: "compact" | "large") => void;
  view: "chat" | "history";
  setView: (v: "chat" | "history") => void;
  persistence: store.PersistenceMode | null;
  conversations: store.Conversation[];
  activeId: string | null;
  messages: ChatMsg[];
  busy: boolean;
  loadingConversation: boolean;
  status: LiveStatus;
  statusMsg: string | null;
  voice: boolean;
  setVoice: (v: boolean) => void;
  stopAudio: () => void;
  unseen: boolean;
  send: (text: string) => Promise<void>;
  runAction: (tool: string, args: Record<string, unknown>) => Promise<void>;
  confirmAction: (msgId: string, accept: boolean) => Promise<void>;
  newConversation: () => void;
  selectConversation: (id: string) => Promise<void>;
  archiveConversation: (id: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  closeOnMobile: () => void;
}

const Ctx = createContext<AssistantCtx | null>(null);
const nowIso = () => new Date().toISOString();
const isMobile = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767.98px)").matches;

function toChat(m: store.StoredMessage): ChatMsg {
  const meta = m.meta ?? {};
  return { id: m.id, role: m.role, text: m.body, card: meta.card as Card | undefined, confirm: meta.confirm as ConfirmInfo | undefined, createdAt: m.created_at };
}

function seedHistory(list: ChatMsg[]): Array<{ role: "user" | "model"; text: string }> {
  return list
    .filter((m) => !m.local && (m.role === "user" || m.role === "assistant") && m.text.trim())
    .slice(-12)
    .map((m) => ({ role: m.role === "user" ? ("user" as const) : ("model" as const), text: m.text.slice(0, 700) }));
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { session, profile, accountKind, needsVerification } = useAuth();
  const navigate = useNavigate();
  const available = Boolean(session && profile && !profile.role && accountKind === "user" && !needsVerification && profile.account_status === "active");
  const isGuest = !session;
  const userId = available ? session!.user.id : null;

  const [open, setOpenState] = useState(false);
  const [size, setSize] = useState<"compact" | "large">("compact");
  const [view, setView] = useState<"chat" | "history">("chat");
  const [persistence, setPersistence] = useState<store.PersistenceMode | null>(null);
  const [conversations, setConversations] = useState<store.Conversation[]>([]);
  const [activeId, setActiveIdState] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([WELCOME]);
  const [busy, setBusy] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [voice, setVoiceState] = useState(false);
  const [unseen, setUnseen] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);

  const liveRef = useRef<LiveAssistant | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const activeIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const guestRef = useRef(false);
  const openRef = useRef(false);
  const busyRef = useRef(false);
  const streamRef = useRef<{ id: string; text: string } | null>(null);
  const pendingRef = useRef(false);

  const setActiveId = useCallback((id: string | null) => {
    activeIdRef.current = id;
    setActiveIdState(id);
  }, []);
  const setBusyBoth = useCallback((v: boolean) => {
    busyRef.current = v;
    setBusy(v);
  }, []);
  const setOpen = useCallback((v: boolean) => {
    openRef.current = v;
    setOpenState(v);
    if (v) setUnseen(false);
  }, []);
  const closeOnMobile = useCallback(() => {
    if (isMobile()) setOpen(false);
  }, [setOpen]);

  const persist = useCallback((m: ChatMsg) => {
    const cid = activeIdRef.current;
    const uid = userIdRef.current;
    if (!cid || !uid || m.local) return;
    void store.addMessage(uid, {
      id: m.id,
      conversation_id: cid,
      role: m.role,
      body: m.text,
      meta: { ...(m.card ? { card: m.card } : {}), ...(m.confirm ? { confirm: m.confirm } : {}) },
      created_at: m.createdAt,
    });
    setConversations((prev) => {
      const cur = prev.find((c) => c.id === cid);
      return cur ? [{ ...cur, last_message_at: m.createdAt }, ...prev.filter((c) => c.id !== cid)] : prev;
    });
  }, []);

  const push = useCallback(
    (m: Omit<ChatMsg, "id" | "createdAt"> & { id?: string }) => {
      const full: ChatMsg = { ...m, id: m.id ?? store.newId(), createdAt: nowIso() };
      setMessages((prev) => [...prev, full]);
      persist(full);
      if (!openRef.current && m.role !== "user") setUnseen(true);
      return full;
    },
    [persist]
  );

  const ensureConversation = useCallback(
    async (titleSource: string) => {
      if (activeIdRef.current) return activeIdRef.current;
      const uid = userIdRef.current;
      if (!uid) return null;
      const now = nowIso();
      const conv: store.Conversation = { id: store.newId(), kind: "assistant", context_id: null, title: titleSource.trim().slice(0, 48) || "گفت‌وگوی جدید", payload: {}, archived_at: null, last_message_at: now, created_at: now };
      setActiveId(conv.id);
      setConversations((prev) => [conv, ...prev]);
      await store.createConversation(uid, conv);
      return conv.id;
    },
    [setActiveId]
  );

  const go = useCallback(
    (path: string) => {
      navigate(path);
      closeOnMobile();
    },
    [navigate, closeOnMobile]
  );

  const finalizeStream = useCallback(() => {
    const s = streamRef.current;
    streamRef.current = null;
    pendingRef.current = false;
    setBusyBoth(false);
    if (s && s.text.trim()) persist({ id: s.id, role: "assistant", text: s.text, createdAt: nowIso() });
  }, [persist, setBusyBoth]);

  const runAction = useCallback(
    async (tool: string, args: Record<string, unknown>) => {
      if (guestRef.current && !GUEST_TOOLS.has(tool)) {
        setAuthRequired(true);
        return;
      }
      if (SENSITIVE_TOOLS.has(tool)) {
        push({ role: "system", text: "", confirm: { tool, args, lines: describeSensitive(tool, args), state: "pending", fromModel: false } });
        return;
      }
      try {
        const out = await runTool(tool, args, { guest: guestRef.current });
        if (out.navigate) {
          const label = tool === "open_page" ? PAGE_ROUTES[String(args.page)]?.label : "صفحه‌ی آزمون";
          push({ role: "assistant", text: `${label ?? "صفحه"} را باز کردم.` });
          go(out.navigate);
          return;
        }
        push({ role: "system", text: "", card: out.card ?? { kind: "info", text: "نتیجه‌ای یافت نشد." } });
      } catch (e) {
        push({ role: "assistant", text: e instanceof Error ? e.message : "اجرای درخواست ناموفق بود." });
      }
    },
    [push, go]
  );

  const handleToolCalls = useCallback(
    async (calls: LiveToolCall[]) => {
      const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
      for (const c of calls) {
        if (SENSITIVE_TOOLS.has(c.name)) {
          push({ role: "system", text: "", confirm: { tool: c.name, args: c.args, lines: describeSensitive(c.name, c.args), state: "pending", fromModel: true } });
          responses.push({ id: c.id, name: c.name, response: { status: "awaiting_user_confirmation", message: "کارت تأیید به کاربر نمایش داده شد؛ تا تأیید کاربر عملیات انجام نشده است." } });
          continue;
        }
        try {
          const out = await runTool(c.name, c.args);
          if (out.card) push({ role: "system", text: "", card: out.card });
          responses.push({ id: c.id, name: c.name, response: out.data });
          if (out.navigate) window.setTimeout(() => go(out.navigate!), 700);
        } catch (e) {
          responses.push({ id: c.id, name: c.name, response: { error: e instanceof Error ? e.message : "tool_failed" } });
        }
      }
      liveRef.current?.sendToolResponses(responses);
    },
    [push, go]
  );

  // callbackهای Live همیشه به آخرین نسخه‌ی توابع دسترسی دارند
  const api = useRef({ handleToolCalls, finalizeStream, push });
  api.current = { handleToolCalls, finalizeStream, push };

  useEffect(() => {
    const live = new LiveAssistant({
      onStatus: (st, msg) => {
        setStatus(st);
        setStatusMsg(msg ?? null);
        if (st === "error" || st === "queued" || st === "closed") {
          const hadPending = pendingRef.current;
          api.current.finalizeStream();
          if (hadPending && st !== "closed") {
            api.current.push({ role: "assistant", local: true, text: `${msg ?? "اتصال به دستیار زنده برقرار نشد."}\nابزارهای قطعی سایت (جست‌وجوی آزمون، نتایج، جلسات، تمرین‌ها و بازکردن صفحات) همچنان در دسترس‌اند و پیام‌های شما حفظ شده است.` });
          }
        }
      },
      onTextDelta: (delta) => {
        busyRef.current = false;
        setBusy(false);
        if (!streamRef.current) {
          const id = store.newId();
          streamRef.current = { id, text: delta };
          setMessages((prev) => [...prev, { id, role: "assistant", text: delta, createdAt: nowIso() }]);
        } else {
          streamRef.current.text += delta;
          const { id, text } = streamRef.current;
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text } : m)));
        }
        if (!openRef.current) setUnseen(true);
      },
      onTurnComplete: () => api.current.finalizeStream(),
      onInterrupted: () => api.current.finalizeStream(),
      onToolCall: (calls) => void api.current.handleToolCalls(calls),
    });
    liveRef.current = live;
    return () => {
      void live.close();
      liveRef.current = null;
    };
  }, []);

  // تغییر کاربر (ورود/خروج): جداسازی کامل داده‌ها بین حساب‌ها
  useEffect(() => {
    userIdRef.current = userId;
    void liveRef.current?.close();
    streamRef.current = null;
    pendingRef.current = false;
    setBusyBoth(false);
    setStatus("idle");
    setStatusMsg(null);
    guestRef.current = !userId;
    setMessages([userId ? WELCOME : WELCOME_GUEST]);
    setActiveId(null);
    setConversations([]);
    setOpen(false);
    setUnseen(false);
    setAuthRequired(false);
    store.resetStore();
    resetAiPaths();
    if (!userId) {
      setPersistence(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const mode = await store.detectPersistence(userId);
      if (cancelled) return;
      setPersistence(mode);
      const list = await store.listConversations("assistant");
      if (!cancelled) setConversations(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, setActiveId, setBusyBoth, setOpen]);

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || busyRef.current) return;
      // مهمان: پیام آزاد ارسال نمی‌شود و هیچ درخواستی به مدل زنده نمی‌رود
      if (!userIdRef.current) {
        setAuthRequired(true);
        return;
      }
      const history = seedHistory(messagesRef.current);
      await ensureConversation(q);
      push({ role: "user", text: q });
      const intent = deterministicIntent(q);
      if (intent) {
        await runAction(intent.tool, intent.args);
        return;
      }
      setBusyBoth(true);
      pendingRef.current = true;
      streamRef.current = null;
      const ok = await liveRef.current?.sendText(q, history);
      if (!ok) {
        pendingRef.current = false;
        setBusyBoth(false);
      }
    },
    [ensureConversation, push, runAction, setBusyBoth]
  );

  const confirmAction = useCallback(
    async (msgId: string, accept: boolean) => {
      const msg = messagesRef.current.find((m) => m.id === msgId);
      if (!msg?.confirm || msg.confirm.state !== "pending") return;
      if (guestRef.current) {
        setAuthRequired(true);
        return;
      }
      const c = msg.confirm;
      const update = (patch: Partial<ChatMsg>) => {
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, ...patch } : m)));
        const cid = activeIdRef.current;
        const next = { ...msg, ...patch };
        if (cid) void store.patchMessageMeta(cid, msgId, { ...(next.card ? { card: next.card } : {}), ...(next.confirm ? { confirm: next.confirm } : {}) });
      };
      const tell = (note: string) => {
        if (c.fromModel && liveRef.current?.isOpen) void liveRef.current.sendText(note, seedHistory(messagesRef.current));
      };
      if (!accept) {
        update({ confirm: { ...c, state: "rejected" } });
        tell(`[پیام سیستمی] کاربر عملیات ${c.tool} را رد کرد؛ انجام نشد.`);
        return;
      }
      try {
        const out = await runTool(c.tool, c.args);
        update({ confirm: { ...c, state: "done" }, card: out.card });
        tell(`[پیام سیستمی] کاربر عملیات ${c.tool} را تأیید کرد و با موفقیت انجام شد.`);
      } catch (e) {
        const err = e instanceof Error ? e.message : "انجام عملیات ناموفق بود.";
        update({ confirm: { ...c, state: "error", error: err } });
        tell(`[پیام سیستمی] عملیات ${c.tool} پس از تأیید کاربر ناموفق بود: ${err}`);
      }
    },
    []
  );

  const resetLive = useCallback(async () => {
    await liveRef.current?.close();
    streamRef.current = null;
    pendingRef.current = false;
    setBusyBoth(false);
    setStatus("idle");
    setStatusMsg(null);
  }, [setBusyBoth]);

  const newConversation = useCallback(() => {
    void resetLive();
    setActiveId(null);
    setMessages([guestRef.current ? WELCOME_GUEST : WELCOME]);
    setView("chat");
  }, [resetLive, setActiveId]);

  const selectConversation = useCallback(
    async (id: string) => {
      if (id === activeIdRef.current) {
        setView("chat");
        return;
      }
      await resetLive();
      setActiveId(id);
      setView("chat");
      setLoadingConversation(true);
      const rows = await store.listMessages(id);
      if (activeIdRef.current !== id) return;
      setMessages(rows.length > 0 ? rows.map(toChat) : [WELCOME]);
      setLoadingConversation(false);
    },
    [resetLive, setActiveId]
  );

  const archiveConversation = useCallback(
    async (id: string) => {
      await store.patchConversation(id, { archived_at: nowIso() });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeIdRef.current === id) newConversation();
    },
    [newConversation]
  );

  const deleteConversation = useCallback(
    async (id: string) => {
      await store.removeConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeIdRef.current === id) newConversation();
    },
    [newConversation]
  );

  const KIND_FA: Record<SearchKind, string> = { test: "آزمون‌ها", book: "کتاب‌ها", article: "مقاله‌ها", magazine: "مجله‌ها" };

  /** جست‌وجوی کمکی از صفحات محتوا: اجرای جست‌وجوی واقعی؛ اگر نبود، پیشنهاد ثبت پیشنهاد محتوا */
  const openWithSearch = useCallback(
    (query: string, kind: SearchKind) => {
      const q = query.trim();
      if (!q) return;
      setOpen(true);
      setView("chat");
      setAuthRequired(false);
      void (async () => {
        if (busyRef.current) return;
        setBusyBoth(true);
        push({ role: "user", text: q });
        const tool = kind === "test" ? "search_tests" : kind === "book" ? "search_books" : kind === "magazine" ? "search_magazines" : "search_articles";
        try {
          const out = await runTool(tool, { query: q }, { guest: guestRef.current });
          const items = out.card && out.card.kind === "list" ? out.card.items : [];
          if (items.length > 0) {
            push({ role: "assistant", text: `این موارد مشابه «${q}» را در ${KIND_FA[kind]} سایت پیدا کردم:` });
            push({ role: "system", text: "", card: out.card });
          } else {
            push({ role: "assistant", text: `عبارت «${q}» را در ${KIND_FA[kind]} بررسی کردم؛ مورد دقیقی در سایت پیدا نشد.` });
            const uid = userIdRef.current;
            if (!guestRef.current && uid) {
              const args = { title: q.slice(0, 160), kind, user_id: uid, source_query: q.slice(0, 200) };
              push({ role: "system", text: "", confirm: { tool: "submit_content_request", args, lines: describeSensitive("submit_content_request", args), state: "pending", fromModel: false } });
            } else {
              push({ role: "assistant", local: true, text: "برای ثبت پیشنهاد این محتوا و پیگیری آن، وارد حساب شوید." });
            }
          }
        } catch (e) {
          push({ role: "assistant", text: e instanceof Error ? e.message : "جست‌وجو ناموفق بود." });
        } finally {
          setBusyBoth(false);
        }
      })();
    },
    [push, setBusyBoth, setOpen, setView]
  );

  const setVoice = useCallback((v: boolean) => {
    setVoiceState(v);
    liveRef.current?.setVoice(v);
  }, []);
  const stopAudio = useCallback(() => liveRef.current?.stopAudio(), []);

  const value = useMemo<AssistantCtx>(
    () => ({
      available, isGuest, authRequired, setAuthRequired, openWithSearch, open, setOpen, size, setSize, view, setView, persistence, conversations, activeId, messages, busy, loadingConversation,
      status, statusMsg, voice, setVoice, stopAudio, unseen, send, runAction, confirmAction, newConversation, selectConversation,
      archiveConversation, deleteConversation, closeOnMobile,
    }),
    [available, isGuest, authRequired, openWithSearch, open, setOpen, size, view, persistence, conversations, activeId, messages, busy, loadingConversation, status, statusMsg, voice, setVoice, stopAudio, unseen, send, runAction, confirmAction, newConversation, selectConversation, archiveConversation, deleteConversation, closeOnMobile]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAssistant(): AssistantCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAssistant باید داخل AssistantProvider استفاده شود.");
  return v;
}
