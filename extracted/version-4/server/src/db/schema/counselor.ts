import { boolean, index, int, json, mysqlTable, smallint, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, day, clock, pk, stamp, str, uid, updatedAt, users } from "./core.js";
import { testAttempts, tests } from "./tests.js";

export const DEFAULT_SCOPES = {
  view_profile: true, view_tests: true, assign_tests: true, manage_paths: true,
  messaging: true, sessions: true, ai_summary: false,
} as const;

/* ═══════════ متخصص، مدارک و مراکز ═══════════ */

export const psychologists = mysqlTable("psychologists", {
  id: pk(),
  userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
  displayName: str("display_name", 160).notNull(),
  title: str("title", 160),
  bio: text("bio"),
  avatarUrl: text("avatar_url"),
  credentialsSummary: text("credentials_summary"),
  specialties: json("specialties").$type<string[]>().notNull().default([]),
  yearsExperience: int("years_experience"),
  consultationModes: json("consultation_modes").$type<string[]>().notNull().default(["online"]),
  acceptingClients: boolean("accepting_clients").notNull().default(true),
  approaches: json("approaches").$type<string[]>().notNull().$defaultFn(() => []),
  education: text("education"),
  licenseNumber: str("license_number", 80),
  languages: json("languages").$type<string[]>().notNull().$defaultFn(() => ["فارسی"]),
  city: str("city", 120),
  centerId: uid("center_id"),
  verificationStatus: str("verification_status", 24).notNull().default("pending"),
  isActive: boolean("is_active").notNull().default(false),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("psych_user_uq").on(t.userId), index("psych_public_idx").on(t.isActive, t.verificationStatus)]);

