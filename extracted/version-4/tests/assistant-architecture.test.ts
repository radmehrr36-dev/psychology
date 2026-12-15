// تست جامع معماری دستیار هوشمند سراسری و دستیار اختصاصی مشاور (بدون شبکه و بدون مرورگر).
// اجرا:
//   npx esbuild tests/assistant-architecture.test.ts --bundle --platform=node --format=esm --jsx=automatic "--define:import.meta.env={}" --outfile=/tmp/assistant.test.mjs && node /tmp/assistant.test.mjs

import { readFile } from "node:fs/promises";
import { buildMinimalModelContext, extractRouteRelationshipId, resolveAssistantRole, resolveEffectiveClient, resolvePageContext } from "../src/assistant/context";
import { IdempotencyGuard, classifyError, executeAction, planRequest, planToolCall, redactSecrets, validateActionArgs, withTimeout } from "../src/assistant/engine";
import { deterministicIntent, resolveIntent } from "../src/assistant/intents";
import { applyDraftPatch, countDraftExercises, extractPlanDraft, moveDraftExercise, moveDraftStep, validatePlanDraft } from "../src/assistant/planDraft";
import { runProTool, type InvokeAiFn } from "../src/assistant/proTools";
import {
  ACTION_REGISTRY,
  CONTROL_REGISTRY,
  PAGE_REGISTRY,
  PRO_ONLY_ACTION_IDS,
  SECTION_REGISTRY,
  SENSITIVE_ACTION_IDS,
  buildPageUrl,
  canRoleExecute,
  getActionContract,
  getCapabilitiesForRole,
  getControlById,
  getControlsForPage,
  getSectionsForPage,
  isDockHidden,
  matchPage,
  resolvePageByKey,
  resolvePageByQuery,
} from "../src/assistant/registry";
import { describeSensitiveMeta, runTool } from "../src/assistant/tools";
import type { PageContext, PathDraftState, RpcFn, SelectedClientContext } from "../src/assistant/types";
import type { ClientDossier, ClientSummary, ConsentScopes, CounselorSessionRow } from "../src/pro/api";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const UUID1 = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";
const UUID3 = "33333333-3333-4333-8333-333333333333";
const PATH1 = "44444444-4444-4444-8444-444444444444";
const STEP1 = "55555555-5555-4555-8555-555555555555";
const EX1 = "66666666-6666-4666-8666-666666666666";
const SES1 = "77777777-7777-4777-8777-777777777777";
const SES2 = "88888888-8888-4888-8888-888888888888";
const SES3 = "99999999-9999-4999-8999-999999999999";

const FULL_SCOPES: ConsentScopes = {
  view_profile: true,
  view_tests: true,
  assign_tests: true,
  manage_paths: true,
  messaging: true,
  sessions: true,
  ai_summary: true,
};

function makeCtx(patch: Partial<PageContext> = {}): PageContext {
  return {
    role: "psychologist",
    route: "/pro",
    search: "",
    pageId: "pro.dashboard",
    pageTitle: "داشبورد مشاور",
    pageTitleEn: "Counselor Dashboard",
    activeSection: null,
    activeControl: null,
    routeParams: {},
    selectedClient: null,
    sessionId: null,
    pathId: null,
    activeOperation: null,
    capabilities: getCapabilitiesForRole(patch.role ?? "psychologist", patch.proVerified ?? true),
    lang: "fa",
    proVerified: patch.role === "user" || patch.role === "guest" ? null : true,
    ...patch,
  };
}

