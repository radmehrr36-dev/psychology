import { friendlyError, supabase } from "../lib/supabase";
import { isMissingBackend } from "../admin/backend";

export const PRO_MIGRATION_HINT =
  "این سرویس در حال حاضر پاسخ نمی‌دهد. لطفاً چند لحظه بعد دوباره تلاش کنید یا با پشتیبانی تماس بگیرید.";

export type RelationshipStatus =
  | "invited"
  | "requested_by_client"
  | "active"
  | "archived"
  | "disconnected"
  | "revoked"
  | "declined";

export type CounselorPathStatus = "draft" | "active" | "paused" | "completed" | "archived";
export type CounselorStepStatus = "locked" | "available" | "active" | "completed" | "archived";
export type EntryConditionType =
  | "none"
  | "previous_step_completed"
  | "required_exercises_completed"
  | "counselor_approval"
  | "date_reached";
export type CounselorExerciseType = "reflection" | "checklist" | "rating" | "practice" | "reading";
export type CounselorExerciseStatus = "pending" | "in_progress" | "completed" | "needs_revision" | "skipped" | "archived";
export type RecurrenceType = "none" | "daily" | "weekly";
export type SessionStatus = "requested" | "confirmed" | "completed" | "cancelled" | "no_show" | "rejected" | "alternative_proposed";
export type SessionMode = "online" | "in_person" | "phone";

export interface ConsentScopes {
  view_profile: boolean;
  view_tests: boolean;
  assign_tests: boolean;
  manage_paths: boolean;
  messaging: boolean;
  sessions: boolean;
  ai_summary: boolean;
}

export const DEFAULT_SCOPES: ConsentScopes = {
  view_profile: true,
  view_tests: true,
  assign_tests: true,
  manage_paths: true,
  messaging: true,
  sessions: true,
  ai_summary: false,
};

export const SCOPE_LABELS: Array<{ key: keyof ConsentScopes; label: string; hint: string }> = [
  { key: "view_profile", label: "مشاهده‌ی اطلاعات پایه‌ی حساب", hint: "نام نمایشی و آخرین وضعیت فعالیت" },
  { key: "view_tests", label: "مشاهده‌ی نتایج آزمون‌های معتبر", hint: "فقط گزارش‌های نمره و تفسیر؛ پاسخ‌های خام نمایش داده نمی‌شوند" },
  { key: "assign_tests", label: "اختصاص آزمون‌های روان‌شناختی", hint: "ارسال آزمون برای انجام در حساب کاربری شما" },
  { key: "manage_paths", label: "طراحی مسیر و تمرین‌های اختصاصی", hint: "ساخت مسیر مرحله‌بندی‌شده، تمرین‌ها و ثبت بازخورد" },
  { key: "messaging", label: "ارسال و دریافت پیام", hint: "گفت‌وگوی مستقیم بین مشاور و مراجع" },
  { key: "sessions", label: "مدیریت جلسات و نوبت‌دهی", hint: "زمان‌بندی، یادآوری و ثبت وضعیت جلسات" },
  { key: "ai_summary", label: "استفاده‌ی دستیار هوشمند مشاور از نتایج مجاز", hint: "فقط با این رضایت، دستیار متخصص می‌تواند نتایج آزمون‌های مجاز شما را (بدون نام) برای پیشنهاد برنامه بررسی کند؛ هر برنامه پیش از انتشار توسط مشاور تأیید می‌شود" },
];

export const REL_STATUS_LABEL: Record<RelationshipStatus, string> = {
  invited: "دعوت ارسال‌شده",
  requested_by_client: "درخواست مراجع",
  active: "فعال",
  archived: "بایگانی‌شده",
  disconnected: "قطع ارتباط",
  revoked: "لغو رضایت",
  declined: "ردشده",
};

export const PATH_STATUS_LABEL: Record<CounselorPathStatus, string> = {
  draft: "پیش‌نویس",
  active: "فعال",
  paused: "متوقف‌شده",
  completed: "تکمیل‌شده",
  archived: "بایگانی‌شده",
};

export const STEP_STATUS_LABEL: Record<CounselorStepStatus, string> = {
  locked: "قفل‌شده",
  available: "در دسترس",
  active: "مرحله‌ی فعلی",
  completed: "تکمیل‌شده",
  archived: "بایگانی‌شده",
};

export const ENTRY_CONDITION_LABEL: Record<EntryConditionType, string> = {
  none: "بدون شرط (آزاد)",
  previous_step_completed: "پس از تکمیل مرحله‌ی قبل",
  required_exercises_completed: "پس از انجام تمرین‌های الزامی قبل",
  counselor_approval: "بازشدن با تأیید مشاور",
  date_reached: "از تاریخ مشخص",
};

