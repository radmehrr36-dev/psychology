import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { backend } from "../lib/backend";
import { proRpc, type ClientDossier } from "../pro/api";
import { resetAiPaths } from "../growth/aiPaths";
import { buildMinimalModelContext, extractRouteRelationshipId, resolveAssistantRole, resolvePageContext } from "./context";
import { IdempotencyGuard, classifyError, executeAction, planRequest, planToolCall } from "./engine";
import { LiveAssistant, type LiveStatus, type LiveToolCall } from "./liveSession";
import { UUID_RE } from "./proTools";
import { countDraftExercises } from "./planDraft";
import { getActionContract } from "./registry";
import * as store from "./store";
import { GUEST_TOOLS, describeSensitiveMeta, runTool } from "./tools";
import type {
  AssistantRole,
  Card,
  ChatMsg,
  ConfirmInfo,
  DraftPlan,
  PageContext,
  PathDraftState,
  ResolvedAssistantRole,
  SearchKind,
  SelectedClientContext,
  ToolOutput,
} from "./types";

export type { ChatMsg, ConfirmInfo, SearchKind };

/**
 * دستیار سراسری و نقش‌محور آریاسازه.
 * این Provider بالاتر از Routes قرار دارد؛ بنابراین جابه‌جایی بین صفحات نه مکالمه را از بین می‌برد
 * و نه اتصال Live را می‌بندد. یک Provider و یک Dock واحد برای مهمان، کاربر عادی و مشاور استفاده می‌شود؛
 * تفاوت نقش‌ها فقط در Context، قابلیت‌های مجاز و ابزارها مدیریت می‌شود.
 */

const WELCOME_USER: ChatMsg = {
  id: "welcome",
  role: "assistant",
  createdAt: "",
  local: true,
  text: "سلام! من دستیار هوشمند آریاسازه‌ام. آزمون، مقاله، کتاب و متخصص واقعی را از سایت پیدا می‌کنم، نتایج، تمرین‌ها و جلساتتان را نشان می‌دهم و در رزرو یا لغو جلسه کمک می‌کنم. برای هر عملیات حساس، اول جزئیات را نشان می‌دهم و تأیید شما را می‌گیرم.",
};

const WELCOME_PRO: ChatMsg = {
  id: "welcome-pro",
  role: "assistant",
  createdAt: "",
  local: true,
  text: "سلام! من دستیار هوشمند اختصاصی مشاور در آریاسازه‌ام. می‌توانم مراجعان و درخواست‌های ارتباط را نمایش دهم، جلسات را مدیریت کنم، خلاصه پرونده و نتایج مجاز آزمون را بیاورم، تمرین‌ها را پیگیری کنم و پیش‌نویس قابل ویرایش برنامه بهبود طراحی کنم. هیچ عملیات حساس یا انتشار برنامه‌ای بدون تأیید صریح شما انجام نمی‌شود.",
};

const WELCOME_PRO_UNVERIFIED: ChatMsg = {
  id: "welcome-pro-unverified",
  role: "assistant",
  createdAt: "",
  local: true,
  text: "سلام! حساب متخصص شما هنوز تأیید نهایی نشده است؛ تا زمان تأیید مدارک می‌توانید در محتوای علمی سایت جست‌وجو کنید و به صفحات «درخواست همکاری» یا «پروفایل حرفه‌ای» بروید. ابزارهای بالینی و مراجعان پس از تأیید صلاحیت فعال می‌شوند.",
};

const WELCOME_GUEST: ChatMsg = {
  id: "welcome-guest",
  role: "assistant",
  createdAt: "",
  local: true,
  text: "سلام! من دستیار هوشمند آریاسازه‌ام. بدون ورود هم می‌توانید با دکمه‌های آماده، آزمون‌ها، مقاله‌ها، کتاب‌ها و متخصصان را پیدا کنید. برای گفت‌وگوی آزاد، نتایج شخصی، تمرین‌ها و رزرو جلسه، وارد حساب شوید یا ثبت‌نام کنید.",
};

