import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";

const all = (...parts: Array<SQL | undefined>): SQL => and(...parts) as SQL;
import { db } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { accountUsable, can, isAdmin, type Actor } from "../../core/permissions.js";

/**
 * ═══ جایگزین کامل RLS ═══
 * هر جدول یک سیاست صریح دارد. هیچ جدولی بدون سیاست قابل خواندن یا نوشتن نیست (Deny by default).
 * نتیجه‌ی هر سیاست یک شرط SQL است که به کوئری تزریق می‌شود؛ بنابراین کاربر نمی‌تواند
 * با دستکاری فیلترها به ردیف‌های دیگران دسترسی پیدا کند.
 */

export type ScopeResult = SQL | boolean | undefined;
export type Scope = (ctx: PolicyCtx) => ScopeResult | Promise<ScopeResult>;

export interface PolicyCtx {
  actor: Actor;
  /** شناسه‌های ردیف‌های هدف برای عملیات نوشتن (پیش‌بارگذاری‌شده) */
  rowIds?: string[];
}

export interface TablePolicy {
  read?: Scope;
  insert?: Scope;
  update?: Scope;
  delete?: Scope;
  /** ستون مالکیت که هنگام insert به‌صورت خودکار از نشست پر می‌شود */
  ownerColumn?: string;
  /** ستون‌هایی که کلاینت هرگز نمی‌تواند بنویسد */
  protectedColumns?: string[];
  /** ستون‌هایی که هرگز به کلاینت برگردانده نمی‌شوند */
  hiddenColumns?: string[];
  /** رویداد بلادرنگ پس از تغییر */
  realtime?: { event: string; room: (row: Record<string, unknown>) => { kind: "user" | "counselor" | "support" | "admin"; id: string }[] };
}

const deny: Scope = () => false;
const adminOnly: Scope = ({ actor }) => isAdmin(actor);
const authenticated: Scope = ({ actor }) => accountUsable(actor);
/** مالکیت دقیق؛ نقش مدیریتی به‌خودی‌خود اجازه‌ی خواندن داده‌ی شخصی دیگران را نمی‌دهد */
const own = (column: any): Scope =>
  ({ actor }) => (actor.id ? eq(column, actor.id) : false);

const publishedOr = (statusCol: any, extra?: SQL, resource?: string): Scope =>
  ({ actor }) => {
    const pub = extra ? all(eq(statusCol, "published"), extra) : eq(statusCol, "published");
    if (resource ? can(actor, resource, "read") : isAdmin(actor)) return true;
    return pub as SQL;
  };

/** دسترسی مشاور/مراجع به یک ارتباط معتبر */
async function relationshipParties(relationshipIds: string[], actor: Actor): Promise<SQL | false> {
  if (!actor.id) return false;
  if (relationshipIds.length === 0) return false;
  return all(
    inArray(S.psychologistClients.id, relationshipIds),
    or(eq(S.psychologistClients.psychologistUserId, actor.id), eq(S.psychologistClients.clientUserId, actor.id))
  );
}

/** زیرکوئری: ارتباط‌هایی که کاربر طرف آن است */
const myRelationships = (actor: Actor) =>
  db.select({ id: S.psychologistClients.id }).from(S.psychologistClients)
    .where(or(eq(S.psychologistClients.psychologistUserId, actor.id), eq(S.psychologistClients.clientUserId, actor.id)));

const counselorOnly: Scope = ({ actor }) => actor.accountKind === "psychologist" && accountUsable(actor);
const counselorOwn = (col: any): Scope => ({ actor }) => (counselorOnly({ actor }) ? eq(col, actor.id) : false);
const clientOnly: Scope = ({ actor }) => actor.accountKind === "user" && accountUsable(actor);

const partyOfRelationship = (col: any): Scope =>
  ({ actor }) => (actor.id ? inArray(col, myRelationships(actor)) : false);