export const EX_TYPE_LABEL: Record<CounselorExerciseType, string> = {
  reflection: "تمرین نوشتاری",
  checklist: "چک‌لیست",
  rating: "خودارزیابی (امتیاز)",
  practice: "تمرین عملی",
  reading: "مطالعه / محتوای آموزشی",
};

export const EX_STATUS_LABEL: Record<CounselorExerciseStatus, string> = {
  pending: "در انتظار انجام",
  in_progress: "در حال انجام",
  completed: "تکمیل‌شده",
  needs_revision: "نیازمند بازنگری",
  skipped: "ردشده",
  archived: "بایگانی‌شده",
};

export const RECURRENCE_LABEL: Record<RecurrenceType, string> = {
  none: "یک‌بار",
  daily: "روزانه",
  weekly: "هفتگی",
};

export const SESSION_STATUS_LABEL: Record<SessionStatus, string> = {
  requested: "در انتظار تأیید",
  confirmed: "تأییدشده",
  completed: "برگزارشده",
  cancelled: "لغوشده",
  no_show: "عدم حضور",
  rejected: "ردشده",
  alternative_proposed: "زمان جایگزین پیشنهادشده",
};

export const SESSION_MODE_LABEL: Record<SessionMode, string> = {
  online: "آنلاین",
  in_person: "حضوری",
  phone: "تلفنی",
};

/** نگاشت دقیق روز هفته مطابق فرمول SQL در counselor_availability: 0=شنبه .. 6=جمعه */
export const WEEKDAYS_FA = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"] as const;

export const NOTE_CATEGORY_LABEL: Record<string, string> = {
  session: "گزارش جلسه",
  observation: "مشاهده‌ی بالینی",
  assessment: "ارزیابی",
  plan: "طرح درمان",
  general: "یادداشت عمومی",
};

export interface ProDashboardOverview {
  stats: {
    active_clients: number;
    new_clients_30d: number;
    active_paths: number;
    completed_exercises: number;
    pending_exercises: number;
    upcoming_sessions: number;
    pending_client_requests: number;
    pending_session_requests: number;
    unread_messages: number;
  };
  upcoming_sessions: Array<{
    id: string;
    relationship_id: string;
    client_label: string;
    client_name: string;
    title: string;
    session_mode: SessionMode;
    scheduled_at: string;
    duration_minutes: number;
    status: SessionStatus;
    meeting_url: string | null;
  }>;
  client_requests: Array<{
    id: string;
    display_label: string;
    client_name: string;
    invite_message: string | null;
    requested_scopes: ConsentScopes;
    created_at: string;
  }>;
  follow_ups: Array<{
    kind: "submission_review" | "unread_message" | "overdue_exercise";
    relationship_id: string;
    path_id?: string;
    exercise_id?: string;
    client_name: string;
    title: string;
    at: string;
  }>;
  recent_activities: Array<{
    kind: "path_event" | "test_completed";
    relationship_id: string;
    path_id?: string;
    client_name: string;
    summary: string;
    at: string;
  }>;
}

export interface ClientSummary {
  id: string;
  status: RelationshipStatus;
  initiated_by: string;
  display_label: string;
  tags: string[];
  connected_at: string | null;
  archived_at: string | null;
  disconnected_at: string | null;
  last_interaction_at: string | null;
  created_at: string;
  invite_code: string | null;
  consent_granted: boolean;
  scopes: ConsentScopes | null;
  client_name: string;
  client_avatar: string | null;
  client_last_seen: string | null;
  active_paths_count: number;
  completed_exercises_count: number;
  unread_messages_count: number;
  next_session_at: string | null;
}

export interface CounselorPathMetrics {
  steps_total: number;
  steps_completed: number;
  exercises_total: number;
  exercises_completed: number;
  exercises_skipped: number;
  exercises_needs_revision: number;
  exercises_remaining: number;
  required_total: number;
  required_completed: number;
  percent: number;
}

export interface CounselorPathSummary {
  id: string;
  relationship_id?: string;
  counselor_name?: string;
  title: string;
  description: string | null;
  goal: string | null;
  planned_steps_count?: number | null;
  active_step_id: string | null;
  status: CounselorPathStatus;
  started_at: string | null;
  paused_at?: string | null;
  completed_at: string | null;
  updated_at?: string;
  metrics: CounselorPathMetrics;
}