function welcomeFor(role: ResolvedAssistantRole, proVerified: boolean | null): ChatMsg {
  if (role === "psychologist") return proVerified === false ? WELCOME_PRO_UNVERIFIED : WELCOME_PRO;
  if (role === "user") return WELCOME_USER;
  return WELCOME_GUEST;
}

interface AssistantCtx {
  available: boolean;
  /** نقش مؤثر دستیار (guest | user | psychologist | none) */
  role: ResolvedAssistantRole;
  /** وضعیت تأیید صلاحیت حرفه‌ای مشاور (فقط وقتی role === "psychologist") */
  proVerified: boolean | null;
  /** مهمان (بدون نشست): فقط ابزارهای عمومی، بدون پیام آزاد و بدون Live */
  isGuest: boolean;
  /** زمینه‌ی هوشمند و کم‌حجم صفحه فعلی */
  pageContext: PageContext;
  /** مراجع فعال در دستیار مشاور (در صورت وجود) */
  selectedClient: SelectedClientContext | null;
  /** انتخاب صریح مراجع (با بررسی دسترسی سمت سرور) */
  selectClient: (relationshipId: string) => Promise<void>;
  /** پاک‌کردن انتخاب دستی مراجع */
  clearClient: () => void;
  /** همگام‌سازی مراجعِ صفحه پرونده فعلی از سوی ProClientDossierPage */
  reportPageClient: (client: Omit<SelectedClientContext, "source"> | null) => void;
  /** ثبت کنترل فعال برای Context صفحه */
  reportActiveControl: (controlId: string | null) => void;
  /** پیش‌نویس فعال مسیر بهبود (مشترک بین چت و ProAssistant) */
  activeDraft: PathDraftState | null;
  setActiveDraft: (draft: PathDraftState | null) => void;
  updateActiveDraftPlan: (plan: DraftPlan) => void;
  saveActiveDraft: () => Promise<void>;
  requestPublishActiveDraft: () => Promise<void>;
  /** متن وضعیت عملیات جاری (برای نمایش در هدر و لودر) */
  activeOperation: string | null;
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

function scrollToSemanticTarget(sectionId?: string, controlId?: string) {
  if (typeof document === "undefined") return;
  const selector = controlId
    ? `[data-assistant-control="${CSS.escape(controlId)}"]`
    : sectionId
      ? `[data-assistant-section="${CSS.escape(sectionId)}"]`
      : null;
  if (!selector) return;
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (controlId && typeof el.focus === "function") el.focus({ preventScroll: true });
  }, 180);
}