export const POLICIES: Record<string, TablePolicy> = {
  /* ─────────── هویت و حساب ─────────── */
  users: {
    read: ({ actor }) => (can(actor, "users", "read") ? true : actor.id ? eq(S.users.id, actor.id) : false),
    update: ({ actor }) => (can(actor, "users", "write") ? true : actor.id ? eq(S.users.id, actor.id) : false),
    protectedColumns: ["role", "account_status", "account_kind", "password_hash", "email_verified_at", "phone_verified_at", "contact_verified_at", "email_normalized", "phone_normalized", "username_normalized"],
    hiddenColumns: ["password_hash"],
    ownerColumn: undefined,
  },
  role_permissions: {
    read: ({ actor }) => (isAdmin(actor) ? true : actor.role ? eq(S.rolePermissions.role, actor.role) : false),
    insert: ({ actor }) => actor.role === "super_admin",
    update: ({ actor }) => actor.role === "super_admin",
    delete: ({ actor }) => actor.role === "super_admin",
  },
  audit_logs: { read: adminOnly },
  admin_invites: { read: adminOnly },
  user_notes: { read: adminOnly, insert: adminOnly, delete: adminOnly },
  admin_preferences: {
    read: own(S.adminPreferences.userId),
    insert: own(S.adminPreferences.userId),
    update: own(S.adminPreferences.userId),
    delete: own(S.adminPreferences.userId),
    ownerColumn: "user_id",
  },
  admin_notification_reads: {
    read: own(S.adminNotificationReads.userId),
    insert: own(S.adminNotificationReads.userId),
    delete: own(S.adminNotificationReads.userId),
    ownerColumn: "user_id",
  },
  user_activity_days: { read: own(S.userActivityDays.userId) },
  sessions: { read: deny, insert: deny, update: deny, delete: deny, hiddenColumns: ["token_hash", "csrf_token"] },
  auth_otps: { read: deny, insert: deny, update: deny, delete: deny },
  auth_rate_events: { read: deny },
  user_identities: { read: own(S.userIdentities.userId), hiddenColumns: [] },
  login_events: { read: adminOnly },
  account_login_methods: { read: own(S.accountLoginMethods.userId) },
  oauth_states: { read: deny },

  /* ─────────── محتوای عمومی ─────────── */
  site_settings: {
    read: ({ actor }) => (isAdmin(actor) ? true : eq(S.siteSettings.isPublic, true)),
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  categories: { read: () => true, insert: adminOnly, update: adminOnly, delete: adminOnly },
  pages: { read: publishedOr(S.pages.status, undefined, "content"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  site_sections: { read: publishedOr(S.siteSections.status, undefined, "content"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  site_navigation: {
    read: ({ actor }) => (isAdmin(actor) ? true : eq(S.siteNavigation.isActive, true)),
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  magazines: { read: publishedOr(S.magazines.status, undefined, "content"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  articles: { read: publishedOr(S.articles.status, undefined, "content"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  books: { read: publishedOr(S.books.status, undefined, "content"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  testimonials: {
    read: ({ actor }) => (isAdmin(actor) ? true : actor.id ? or(eq(S.testimonials.status, "published"), eq(S.testimonials.userId, actor.id)) : eq(S.testimonials.status, "published")),
    insert: authenticated,
    update: adminOnly,
    delete: adminOnly,
    ownerColumn: "user_id",
    protectedColumns: ["status", "published_at", "admin_note", "sort_order"],
  },
  content_requests: {
    read: ({ actor }) => (isAdmin(actor) ? true : actor.id ? eq(S.contentRequests.userId, actor.id) : false),
    insert: authenticated,
    update: adminOnly,
    delete: adminOnly,
    ownerColumn: "user_id",
    protectedColumns: ["status", "admin_note"],
  },
  media: {
    read: ({ actor }) => (isAdmin(actor) ? true : eq(S.media.isPublic, true)),
    insert: authenticated, update: adminOnly, delete: adminOnly,
    ownerColumn: "uploaded_by",
    protectedColumns: ["uploaded_by"],
  },
  service_settings: {
    read: adminOnly, insert: adminOnly, update: adminOnly, delete: adminOnly,
    hiddenColumns: [],
  },

  /* ─────────── آزمون‌ها ─────────── */
  tests: {
    read: publishedOr(S.tests.status, undefined, "tests"),
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  test_versions: {
    read: ({ actor }) => (isAdmin(actor) ? true : eq(S.testVersions.status, "published")),
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  test_questions: {
    read: ({ actor }) => {
      if (isAdmin(actor)) return true;
      const published = db.select({ id: S.testVersions.id }).from(S.testVersions).where(eq(S.testVersions.status, "published"));
      return inArray(S.testQuestions.versionId, published);
    },
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  test_question_options: {
    read: ({ actor }) => {
      if (isAdmin(actor)) return true;
      const publishedQ = db.select({ id: S.testQuestions.id }).from(S.testQuestions)
        .innerJoin(S.testVersions, eq(S.testVersions.id, S.testQuestions.versionId))
        .where(eq(S.testVersions.status, "published"));
      return inArray(S.testQuestionOptions.questionId, publishedQ);
    },
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  test_interpretations: {
    read: ({ actor }) => {
      if (isAdmin(actor)) return true;
      const published = db.select({ id: S.testVersions.id }).from(S.testVersions).where(eq(S.testVersions.status, "published"));
      return inArray(S.testInterpretations.versionId, published);
    },
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  test_attempts: {
    read: own(S.testAttempts.userId),
    insert: clientOnly,
    update: own(S.testAttempts.userId),
    delete: own(S.testAttempts.userId),
    ownerColumn: "user_id",
    protectedColumns: ["status", "completed_at", "version_id"],
  },
  test_answers: {
    read: ({ actor }) => {
      // پاسخ خام فقط برای صاحب همان تلاش یا نقش دارای مجوز صریح tests.read
      if (can(actor, "tests", "read")) return true;
      const mine = db.select({ id: S.testAttempts.id }).from(S.testAttempts).where(eq(S.testAttempts.userId, actor.id));
      return actor.id ? inArray(S.testAnswers.attemptId, mine) : false;
    },
    insert: deny, update: deny, delete: deny,
  },
  test_results: {
    read: own(S.testResults.userId),
    insert: deny, update: deny, delete: adminOnly,
  },

  /* ─────────── مسیرهای بهبود ─────────── */
  improvement_exercises: { read: publishedOr(S.improvementExercises.status, undefined, "paths"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  improvement_paths: { read: publishedOr(S.improvementPaths.status, undefined, "paths"), insert: adminOnly, update: adminOnly, delete: adminOnly },
  improvement_path_steps: {
    read: ({ actor }) => {
      if (can(actor, "paths", "read")) return true;
      const published = db.select({ id: S.improvementPaths.id }).from(S.improvementPaths).where(eq(S.improvementPaths.status, "published"));
      return inArray(S.improvementPathSteps.pathId, published);
    },
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  improvement_path_activities: {
    read: ({ actor }) => {
      if (can(actor, "paths", "read")) return true;
      const publishedSteps = db.select({ id: S.improvementPathSteps.id }).from(S.improvementPathSteps)
        .innerJoin(S.improvementPaths, eq(S.improvementPaths.id, S.improvementPathSteps.pathId))
        .where(eq(S.improvementPaths.status, "published"));
      return inArray(S.improvementPathActivities.stepId, publishedSteps);
    },
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  improvement_recommendation_rules: {
    read: ({ actor }) => (isAdmin(actor) ? true : eq(S.improvementRecommendationRules.isActive, true)),
    insert: adminOnly, update: adminOnly, delete: adminOnly,
  },
  improvement_recommendations: { read: own(S.improvementRecommendations.userId), update: own(S.improvementRecommendations.userId), protectedColumns: ["rule_id", "path_id", "rank", "strength", "reason", "explanation"] },
  user_improvement_plans: { read: own(S.userImprovementPlans.userId), update: deny, delete: deny, protectedColumns: ["user_id"] },
  user_plan_steps: {
    read: ({ actor }) => {
      const mine = db.select({ id: S.userImprovementPlans.id }).from(S.userImprovementPlans).where(eq(S.userImprovementPlans.userId, actor.id));
      return actor.id ? inArray(S.userPlanSteps.planId, mine) : false;
    },
  },
  user_plan_activities: {
    read: ({ actor }) => {
      const mine = db.select({ id: S.userImprovementPlans.id }).from(S.userImprovementPlans).where(eq(S.userImprovementPlans.userId, actor.id));
      return actor.id ? inArray(S.userPlanActivities.planId, mine) : false;
    },
    // وضعیت فعالیت فقط از مسیرهای امن RPC تغییر می‌کند (اعتبارسنجی برنامه/الزام/پاسخ)
    update: deny, delete: deny,
    protectedColumns: ["plan_id", "plan_step_id", "exercise_id", "title", "instructions", "content", "exercise_type", "is_required", "sort_order", "status", "response", "user_note", "completed_at", "started_at"],
  },
  user_ai_paths: {
    read: own(S.userAiPaths.userId), insert: own(S.userAiPaths.userId), update: own(S.userAiPaths.userId), delete: own(S.userAiPaths.userId),
    ownerColumn: "user_id", protectedColumns: ["user_id"],
  },
  assistant_conversations: {
    read: own(S.assistantConversations.userId), insert: own(S.assistantConversations.userId),
    update: own(S.assistantConversations.userId), delete: own(S.assistantConversations.userId),
    ownerColumn: "user_id", protectedColumns: ["user_id"],
  },
  assistant_messages: {
    read: own(S.assistantMessages.userId), insert: own(S.assistantMessages.userId),
    update: own(S.assistantMessages.userId), delete: own(S.assistantMessages.userId),
    ownerColumn: "user_id", protectedColumns: ["user_id"],
  },

  /* ─────────── متخصص و مراکز ─────────── */
  psychologists: {
    read: ({ actor }) => {
      if (isAdmin(actor)) return true;
      const publicRow = all(eq(S.psychologists.isActive, true), eq(S.psychologists.verificationStatus, "verified"));
      return actor.id ? (or(publicRow, eq(S.psychologists.userId, actor.id)) as SQL) : publicRow;
    },
    insert: adminOnly,
    update: ({ actor }) => (isAdmin(actor) ? true : actor.id ? eq(S.psychologists.userId, actor.id) : false),
    delete: adminOnly,
    protectedColumns: ["verification_status", "is_active", "user_id", "created_by"],
  },
  psychologist_applications: {
    read: ({ actor }) => (isAdmin(actor) ? true : actor.id ? eq(S.psychologistApplications.userId, actor.id) : false),
    insert: authenticated,
    update: ({ actor }) => (isAdmin(actor) ? true : actor.id ? and(eq(S.psychologistApplications.userId, actor.id), eq(S.psychologistApplications.status, "pending")) : false),
    ownerColumn: "user_id",
    protectedColumns: ["status", "reviewed_by", "reviewed_at", "review_note", "user_id"],
  },
  psychologist_documents: {
    read: ({ actor }) => {
      if (can(actor, "psychologists", "read")) return true;
      const mine = db.select({ id: S.psychologists.id }).from(S.psychologists).where(eq(S.psychologists.userId, actor.id));
      const myApps = db.select({ id: S.psychologistApplications.id }).from(S.psychologistApplications).where(eq(S.psychologistApplications.userId, actor.id));
      return actor.id ? (or(inArray(S.psychologistDocuments.psychologistId, mine), inArray(S.psychologistDocuments.applicationId, myApps), eq(S.psychologistDocuments.uploadedBy, actor.id)) as SQL) : false;
    },
    insert: authenticated,
    update: adminOnly,
    delete: ({ actor }) => (isAdmin(actor) ? true : actor.id ? eq(S.psychologistDocuments.uploadedBy, actor.id) : false),
    ownerColumn: "uploaded_by",
    protectedColumns: ["status", "reviewed_by", "reviewed_at"],
  },
  counseling_centers: { read: ({ actor }) => (isAdmin(actor) ? true : eq(S.counselingCenters.isActive, true)), insert: adminOnly, update: adminOnly, delete: adminOnly },
  center_memberships: { read: ({ actor }) => (isAdmin(actor) ? true : actor.id ? eq(S.centerMemberships.userId, actor.id) : false), insert: adminOnly, update: adminOnly, delete: adminOnly },
  center_services: { read: ({ actor }) => (isAdmin(actor) ? true : eq(S.centerServices.isActive, true)), insert: adminOnly, update: adminOnly, delete: adminOnly },

  /* ─────────── ارتباط مشاور و مراجع ─────────── */
  psychologist_clients: {
    read: partyOfRelationship(S.psychologistClients.id),
    insert: deny, update: deny, delete: deny,
    realtime: { event: "relationship", room: (r) => [{ kind: "counselor", id: String(r.id) }] },
  },
  client_consents: { read: partyOfRelationship(S.clientConsents.relationshipId), insert: deny, update: deny, delete: deny },
  counselor_access_logs: {
    read: ({ actor }) => (isAdmin(actor) ? true : actor.id ? or(eq(S.counselorAccessLogs.clientUserId, actor.id), eq(S.counselorAccessLogs.psychologistUserId, actor.id)) : false),
  },
  counselor_paths: {
    read: partyOfRelationship(S.counselorPaths.relationshipId),
    insert: deny, update: deny, delete: deny,
    realtime: { event: "counselor_path", room: (r) => [{ kind: "counselor", id: String(r.relationship_id) }] },
  },
  counselor_path_steps: {
    read: ({ actor }) => {
      const mine = db.select({ id: S.counselorPaths.id }).from(S.counselorPaths)
        .innerJoin(S.psychologistClients, eq(S.psychologistClients.id, S.counselorPaths.relationshipId))
        .where(or(eq(S.psychologistClients.psychologistUserId, actor.id), eq(S.psychologistClients.clientUserId, actor.id)));
      return actor.id ? inArray(S.counselorPathSteps.pathId, mine) : false;
    },
    insert: deny, update: deny, delete: deny,
  },
  counselor_path_exercises: {
    read: ({ actor }) => {
      const mine = db.select({ id: S.counselorPaths.id }).from(S.counselorPaths)
        .innerJoin(S.psychologistClients, eq(S.psychologistClients.id, S.counselorPaths.relationshipId))
        .where(or(eq(S.psychologistClients.psychologistUserId, actor.id), eq(S.psychologistClients.clientUserId, actor.id)));
      return actor.id ? inArray(S.counselorPathExercises.pathId, mine) : false;
    },
    insert: deny, update: deny, delete: deny,
  },
  counselor_exercise_submissions: {
    read: partyOfRelationship(S.counselorExerciseSubmissions.relationshipId),
    insert: deny, update: deny, delete: deny,
  },
  counselor_path_events: {
    read: ({ actor }) => {
      const mine = db.select({ id: S.counselorPaths.id }).from(S.counselorPaths)
        .innerJoin(S.psychologistClients, eq(S.psychologistClients.id, S.counselorPaths.relationshipId))
        .where(or(eq(S.psychologistClients.psychologistUserId, actor.id), eq(S.psychologistClients.clientUserId, actor.id)));
      return actor.id ? inArray(S.counselorPathEvents.pathId, mine) : false;
    },
  },
  counselor_private_notes: {
    // فقط خود مشاور؛ مراجع هرگز به یادداشت خصوصی دسترسی ندارد
    read: counselorOwn(S.counselorPrivateNotes.psychologistUserId),
    insert: counselorOwn(S.counselorPrivateNotes.psychologistUserId),
    update: counselorOwn(S.counselorPrivateNotes.psychologistUserId),
    delete: counselorOwn(S.counselorPrivateNotes.psychologistUserId),
    ownerColumn: "psychologist_user_id",
    protectedColumns: ["psychologist_user_id"],
  },
  counselor_test_assignments: {
    read: partyOfRelationship(S.counselorTestAssignments.relationshipId),
    insert: deny, update: deny, delete: deny,
  },
  counselor_availability: {
    read: ({ actor }) => (isAdmin(actor) ? true : actor.accountKind === "psychologist" ? eq(S.counselorAvailability.psychologistUserId, actor.id) : eq(S.counselorAvailability.isActive, true)),
    insert: deny, update: deny, delete: deny,
  },
  counselor_sessions: {
    read: ({ actor }) => (actor.id ? (or(eq(S.counselorSessions.psychologistUserId, actor.id), eq(S.counselorSessions.clientUserId, actor.id)) as SQL) : false),
    insert: deny, update: deny, delete: deny,
    realtime: { event: "session", room: (r) => [{ kind: "counselor", id: String(r.relationship_id) }] },
  },
  counselor_session_reminders: {
    read: ({ actor }) => (actor.id ? eq(S.counselorSessionReminders.clientUserId, actor.id) : false),
    update: ({ actor }) => (actor.id ? eq(S.counselorSessionReminders.clientUserId, actor.id) : false),
    protectedColumns: ["message", "session_id", "client_user_id", "psychologist_user_id", "relationship_id", "channel"],
  },
  counselor_messages: {
    read: partyOfRelationship(S.counselorMessages.relationshipId),
    insert: deny,
    update: partyOfRelationship(S.counselorMessages.relationshipId),
    delete: deny,
    protectedColumns: ["sender_user_id", "sender_kind", "body", "relationship_id", "client_user_id", "psychologist_user_id", "attachment_url"],
    realtime: { event: "message", room: (r) => [{ kind: "counselor", id: String(r.relationship_id) }] },
  },
  counselor_ai_drafts: { read: counselorOwn(S.counselorAiDrafts.psychologistUserId), insert: deny, update: counselorOwn(S.counselorAiDrafts.psychologistUserId), delete: counselorOwn(S.counselorAiDrafts.psychologistUserId) },
  session_ratings: {
    read: ({ actor }) => {
      if (can(actor, "psychologists", "read")) return true;
      if (!actor.id) return false;
      return or(eq(S.sessionRatings.raterUserId, actor.id), eq(S.sessionRatings.psychologistUserId, actor.id)) as SQL;
    },
    insert: clientOnly,
    update: ({ actor }) => (can(actor, "psychologists", "read") ? true : actor.id ? eq(S.sessionRatings.raterUserId, actor.id) : false),
    delete: adminOnly,
    ownerColumn: "rater_user_id",
  },

  /* ─────────── پشتیبانی ─────────── */
  support_messages: {
    read: ({ actor }) => {
      if (can(actor, "support", "read")) return true;
      if (actor.accountKind === "support_specialist" && actor.accountStatus === "active") {
        // صف عمومی (تخصیص‌نیافته) و تیکت‌های خودِ همین کارشناس؛ نه تیکت‌های سایر کارشناسان
        return actor.id ? (or(eq(S.supportMessages.requesterId, actor.id), eq(S.supportMessages.assignedTo, actor.id), isNull(S.supportMessages.assignedTo)) as SQL) : false;
      }
      return actor.id ? eq(S.supportMessages.requesterId, actor.id) : false;
    },
    insert: authenticated,
    update: ({ actor }) => (can(actor, "support", "write") || actor.accountKind === "support_specialist" ? true : actor.id ? eq(S.supportMessages.requesterId, actor.id) : false),
    delete: adminOnly,
    ownerColumn: "requester_id",
    protectedColumns: ["assigned_to", "internal_note", "status", "priority"],
    realtime: { event: "ticket", room: (r) => [{ kind: "support", id: String(r.id) }, { kind: "admin", id: "all" }] },
  },
  support_replies: {
    read: ({ actor }) => {
      if (can(actor, "support", "read")) return true;
      if (actor.accountKind === "support_specialist" && actor.accountStatus === "active") {
        const visibleTickets = db.select({ id: S.supportMessages.id }).from(S.supportMessages)
          .where(or(eq(S.supportMessages.assignedTo, actor.id), isNull(S.supportMessages.assignedTo)));
        return actor.id ? inArray(S.supportReplies.messageId, visibleTickets) : false;
      }
      const mine = db.select({ id: S.supportMessages.id }).from(S.supportMessages).where(eq(S.supportMessages.requesterId, actor.id));
      return actor.id ? all(inArray(S.supportReplies.messageId, mine), eq(S.supportReplies.isInternal, false)) : false;
    },
    insert: authenticated,
    update: adminOnly,
    delete: adminOnly,
    protectedColumns: ["is_internal", "author_kind", "author_id"],
    realtime: { event: "ticket_reply", room: (r) => [{ kind: "support", id: String(r.message_id) }, { kind: "admin", id: "all" }] },
  },
  support_ai_conversations: { read: own(S.supportAiConversations.userId), insert: authenticated, update: own(S.supportAiConversations.userId), ownerColumn: "user_id" },

  /* ─────────── اعلان‌ها ─────────── */
  notifications: {
    read: own(S.notifications.userId),
    update: own(S.notifications.userId),
    delete: own(S.notifications.userId),
    protectedColumns: ["user_id", "kind", "title", "body", "link", "related_id"],
    realtime: { event: "notification", room: (r) => [{ kind: "user", id: String(r.user_id) }] },
  },

  /* ─────────── هوش مصنوعی (فقط مدیریت) ─────────── */
  ai_subsystems: { read: adminOnly, insert: adminOnly, update: adminOnly, delete: adminOnly },
  ai_credentials: { read: adminOnly, insert: deny, update: adminOnly, delete: adminOnly, hiddenColumns: ["secret_ref"] },
  ai_pools: { read: adminOnly, insert: adminOnly, update: adminOnly, delete: adminOnly },
  ai_pool_members: { read: adminOnly, insert: adminOnly, update: adminOnly, delete: adminOnly },
  ai_rotation_state: { read: adminOnly, update: adminOnly },
  ai_request_logs: { read: adminOnly },
  ai_request_queue: { read: adminOnly, update: adminOnly, delete: adminOnly },
  ai_prompts: { read: adminOnly, insert: adminOnly, update: adminOnly, delete: adminOnly },
  ai_user_quotas: { read: ({ actor }) => (isAdmin(actor) ? true : actor.id ? eq(S.aiUserQuotas.userId, actor.id) : false) },
};

export function policyFor(table: string): TablePolicy | null {
  return POLICIES[table] ?? null;
}

export { relationshipParties };