export interface CounselorExerciseSubmission {
  id: string;
  submission_date: string;
  status: string;
  response: { text?: string; checked?: number[]; rating?: number; done?: boolean };
  client_feedback: string | null;
  counselor_feedback: string | null;
  counselor_feedback_at: string | null;
  created_at: string;
}

export interface CounselorPathExercise {
  id: string;
  template_exercise_id?: string | null;
  title: string;
  description: string | null;
  instructions: string;
  exercise_type: CounselorExerciseType;
  content: { items?: string[]; min?: number; max?: number; low_label?: string; high_label?: string; prompt?: string; response_required?: boolean };
  duration_minutes: number | null;
  start_date: string | null;
  due_date: string | null;
  recurrence: RecurrenceType;
  attachment_title: string | null;
  attachment_url: string | null;
  library_item_type: "article" | "book" | "magazine" | "external" | null;
  library_item_slug: string | null;
  counselor_note: string | null;
  counselor_feedback: string | null;
  counselor_feedback_at: string | null;
  is_required: boolean;
  status: CounselorExerciseStatus;
  sort_order: number;
  submissions: CounselorExerciseSubmission[];
}

export interface CounselorPathStep {
  id: string;
  step_order: number;
  title: string;
  description: string | null;
  goal: string | null;
  entry_condition_type: EntryConditionType;
  entry_condition_note: string | null;
  unlock_date: string | null;
  status: CounselorStepStatus;
  unlocked_at?: string | null;
  completed_at?: string | null;
  exercises: CounselorPathExercise[];
}

export interface CounselorPathEvent {
  id: string;
  actor_kind: "psychologist" | "client" | "system";
  event_type: string;
  summary: string;
  created_at: string;
}