const KIND_FA: Record<SearchKind, string> = { test: "آزمون‌ها", book: "کتاب‌ها", article: "مقاله‌ها", magazine: "مجله‌ها" };

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { session, profile, accountKind, needsVerification } = useAuth();
  const { lang } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();

  const resolved = useMemo(
    () => resolveAssistantRole({ hasSession: Boolean(session), profile, accountKind, needsVerification }),
    [session, profile, accountKind, needsVerification]
  );
  const { role, available, isGuest } = resolved;
  const effectiveRole: AssistantRole = role === "none" ? "guest" : role;
  const userId = available ? session!.user.id : null;

  const [proVerified, setProVerified] = useState<boolean | null>(null);
  const [routeClient, setRouteClient] = useState<SelectedClientContext | null>(null);
  const [manualClient, setManualClient] = useState<SelectedClientContext | null>(null);
  const [activeControl, setActiveControl] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [activeOperation, setActiveOperation] = useState<string | null>(null);
  const [activeDraft, setActiveDraftState] = useState<PathDraftState | null>(null);

  const [open, setOpenState] = useState(false);
  const [size, setSize] = useState<"compact" | "large">("compact");
  const [view, setView] = useState<"chat" | "history">("chat");
  const [persistence, setPersistence] = useState<store.PersistenceMode | null>(null);
  const [conversations, setConversations] = useState<store.Conversation[]>([]);
  const [activeId, setActiveIdState] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([WELCOME_GUEST]);
  const [busy, setBusy] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [voice, setVoiceState] = useState(false);
  const [unseen, setUnseen] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);

  const pageContext = useMemo(
    () =>
      resolvePageContext({
        role: effectiveRole,
        pathname: location.pathname,
        search: location.search,
        lang,
        proVerified,
        routeClient,
        manualClient,
        activeControl,
        sessionId,
        activeOperation,
      }),
    [effectiveRole, location.pathname, location.search, lang, proVerified, routeClient, manualClient, activeControl, sessionId, activeOperation]
  );

  const liveRef = useRef<LiveAssistant | null>(null);
  const guardRef = useRef(new IdempotencyGuard(15_000));
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const ctxRef = useRef(pageContext);
  ctxRef.current = pageContext;
  const draftRef = useRef<PathDraftState | null>(activeDraft);
  draftRef.current = activeDraft;
  const activeIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const roleRef = useRef<ResolvedAssistantRole>(role);
  roleRef.current = role;
  const guestRef = useRef(isGuest);
  guestRef.current = isGuest;
  const openRef = useRef(false);
  const busyRef = useRef(false);
  const streamRef = useRef<{ id: string; text: string } | null>(null);
  const pendingRef = useRef(false);
  const lastSendRef = useRef<{ text: string; at: number } | null>(null);
  const lastLiveCtxSigRef = useRef<string>("");
  const reportedRelRef = useRef<string | null>(null);

  const setActiveDraft = useCallback((d: PathDraftState | null) => {
    draftRef.current = d;
    setActiveDraftState(d);
  }, []);

  const setActiveId = useCallback((id: string | null) => {
    activeIdRef.current = id;
    setActiveIdState(id);
  }, []);
  const setBusyBoth = useCallback((v: boolean, opLabel: string | null = null) => {
    busyRef.current = v;
    setBusy(v);
    setActiveOperation(v ? opLabel : null);
  }, []);
  const setOpen = useCallback((v: boolean) => {
    openRef.current = v;
    setOpenState(v);
    if (v) setUnseen(false);
  }, []);
  const closeOnMobile = useCallback(() => {
    if (isMobile()) setOpen(false);
  }, [setOpen]);

  // بررسی وضعیت تأیید صلاحیت حرفه‌ای روان‌شناس (فقط وقتی role === "psychologist")
  useEffect(() => {
    if (role !== "psychologist" || !userId || !backend) {
      setProVerified(null);
      return;
    }
    let cancelled = false;
    setProVerified(null);
    void backend
      .from("psychologists")
      .select("verification_status")
      .eq("user_id", userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setProVerified(false);
          return;
        }
        const ok = (data as { verification_status?: string } | null)?.verification_status === "verified";
        setProVerified(ok);
        // اگر هنوز فقط پیام خوش‌آمد اولیه است، متن مناسب وضعیت تأیید نمایش داده شود
        setMessages((prev) => (prev.length === 1 && prev[0].local ? [welcomeFor("psychologist", ok)] : prev));
      });
    return () => {
      cancelled = true;
    };
  }, [role, userId]);

  // مدیریت Context مراجع هنگام تغییر مسیر: با خروج از پرونده، routeClient بلافاصله پاک می‌شود
  useEffect(() => {
    setActiveControl(null);
    const routeRelId = role === "psychologist" ? extractRouteRelationshipId(location.pathname) : null;
    if (!routeRelId) {
      reportedRelRef.current = null;
      setRouteClient(null);
      return;
    }
    if (!UUID_RE.test(routeRelId) || proVerified !== true) {
      setRouteClient(null);
      return;
    }
    if (reportedRelRef.current === routeRelId) return;
    // پاک‌سازی فوری مراجع پرونده قبلی تا هنگام بارگذاری پرونده جدید Context اشتباه نماند
    setRouteClient((cur) => (cur?.relationshipId === routeRelId ? cur : null));
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || reportedRelRef.current === routeRelId) return;
      void proRpc<ClientDossier>("pro_client_dossier", { p_relationship_id: routeRelId }).then((r) => {
        if (cancelled || reportedRelRef.current === routeRelId) return;
        if (r.error || !r.data) {
          setRouteClient(null);
          return;
        }
        setRouteClient({
          relationshipId: r.data.relationship.id,
          name: r.data.client.full_name || r.data.relationship.display_label,
          status: r.data.relationship.status,
          scopes: r.data.consent?.scopes ?? null,
          source: "route",
        });
      });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [location.pathname, role, proVerified]);

  const reportPageClient = useCallback((client: Omit<SelectedClientContext, "source"> | null) => {
    if (!client) {
      reportedRelRef.current = null;
      setRouteClient(null);
      return;
    }
    reportedRelRef.current = client.relationshipId;
    setRouteClient({ ...client, source: "route" });
  }, []);

  const reportActiveControl = useCallback((controlId: string | null) => {
    setActiveControl(controlId);
  }, []);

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
      const conv: store.Conversation = {
        id: store.newId(),
        kind: "assistant",
        context_id: null,
        title: titleSource.trim().slice(0, 48) || "گفت‌وگوی جدید",
        payload: { role: roleRef.current },
        archived_at: null,
        last_message_at: now,
        created_at: now,
      };
      setActiveId(conv.id);
      setConversations((prev) => [conv, ...prev]);
      await store.createConversation(uid, conv);
      return conv.id;
    },
    [setActiveId]
  );

  const go = useCallback(
    (path: string, focusSectionId?: string, focusControlId?: string) => {
      navigate(path);
      closeOnMobile();
      scrollToSemanticTarget(focusSectionId, focusControlId);
    },
    [navigate, closeOnMobile]
  );

  const applySideEffects = useCallback(
    (out: ToolOutput) => {
      if (out.clearClient) setManualClient(null);
      if (out.selectClient) {
        if (out.selectClient.source === "manual") setManualClient(out.selectClient);
        else setRouteClient(out.selectClient);
      }
      if (out.setDraft) setActiveDraft(out.setDraft);
      if (out.setSessionId !== undefined) setSessionId(out.setSessionId);
    },
    [setActiveDraft]
  );

  const pushConfirm = useCallback(
    (tool: string, args: Record<string, unknown>, fromModel: boolean, idempotencyKey?: string) => {
      const meta = describeSensitiveMeta(tool, args);
      push({
        role: "system",
        text: "",
        confirm: {
          tool,
          args,
          title: meta.title,
          lines: meta.lines,
          expectedOutcome: meta.expectedOutcome,
          danger: meta.danger,
          state: "pending",
          busy: false,
          fromModel,
          idempotencyKey,
        },
      });
    },
    [push]
  );

  const finalizeStream = useCallback(() => {
    const s = streamRef.current;
    streamRef.current = null;
    pendingRef.current = false;
    setBusyBoth(false);
    if (s && s.text.trim()) persist({ id: s.id, role: "assistant", text: s.text, createdAt: nowIso() });
  }, [persist, setBusyBoth]);

  const invokeRunner = useCallback(async (tool: string, args: Record<string, unknown>) => {
    const c = ctxRef.current;
    return runTool(tool, args, {
      guest: guestRef.current,
      role: c.role,
      proVerified: c.proVerified,
      context: c,
      getDraft: () => draftRef.current,
    });
  }, []);

  const runAction = useCallback(
    async (tool: string, args: Record<string, unknown>) => {
      if (guestRef.current && !GUEST_TOOLS.has(tool)) {
        setAuthRequired(true);
        return;
      }
      const plan = planToolCall(tool, args, ctxRef.current, { fromModel: false, activeDraft: draftRef.current });
      if (plan.kind === "deny") {
        if (plan.code === "auth" && guestRef.current) {
          setAuthRequired(true);
          return;
        }
        push({ role: "system", text: "", card: { kind: "info", tone: "error", text: plan.message } });
        return;
      }
      if (plan.kind === "clarify") {
        push({ role: "assistant", text: plan.question, ...(plan.card ? { card: plan.card } : {}) });
        return;
      }
      if (plan.kind === "confirm") {
        pushConfirm(plan.intent.tool, plan.intent.args, false, plan.idempotencyKey);
        return;
      }
      if (plan.kind !== "execute") return;

      const label = plan.contract.progressLabel ?? "در حال انجام…";
      setBusyBoth(true, label);
      try {
        const res = await executeAction({
          tool: plan.intent.tool,
          args: plan.intent.args,
          ctx: ctxRef.current,
          guard: guardRef.current,
          runner: invokeRunner,
          idempotencyScope: `ui:${activeIdRef.current ?? "mem"}`,
        });
        if (!res.output) {
          push({ role: "system", text: "", card: { kind: "info", tone: "error", text: res.error?.message ?? "اجرای درخواست ناموفق بود." } });
          return;
        }
        const out = res.output;
        applySideEffects(out);
        if (out.requestConfirm) {
          pushConfirm(out.requestConfirm.tool, out.requestConfirm.args, false);
          return;
        }
        if (out.navigate) {
          push({ role: "assistant", text: out.message ?? `${out.navigateLabel ?? "صفحه"} را باز کردم.` });
          go(out.navigate, out.focusSectionId, out.focusControlId);
          return;
        }
        if (out.message && out.card) {
          push({ role: "assistant", text: out.message, card: out.card });
        } else if (out.message) {
          push({ role: "assistant", text: out.message });
        } else {
          push({ role: "system", text: "", card: out.card ?? { kind: "info", text: "نتیجه‌ای یافت نشد." } });
        }
      } finally {
        setBusyBoth(false);
      }
    },
    [applySideEffects, go, invokeRunner, push, pushConfirm, setBusyBoth]
  );

  const handleToolCalls = useCallback(
    async (calls: LiveToolCall[]) => {
      const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
      for (const c of calls) {
        const plan = planToolCall(c.name, c.args, ctxRef.current, { fromModel: true, activeDraft: draftRef.current });
        if (plan.kind === "deny") {
          responses.push({ id: c.id, name: c.name, response: { ok: false, error: plan.code, message: plan.message } });
          continue;
        }
        if (plan.kind === "clarify") {
          if (plan.card) push({ role: "system", text: "", card: plan.card });
          responses.push({ id: c.id, name: c.name, response: { ok: false, status: "needs_clarification", message: plan.question } });
          continue;
        }
        if (plan.kind === "confirm") {
          pushConfirm(plan.intent.tool, plan.intent.args, true, plan.idempotencyKey);
          responses.push({ id: c.id, name: c.name, response: { status: "awaiting_user_confirmation", message: "کارت تأیید به کاربر نمایش داده شد؛ تا تأیید صریح کاربر عملیات انجام نشده است." } });
          continue;
        }
        if (plan.kind !== "execute") continue;

        const res = await executeAction({
          tool: plan.intent.tool,
          args: plan.intent.args,
          ctx: ctxRef.current,
          guard: guardRef.current,
          runner: invokeRunner,
          idempotencyScope: `model:${c.id || activeIdRef.current || "mem"}`,
        });
        if (!res.output) {
          responses.push({ id: c.id, name: c.name, response: { ok: false, error: res.error?.kind ?? "tool_failed", message: res.error?.message ?? "اجرای ابزار ناموفق بود." } });
          continue;
        }
        const out = res.output;
        applySideEffects(out);
        if (out.card) push({ role: "system", text: "", card: out.card });
        responses.push({ id: c.id, name: c.name, response: out.data });
        if (out.navigate) window.setTimeout(() => go(out.navigate!, out.focusSectionId, out.focusControlId), 600);
      }
      liveRef.current?.sendToolResponses(responses);
    },
    [applySideEffects, go, invokeRunner, push, pushConfirm]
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
            const hint =
              roleRef.current === "psychologist"
                ? "ابزارهای قطعی مشاور (مراجعان، درخواست‌ها، جلسات، پرونده، تمرین‌ها و طراحی پیش‌نویس برنامه) همچنان بدون نیاز به اتصال زنده در دسترس‌اند."
                : "ابزارهای قطعی سایت (جست‌وجوی آزمون، نتایج، جلسات، تمرین‌ها و بازکردن صفحات) همچنان در دسترس‌اند و پیام‌های شما حفظ شده است.";
            api.current.push({ role: "assistant", local: true, text: `${msg ?? "اتصال به دستیار زنده برقرار نشد."}\n${hint}` });
          }
        }
      },
      onTextDelta: (delta) => {
        busyRef.current = false;
        setBusy(false);
        setActiveOperation(null);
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

  // تغییر کاربر یا نقش (ورود/خروج): جداسازی کامل داده‌ها، Context و پیش‌نویس بین حساب‌ها
  useEffect(() => {
    userIdRef.current = userId;
    void liveRef.current?.close();
    guardRef.current.reset();
    streamRef.current = null;
    pendingRef.current = false;
    lastSendRef.current = null;
    lastLiveCtxSigRef.current = "";
    reportedRelRef.current = null;
    setBusyBoth(false);
    setStatus("idle");
    setStatusMsg(null);
    setRouteClient(null);
    setManualClient(null);
    setSessionId(null);
    setActiveDraft(null);
    setMessages([welcomeFor(role, role === "psychologist" ? null : null)]);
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
  }, [userId, role, setActiveDraft, setActiveId, setBusyBoth, setOpen]);

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || busyRef.current) return;
      // جلوگیری از ارسال تکراری سریع همان پیام
      const now = Date.now();
      if (lastSendRef.current && lastSendRef.current.text === q && now - lastSendRef.current.at < 1200) {
        return;
      }
      if (!userIdRef.current) {
        setAuthRequired(true);
        return;
      }
      lastSendRef.current = { text: q, at: now };

      const history = seedHistory(messagesRef.current);
      await ensureConversation(q);
      push({ role: "user", text: q });

      const plan = planRequest(q, ctxRef.current, { activeDraft: draftRef.current });
      if (plan.kind === "deny") {
        push({ role: "system", text: "", card: { kind: "info", tone: "error", text: plan.message } });
        return;
      }
      if (plan.kind === "clarify") {
        push({ role: "assistant", text: plan.question, ...(plan.card ? { card: plan.card } : {}) });
        return;
      }
      if (plan.kind === "confirm") {
        pushConfirm(plan.intent.tool, plan.intent.args, false, plan.idempotencyKey);
        return;
      }
      if (plan.kind === "execute") {
        await runAction(plan.intent.tool, plan.intent.args);
        return;
      }

      // delegate_ai: فقط درخواست‌هایی که واقعاً به مدل نیاز دارند
      setBusyBoth(true, "در حال ارتباط با دستیار هوشمند…");
      pendingRef.current = true;
      streamRef.current = null;
      const ctxLine = buildMinimalModelContext(ctxRef.current);
      const needsCtx = !liveRef.current?.isOpen || lastLiveCtxSigRef.current !== ctxLine;
      const payloadText = needsCtx ? `${ctxLine}\n${q}` : q;
      const ok = await liveRef.current?.sendText(payloadText, history);
      if (ok) {
        lastLiveCtxSigRef.current = ctxLine;
      } else {
        pendingRef.current = false;
        setBusyBoth(false);
      }
    },
    [ensureConversation, push, pushConfirm, runAction, setBusyBoth]
  );

  const confirmAction = useCallback(
    async (msgId: string, accept: boolean) => {
      const msg = messagesRef.current.find((m) => m.id === msgId);
      if (!msg?.confirm || msg.confirm.state !== "pending" || msg.confirm.busy) return;
      if (guestRef.current) {
        setAuthRequired(true);
        return;
      }
      const c = msg.confirm;
      const update = (patch: Partial<ChatMsg>) => {
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, ...patch } : m)));
        const cid = activeIdRef.current;
        const cur = messagesRef.current.find((m) => m.id === msgId) ?? msg;
        const next = { ...cur, ...patch };
        if (cid) void store.patchMessageMeta(cid, msgId, { ...(next.card ? { card: next.card } : {}), ...(next.confirm ? { confirm: next.confirm } : {}) });
      };
      const tell = (note: string) => {
        if (c.fromModel && liveRef.current?.isOpen) void liveRef.current.sendText(note, seedHistory(messagesRef.current));
      };

      if (!accept) {
        update({ confirm: { ...c, state: "rejected", busy: false } });
        tell(`[پیام سیستمی] کاربر عملیات ${c.tool} را رد کرد؛ انجام نشد.`);
        return;
      }

      // قفل فوری دکمه برای جلوگیری از کلیک دوباره
      update({ confirm: { ...c, busy: true } });
      const contract = getActionContract(c.tool);
      setActiveOperation(contract?.progressLabel ?? "در حال اجرای عملیات…");
      try {
        const res = await executeAction({
          tool: c.tool,
          args: c.args,
          ctx: ctxRef.current,
          guard: guardRef.current,
          runner: invokeRunner,
          idempotencyScope: `confirm:${msgId}`,
        });
        if (!res.ok || !res.output) {
          const errMsg = res.error?.message ?? (res.output?.card?.kind === "info" ? res.output.card.text : "انجام عملیات ناموفق بود.");
          update({ confirm: { ...c, state: "error", busy: false, error: errMsg }, ...(res.output?.card ? { card: res.output.card } : {}) });
          tell(`[پیام سیستمی] عملیات ${c.tool} پس از تأیید کاربر ناموفق بود: ${errMsg}`);
          return;
        }
        applySideEffects(res.output);
        update({ confirm: { ...c, state: "done", busy: false }, card: res.output.card });
        tell(`[پیام سیستمی] کاربر عملیات ${c.tool} را تأیید کرد و با موفقیت انجام شد.`);
      } catch (e) {
        const err = classifyError(e).message;
        update({ confirm: { ...c, state: "error", busy: false, error: err } });
        tell(`[پیام سیستمی] عملیات ${c.tool} پس از تأیید کاربر ناموفق بود: ${err}`);
      } finally {
        setActiveOperation(null);
      }
    },
    [applySideEffects, invokeRunner]
  );

  const selectClient = useCallback(
    async (relationshipId: string) => {
      await runAction("select_pro_client", { relationship_id: relationshipId });
    },
    [runAction]
  );

  const clearClient = useCallback(() => {
    setManualClient(null);
  }, []);

  const updateActiveDraftPlan = useCallback(
    (plan: DraftPlan) => {
      setActiveDraftState((cur) => {
        if (!cur || cur.status === "published") return cur;
        const next: PathDraftState = { ...cur, plan, status: "unsaved", error: undefined, updatedAt: nowIso() };
        draftRef.current = next;
        return next;
      });
    },
    []
  );

  const saveActiveDraft = useCallback(async () => {
    const cur = draftRef.current;
    if (!cur || cur.status === "saving" || cur.status === "published") return;
    setActiveDraft({ ...cur, status: "saving", error: undefined });
    const res = await executeAction({
      tool: "save_improvement_path_draft",
      args: { draft_id: cur.draftId },
      ctx: ctxRef.current,
      guard: guardRef.current,
      runner: invokeRunner,
      idempotencyScope: `save:${cur.draftId}:${cur.updatedAt}`,
    });
    if (!res.ok || !res.output) {
      const errMsg = res.error?.message ?? "ذخیره‌ی پیش‌نویس ناموفق بود.";
      setActiveDraft({ ...cur, status: "error", error: errMsg });
      push({ role: "system", text: "", card: { kind: "info", tone: "error", text: errMsg } });
      return;
    }
    applySideEffects(res.output);
    if (res.output.card) push({ role: "system", text: "", card: res.output.card });
  }, [applySideEffects, invokeRunner, push, setActiveDraft]);

  const requestPublishActiveDraft = useCallback(async () => {
    const cur = draftRef.current;
    if (!cur || cur.status === "published") return;
    await runAction("publish_improvement_path", {
      draft_id: cur.draftId,
      ...(cur.savedPathId ? { path_id: cur.savedPathId } : {}),
      title: cur.plan.title,
      client_name: cur.clientName,
      steps_count: cur.plan.steps.length,
      exercises_count: countDraftExercises(cur.plan),
    });
  }, [runAction]);

  const resetLive = useCallback(async () => {
    await liveRef.current?.close();
    streamRef.current = null;
    pendingRef.current = false;
    lastLiveCtxSigRef.current = "";
    setBusyBoth(false);
    setStatus("idle");
    setStatusMsg(null);
  }, [setBusyBoth]);

  const newConversation = useCallback(() => {
    void resetLive();
    setActiveId(null);
    setMessages([welcomeFor(roleRef.current, ctxRef.current.proVerified)]);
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
      setMessages(rows.length > 0 ? rows.map(toChat) : [welcomeFor(roleRef.current, ctxRef.current.proVerified)]);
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
        setBusyBoth(true, `در حال جست‌وجو در ${KIND_FA[kind]}…`);
        push({ role: "user", text: q });
        const tool = kind === "test" ? "search_tests" : kind === "book" ? "search_books" : kind === "magazine" ? "search_magazines" : "search_articles";
        try {
          const out = await invokeRunner(tool, { query: q });
          const items = out.card && out.card.kind === "list" ? out.card.items : [];
          if (items.length > 0) {
            push({ role: "assistant", text: `این موارد مشابه «${q}» را در ${KIND_FA[kind]} سایت پیدا کردم:` });
            push({ role: "system", text: "", card: out.card });
          } else {
            push({ role: "assistant", text: `عبارت «${q}» را در ${KIND_FA[kind]} بررسی کردم؛ مورد دقیقی در سایت پیدا نشد.` });
            const uid = userIdRef.current;
            if (!guestRef.current && uid) {
              const args = { title: q.slice(0, 160), kind, user_id: uid, source_query: q.slice(0, 200) };
              pushConfirm("submit_content_request", args, false);
            } else {
              push({ role: "assistant", local: true, text: "برای ثبت پیشنهاد این محتوا و پیگیری آن، وارد حساب شوید." });
            }
          }
        } catch (e) {
          push({ role: "assistant", text: classifyError(e).message });
        } finally {
          setBusyBoth(false);
        }
      })();
    },
    [invokeRunner, push, pushConfirm, setBusyBoth, setOpen, setView]
  );

  const setVoice = useCallback((v: boolean) => {
    setVoiceState(v);
    liveRef.current?.setVoice(v);
  }, []);
  const stopAudio = useCallback(() => liveRef.current?.stopAudio(), []);

  const value = useMemo<AssistantCtx>(
    () => ({
      available,
      role,
      proVerified,
      isGuest,
      pageContext,
      selectedClient: pageContext.selectedClient,
      selectClient,
      clearClient,
      reportPageClient,
      reportActiveControl,
      activeDraft,
      setActiveDraft,
      updateActiveDraftPlan,
      saveActiveDraft,
      requestPublishActiveDraft,
      activeOperation,
      authRequired,
      setAuthRequired,
      openWithSearch,
      open,
      setOpen,
      size,
      setSize,
      view,
      setView,
      persistence,
      conversations,
      activeId,
      messages,
      busy,
      loadingConversation,
      status,
      statusMsg,
      voice,
      setVoice,
      stopAudio,
      unseen,
      send,
      runAction,
      confirmAction,
      newConversation,
      selectConversation,
      archiveConversation,
      deleteConversation,
      closeOnMobile,
    }),
    [
      available, role, proVerified, isGuest, pageContext, selectClient, clearClient, reportPageClient, reportActiveControl,
      activeDraft, setActiveDraft, updateActiveDraftPlan, saveActiveDraft, requestPublishActiveDraft, activeOperation,
      authRequired, openWithSearch, open, setOpen, size, view, persistence, conversations, activeId, messages, busy,
      loadingConversation, status, statusMsg, voice, setVoice, stopAudio, unseen, send, runAction, confirmAction,
      newConversation, selectConversation, archiveConversation, deleteConversation, closeOnMobile,
    ]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAssistant(): AssistantCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAssistant باید داخل AssistantProvider استفاده شود.");
  return v;
}