export const psychologistApplications = mysqlTable("psychologist_applications", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  fullName: str("full_name", 120).notNull(),
  title: str("title", 120).notNull(),
  licenseNumber: str("license_number", 80),
  degree: str("degree", 160),
  specialties: json("specialties").$type<string[]>().notNull().default([]),
  yearsExperience: int("years_experience"),
  bio: text("bio"),
  status: str("status", 24).notNull().default("pending"),
  reviewNote: text("review_note"),
  reviewedBy: uid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: stamp("reviewed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("application_user_idx").on(t.userId, t.status)]);

export const psychologistDocuments = mysqlTable("psychologist_documents", {
  id: pk(),
  psychologistId: uid("psychologist_id").references(() => psychologists.id, { onDelete: "cascade" }),
  applicationId: uid("application_id").references(() => psychologistApplications.id, { onDelete: "cascade" }),
  uploadedBy: uid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  bucket: str("bucket", 40).notNull().default("private-documents"),
  storagePath: str("storage_path", 400).notNull(),
  kind: str("kind", 40).notNull().default("license"),
  status: str("status", 24).notNull().default("pending"),
  reviewedBy: uid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: stamp("reviewed_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("doc_path_uq").on(t.bucket, t.storagePath), index("doc_psych_idx").on(t.psychologistId)]);

export const counselingCenters = mysqlTable("counseling_centers", {
  id: pk(),
  slug: str("slug", 120).notNull(),
  name: str("name", 160).notNull(),
  description: text("description"),
  settings: json("settings").$type<Record<string, unknown>>().notNull().default({}),
  isActive: boolean("is_active").notNull().default(false),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("center_slug_uq").on(t.slug)]);

export const centerMemberships = mysqlTable("center_memberships", {
  id: pk(),
  centerId: uid("center_id").notNull().references(() => counselingCenters.id, { onDelete: "cascade" }),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  staffRole: str("staff_role", 24).notNull().default("staff"),
  permissions: json("permissions").$type<Record<string, unknown>>().notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("membership_uq").on(t.centerId, t.userId)]);

export const centerServices = mysqlTable("center_services", {
  id: pk(),
  centerId: uid("center_id").references(() => counselingCenters.id, { onDelete: "cascade" }),
  psychologistId: uid("psychologist_id").references(() => psychologists.id, { onDelete: "cascade" }),
  title: str("title", 160).notNull(),
  serviceType: str("service_type", 24).notNull().default("session"),
  durationMinutes: int("duration_minutes"),
  priceIrr: int("price_irr"),
  isActive: boolean("is_active").notNull().default(false),
  metadata: json("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ═══════════ ارتباط مشاور و مراجع + رضایت ═══════════ */

export const psychologistClients = mysqlTable("psychologist_clients", {
  id: pk(),
  psychologistId: uid("psychologist_id").notNull().references(() => psychologists.id, { onDelete: "restrict" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  clientUserId: uid("client_user_id").references(() => users.id, { onDelete: "restrict" }),
  centerId: uid("center_id").references(() => counselingCenters.id, { onDelete: "set null" }),
  assignedBy: uid("assigned_by").references(() => users.id, { onDelete: "set null" }),
  displayLabel: str("display_label", 120).notNull(),
  inviteIdentifier: str("invite_identifier", 191),
  inviteCode: str("invite_code", 32),
  inviteMessage: text("invite_message"),
  initiatedBy: str("initiated_by", 24).notNull().default("psychologist"),
  status: str("status", 32).notNull().default("invited"),
  requestedScopes: json("requested_scopes").$type<Record<string, boolean>>().notNull().default({ ...DEFAULT_SCOPES }),
  tags: json("tags").$type<string[]>().notNull().default([]),
  connectedAt: stamp("connected_at"),
  archivedAt: stamp("archived_at"),
  disconnectedAt: stamp("disconnected_at"),
  disconnectedBy: uid("disconnected_by").references(() => users.id, { onDelete: "set null" }),
  disconnectReason: text("disconnect_reason"),
  lastInteractionAt: stamp("last_interaction_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("relationship_invite_uq").on(t.inviteCode),
  index("rel_psych_idx").on(t.psychologistUserId, t.status),
  index("rel_client_idx").on(t.clientUserId, t.status),
]);

export const clientConsents = mysqlTable("client_consents", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "restrict" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  status: str("status", 16).notNull().default("granted"),
  scopeViewProfile: boolean("scope_view_profile").notNull().default(true),
  scopeViewTests: boolean("scope_view_tests").notNull().default(false),
  scopeAssignTests: boolean("scope_assign_tests").notNull().default(true),
  scopeManagePaths: boolean("scope_manage_paths").notNull().default(true),
  scopeMessaging: boolean("scope_messaging").notNull().default(true),
  scopeSessions: boolean("scope_sessions").notNull().default(true),
  scopeAiSummary: boolean("scope_ai_summary").notNull().default(false),
  consentVersion: str("consent_version", 16).notNull().default("v1"),
  grantedAt: stamp("granted_at").notNull().$defaultFn(() => new Date()),
  revokedAt: stamp("revoked_at"),
  revokeReason: text("revoke_reason"),
  createdAt: createdAt(),
}, (t) => [index("consent_rel_idx").on(t.relationshipId, t.status), index("consent_client_idx").on(t.clientUserId, t.status)]);

export const counselorAccessLogs = mysqlTable("counselor_access_logs", {
  id: pk(),
  relationshipId: uid("relationship_id").references(() => psychologistClients.id, { onDelete: "set null" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientUserId: uid("client_user_id").references(() => users.id, { onDelete: "cascade" }),
  actorUserId: uid("actor_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  action: str("action", 80).notNull(),
  resourceType: str("resource_type", 80).notNull(),
  resourceId: str("resource_id", 191),
  metadata: json("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [index("access_rel_idx").on(t.relationshipId, t.createdAt)]);

/* ═══════════ مسیرهای اختصاصی مشاور ═══════════ */

export const counselorPaths = mysqlTable("counselor_paths", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "restrict" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  centerId: uid("center_id").references(() => counselingCenters.id, { onDelete: "set null" }),
  title: str("title", 180).notNull(),
  description: text("description"),
  goal: text("goal"),
  plannedStepsCount: int("planned_steps_count"),
  activeStepId: uid("active_step_id"),
  status: str("status", 24).notNull().default("draft"),
  startedAt: stamp("started_at"),
  pausedAt: stamp("paused_at"),
  completedAt: stamp("completed_at"),
  archivedAt: stamp("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("cpath_rel_idx").on(t.relationshipId, t.status), index("cpath_client_idx").on(t.clientUserId, t.status)]);

export const counselorPathSteps = mysqlTable("counselor_path_steps", {
  id: pk(),
  pathId: uid("path_id").notNull().references(() => counselorPaths.id, { onDelete: "cascade" }),
  stepOrder: int("step_order").notNull().default(0),
  title: str("title", 180).notNull(),
  description: text("description"),
  goal: text("goal"),
  entryConditionType: str("entry_condition_type", 40).notNull().default("none"),
  entryConditionNote: text("entry_condition_note"),
  unlockDate: day("unlock_date"),
  status: str("status", 24).notNull().default("locked"),
  unlockedAt: stamp("unlocked_at"),
  completedAt: stamp("completed_at"),
  archivedAt: stamp("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("cstep_path_idx").on(t.pathId, t.stepOrder)]);

export const counselorPathExercises = mysqlTable("counselor_path_exercises", {
  id: pk(),
  pathId: uid("path_id").notNull().references(() => counselorPaths.id, { onDelete: "cascade" }),
  stepId: uid("step_id").notNull().references(() => counselorPathSteps.id, { onDelete: "cascade" }),
  templateExerciseId: uid("template_exercise_id"),
  title: str("title", 180).notNull(),
  description: text("description"),
  instructions: text("instructions").notNull(),
  exerciseType: str("exercise_type", 24).notNull().default("reflection"),
  content: json("content").$type<Record<string, unknown>>().notNull().default({}),
  durationMinutes: int("duration_minutes"),
  startDate: day("start_date"),
  dueDate: day("due_date"),
  recurrence: str("recurrence", 16).notNull().default("none"),
  attachmentTitle: str("attachment_title", 200),
  attachmentUrl: str("attachment_url", 500),
  libraryItemType: str("library_item_type", 24),
  libraryItemSlug: str("library_item_slug", 120),
  counselorNote: text("counselor_note"),
  counselorFeedback: text("counselor_feedback"),
  counselorFeedbackAt: stamp("counselor_feedback_at"),
  isRequired: boolean("is_required").notNull().default(true),
  status: str("status", 24).notNull().default("pending"),
  sortOrder: int("sort_order").notNull().default(0),
  archivedAt: stamp("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("cex_step_idx").on(t.stepId, t.sortOrder), index("cex_path_idx").on(t.pathId, t.status)]);

export const counselorExerciseSubmissions = mysqlTable("counselor_exercise_submissions", {
  id: pk(),
  exerciseId: uid("exercise_id").notNull().references(() => counselorPathExercises.id, { onDelete: "cascade" }),
  pathId: uid("path_id").notNull().references(() => counselorPaths.id, { onDelete: "cascade" }),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "cascade" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  submissionDate: day("submission_date").notNull(),
  status: str("status", 24).notNull().default("submitted"),
  response: json("response").$type<Record<string, unknown>>().notNull().default({}),
  clientFeedback: text("client_feedback"),
  counselorFeedback: text("counselor_feedback"),
  counselorFeedbackAt: stamp("counselor_feedback_at"),
  counselorFeedbackBy: uid("counselor_feedback_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("submission_ex_idx").on(t.exerciseId, t.submissionDate), index("submission_rel_idx").on(t.relationshipId, t.createdAt)]);

export const counselorPathEvents = mysqlTable("counselor_path_events", {
  id: pk(),
  pathId: uid("path_id").notNull().references(() => counselorPaths.id, { onDelete: "cascade" }),
  actorUserId: uid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  actorKind: str("actor_kind", 24).notNull().default("system"),
  eventType: str("event_type", 60).notNull(),
  summary: str("summary", 500).notNull(),
  metadata: json("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [index("cevent_path_idx").on(t.pathId, t.createdAt)]);

export const counselorPrivateNotes = mysqlTable("counselor_private_notes", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "cascade" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: str("title", 180),
  body: text("body").notNull(),
  category: str("category", 32).notNull().default("general"),
  isPinned: boolean("is_pinned").notNull().default(false),
  archivedAt: stamp("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("note_rel_idx").on(t.relationshipId, t.isPinned)]);

export const counselorTestAssignments = mysqlTable("counselor_test_assignments", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "cascade" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  testId: uid("test_id").notNull().references(() => tests.id, { onDelete: "cascade" }),
  attemptId: uid("attempt_id").references(() => testAttempts.id, { onDelete: "set null" }),
  noteForClient: text("note_for_client"),
  dueDate: day("due_date"),
  status: str("status", 24).notNull().default("assigned"),
  assignedAt: stamp("assigned_at").notNull().$defaultFn(() => new Date()),
  completedAt: stamp("completed_at"),
  updatedAt: updatedAt(),
}, (t) => [index("assign_rel_idx").on(t.relationshipId, t.status), index("assign_client_idx").on(t.clientUserId, t.status)]);

/* ═══════════ جلسات، دسترس‌پذیری، پیام و امتیاز ═══════════ */

export const counselorAvailability = mysqlTable("counselor_availability", {
  id: pk(),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  psychologistId: uid("psychologist_id").notNull().references(() => psychologists.id, { onDelete: "cascade" }),
  centerId: uid("center_id").references(() => counselingCenters.id, { onDelete: "set null" }),
  weekday: smallint("weekday"),
  specificDate: day("specific_date"),
  startTime: clock("start_time").notNull(),
  endTime: clock("end_time").notNull(),
  slotMinutes: int("slot_minutes").notNull().default(50),
  sessionMode: str("session_mode", 24).notNull().default("online"),
  locationNote: str("location_note", 300),
  isBlocked: boolean("is_blocked").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("avail_psych_idx").on(t.psychologistUserId, t.isActive)]);

export const counselorSessions = mysqlTable("counselor_sessions", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "restrict" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  centerId: uid("center_id").references(() => counselingCenters.id, { onDelete: "set null" }),
  serviceId: uid("service_id").references(() => centerServices.id, { onDelete: "set null" }),
  orderRef: str("order_ref", 80),
  title: str("title", 160).notNull(),
  sessionMode: str("session_mode", 24).notNull().default("online"),
  scheduledAt: stamp("scheduled_at").notNull(),
  durationMinutes: int("duration_minutes").notNull().default(50),
  endsAt: stamp("ends_at").notNull(),
  status: str("status", 32).notNull().default("requested"),
  meetingUrl: str("meeting_url", 500),
  locationNote: str("location_note", 300),
  clientNote: text("client_note"),
  counselorNote: text("counselor_note"),
  cancelReason: text("cancel_reason"),
  cancelledBy: uid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
  requestedBy: str("requested_by", 24).notNull().default("client"),
  proposedAlternativeAt: stamp("proposed_alternative_at"),
  proposedAlternativeBy: uid("proposed_alternative_by").references(() => users.id, { onDelete: "set null" }),
  proposedAlternativeNote: str("proposed_alternative_note", 300),
  reminderSentAt: stamp("reminder_sent_at"),
  joinInfo: text("join_info"),
  contactInfo: text("contact_info"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("session_psych_time_idx").on(t.psychologistUserId, t.scheduledAt),
  index("session_client_time_idx").on(t.clientUserId, t.scheduledAt),
  index("session_rel_idx").on(t.relationshipId, t.status),
  index("session_overlap_idx").on(t.psychologistUserId, t.status, t.scheduledAt, t.endsAt),
]);

export const counselorSessionReminders = mysqlTable("counselor_session_reminders", {
  id: pk(),
  sessionId: uid("session_id").notNull().references(() => counselorSessions.id, { onDelete: "cascade" }),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "cascade" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  message: str("message", 500).notNull(),
  channel: str("channel", 24).notNull().default("in_app"),
  readAt: stamp("read_at"),
  createdAt: createdAt(),
}, (t) => [index("reminder_client_idx").on(t.clientUserId, t.readAt)]);

export const counselorMessages = mysqlTable("counselor_messages", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "cascade" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientUserId: uid("client_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  senderUserId: uid("sender_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  senderKind: str("sender_kind", 24).notNull(),
  body: text("body").notNull(),
  attachmentUrl: str("attachment_url", 500),
  attachmentTitle: str("attachment_title", 200),
  attachmentMime: str("attachment_mime", 120),
  attachmentKind: str("attachment_kind", 24),
  attachmentPath: str("attachment_path", 500),
  deliveredAt: stamp("delivered_at"),
  attachmentSize: int("attachment_size"),
  readAt: stamp("read_at"),
  createdAt: createdAt(),
}, (t) => [index("cmsg_rel_idx").on(t.relationshipId, t.createdAt), index("cmsg_unread_idx").on(t.relationshipId, t.readAt)]);

export const counselorAiDrafts = mysqlTable("counselor_ai_drafts", {
  id: pk(),
  relationshipId: uid("relationship_id").notNull().references(() => psychologistClients.id, { onDelete: "cascade" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  draftType: str("draft_type", 40).notNull(),
  status: str("status", 24).notNull().default("draft"),
  content: json("content").$type<Record<string, unknown>>().notNull().default({}),
  approvedAt: stamp("approved_at"),
  createdAt: createdAt(),
});

export const sessionRatings = mysqlTable("session_ratings", {
  id: pk(),
  sessionId: uid("session_id").notNull().references(() => counselorSessions.id, { onDelete: "cascade" }),
  raterUserId: uid("rater_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  psychologistUserId: uid("psychologist_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  rating: smallint("rating").notNull(),
  comment: text("comment"),
  isVisible: boolean("is_visible").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("rating_session_uq").on(t.sessionId), index("rating_psych_idx").on(t.psychologistUserId, t.isVisible)]);

export { varchar };