export interface PrivateNote {
  id: string;
  title: string | null;
  body: string;
  category: string;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface CounselorSessionRow {
  id: string;
  relationship_id: string;
  client_name?: string;
  counselor_name?: string;
  title: string;
  session_mode: SessionMode;
  scheduled_at: string;
  duration_minutes: number;
  status: SessionStatus;
  meeting_url: string | null;
  location_note: string | null;
  client_note: string | null;
  counselor_note?: string | null;
  cancel_reason: string | null;
  requested_by?: string;
  reminder_sent_at: string | null;
  created_at?: string;
}

export interface ClientDossier {
  relationship: {
    id: string;
    status: RelationshipStatus;
    display_label: string;
    initiated_by: string;
    invite_code: string | null;
    invite_message: string | null;
    tags: string[];
    connected_at: string | null;
    archived_at: string | null;
    disconnected_at: string | null;
    disconnect_reason: string | null;
    last_interaction_at: string | null;
    created_at: string;
  };
  client: {
    full_name: string;
    avatar_url: string | null;
    username: string | null;
    last_seen_at: string | null;
  };
  consent: {
    id: string;
    status: string;
    granted_at: string;
    consent_version: string;
    scopes: ConsentScopes;
  } | null;
  consent_history: Array<{
    id: string;
    status: string;
    granted_at: string;
    revoked_at: string | null;
    revoke_reason: string | null;
    scope_view_tests: boolean;
    scope_manage_paths: boolean;
  }>;
  paths: CounselorPathSummary[];
  sessions: CounselorSessionRow[];
  private_notes: PrivateNote[];
  unread_messages: number;
  activities: Array<{ id: string; path_id: string; actor_kind: string; event_type: string; summary: string; created_at: string }>;
  access_logs: Array<{ id: string; action: string; resource_type: string; created_at: string }>;
}

export interface TestAssignmentRow {
  id: string;
  test_id: string;
  test_slug: string;
  test_title: string;
  duration_minutes: number | null;
  note_for_client: string | null;
  due_date: string | null;
  status: "assigned" | "started" | "completed" | "cancelled";
  attempt_id: string | null;
  assigned_at: string;
  completed_at: string | null;
  attempt_status?: string | null;
  attempt_started_at?: string | null;
}

export interface AuthorizedTestResult {
  attempt_id: string;
  test_id: string;
  test_slug?: string;
  test_title: string;
  version_id: string | null;
  version_label: string;
  total_score: number;
  min_score: number | null;
  max_score: number | null;
  dimension_scores: Record<string, number>;
  interpretation: { label?: string; description?: string; dimension?: string };
  computed_at: string;
}

export interface ClientProgressReport {
  period_days: number;
  exercise_participation: {
    total_assigned: number;
    completed_total: number;
    remaining_total: number;
    skipped_total: number;
    steps_completed: number;
    steps_total: number;
    submissions_current_period: number;
    submissions_previous_period: number;
    paths: Array<{ id: string; title: string; status: CounselorPathStatus; metrics: CounselorPathMetrics }>;
  } | null;
  test_results: AuthorizedTestResult[] | null;
  self_reports: Array<{
    id: string;
    exercise_id: string;
    exercise_title: string;
    exercise_type: CounselorExerciseType;
    path_title: string;
    submission_date: string;
    status: string;
    response: { text?: string; checked?: number[]; rating?: number; done?: boolean };
    client_feedback: string | null;
    counselor_feedback: string | null;
    counselor_feedback_at: string | null;
    created_at: string;
  }>;
  counselor_reports: Array<{ id: string; title: string | null; body: string; category: string; created_at: string }>;
}

export interface AvailabilitySlot {
  id: string;
  weekday: number | null;
  specific_date: string | null;
  start_time: string;
  end_time: string;
  slot_minutes: number;
  session_mode: SessionMode;
  location_note: string | null;
  is_blocked: boolean;
  is_active: boolean;
}

export interface CounselorMessage {
  id: string;
  relationship_id: string;
  sender_user_id: string;
  sender_kind: "psychologist" | "client" | "system";
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface ClientCareOverview {
  invitations: Array<{
    id: string;
    invite_code: string | null;
    psychologist_id: string;
    counselor_name: string;
    counselor_title: string | null;
    counselor_avatar: string | null;
    invite_message: string | null;
    requested_scopes: ConsentScopes;
    created_at: string;
  }>;
  relationships: Array<{
    id: string;
    status: RelationshipStatus;
    psychologist_id: string;
    counselor_name: string;
    counselor_title: string | null;
    counselor_avatar: string | null;
    specialties: string[];
    connected_at: string | null;
    disconnected_at: string | null;
    created_at: string;
    consent: { id: string; granted_at: string; scopes: ConsentScopes } | null;
    unread_messages: number;
  }>;
  paths: CounselorPathSummary[];
  assigned_tests: Array<{
    id: string;
    relationship_id: string;
    counselor_name: string;
    test_id: string;
    slug: string;
    title: string;
    duration_minutes: number | null;
    note_for_client: string | null;
    due_date: string | null;
    status: "assigned" | "started" | "completed" | "cancelled";
    attempt_id: string | null;
    assigned_at: string;
    completed_at: string | null;
  }>;
  sessions: CounselorSessionRow[];
  reminders: Array<{ id: string; session_id: string; message: string; created_at: string; read_at: string | null }>;
  access_logs: Array<{ id: string; counselor_name: string | null; action: string; resource_type: string; created_at: string }>;
}

/**
 * قراردادهای معماری آینده (مراکز مشاوره و دستیار هوشمند مشاور) —
 * در این مرحله پنل کامل آن‌ها ساخته نمی‌شود اما مرز داده و مجوز برای توسعه‌ی بعدی آماده است.
 */
export interface CenterReadinessContext {
  centerId: string | null;
  staffRole: "owner" | "manager" | "coordinator" | "psychologist" | "staff" | null;
  canAssignClients: boolean;
  canViewCenterCalendar: boolean;
}

export interface CounselorAiDraftProposal {
  id: string;
  relationshipId: string;
  draftType: "dossier_summary" | "exercise_reminder" | "progress_report" | "path_proposal";
  requiresCounselorApproval: true;
  status: "draft" | "approved" | "discarded";
  approvedAt: string | null;
  content: Record<string, unknown>;
}

export function proError(e: unknown): string {
  if (isMissingBackend(e)) return PRO_MIGRATION_HINT;
  const msg = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "";
  if (/[\u0600-\u06FF]/.test(msg)) return msg;
  if (/duplicate key|unique/i.test(msg)) return "این مقدار تکراری است.";
  if (/row-level security|permission denied/i.test(msg)) return "شما مجوز انجام این عملیات را ندارید.";
  return friendlyError(e);
}

export async function proRpc<T>(name: string, args?: Record<string, unknown>): Promise<{ data: T | null; error: string | null; missing?: boolean }> {
  if (!supabase) return { data: null, error: "اتصال به پایگاه داده برقرار نیست." };
  const { data, error } = await supabase.rpc(name, args);
  if (error) return { data: null, error: proError(error), missing: isMissingBackend(error) };
  return { data: data as T, error: null };
}

export const faNum = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined ? "—" : Number(n).toLocaleString("fa-IR", { maximumFractionDigits: digits });

export const dateFa = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString("fa-IR", { year: "numeric", month: "long", day: "numeric" }) : "—";

export const dateTimeFa = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString("fa-IR", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