function makeDossier(opts: { id?: string; name?: string; status?: ClientDossier["relationship"]["status"]; scopes?: ConsentScopes | null } = {}): ClientDossier {
  const id = opts.id ?? UUID1;
  const status = opts.status ?? "active";
  const scopes = opts.scopes === undefined ? FULL_SCOPES : opts.scopes;
  return {
    relationship: {
      id,
      status,
      display_label: opts.name ?? "علی رضایی",
      initiated_by: "client",
      invite_code: null,
      invite_message: null,
      tags: [],
      connected_at: "2026-01-10T10:00:00Z",
      archived_at: null,
      disconnected_at: null,
      disconnect_reason: null,
      last_interaction_at: "2026-03-01T10:00:00Z",
      created_at: "2026-01-09T10:00:00Z",
    },
    client: { full_name: opts.name ?? "علی رضایی", avatar_url: null, username: "ali_r", last_seen_at: "2026-03-01T10:00:00Z" },
    consent: scopes ? { id: UUID3, status: "granted", granted_at: "2026-01-10T10:00:00Z", consent_version: "v1", scopes } : null,
    consent_history: [],
    paths: [
      {
        id: PATH1,
        title: "مسیر مدیریت استرس",
        description: null,
        goal: "کاهش تنش",
        active_step_id: STEP1,
        status: "active",
        started_at: "2026-02-01T00:00:00Z",
        completed_at: null,
        metrics: { steps_total: 2, steps_completed: 1, exercises_total: 4, exercises_completed: 2, exercises_skipped: 0, exercises_needs_revision: 0, exercises_remaining: 2, required_total: 4, required_completed: 2, percent: 50 },
      },
    ],
    sessions: [
      {
        id: SES1,
        relationship_id: id,
        client_name: opts.name ?? "علی رضایی",
        title: "جلسه پیگیری",
        session_mode: "online",
        scheduled_at: "2026-06-15T14:00:00Z",
        duration_minutes: 50,
        status: "confirmed",
        meeting_url: null,
        location_note: null,
        client_note: null,
        cancel_reason: null,
        reminder_sent_at: null,
      },
    ],
    private_notes: [
      { id: "n1", title: "یادداشت بسیار محرمانه", body: "SECRET_CLINICAL_NOTE_DO_NOT_LEAK", category: "session", is_pinned: true, created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z" },
    ],
    unread_messages: 2,
    activities: [],
    access_logs: [],
  };
}

const SAMPLE_PLAN_JSON = JSON.stringify({
  title: "برنامه آرامش و خواب",
  goal: "بهبود کیفیت خواب و کاهش تنش روزانه",
  description: "مسیر سه‌مرحله‌ای تدریجی",
  duration_days: 14,
  tracking_indicators: ["ساعت خواب", "شدت تنش روزانه"],
  steps: [
    {
      title: "آگاهی از الگوها",
      goal: "ثبت محرک‌های استرس",
      description: "هفته اول",
      exercises: [
        { title: "ثبت روزانه استرس", instructions: "هر شب ۵ دقیقه بنویسید.", rationale: "خودپایشگری", exercise_type: "reflection", duration_minutes: 5, is_required: true },
      ],
    },
    {
      title: "تکنیک‌های آرام‌سازی",
      goal: "تمرین تنفس",
      description: "هفته دوم",
      exercises: [
        { title: "تنفس ۴-۷-۸", instructions: "۴ ثانیه دم، ۷ نگه داشتن، ۸ بازدم.", rationale: "تنظیم سیستم عصبی", exercise_type: "practice", duration_minutes: 10, is_required: true },
      ],
    },
  ],
});

async function main() {
  console.log("۱) تشخیص نقش و سیاست نمایش دستیار شناور");
  {
    const guest = resolveAssistantRole({ hasSession: false, profile: null, accountKind: "user", needsVerification: false });
    check("مهمان: role=guest, isGuest=true, available=false", guest.role === "guest" && guest.isGuest && !guest.available);

    const user = resolveAssistantRole({ hasSession: true, profile: { role: null, account_status: "active" }, accountKind: "user", needsVerification: false });
    check("کاربر عادی فعال: role=user, available=true", user.role === "user" && user.available && !user.isGuest);

    const pro = resolveAssistantRole({ hasSession: true, profile: { role: null, account_status: "active" }, accountKind: "psychologist", needsVerification: false });
    check("مشاور فعال: role=psychologist, available=true", pro.role === "psychologist" && pro.available && !pro.isGuest);

    const admin = resolveAssistantRole({ hasSession: true, profile: { role: "admin", account_status: "active" }, accountKind: "user", needsVerification: false });
    check("مدیر: role=none, available=false (سیاست مستقل)", admin.role === "none" && !admin.available);

    const support = resolveAssistantRole({ hasSession: true, profile: { role: null, account_status: "active" }, accountKind: "support_specialist", needsVerification: false });
    check("پشتیبان: role=none, available=false", support.role === "none" && !support.available);

    const unverifiedOtp = resolveAssistantRole({ hasSession: true, profile: { role: null, account_status: "active" }, accountKind: "psychologist", needsVerification: true });
    check("حساب نیازمند تأیید OTP: غیرفعال", !unverifiedOtp.available && unverifiedOtp.role === "none");

    const suspended = resolveAssistantRole({ hasSession: true, profile: { role: null, account_status: "suspended" }, accountKind: "psychologist", needsVerification: false });
    check("حساب معلق: غیرفعال", !suspended.available);

    // Dock visibility
    check("کاربر: نمایش در /account و /tests", !isDockHidden("/account", "user", true, false) && !isDockHidden("/tests", "user", true, false));
    check("کاربر: مخفی در /account/assistant و /tests/x/take و /admin", isDockHidden("/account/assistant", "user", true, false) && isDockHidden("/tests/x/take", "user", true, false) && isDockHidden("/admin", "user", true, false));
    check("کاربر: مخفی در /pro/clients", isDockHidden("/pro/clients", "user", true, false));
    check("مشاور: نمایش در /pro، /pro/clients، /pro/clients/:id، /pro/sessions، /pro/schedule", ["/pro", "/pro/clients", `/pro/clients/${UUID1}`, "/pro/sessions", "/pro/schedule"].every((p) => !isDockHidden(p, "psychologist", true, false)));
    check("مشاور: مخفی در /pro/assistant (نمای تمام‌صفحه همان چت) و /admin و /desk", isDockHidden("/pro/assistant", "psychologist", true, false) && isDockHidden("/admin/users", "psychologist", true, false) && isDockHidden("/desk", "psychologist", true, false));
    check("مهمان: نمایش در / و /tests، مخفی در /pro", !isDockHidden("/", "guest", false, true) && !isDockHidden("/tests", "guest", false, true) && isDockHidden("/pro", "guest", false, true));
    check("مدیر/پشتیبان: مخفی در همه صفحات", isDockHidden("/", "none", false, false) && isDockHidden("/desk", "none", false, false));
  }

  console.log("۲) Semantic Registry (صفحات، بخش‌ها، کنترل‌ها، عملیات)");
  {
    const uniq = (arr: string[]) => new Set(arr).size === arr.length;
    check("یکتایی شناسه صفحات", uniq(PAGE_REGISTRY.map((p) => p.id)));
    check("یکتایی شناسه بخش‌ها", uniq(SECTION_REGISTRY.map((s) => s.id)));
    check("یکتایی شناسه کنترل‌ها", uniq(CONTROL_REGISTRY.map((c) => c.id)));
    check("یکتایی شناسه عملیات", uniq(ACTION_REGISTRY.map((a) => a.id)));
    check("تمام بخش‌ها به صفحه معتبر ارجاع دارند", SECTION_REGISTRY.every((s) => PAGE_REGISTRY.some((p) => p.id === s.pageId)));
    check("تمام کنترل‌ها به صفحه معتبر و semanticId پایدار ارجاع دارند", CONTROL_REGISTRY.every((c) => PAGE_REGISTRY.some((p) => p.id === c.pageId) && c.semanticId === c.id));

    const mDossier = matchPage(`/pro/clients/${UUID1}`);
    check("تطبیق Route پارامتردار پرونده مراجع", mDossier?.page.id === "pro.client_dossier" && mDossier.params.relationshipId === UUID1);
    const mBuilder = matchPage(`/pro/clients/${UUID1}/paths/${PATH1}`);
    check("تطبیق Route سازنده مسیر با اولویت دقیق‌تر", mBuilder?.page.id === "pro.path_builder" && mBuilder.params.relationshipId === UUID1 && mBuilder.params.pathId === PATH1);
    check("تطبیق Route مدیریت wildcard", matchPage("/admin/tests")?.page.id === "admin.root");
    check("تطبیق Route صفحه اصلی", matchPage("/")?.page.id === "public.home");

    check("resolvePageByKey نقش‌محور: sessions برای کاربر ← /account/sessions", resolvePageByKey("sessions", "user")?.route === "/account/sessions");
    check("resolvePageByKey نقش‌محور: sessions برای مشاور ← /pro/sessions", resolvePageByKey("sessions", "psychologist")?.route === "/pro/sessions");
    check("resolvePageByKey نقش‌محور: dashboard برای مشاور ← /pro", resolvePageByKey("dashboard", "psychologist")?.route === "/pro");
    check("resolvePageByKey: صفحه مشاور برای کاربر عادی مسدود است", resolvePageByKey("pro.clients", "user") === null);
    check("resolvePageByKey: صفحه شخصی برای مهمان مسدود است", resolvePageByKey("sessions", "guest") === null);

    check("resolvePageByQuery: «تقویم و نوبت‌ها» برای مشاور", resolvePageByQuery("تقویم و نوبت‌ها", "psychologist")?.id === "pro.schedule");
    check("resolvePageByQuery: «آزمون‌ها» برای کاربر", resolvePageByQuery("آزمون‌ها", "user")?.id === "public.tests");
    check("resolvePageByQuery: «مراجعان من» برای کاربر یافت نمی‌شود", resolvePageByQuery("مراجعان من", "user") === null);

    const proDashSections = getSectionsForPage("pro.dashboard", "psychologist");
    check("بخش‌های داشبورد مشاور ثبت شده‌اند (۵ بخش)", proDashSections.length === 5 && proDashSections.some((s) => s.id === "pro.dashboard.stats"));
    check("بخش‌های داشبورد مشاور برای کاربر خالی است", getSectionsForPage("pro.dashboard", "user").length === 0);
    check("کنترل‌های تب پرونده مراجع ثبت شده‌اند", getControlsForPage("pro.client_dossier", "psychologist").length === 7 && getControlById("pro.dossier.tab.tests")?.kind === "tab");

    const dossierPage = PAGE_REGISTRY.find((p) => p.id === "pro.client_dossier")!;
    check("buildPageUrl با پارامتر و کوئری", buildPageUrl(dossierPage, { relationshipId: UUID1 }, { tab: "sessions" }) === `/pro/clients/${UUID1}?tab=sessions`);
    check("buildPageUrl بدون پارامتر الزامی ← null", buildPageUrl(dossierPage, {}) === null);

    // بررسی وجود واقعی صفات معنایی در سورس صفحات کلیدی
    const dashSrc = await readFile("src/pro/ProDashboard.tsx", "utf8");
    const clientsSrc = await readFile("src/pro/ProClients.tsx", "utf8");
    const dossierSrc = await readFile("src/pro/ProClientDossier.tsx", "utf8");
    const sessSrc = await readFile("src/sessions/SessionsCenter.tsx", "utf8");
    const schedSrc = await readFile("src/pro/ProSchedule.tsx", "utf8");
    check("صفات data-assistant-section در ProDashboard موجودند", dashSrc.includes('data-assistant-section="pro.dashboard.stats"') && dashSrc.includes('data-assistant-section="pro.dashboard.upcoming_sessions"'));
    check("صفات data-assistant-control در ProClients موجودند", clientsSrc.includes('data-assistant-control="pro.clients.search_input"') && clientsSrc.includes('data-assistant-control="pro.clients.status_filter"'));
    check("صفات data-assistant-control در ProClientDossier موجودند", dossierSrc.includes("data-assistant-control={`pro.dossier.tab.${t.key}`}"));
    check("صفات data-assistant-control در SessionsCenter موجودند", sessSrc.includes("pro.sessions.filter."));
    check("صفات data-assistant-section در ProSchedule موجودند", schedSrc.includes('data-assistant-section="pro.schedule.availability"') && schedSrc.includes('data-assistant-control="pro.schedule.status_filter"'));
  }

  console.log("۳) جداسازی قابلیت‌ها و کنترل دسترسی نقش‌ها");
  {
    const userCaps = getCapabilitiesForRole("user");
    const proCaps = getCapabilitiesForRole("psychologist", true);
    const proUnvCaps = getCapabilitiesForRole("psychologist", false);
    const guestCaps = getCapabilitiesForRole("guest");

    check("هیچ ابزار اختصاصی مشاور در قابلیت‌های کاربر عادی نیست", [...PRO_ONLY_ACTION_IDS].every((id) => !userCaps.includes(id)));
    check("هیچ ابزار اختصاصی مشاور در قابلیت‌های مهمان نیست", [...PRO_ONLY_ACTION_IDS].every((id) => !guestCaps.includes(id)));
    check("ابزارهای شخصی کاربر عادی در قابلیت‌های مشاور نیستند", ["my_test_results", "growth_overview", "active_exercises", "my_sessions", "available_slots", "request_session", "cancel_session", "respond_alternative", "submit_exercise_feedback"].every((id) => !proCaps.includes(id)));
    check("مشاور تأییدنشده به ابزارهای بالینی دسترسی ندارد", ["list_pro_clients", "get_client_dossier_summary", "generate_improvement_path", "publish_improvement_path"].every((id) => !proUnvCaps.includes(id)));
    check("مشاور تأییدنشده همچنان به جست‌وجوی عمومی و open_page دسترسی دارد", proUnvCaps.includes("search_articles") && proUnvCaps.includes("open_page"));
    check("canRoleExecute: کاربر ← list_pro_clients رد (permission)", canRoleExecute("list_pro_clients", "user").code === "permission");
    check("canRoleExecute: مهمان ← my_sessions رد (auth)", canRoleExecute("my_sessions", "guest").code === "auth");
    check("canRoleExecute: مشاور ← my_test_results رد (permission)", canRoleExecute("my_test_results", "psychologist", true).code === "permission");
    check("canRoleExecute: مشاور تأییدنشده ← list_pro_clients رد", !canRoleExecute("list_pro_clients", "psychologist", false).allowed);
    check("ابزارهای حساس مشاور در SENSITIVE_ACTION_IDS هستند", ["respond_client_request", "respond_session_request", "propose_alternative_session", "publish_improvement_path", "add_path_exercise", "update_path_exercise"].every((id) => SENSITIVE_ACTION_IDS.has(id)));
    check("runTool: فراخوانی مستقیم ابزار مشاور توسط کاربر پرتاب خطا می‌کند", await runTool("list_pro_clients", {}, { role: "user" }).then(() => false, () => true));
    check("runTool: open_page نقش‌محور برای مشاور /pro/sessions برمی‌گرداند", (await runTool("open_page", { page: "sessions" }, { role: "psychologist", proVerified: true })).navigate === "/pro/sessions");
    check("runTool: open_page نقش‌محور برای کاربر /account/sessions برمی‌گرداند", (await runTool("open_page", { page: "sessions" }, { role: "user" })).navigate === "/account/sessions");
  }

  console.log("۴) Page Context Resolver و پاک‌سازی ایمن مراجع هنگام تغییر صفحه");
  {
    const routeClient: SelectedClientContext = { relationshipId: UUID1, name: "علی رضایی", status: "active", scopes: FULL_SCOPES, source: "route" };
    const manualClient: SelectedClientContext = { relationshipId: UUID2, name: "سارا محمدی", status: "active", scopes: FULL_SCOPES, source: "manual" };

    check("استخراج relationshipId از مسیر پرونده", extractRouteRelationshipId(`/pro/clients/${UUID1}`) === UUID1);
    check("استخراج relationshipId از سازنده مسیر", extractRouteRelationshipId(`/pro/clients/${UUID1}/paths/${PATH1}`) === UUID1);
    check("روی صفحه پرونده: routeClient فعال است", resolveEffectiveClient("psychologist", `/pro/clients/${UUID1}`, routeClient, manualClient)?.relationshipId === UUID1);
    check("ورود به پرونده جدید پیش از تأیید: مراجع قبلی فعال فرض نمی‌شود", resolveEffectiveClient("psychologist", `/pro/clients/${UUID3}`, routeClient, manualClient) === null);
    check("خروج از پرونده به /pro/sessions: routeClient پاک می‌شود", resolveEffectiveClient("psychologist", "/pro/sessions", routeClient, null) === null);
    check("خروج از پرونده با انتخاب دستی صریح: manualClient حفظ می‌شود", resolveEffectiveClient("psychologist", "/pro/sessions", routeClient, manualClient)?.relationshipId === UUID2);
    check("برای کاربر عادی هرگز selectedClient برگردانده نمی‌شود", resolveEffectiveClient("user", `/pro/clients/${UUID1}`, routeClient, manualClient) === null);

    const ctx = resolvePageContext({ role: "psychologist", pathname: `/pro/clients/${UUID1}`, search: "?tab=tests", lang: "fa", proVerified: true, routeClient, manualClient: null });
    check("resolvePageContext: تشخیص pageId و activeSection از کوئری", ctx.pageId === "pro.client_dossier" && ctx.activeSection === "pro.client_dossier.tests" && ctx.selectedClient?.name === "علی رضایی");

    const modelCtx = buildMinimalModelContext(ctx);
    check("buildMinimalModelContext: شامل نقش و Scopeها و فاقد نام/یادداشت حساس", modelCtx.includes("role=psychologist") && modelCtx.includes("manage_paths") && !modelCtx.includes("علی رضایی") && !modelCtx.includes("SECRET"));
    const userModelCtx = buildMinimalModelContext(resolvePageContext({ role: "user", pathname: "/account", lang: "fa", proVerified: null, routeClient, manualClient }));
    check("buildMinimalModelContext کاربر: بدون هیچ اطلاعات مراجع", !userModelCtx.includes("selected_relationship") && !userModelCtx.includes(UUID1));
  }

  console.log("۵) تشخیص نیت قطعی (بدون فراخوانی غیرضروری AI)");
  {
    const uCtx = makeCtx({ role: "user", route: "/account", pageId: "user.dashboard", proVerified: null });
    const pCtx = makeCtx({ role: "psychologist", proVerified: true });
    const pCtxSel = makeCtx({ role: "psychologist", proVerified: true, selectedClient: { relationshipId: UUID1, name: "علی", status: "active", scopes: FULL_SCOPES, source: "manual" } });
    const pCtxReq = makeCtx({ role: "psychologist", proVerified: true, selectedClient: { relationshipId: UUID1, name: "علی", status: "requested_by_client", scopes: null, source: "manual" } });
    const draft: PathDraftState = { draftId: "d1", relationshipId: UUID1, clientName: "علی", plan: extractPlanDraft(SAMPLE_PLAN_JSON)!, savedPathId: null, status: "unsaved", updatedAt: "2026-06-15T10:00:00Z" };

    // کاربر عادی
    check("کاربر: «صفحه آزمون‌ها را باز کن» → open_page(tests)", deterministicIntent("صفحه آزمون‌ها را باز کن")?.tool === "open_page" && deterministicIntent("صفحه آزمون‌ها را باز کن")?.args.page === "tests");
    check("کاربر: «مجله روان‌شناسی» → search_magazines", deterministicIntent("مجله روان‌شناسی")?.tool === "search_magazines");
    check("کاربر: «مراجعان من را نشان بده» → در planRequest مسدود می‌شود (نه AI)", planRequest("مراجعان من را نشان بده", uCtx).kind === "deny");

    // مشاور
    const t = (q: string, c = pCtx, d: PathDraftState | null = null) => resolveIntent(q, c, { activeDraft: d });
    check("مشاور: «مراجعان من را نشان بده» → list_pro_clients", t("مراجعان من را نشان بده").kind === "tool" && (t("مراجعان من را نشان بده") as { tool: string }).tool === "list_pro_clients");
    check("مشاور: «صفحه مراجعان را باز کن» → open_page(pro.clients)", (t("صفحه مراجعان را باز کن") as { tool: string; args: Record<string, unknown> }).tool === "open_page" && (t("صفحه مراجعان را باز کن") as { args: Record<string, unknown> }).args.page === "pro.clients");
    check("مشاور: «پرونده علی را باز کن» → search_pro_clients(open_if_single)", (() => { const r = t("پرونده علی را باز کن"); return r.kind === "tool" && r.tool === "search_pro_clients" && r.args.query === "علی" && r.args.open_if_single === true; })());
    check("مشاور: «درخواست‌های ارتباط جدید را نمایش بده» → list_client_requests", (t("درخواست‌های ارتباط جدید را نمایش بده") as { tool: string }).tool === "list_client_requests");
    check("مشاور: «درخواست ارتباط این مراجع را تأیید کن» (با مراجع در انتظار) → respond_client_request", (() => { const r = t("درخواست ارتباط این مراجع را تأیید کن", pCtxReq); return r.kind === "tool" && r.tool === "respond_client_request" && r.args.accept === true; })());
    check("مشاور: «درخواست ارتباط این مراجع را تأیید کن» (بدون مراجع در انتظار) → فهرست درخواست‌ها (بدون حدس)", (t("درخواست ارتباط این مراجع را تأیید کن", pCtx) as { tool: string }).tool === "list_client_requests");
    check("مشاور: «جلسات امروز من را نشان بده» → list_pro_sessions(today)", (() => { const r = t("جلسات امروز من را نشان بده"); return r.kind === "tool" && r.tool === "list_pro_sessions" && r.args.filter === "today"; })());
    check("مشاور: «جلسات در انتظار تأیید را نمایش بده» → list_pro_sessions(requested)", (() => { const r = t("جلسات در انتظار تأیید را نمایش بده"); return r.kind === "tool" && r.tool === "list_pro_sessions" && r.args.filter === "requested"; })());
    check("مشاور: «جلسات گذشته» → list_pro_sessions(past)", (t("جلسات گذشته") as { args: Record<string, unknown> }).args.filter === "past");
    check("مشاور: «جلسه این مراجع را باز کن» → list_pro_sessions(use_selected_client)", (t("جلسه این مراجع را باز کن", pCtxSel) as { args: Record<string, unknown> }).args.use_selected_client === true);
    check("مشاور: «مراجعان امروز من را نشان بده» → list_pro_sessions(today)", (t("مراجعان امروز من را نشان بده") as { tool: string; args: Record<string, unknown> }).tool === "list_pro_sessions");
    check("مشاور: «برای این مراجع یک برنامه بهبود طراحی کن» → generate_improvement_path", (t("برای این مراجع یک برنامه بهبود طراحی کن", pCtxSel) as { tool: string }).tool === "generate_improvement_path");
    check("مشاور: «برای این مراجع یک مسیر سه‌مرحله‌ای پیشنهاد بده» → generate_improvement_path", (t("برای این مراجع یک مسیر سه‌مرحله‌ای پیشنهاد بده", pCtxSel) as { tool: string }).tool === "generate_improvement_path");
    check("مشاور: «تمرین‌های مرحله دوم را تغییر بده» (با پیش‌نویس فعال) → update_improvement_path_draft", (t("تمرین‌های مرحله دوم را تغییر بده", pCtxSel, draft) as { tool: string }).tool === "update_improvement_path_draft");
    check("مشاور: «برنامه را ذخیره کن ولی فعلاً منتشر نکن» → save_improvement_path_draft", (t("برنامه را ذخیره کن ولی فعلاً منتشر نکن", pCtxSel, draft) as { tool: string }).tool === "save_improvement_path_draft");
    check("مشاور: «برنامه را برای مراجع منتشر کن» → publish_improvement_path", (t("برنامه را برای مراجع منتشر کن", pCtxSel, draft) as { tool: string }).tool === "publish_improvement_path");
    check("مشاور: «تمرین‌های عقب‌افتاده» → list_client_exercises(overdue)", (t("تمرین‌های عقب‌افتاده", pCtxSel) as { args: Record<string, unknown> }).args.filter === "overdue");
    check("مشاور: «نتایج آزمون این مراجع» → get_client_test_results", (t("نتایج آزمون این مراجع", pCtxSel) as { tool: string }).tool === "get_client_test_results");
    check("مشاور: «تب یادداشت‌ها» (با مراجع فعال) → open_section", (t("تب یادداشت‌ها", pCtxSel) as { tool: string }).tool === "open_section");
    check("مشاور: پرسش تحلیلی آزاد → delegate_ai", planRequest("تفاوت رویکرد CBT و ACT در نشخوار فکری چیست؟", pCtx).kind === "delegate_ai");
    check("مشاور: طراحی برنامه بدون مراجع انتخاب‌شده → clarify (بدون حدس)", planRequest("برای این مراجع یک برنامه بهبود طراحی کن", pCtx).kind === "clarify");
    check("مشاور: انتشار برنامه بدون پیش‌نویس → clarify", planRequest("برنامه را برای مراجع منتشر کن", pCtx).kind === "clarify");
    check("مشاور: انتشار برنامه با پیش‌نویس → confirm (تأیید صریح الزامی)", planRequest("برنامه را برای مراجع منتشر کن", pCtxSel, { activeDraft: draft }).kind === "confirm");
    check("مشاور: ذخیره پیش‌نویس از طرف مدل AI → confirm", planToolCall("save_improvement_path_draft", { draft_id: "d1" }, pCtxSel, { fromModel: true, activeDraft: draft }).kind === "confirm");
    check("مشاور: ذخیره پیش‌نویس با دستور صریح مشاور → execute (وضعیت draft)", planToolCall("save_improvement_path_draft", { draft_id: "d1" }, pCtxSel, { fromModel: false, activeDraft: draft }).kind === "execute");
  }

  console.log("۶) موتور اجرا، اعتبارسنجی، Idempotency و مدیریت خطا");
  {
    const contract = getActionContract("respond_session_request")!;
    check("اعتبارسنجی UUID نامعتبر رد می‌شود", validateActionArgs(contract, { session_id: "bad-id", action: "confirm" }) !== null);
    check("اعتبارسنجی enum نامعتبر رد می‌شود", validateActionArgs(contract, { session_id: SES1, action: "drop_table" }) !== null);
    check("اعتبارسنجی ورودی معتبر پذیرفته می‌شود", validateActionArgs(contract, { session_id: SES1, action: "confirm" }) === null);

    // IdempotencyGuard
    const guard = new IdempotencyGuard(10_000);
    let calls = 0;
    const ctx = makeCtx();
    const slowRunner = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 15));
      return { data: { ok: true } };
    };
    const [r1, r2] = await Promise.all([
      executeAction({ tool: "respond_session_request", args: { session_id: SES1, action: "confirm" }, ctx, guard, runner: slowRunner, idempotencyScope: "m1" }),
      executeAction({ tool: "respond_session_request", args: { session_id: SES1, action: "confirm" }, ctx, guard, runner: slowRunner, idempotencyScope: "m1" }),
    ]);
    check("جلوگیری از اجرای هم‌زمان تکراری عملیات حساس", calls === 1 && r1.ok && !r2.ok && r2.error?.kind === "duplicate");
    const r3 = await executeAction({ tool: "respond_session_request", args: { session_id: SES1, action: "confirm" }, ctx, guard, runner: slowRunner, idempotencyScope: "m1" });
    check("جلوگیری از تکرار عملیات تازه تکمیل‌شده", calls === 1 && !r3.ok && r3.error?.kind === "duplicate");

    // شکست عملیات نباید قفل دائمی بسازد و نباید موفقیت گزارش شود
    let failCalls = 0;
    const rFail = await executeAction({
      tool: "respond_session_request",
      args: { session_id: SES2, action: "confirm" },
      ctx,
      guard,
      runner: async () => { failCalls++; throw new Error("Failed to fetch"); },
      idempotencyScope: "m2",
    });
    check("خطای شبکه بدون ادعای موفقیت گزارش می‌شود", !rFail.ok && rFail.error?.kind === "network");
    const rRetry = await executeAction({
      tool: "respond_session_request",
      args: { session_id: SES2, action: "confirm" },
      ctx,
      guard,
      runner: async () => { failCalls++; return { data: { ok: true } }; },
      idempotencyScope: "m2",
    });
    check("پس از شکست، تلاش مجدد مجاز است", rRetry.ok && failCalls === 2);

    // راستی‌آزمایی ok: false
    const rFalse = await executeAction({
      tool: "get_session_details",
      args: { session_id: SES3 },
      ctx,
      guard,
      runner: async () => ({ data: { ok: false, reason: "session_not_found" } }),
    });
    check("خروجی ok:false به‌عنوان موفقیت گزارش نمی‌شود", !rFalse.ok);

    // Timeout
    const timedOut = await withTimeout(new Promise((r) => setTimeout(r, 80)), 15, "تست").then(() => false, (e) => classifyError(e).kind === "timeout");
    check("تشخیص Timeout", timedOut);

    // دسته‌بندی خطا و حذف کلیدها
    check("حذف Secret از پیام خطا", !redactSecrets("err AIzaSy1234567890abcd and api_key=XYZ").includes("AIzaSy") && !redactSecrets("api_key=XYZ").includes("XYZ"));
    check("classifyError: 42501 → permission", classifyError("42501 permission denied").kind === "permission");
    check("classifyError: JWT → auth", classifyError("JWT expired").kind === "auth");
    check("classifyError: duplicate → duplicate", classifyError("duplicate key value").kind === "duplicate");
    check("classifyError: P0002 → not_found", classifyError("P0002 not_found").kind === "not_found");
    check("classifyError: quota → ai_error", classifyError("quota exceeded").kind === "ai_error");
  }

  console.log("۷) ابزارهای اختصاصی مشاور، حریم خصوصی و چرخه برنامه بهبود (Mock RPC + AI)");
  {
    const fixedNow = new Date("2026-06-15T09:00:00Z");
    const clients: ClientSummary[] = [
      { id: UUID1, status: "active", initiated_by: "client", display_label: "علی رضایی", tags: [], connected_at: "2026-01-10T10:00:00Z", archived_at: null, disconnected_at: null, last_interaction_at: null, created_at: "2026-01-09T10:00:00Z", invite_code: null, consent_granted: true, scopes: FULL_SCOPES, client_name: "علی رضایی", client_avatar: null, client_last_seen: null, active_paths_count: 1, completed_exercises_count: 2, unread_messages_count: 0, next_session_at: "2026-06-15T14:00:00Z" },
      { id: UUID2, status: "active", initiated_by: "client", display_label: "علی کریمی", tags: [], connected_at: "2026-02-10T10:00:00Z", archived_at: null, disconnected_at: null, last_interaction_at: null, created_at: "2026-02-09T10:00:00Z", invite_code: null, consent_granted: true, scopes: { ...FULL_SCOPES, ai_summary: false }, client_name: "علی کریمی", client_avatar: null, client_last_seen: null, active_paths_count: 0, completed_exercises_count: 0, unread_messages_count: 1, next_session_at: null },
      { id: UUID3, status: "requested_by_client", initiated_by: "client", display_label: "مریم احمدی", tags: [], connected_at: null, archived_at: null, disconnected_at: null, last_interaction_at: null, created_at: "2026-06-14T10:00:00Z", invite_code: null, consent_granted: false, scopes: null, client_name: "مریم احمدی", client_avatar: null, client_last_seen: null, active_paths_count: 0, completed_exercises_count: 0, unread_messages_count: 0, next_session_at: null },
    ];
    const sessions: CounselorSessionRow[] = [
      { id: SES1, relationship_id: UUID1, client_name: "علی رضایی", title: "جلسه امروز", session_mode: "online", scheduled_at: "2026-06-15T14:00:00Z", duration_minutes: 50, status: "confirmed", meeting_url: null, location_note: null, client_note: null, cancel_reason: null, reminder_sent_at: null },
      { id: SES2, relationship_id: UUID2, client_name: "علی کریمی", title: "درخواست نوبت", session_mode: "in_person", scheduled_at: "2026-06-20T10:00:00Z", duration_minutes: 50, status: "requested", meeting_url: null, location_note: "مطب", client_note: "اضطراب امتحان", cancel_reason: null, reminder_sent_at: null },
      { id: SES3, relationship_id: UUID1, client_name: "علی رضایی", title: "جلسه قبلی", session_mode: "phone", scheduled_at: "2026-05-01T10:00:00Z", duration_minutes: 45, status: "completed", meeting_url: null, location_note: null, client_note: null, cancel_reason: null, reminder_sent_at: null },
    ];
    const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];
    let currentPathStatus = "draft";
    let savedExPayload: Record<string, unknown> | null = null;
    let draftStore: PathDraftState | null = null;

    const mockRpc: RpcFn = async <T,>(name: string, args?: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === "pro_list_clients") {
        const q = String(args?.p_search ?? "").trim();
        const st = String(args?.p_status ?? "").trim();
        const filtered = clients.filter((c) => (!st || c.status === st) && (!q || c.client_name.includes(q)));
        return { data: filtered as unknown as T, error: null };
      }
      if (name === "pro_client_dossier") {
        const rid = String(args?.p_relationship_id ?? "");
        if (rid === UUID1) return { data: makeDossier({ id: UUID1, name: "علی رضایی", scopes: FULL_SCOPES }) as unknown as T, error: null };
        if (rid === UUID2) return { data: makeDossier({ id: UUID2, name: "علی کریمی", scopes: { ...FULL_SCOPES, ai_summary: false } }) as unknown as T, error: null };
        return { data: null, error: "پرونده یافت نشد یا متعلق به شما نیست" };
      }
      if (name === "pro_dashboard_overview") {
        return { data: { stats: { active_clients: 2, new_clients_30d: 1, active_paths: 1, completed_exercises: 2, pending_exercises: 2, upcoming_sessions: 2, pending_client_requests: 1, pending_session_requests: 1, unread_messages: 1 }, upcoming_sessions: [], client_requests: [{ id: UUID3, display_label: "مریم احمدی", client_name: "مریم احمدی", invite_message: "سلام، درخواست مشاوره دارم", requested_scopes: FULL_SCOPES, created_at: "2026-06-14T10:00:00Z" }], follow_ups: [], recent_activities: [] } as unknown as T, error: null };
      }
      if (name === "pro_respond_client_request") return { data: null, error: null };
      if (name === "pro_list_sessions") {
        const rid = args?.p_relationship_id ? String(args.p_relationship_id) : null;
        return { data: sessions.filter((s) => !rid || s.relationship_id === rid) as unknown as T, error: null };
      }
      if (name === "pro_update_session") return { data: null, error: null };
      if (name === "pro_propose_alternative") return { data: null, error: null };
      if (name === "pro_client_test_overview") {
        return {
          data: {
            can_view_results: true,
            can_assign: true,
            assignments: [],
            results: [{ attempt_id: "a1", test_id: "t1", test_title: "مقیاس استرس", version_id: "v1", version_label: "v1", total_score: 22, min_score: 0, max_score: 40, dimension_scores: {}, interpretation: { label: "متوسط" }, computed_at: "2026-06-01T10:00:00Z" }],
          } as unknown as T,
          error: null,
        };
      }
      if (name === "pro_path_detail") {
        return {
          data: {
            path: { id: PATH1, relationship_id: UUID1, title: "مسیر مدیریت استرس", status: currentPathStatus, metrics: { percent: 50 } },
            steps: [
              {
                id: STEP1,
                step_order: 0,
                title: "مرحله اول",
                status: "active",
                exercises: [
                  { id: EX1, title: "تنفس روزانه", description: "توضیح قبلی", instructions: "۱۰ دقیقه تنفس", exercise_type: "practice", content: {}, duration_minutes: 10, start_date: "2026-06-01", due_date: "2026-06-10", recurrence: "daily", attachment_title: "فایل", attachment_url: "https://example.com/a", library_item_type: null, library_item_slug: null, counselor_note: "یادداشت", is_required: true, status: "pending", sort_order: 0, submissions: [] },
                ],
              },
            ],
          } as unknown as T,
          error: null,
        };
      }
      if (name === "pro_client_progress_report") {
        return { data: { period_days: 30, exercise_participation: { total_assigned: 4, completed_total: 2, remaining_total: 2, skipped_total: 0, steps_completed: 1, steps_total: 2, submissions_current_period: 3, submissions_previous_period: 1, paths: [] }, test_results: [], self_reports: [], counselor_reports: [] } as unknown as T, error: null };
      }
      if (name === "pro_save_counselor_path") return { data: (args?.p_path_id ?? PATH1) as unknown as T, error: null };
      if (name === "pro_archive_or_delete_step") return { data: "deleted" as unknown as T, error: null };
      if (name === "pro_save_path_step") return { data: STEP1 as unknown as T, error: null };
      if (name === "pro_save_path_exercise") {
        savedExPayload = (args?.p_payload ?? null) as Record<string, unknown> | null;
        return { data: EX1 as unknown as T, error: null };
      }
      if (name === "pro_set_counselor_path_status") {
        currentPathStatus = String(args?.p_status ?? "active");
        return { data: null, error: null };
      }
      return { data: null, error: `unknown rpc ${name}` };
    };

    const mockAi: InvokeAiFn = async (_purpose, _input, _opts) => ({ ok: true, text: SAMPLE_PLAN_JSON });
    const deps = { rpc: mockRpc, invokeAi: mockAi, now: () => fixedNow, getDraft: () => draftStore };
    const ctx = makeCtx();

    // جست‌وجو با چند نتیجه هم‌نام → رفع ابهام بدون حدس
    const amb = await runProTool("search_pro_clients", { query: "علی", open_if_single: true }, ctx, deps);
    check("دو مراجع هم‌نام («علی») → کارت client_picker برای رفع ابهام", amb.card?.kind === "client_picker" && amb.card.items.length === 2 && !amb.selectClient);

    // جست‌وجو با یک نتیجه → انتخاب و نمایش خلاصه پرونده
    const single = await runProTool("search_pro_clients", { query: "رضایی", open_if_single: true }, ctx, deps);
    check("یک مراجع («رضایی») → خلاصه پرونده + انتخاب", single.card?.kind === "dossier_summary" && single.selectClient?.relationshipId === UUID1);

    // عدم دسترسی به مراجع مشاور دیگر (IDOR)
    const otherId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const idorDenied = await runProTool("select_pro_client", { relationship_id: otherId }, ctx, deps).then(() => false, () => true);
    check("جلوگیری از دسترسی به پرونده مشاور دیگر (IDOR)", idorDenied);

    // عدم نمایش خودکار مراجعان وقتی مراجعی انتخاب نشده
    const beforeCalls = rpcCalls.length;
    const noSel = await runProTool("get_selected_client_context", {}, ctx, deps);
    check("بدون مراجع انتخاب‌شده هیچ لیست مراجعی خودکار خوانده نمی‌شود", noSel.data.reason === "no_client_selected" && rpcCalls.length === beforeCalls);

    // عدم نشت یادداشت خصوصی در data مدل
    const dos = await runProTool("get_client_dossier_summary", { relationship_id: UUID1 }, ctx, deps);
    check("یادداشت خصوصی هرگز در data مدل ارسال نمی‌شود", !JSON.stringify(dos.data).includes("SECRET_CLINICAL_NOTE") && !JSON.stringify(dos.data).includes("private_notes"));

    // رضایت ai_summary روی نتایج آزمون
    const testsWithAi = await runProTool("get_client_test_results", { relationship_id: UUID1 }, ctx, deps);
    check("با رضایت ai_summary: خلاصه نمره در data مدل هست", testsWithAi.data.ai_summary_consent === true && Array.isArray(testsWithAi.data.results));
    const testsNoAi = await runProTool("get_client_test_results", { relationship_id: UUID2 }, ctx, deps);
    check("بدون رضایت ai_summary: کارت برای مشاور هست ولی نمره از data مدل حذف می‌شود", testsNoAi.data.ai_summary_consent === false && !("results" in testsNoAi.data) && testsNoAi.card?.kind === "list" && testsNoAi.card.items.length === 1);

    // نبود رضایت view_tests
    const noViewRpc: RpcFn = async <T,>(name: string) => {
      if (name === "pro_client_dossier") return { data: makeDossier({ scopes: { ...FULL_SCOPES, view_tests: false } }) as unknown as T, error: null };
      return { data: null, error: "should not call" };
    };
    const noView = await runProTool("get_client_test_results", { relationship_id: UUID1 }, ctx, { ...deps, rpc: noViewRpc });
    check("بدون رضایت view_tests: مشاهده نتایج رد می‌شود", noView.data.ok === false && noView.data.reason === "consent_view_tests_required");

    // درخواست‌های ارتباط
    const reqs = await runProTool("list_client_requests", {}, ctx, deps);
    check("نمایش درخواست‌های ارتباط جدید با پیام مراجع", reqs.card?.kind === "list" && reqs.card.items.length === 1 && reqs.card.items[0].title === "مریم احمدی");

    // جلسات: امروز، در انتظار، گذشته، جست‌وجو با نام
    const sToday = await runProTool("list_pro_sessions", { filter: "today" }, ctx, deps);
    check("فیلتر جلسات امروز", sToday.card?.kind === "list" && sToday.card.items.length === 1 && sToday.setSessionId === SES1);
    const sReq = await runProTool("list_pro_sessions", { filter: "requested" }, ctx, deps);
    check("فیلتر جلسات در انتظار تأیید", sReq.card?.kind === "list" && sReq.card.items.length === 1);
    const sPast = await runProTool("list_pro_sessions", { filter: "past" }, ctx, deps);
    check("فیلتر جلسات گذشته", sPast.card?.kind === "list" && sPast.card.items.length === 1);
    const sQuery = await runProTool("list_pro_sessions", { query: "کریمی" }, ctx, deps);
    check("جست‌وجوی جلسه با نام مراجع", sQuery.card?.kind === "list" && sQuery.card.items.length === 1);

    // پیشنهاد زمان جایگزین کمتر از ۱ ساعت بعد رد می‌شود
    const badAlt = await runProTool("propose_alternative_session", { session_id: SES2, new_at: "2026-06-15T09:30:00Z" }, ctx, deps).then(() => false, () => true);
    check("زمان جایگزین کمتر از ۱ ساعت بعد رد می‌شود", badAlt);
    const goodAlt = await runProTool("propose_alternative_session", { session_id: SES2, new_at: "2026-06-16T10:00:00Z", note: "هماهنگی" }, ctx, deps);
    check("پیشنهاد زمان جایگزین معتبر ثبت می‌شود", goodAlt.data.ok === true);

    // تمرین‌ها و تفکیک مشارکت از نتیجه بالینی
    const exOverdue = await runProTool("list_client_exercises", { relationship_id: UUID1, filter: "overdue" }, ctx, deps);
    check("تشخیص تمرین عقب‌افتاده + توضیح تفکیک مشارکت از بهبود", exOverdue.card?.kind === "list" && exOverdue.card.items.length === 1 && Boolean(exOverdue.card.footerNote?.includes("مشارکت در تمرین")));

    // ویرایش تمرین با حفظ فیلدهای دست‌نخورده
    await runProTool("update_path_exercise", { path_id: PATH1, exercise_id: EX1, due_date: "2026-06-25" }, ctx, deps);
    check("update_path_exercise فیلدهای قبلی (لینک و یادداشت) را حفظ می‌کند", savedExPayload?.due_date === "2026-06-25" && savedExPayload?.attachment_url === "https://example.com/a" && savedExPayload?.counselor_note === "یادداشت");

    // تولید برنامه بهبود: بدون انتشار خودکار!
    rpcCalls.length = 0;
    const gen = await runProTool("generate_improvement_path", { relationship_id: UUID1, prompt: "برنامه ۱۴ روزه خواب و استرس" }, ctx, deps);
    check("تولید پیش‌نویس با AI: ذخیره یا انتشار خودکار انجام نمی‌شود", gen.data.ok === true && gen.data.published === false && gen.data.saved === false && !rpcCalls.some((c) => c.name === "pro_set_counselor_path_status" || c.name === "pro_save_counselor_path"));
    draftStore = gen.setDraft ?? null;

    // ویرایش قطعی پیش‌نویس (بدون AI)
    const upd = await runProTool("update_improvement_path_draft", { patch: { add_exercise: { step_index: 1, title: "اسکن بدن", instructions: "۱۰ دقیقه" } } }, ctx, deps);
    check("ویرایش قطعی پیش‌نویس: افزودن تمرین به مرحله دوم", upd.data.ok === true && countDraftExercises(upd.setDraft!.plan) === 3);
    draftStore = upd.setDraft ?? null;

    // ذخیره پیش‌نویس (همیشه draft)
    rpcCalls.length = 0;
    const saved = await runProTool("save_improvement_path_draft", { draft_id: draftStore!.draftId }, ctx, deps);
    const saveCall = rpcCalls.find((c) => c.name === "pro_save_counselor_path");
    check("ذخیره پیش‌نویس فقط با status=draft و بدون فعال‌سازی", saved.data.ok === true && saved.data.published === false && (saveCall?.args?.p_payload as Record<string, unknown>)?.status === "draft" && !rpcCalls.some((c) => c.name === "pro_set_counselor_path_status"));
    draftStore = saved.setDraft ?? null;

    // ویرایش پس از ذخیره و سپس انتشار: تغییرات ذخیره‌نشده باید پیش از فعال‌سازی ذخیره شوند
    draftStore = { ...draftStore!, plan: { ...draftStore!.plan, title: "برنامه آرامش و خواب (ویرایش‌شده)" }, status: "unsaved" };
    rpcCalls.length = 0;
    const pub = await runProTool("publish_improvement_path", { path_id: PATH1, draft_id: draftStore!.draftId }, ctx, deps);
    const reSaveIdx = rpcCalls.findIndex((c) => c.name === "pro_save_counselor_path");
    const pubIdx = rpcCalls.findIndex((c) => c.name === "pro_set_counselor_path_status");
    check("انتشار پیش‌نویس ویرایش‌شده: ابتدا ذخیره مجدد و سپس active", pub.data.ok === true && pub.data.published === true && currentPathStatus === "active" && pub.setDraft?.status === "published" && reSaveIdx >= 0 && pubIdx > reSaveIdx);

    // خطای AI و JSON نامعتبر پیش‌نویس قبلی را خراب نمی‌کند
    draftStore = { ...draftStore!, status: "unsaved" };
    const badAi = await runProTool("update_improvement_path_draft", { instruction: "مرحله اول را عوض کن" }, ctx, { ...deps, invokeAi: async () => ({ ok: true, text: "متن نامعتبر بدون JSON" }) });
    check("JSON نامعتبر از AI: خطای واضح و بدون جایگزینی پیش‌نویس", badAi.data.ok === false && !badAi.setDraft);
    const queuedAi = await runProTool("generate_improvement_path", { relationship_id: UUID1, prompt: "برنامه جدید" }, ctx, { ...deps, invokeAi: async () => ({ ok: false, queued: true, queueId: "q1", message: "در صف قرار گرفت" }) });
    check("پاسخ صف‌شده از AI به‌درستی مدیریت می‌شود", queuedAi.data.ok === false && queuedAi.data.reason === "queued");

    // بدون رضایت manage_paths طراحی برنامه رد می‌شود
    const noPathRpc: RpcFn = async <T,>(name: string) => {
      if (name === "pro_client_dossier") return { data: makeDossier({ scopes: { ...FULL_SCOPES, manage_paths: false } }) as unknown as T, error: null };
      return { data: null, error: "blocked" };
    };
    let aiCalled = false;
    const noPath = await runProTool("generate_improvement_path", { relationship_id: UUID1, prompt: "برنامه جدید" }, ctx, { ...deps, rpc: noPathRpc, invokeAi: async () => { aiCalled = true; return { ok: true, text: SAMPLE_PLAN_JSON }; } });
    check("بدون رضایت manage_paths: طراحی برنامه رد و AI صدا زده نمی‌شود", noPath.data.ok === false && !aiCalled);

    // شرح کارت تأیید برای عملیات حساس مشاور
    const desc = describeSensitiveMeta("publish_improvement_path", { title: "برنامه خواب", client_name: "علی", steps_count: 2, exercises_count: 3 });
    check("شرح کارت تأیید انتشار شامل نام مراجع و نتیجه مورد انتظار است", desc.lines.some((l) => l.includes("علی")) && Boolean(desc.expectedOutcome));
  }

  console.log("۸) توابع خالص پیش‌نویس مسیر (planDraft)");
  {
    const d = extractPlanDraft(`\`\`\`json\n${SAMPLE_PLAN_JSON}\n\`\`\``)!;
    check("استخراج JSON از میان code fence", d !== null && d.steps.length === 2);
    check("اعتبارسنجی پیش‌نویس معتبر", validatePlanDraft(d) === null);
    check("اعتبارسنجی عنوان کوتاه رد می‌شود", validatePlanDraft({ ...d, title: "ا" }) !== null);
    check("جابه‌جایی مراحل", moveDraftStep(d, 0, 1).steps[0].title === "تکنیک‌های آرام‌سازی");
    const patched = applyDraftPatch(d, { duration_days: 21, add_step: { title: "تثبیت" } });
    check("applyDraftPatch: تغییر مدت و افزودن مرحله", patched.plan.duration_days === 21 && patched.plan.steps.length === 3);
    const withTwoEx = applyDraftPatch(d, { add_exercise: { step_index: 0, title: "تمرین دوم", instructions: "توضیح" } }).plan;
    check("جابه‌جایی تمرین‌ها در یک مرحله", moveDraftExercise(withTwoEx, 0, 0, 1).steps[0].exercises[0].title === "تمرین دوم");
  }

  console.log(`\nنتیجه: ${passed} موفق، ${failed} ناموفق`);
  if (failed > 0) process.exit(1);
}

void main();
