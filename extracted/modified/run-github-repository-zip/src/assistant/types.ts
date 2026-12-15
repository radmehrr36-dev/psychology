import type { Lang } from "../lib/locales";
import type { ConsentScopes, CounselorExerciseType, CounselorPathStatus, RelationshipStatus, SessionMode, SessionStatus } from "../pro/api";

/** نقش مؤثر در دستیار سراسری. مدیران و پشتیبان‌ها سیاست مستقل دارند (none). */
export type AssistantRole = "guest" | "user" | "psychologist";
export type ResolvedAssistantRole = AssistantRole | "none";

/** نقش‌های شناخته‌شده در Semantic Registry (شامل نقش‌های خارج از دستیار برای حفظ کامل نقشه سایت) */
export type RegistryRole = AssistantRole | "support_specialist" | "admin";

export type ActionSensitivity = "public" | "low" | "medium" | "high";
export type ActionCategory = "deterministic" | "ai" | "mutation";

export type ActionErrorKind =
  | "network"
  | "auth"
  | "permission"
  | "not_found"
  | "duplicate"
  | "ambiguous"
  | "timeout"
  | "ai_error"
  | "storage"
  | "rpc"
  | "validation"
  | "cancelled"
  | "unknown";

/** مراجع فعال در زمینه‌ی دستیار مشاور (فقط اطلاعات پایه‌ی مجاز؛ بدون یادداشت خصوصی یا نمرات خام) */
export interface SelectedClientContext {
  relationshipId: string;
  name: string;
  status: RelationshipStatus;
  scopes: ConsentScopes | null;
  /** route = از آدرس پرونده فعلی استخراج شده و با خروج از پرونده پاک می‌شود؛ manual = انتخاب صریح مشاور در چت */
  source: "route" | "manual";
}

/** زمینه‌ی هوشمند و کم‌حجم صفحه‌ی فعلی */
export interface PageContext {
  role: AssistantRole;
  route: string;
  search: string;
  pageId: string | null;
  pageTitle: string | null;
  pageTitleEn: string | null;
  activeSection: string | null;
  activeControl: string | null;
  routeParams: Record<string, string>;
  selectedClient: SelectedClientContext | null;
  sessionId: string | null;
  pathId: string | null;
  activeOperation: string | null;
  capabilities: string[];
  lang: Lang;
  /** فقط برای نقش psychologist: وضعیت تأیید صلاحیت حرفه‌ای (null = در حال بررسی) */
  proVerified: boolean | null;
}

/* ───────── پیش‌نویس مسیر بهبود مشاور (مشترک بین چت و ProAssistant) ───────── */
export interface DraftExercise {
  title: string;
  instructions: string;
  rationale: string;
  exercise_type: CounselorExerciseType;
  duration_minutes: number | null;
  is_required: boolean;
}

export interface DraftStep {
  title: string;
  goal: string;
  description: string;
  exercises: DraftExercise[];
}

export interface DraftPlan {
  title: string;
  goal: string;
  description: string;
  duration_days: number;
  tracking_indicators: string[];
  steps: DraftStep[];
}

export type DraftLifecycleStatus = "unsaved" | "saving" | "saved_draft" | "published" | "error";

export interface PathDraftState {
  draftId: string;
  relationshipId: string;
  clientName: string;
  plan: DraftPlan;
  savedPathId: string | null;
  status: DraftLifecycleStatus;
  error?: string;
  aiUsedTests?: boolean;
  aiPrompt?: string;
  updatedAt: string;
}

/* ───────── کارت‌های پاسخ در چت (سازگار با ساختار قبلی) ───────── */
export interface CardAction {
  label: string;
  tool: string;
  args: Record<string, unknown>;
  variant?: "primary" | "secondary" | "danger";
}

export interface CardItem {
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: "ok" | "info" | "warn" | "danger" | "neutral";
  meta?: string[];
  to?: string;
  toLabel?: string;
  actions?: CardAction[];
}

export interface DossierSummaryCard {
  kind: "dossier_summary";
  relationshipId: string;
  clientName: string;
  status: RelationshipStatus;
  connectedAt: string | null;
  lastInteractionAt: string | null;
  consentGranted: boolean;
  scopes: ConsentScopes | null;
  stats: {
    activePaths: number;
    draftPaths: number;
    upcomingSessions: number;
    unreadMessages: number;
    recentActivities: number;
  };
  nextSession: {
    id: string;
    title: string;
    scheduledAt: string;
    mode: SessionMode;
    status: SessionStatus;
  } | null;
  paths: Array<{
    id: string;
    title: string;
    status: CounselorPathStatus;
    percent: number;
    exercisesCompleted: number;
    exercisesTotal: number;
  }>;
  dossierUrl: string;
}

export interface ClientPickerCard {
  kind: "client_picker";
  title: string;
  prompt: string;
  /** عملیات اختیاری که پس از انتخاب مراجع به‌جای صرف انتخاب اجرا می‌شود */
  followUpTool?: string;
  followUpArgs?: Record<string, unknown>;
  items: Array<{
    relationshipId: string;
    name: string;
    status: RelationshipStatus;
    subtitle?: string;
  }>;
}

export interface PathDraftCardData {
  kind: "path_draft";
  draftId: string;
  /** تصویر لحظه‌ای اولیه برای نمایش در تاریخچه؛ در نشست فعال از activeDraft خوانده می‌شود */
  snapshot: PathDraftState;
}

export interface SessionAltFormCard {
  kind: "session_alt_form";
  sessionId: string;
  clientName: string;
  sessionTitle: string;
  currentScheduledAt: string;
}

export type Card =
  | { kind: "list"; title: string; items: CardItem[]; empty?: string; footerNote?: string }
  | { kind: "info"; text: string; tone?: "neutral" | "ok" | "warn" | "error"; actions?: CardAction[]; to?: string; toLabel?: string }
  | DossierSummaryCard
  | ClientPickerCard
  | PathDraftCardData
  | SessionAltFormCard;

export interface ToolOutput {
  /** خلاصه‌ی فشرده و بدون داده‌ی غیرمجاز برای مدل */
  data: Record<string, unknown>;
  card?: Card;
  /** متن توضیحی اختیاری که همراه کارت نمایش داده می‌شود */
  message?: string;
  navigate?: string;
  navigateLabel?: string;
  /** شناسه معنایی بخش یا کنترل برای اسکرول/فوکوس پس از ناوبری */
  focusSectionId?: string;
  focusControlId?: string;
  /** به‌روزرسانی مراجع فعال در Provider */
  selectClient?: SelectedClientContext;
  clearClient?: boolean;
  /** ثبت یا به‌روزرسانی پیش‌نویس مسیر فعال */
  setDraft?: PathDraftState;
  /** ثبت شناسه‌ی جلسه‌ی اخیر در Context */
  setSessionId?: string | null;
  /** در صورتی که ابزار خودش نیازمند تأیید تکمیلی باشد (مثلاً پس از رفع ابهام) */
  requestConfirm?: {
    tool: string;
    args: Record<string, unknown>;
  };
}

export interface ConfirmInfo {
  tool: string;
  args: Record<string, unknown>;
  title?: string;
  lines: string[];
  expectedOutcome?: string;
  danger?: boolean;
  state: "pending" | "done" | "rejected" | "error";
  busy?: boolean;
  fromModel: boolean;
  idempotencyKey?: string;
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

export type SearchKind = "test" | "book" | "article" | "magazine";

export type RpcFn = <T>(
  name: string,
  args?: Record<string, unknown>
) => Promise<{ data: T | null; error: string | null; missing?: boolean }>;
