import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, withTransaction, type Executor } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { accountUsable, type Actor } from "../../core/permissions.js";
import { publish, publishToUser } from "../../core/realtime.js";
import { randomToken } from "../../core/crypto.js";
import { arr, bool, defineRpcGroup, num, obj, optStr, str, uuidOf, tehranToday } from "./types.js";

export type Rel = typeof S.psychologistClients.$inferSelect;
type Consent = typeof S.clientConsents.$inferSelect;

export const SCOPE_KEYS = ["view_profile", "view_tests", "assign_tests", "manage_paths", "messaging", "sessions", "ai_summary"] as const;
export type ScopeKey = (typeof SCOPE_KEYS)[number];

export function scopesOf(c: Consent | null | undefined) {
  if (!c) return null;
  return {
    view_profile: c.scopeViewProfile, view_tests: c.scopeViewTests, assign_tests: c.scopeAssignTests,
    manage_paths: c.scopeManagePaths, messaging: c.scopeMessaging, sessions: c.scopeSessions, ai_summary: c.scopeAiSummary,
  };
}

export async function verifiedPsychologistId(actor: Actor): Promise<string | null> {
  if (actor.accountKind !== "psychologist" || !accountUsable(actor) || actor.role) return null;
  const rows = await db.select({ id: S.psychologists.id }).from(S.psychologists)
    .where(and(eq(S.psychologists.userId, actor.id), eq(S.psychologists.verificationStatus, "verified"))).limit(1);
  return rows[0]?.id ?? null;
}

export async function requirePsychologist(actor: Actor): Promise<string> {
  const id = await verifiedPsychologistId(actor);
  if (!id) throw forbidden("فقط روان‌شناسان تأییدشده دسترسی دارند");
  return id;
}

export async function activeConsent(relationshipId: string, exec: Executor = db): Promise<Consent | null> {
  const rows = await exec.select().from(S.clientConsents)
    .where(and(eq(S.clientConsents.relationshipId, relationshipId), eq(S.clientConsents.status, "granted"), isNull(S.clientConsents.revokedAt)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getRelationship(id: string, actor: Actor, exec: Executor = db): Promise<Rel> {
  const rows = await exec.select().from(S.psychologistClients).where(eq(S.psychologistClients.id, id)).limit(1);
  const rel = rows[0];
  if (!rel) throw notFound("پرونده یافت نشد");
  if (rel.psychologistUserId !== actor.id && rel.clientUserId !== actor.id) throw forbidden("پرونده یافت نشد یا متعلق به شما نیست");
  return rel;
}

export async function hasScope(relationshipId: string, scope: ScopeKey | "any" | "paths" | "tests", actor: Actor): Promise<boolean> {
  const psychId = await verifiedPsychologistId(actor);
  if (!psychId) return false;
  const rows = await db.select().from(S.psychologistClients)
    .where(and(eq(S.psychologistClients.id, relationshipId), eq(S.psychologistClients.psychologistUserId, actor.id))).limit(1);
  const rel = rows[0];
  if (!rel || rel.status !== "active") return false;
  const consent = await activeConsent(relationshipId);
  if (!consent) return false;
  const s = scopesOf(consent)!;
  if (scope === "any") return true;
  if (scope === "paths") return s.manage_paths;
  if (scope === "tests") return s.view_tests;
  return Boolean(s[scope]);
}

export async function requireScope(relationshipId: string, scope: ScopeKey | "paths" | "tests", actor: Actor): Promise<Rel> {
  const ok = await hasScope(relationshipId, scope, actor);
  if (!ok) throw forbidden("ارتباط یا مجوز لازم برای این مراجع فعال نیست");
  return await getRelationship(relationshipId, actor);
}

export async function canReadHistory(rel: Rel, actor: Actor): Promise<boolean> {
  if (rel.clientUserId === actor.id) return true;
  if (rel.psychologistUserId !== actor.id) return false;
  if (rel.status === "active") return Boolean(await activeConsent(rel.id));
  if (["archived", "disconnected", "revoked"].includes(rel.status)) {
    const past = await db.select({ id: S.clientConsents.id }).from(S.clientConsents).where(eq(S.clientConsents.relationshipId, rel.id)).limit(1);
    return past.length > 0;
  }
  return false;
}

export async function logAccess(rel: Rel, actor: Actor, action: string, resourceType: string, resourceId?: string | null, metadata: Record<string, unknown> = {}): Promise<void> {
  try {
    await db.insert(S.counselorAccessLogs).values({
      relationshipId: rel.id, psychologistUserId: rel.psychologistUserId, clientUserId: rel.clientUserId,
      actorUserId: actor.id, action, resourceType, resourceId: resourceId ?? null, metadata,
    });
  } catch { /* ثبت لاگ نباید عملیات را بشکند */ }
}

export async function pathMetrics(pathId: string, exec: Executor = db) {
  const steps = await exec.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.pathId, pathId));
  const exercises = await exec.select().from(S.counselorPathExercises).where(eq(S.counselorPathExercises.pathId, pathId));
  const live = exercises.filter((e) => e.status !== "archived");
  const liveSteps = steps.filter((s) => s.status !== "archived");
  const completed = live.filter((e) => e.status === "completed").length;
  const required = live.filter((e) => e.isRequired);
  return {
    steps_total: liveSteps.length,
    steps_completed: liveSteps.filter((s) => s.status === "completed").length,
    exercises_total: live.length,
    exercises_completed: completed,
    exercises_skipped: live.filter((e) => e.status === "skipped").length,
    exercises_needs_revision: live.filter((e) => e.status === "needs_revision").length,
    exercises_remaining: live.filter((e) => ["pending", "in_progress", "needs_revision"].includes(e.status)).length,
    required_total: required.length,
    required_completed: required.filter((e) => e.status === "completed").length,
    percent: live.length > 0 ? Math.round((completed / live.length) * 100) : 0,
  };
}

/** بازمحاسبه‌ی وضعیت مراحل بر اساس شرط ورود و تکمیل تمرین‌های الزامی */
export async function recomputeSteps(pathId: string, exec: Executor): Promise<void> {
  const [path] = await exec.select().from(S.counselorPaths).where(eq(S.counselorPaths.id, pathId)).limit(1);
  if (!path || path.status === "draft" || path.status === "archived") return;
  const steps = await exec.select().from(S.counselorPathSteps).where(eq(S.counselorPathSteps.pathId, pathId)).orderBy(asc(S.counselorPathSteps.stepOrder));
  const exercises = await exec.select().from(S.counselorPathExercises).where(eq(S.counselorPathExercises.pathId, pathId));
  const today = tehranToday();
  let previousCompleted = true;

  for (const step of steps) {
    if (step.status === "archived") continue;
    const own = exercises.filter((e) => e.stepId === step.id && e.status !== "archived");
    const requiredDone = own.filter((e) => e.isRequired).every((e) => e.status === "completed");
    let unlocked = true;
    switch (step.entryConditionType) {
      case "previous_step_completed": unlocked = previousCompleted; break;
      case "required_exercises_completed": unlocked = previousCompleted && requiredDone; break;
      case "counselor_approval": unlocked = step.status !== "locked"; break;
      case "date_reached": unlocked = !step.unlockDate || step.unlockDate <= today; break;
      default: unlocked = true;
    }
    const allDone = own.length > 0 && own.every((e) => ["completed", "skipped"].includes(e.status));
    const next = allDone ? "completed" : !unlocked ? "locked" : step.status === "active" ? "active" : "available";
    if (next !== step.status) {
      await exec.update(S.counselorPathSteps).set({
        status: next, unlockedAt: next !== "locked" ? (step.unlockedAt ?? new Date()) : null,
        completedAt: next === "completed" ? (step.completedAt ?? new Date()) : null, updatedAt: new Date(),
      }).where(eq(S.counselorPathSteps.id, step.id));
    }
    previousCompleted = allDone;
  }
}

function sessionRow(s: typeof S.counselorSessions.$inferSelect, clientName?: string, counselorName?: string) {
  return {
    id: s.id, relationship_id: s.relationshipId, client_name: clientName, counselor_name: counselorName,
    title: s.title, session_mode: s.sessionMode, scheduled_at: s.scheduledAt.toISOString(),
    duration_minutes: s.durationMinutes, status: s.status, meeting_url: s.meetingUrl, location_note: s.locationNote,
    client_note: s.clientNote, counselor_note: s.counselorNote, cancel_reason: s.cancelReason,
    requested_by: s.requestedBy, reminder_sent_at: s.reminderSentAt?.toISOString() ?? null,
    proposed_alternative_at: s.proposedAlternativeAt?.toISOString() ?? null,
    proposed_alternative_note: s.proposedAlternativeNote,
    created_at: s.createdAt.toISOString(),
  };
}

/** جلوگیری از هم‌پوشانی جلسات (جایگزین prevent_session_overlap trigger) */
export async function assertNoOverlap(exec: Executor, opts: { psychologistUserId: string; clientUserId: string; scheduledAt: Date; durationMinutes: number; excludeId?: string }): Promise<void> {
  const start = opts.scheduledAt;
  const end = new Date(start.getTime() + opts.durationMinutes * 60_000);
  const rows = await exec.select().from(S.counselorSessions)
    .where(and(
      or(eq(S.counselorSessions.psychologistUserId, opts.psychologistUserId), eq(S.counselorSessions.clientUserId, opts.clientUserId)),
      inArray(S.counselorSessions.status, ["requested", "confirmed"]),
      sql`${S.counselorSessions.scheduledAt} < ${end}`,
      sql`${S.counselorSessions.endsAt} > ${start}`
    )).for("update");
  const clash = rows.find((r) => r.id !== opts.excludeId);
  if (clash) throw conflict("این بازه با جلسه‌ی دیگری تداخل دارد.");
}

export function registerCounselorRpcs(): void {
  defineRpcGroup({
    async pro_dashboard_overview(_args, ctx) {
      await requirePsychologist(ctx.actor);
      const rels = await db.select().from(S.psychologistClients).where(eq(S.psychologistClients.psychologistUserId, ctx.actor.id));
      const active = rels.filter((r) => r.status === "active");
      const relIds = rels.map((r) => r.id);
      const consents = relIds.length ? await db.select().from(S.clientConsents).where(and(inArray(S.clientConsents.relationshipId, relIds), eq(S.clientConsents.status, "granted"))) : [];
      const consentByRel = new Map(consents.map((c) => [c.relationshipId, c]));
      const clientIds = [...new Set(active.map((r) => r.clientUserId).filter(Boolean))] as string[];
      const profiles = clientIds.length ? await db.select().from(S.users).where(inArray(S.users.id, clientIds)) : [];
      const profileById = new Map(profiles.map((p) => [p.id, p]));
      const nameOf = (r: Rel) => {
        const c = consentByRel.get(r.id);
        const p = r.clientUserId ? profileById.get(r.clientUserId) : null;
        return c?.scopeViewProfile && ["active", "archived"].includes(r.status) && p?.fullName ? p.fullName : r.displayLabel;
      };
      const sessions = await db.select().from(S.counselorSessions).where(eq(S.counselorSessions.psychologistUserId, ctx.actor.id)).orderBy(asc(S.counselorSessions.scheduledAt));
      const now = Date.now();
      const upcoming = sessions.filter((s) => s.scheduledAt.getTime() >= now && ["confirmed", "requested"].includes(s.status));
      const paths = relIds.length ? await db.select().from(S.counselorPaths).where(inArray(S.counselorPaths.relationshipId, relIds)) : [];
      const exercises = relIds.length ? await db.select().from(S.counselorPathExercises).where(inArray(S.counselorPathExercises.pathId, paths.map((p) => p.id).concat("00000000-0000-0000-0000-000000000000"))) : [];
      const messages = relIds.length ? await db.select().from(S.counselorMessages).where(and(inArray(S.counselorMessages.relationshipId, relIds), isNull(S.counselorMessages.readAt), sql`${S.counselorMessages.senderUserId} <> ${ctx.actor.id}`)) : [];
      const requests = rels.filter((r) => r.status === "requested_by_client");
      const submissions = relIds.length ? await db.select().from(S.counselorExerciseSubmissions).where(and(inArray(S.counselorExerciseSubmissions.relationshipId, relIds), isNull(S.counselorExerciseSubmissions.counselorFeedbackAt))).orderBy(desc(S.counselorExerciseSubmissions.createdAt)).limit(10) : [];
      const events = paths.length ? await db.select().from(S.counselorPathEvents).where(inArray(S.counselorPathEvents.pathId, paths.map((p) => p.id))).orderBy(desc(S.counselorPathEvents.createdAt)).limit(12) : [];
      const relById = new Map(rels.map((r) => [r.id, r]));
      const pathById = new Map(paths.map((p) => [p.id, p]));

      return {
        stats: {
          active_clients: active.length,
          new_clients_30d: active.filter((r) => r.connectedAt && r.connectedAt.getTime() > now - 30 * 86400_000).length,
          active_paths: paths.filter((p) => p.status === "active").length,
          completed_exercises: exercises.filter((e) => e.status === "completed").length,
          pending_exercises: exercises.filter((e) => ["pending", "in_progress"].includes(e.status)).length,
          upcoming_sessions: upcoming.length,
          pending_client_requests: requests.length,
          pending_session_requests: sessions.filter((s) => s.status === "requested").length,
          unread_messages: messages.length,
        },
        upcoming_sessions: upcoming.slice(0, 8).map((s) => ({ ...sessionRow(s), client_label: relById.get(s.relationshipId)?.displayLabel ?? "", client_name: relById.get(s.relationshipId) ? nameOf(relById.get(s.relationshipId)!) : "" })),
        client_requests: requests.map((r) => ({ id: r.id, display_label: r.displayLabel, client_name: r.displayLabel, invite_message: r.inviteMessage, requested_scopes: r.requestedScopes, created_at: r.createdAt.toISOString() })),
        follow_ups: [
          ...submissions.map((sub) => {
            const rel = relById.get(sub.relationshipId);
            const ex = exercises.find((e) => e.id === sub.exerciseId);
            return { kind: "submission_review", relationship_id: sub.relationshipId, path_id: sub.pathId, exercise_id: sub.exerciseId, client_name: rel ? nameOf(rel) : "", title: `بررسی پاسخ «${ex?.title ?? "تمرین"}»`, at: sub.createdAt.toISOString() };
          }),
          ...messages.slice(0, 6).map((m) => {
            const rel = relById.get(m.relationshipId);
            return { kind: "unread_message", relationship_id: m.relationshipId, client_name: rel ? nameOf(rel) : "", title: "پیام خوانده‌نشده", at: m.createdAt.toISOString() };
          }),
        ].slice(0, 12),
        recent_activities: events.map((e) => {
          const p = pathById.get(e.pathId);
          const rel = p ? relById.get(p.relationshipId) : null;
          return { kind: "path_event", relationship_id: p?.relationshipId ?? "", path_id: e.pathId, client_name: rel ? nameOf(rel) : "", summary: e.summary, at: e.createdAt.toISOString() };
        }),
      };
    },

    async pro_list_clients(args, ctx) {
      await requirePsychologist(ctx.actor);
      const term = str(args.p_search).trim().toLowerCase();
      const status = str(args.p_status).trim();
      let rels = await db.select().from(S.psychologistClients).where(eq(S.psychologistClients.psychologistUserId, ctx.actor.id)).orderBy(desc(S.psychologistClients.updatedAt));
      if (status) rels = rels.filter((r) => r.status === status);
      const ids = rels.map((r) => r.id);
      const consents = ids.length ? await db.select().from(S.clientConsents).where(and(inArray(S.clientConsents.relationshipId, ids), eq(S.clientConsents.status, "granted"))) : [];
      const cByRel = new Map(consents.map((c) => [c.relationshipId, c]));
      const clientIds = [...new Set(rels.map((r) => r.clientUserId).filter(Boolean))] as string[];
      const profiles = clientIds.length ? await db.select().from(S.users).where(inArray(S.users.id, clientIds)) : [];
      const pById = new Map(profiles.map((p) => [p.id, p]));
      const paths = ids.length ? await db.select().from(S.counselorPaths).where(inArray(S.counselorPaths.relationshipId, ids)) : [];
      const pathIds = paths.map((p) => p.id);
      const exercises = pathIds.length ? await db.select().from(S.counselorPathExercises).where(inArray(S.counselorPathExercises.pathId, pathIds)) : [];
      const msgs = ids.length ? await db.select().from(S.counselorMessages).where(and(inArray(S.counselorMessages.relationshipId, ids), isNull(S.counselorMessages.readAt), sql`${S.counselorMessages.senderUserId} <> ${ctx.actor.id}`)) : [];
      const sessions = ids.length ? await db.select().from(S.counselorSessions).where(and(inArray(S.counselorSessions.relationshipId, ids), inArray(S.counselorSessions.status, ["confirmed", "requested"]))) : [];

      const out = rels.map((r) => {
        const c = cByRel.get(r.id) ?? null;
        const profile = r.clientUserId ? pById.get(r.clientUserId) : null;
        const showProfile = Boolean(c?.scopeViewProfile) && ["active", "archived"].includes(r.status);
        const relPaths = paths.filter((p) => p.relationshipId === r.id);
        const relPathIds = relPaths.map((p) => p.id);
        const next = sessions.filter((s) => s.relationshipId === r.id && s.scheduledAt.getTime() >= Date.now()).sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())[0];
        return {
          id: r.id, status: r.status, initiated_by: r.initiatedBy, display_label: r.displayLabel, tags: r.tags,
          connected_at: r.connectedAt?.toISOString() ?? null, archived_at: r.archivedAt?.toISOString() ?? null,
          disconnected_at: r.disconnectedAt?.toISOString() ?? null, last_interaction_at: r.lastInteractionAt?.toISOString() ?? null,
          created_at: r.createdAt.toISOString(), invite_code: r.status === "invited" ? r.inviteCode : null,
          consent_granted: Boolean(c), scopes: scopesOf(c),
          client_name: showProfile && profile?.fullName ? profile.fullName : r.displayLabel,
          client_avatar: showProfile ? (profile?.avatarUrl ?? null) : null,
          client_last_seen: r.status === "active" && showProfile ? (profile?.lastSeenAt?.toISOString() ?? null) : null,
          active_paths_count: c ? relPaths.filter((p) => p.status === "active").length : 0,
          completed_exercises_count: c ? exercises.filter((e) => relPathIds.includes(e.pathId) && e.status === "completed").length : 0,
          unread_messages_count: r.status === "active" && c ? msgs.filter((m) => m.relationshipId === r.id).length : 0,
          next_session_at: next?.scheduledAt.toISOString() ?? null,
        };
      });
      if (!term) return out;
      return out.filter((c) => c.client_name.toLowerCase().includes(term) || c.display_label.toLowerCase().includes(term) || (c.tags ?? []).some((t) => t.toLowerCase().includes(term)) || c.id.toLowerCase().startsWith(term));
    },

    async pro_invite_client(args, ctx) {
      const psychId = await requirePsychologist(ctx.actor);
      const label = str(args.p_display_label).trim();
      if (label.length < 2) throw badRequest("نام یا عنوان مراجع باید حداقل ۲ کاراکتر باشد.");
      const identifier = optStr(args.p_identifier)?.toLowerCase() ?? null;
      let clientUserId: string | null = null;
      if (identifier) {
        const found = await db.select({ id: S.users.id }).from(S.users)
          .where(or(eq(S.users.emailNormalized, identifier), eq(S.users.phoneNormalized, identifier), eq(S.users.usernameNormalized, identifier))).limit(1);
        clientUserId = found[0]?.id ?? null;
      }
      const scopes = { ...Object.fromEntries(SCOPE_KEYS.map((k) => [k, true])), ai_summary: false, ...obj(args.p_scopes) };
      const code = randomToken(6).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
      const [row] = await db.insert(S.psychologistClients).values({
        psychologistId: psychId, psychologistUserId: ctx.actor.id, clientUserId,
        displayLabel: label, inviteIdentifier: identifier, inviteCode: code,
        inviteMessage: optStr(args.p_message), initiatedBy: "psychologist",
        status: clientUserId ? "invited" : "invited", requestedScopes: scopes as Record<string, boolean>,
      }).$returningId();
      if (clientUserId) {
        await db.insert(S.notifications).values({ userId: clientUserId, kind: "counselor_invite", title: "دعوت‌نامه‌ی مشاور", body: `${ctx.actor.fullName ?? "یک متخصص"} شما را به ارتباط مشاوره دعوت کرده است.`, link: "/account/counselor", relatedId: row.id });
        publishToUser(clientUserId, "counselor_invite", { relationship_id: row.id });
      }
      return { id: row.id, invite_code: code, status: "invited" };
    },

    async pro_respond_client_request(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_relationship_id);
      const accept = bool(args.p_accept);
      const [rel0] = await db.select({ psychologistUserId: S.psychologistClients.psychologistUserId, clientUserId: S.psychologistClients.clientUserId })
        .from(S.psychologistClients).where(and(eq(S.psychologistClients.id, id), eq(S.psychologistClients.psychologistUserId, ctx.actor.id))).limit(1);
      await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.psychologistClients)
          .where(and(eq(S.psychologistClients.id, id), eq(S.psychologistClients.psychologistUserId, ctx.actor.id))).limit(1).for("update");
        const rel = rows[0];
        if (!rel) throw notFound("درخواست یافت نشد");
        if (rel.status !== "requested_by_client") throw conflict("این درخواست دیگر در انتظار پاسخ نیست");
        if (accept) {
          if (!rel.clientUserId) throw badRequest("حساب مراجع معتبر نیست");
          const sc = { ...Object.fromEntries(SCOPE_KEYS.map((k) => [k, false])), ...obj(rel.requestedScopes) } as Record<string, boolean>;
          await tx.update(S.clientConsents).set({ status: "revoked", revokedAt: new Date(), revokeReason: "جایگزینی با تأیید جدید" })
            .where(and(eq(S.clientConsents.relationshipId, id), eq(S.clientConsents.status, "granted")));
          await tx.insert(S.clientConsents).values({
            relationshipId: id, clientUserId: rel.clientUserId, psychologistUserId: ctx.actor.id, status: "granted",
            scopeViewProfile: sc.view_profile ?? true, scopeViewTests: sc.view_tests ?? false, scopeAssignTests: sc.assign_tests ?? true,
            scopeManagePaths: sc.manage_paths ?? true, scopeMessaging: sc.messaging ?? true, scopeSessions: sc.sessions ?? true, scopeAiSummary: sc.ai_summary ?? false,
          });
          await tx.update(S.psychologistClients).set({ status: "active", connectedAt: rel.connectedAt ?? new Date(), lastInteractionAt: new Date(), updatedAt: new Date() }).where(eq(S.psychologistClients.id, id));
          await tx.insert(S.notifications).values({ userId: rel.clientUserId, kind: "counselor_accepted", title: "ارتباط مشاوره فعال شد", body: "درخواست ارتباط شما تأیید شد.", link: "/account/counselor", relatedId: id });
        } else {
          await tx.update(S.psychologistClients).set({ status: "declined", disconnectReason: optStr(args.p_note), updatedAt: new Date() }).where(eq(S.psychologistClients.id, id));
          if (rel.clientUserId) await tx.insert(S.notifications).values({ userId: rel.clientUserId, kind: "counselor_declined", title: "پاسخ درخواست ارتباط", body: "درخواست ارتباط شما پذیرفته نشد.", link: "/account/counselor", relatedId: id });
        }
      });
      publish({ kind: "counselor", id }, "relationship", { id, psychologist_user_id: rel0?.psychologistUserId, client_user_id: rel0?.clientUserId });
      return true;
    },

    async pro_set_relationship_status(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_relationship_id);
      const action = str(args.p_action);
      const rel = await getRelationship(id, ctx.actor);
      if (rel.psychologistUserId !== ctx.actor.id) throw forbidden();
      let inviteCode: string | undefined;
      await withTransaction(async (tx) => {
        if (action === "archive") await tx.update(S.psychologistClients).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() }).where(eq(S.psychologistClients.id, id));
        else if (action === "restore") {
          const c = await activeConsent(id, tx);
          if (!c) throw conflict("برای بازگردانی، رضایت فعال لازم است.");
          await tx.update(S.psychologistClients).set({ status: "active", archivedAt: null, updatedAt: new Date() }).where(eq(S.psychologistClients.id, id));
        } else if (action === "disconnect") {
          await tx.update(S.clientConsents).set({ status: "revoked", revokedAt: new Date(), revokeReason: optStr(args.p_reason) ?? "قطع ارتباط توسط مشاور" })
            .where(and(eq(S.clientConsents.relationshipId, id), eq(S.clientConsents.status, "granted")));
          await tx.update(S.psychologistClients).set({ status: "disconnected", disconnectedAt: new Date(), disconnectedBy: ctx.actor.id, disconnectReason: optStr(args.p_reason), updatedAt: new Date() }).where(eq(S.psychologistClients.id, id));
        } else if (action === "request_reconnect") {
          inviteCode = randomToken(6).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
          await tx.update(S.psychologistClients).set({ status: "invited", inviteCode, initiatedBy: "psychologist", updatedAt: new Date() }).where(eq(S.psychologistClients.id, id));
        } else throw badRequest("عملیات نامعتبر است");
      });
      await logAccess(rel, ctx.actor, `relationship_${action}`, "psychologist_clients", id);
      publish({ kind: "counselor", id }, "relationship", { id, psychologist_user_id: rel.psychologistUserId, client_user_id: rel.clientUserId });
      return { id, status: action, ...(inviteCode ? { invite_code: inviteCode } : {}) };
    },

    async pro_update_client_meta(args, ctx) {
      const id = uuidOf(args.p_relationship_id);
      await requireScope(id, "any" as never, ctx.actor).catch(async () => { await getRelationship(id, ctx.actor); });
      await db.update(S.psychologistClients).set({ displayLabel: str(args.p_display_label).trim().slice(0, 120) || undefined, tags: arr(args.p_tags).map(String).slice(0, 12), updatedAt: new Date() })
        .where(and(eq(S.psychologistClients.id, id), eq(S.psychologistClients.psychologistUserId, ctx.actor.id)));
      return true;
    },

    async pro_client_dossier(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(id, ctx.actor);
      if (rel.psychologistUserId !== ctx.actor.id) throw forbidden("پرونده یافت نشد یا متعلق به شما نیست");
      const consent = await activeConsent(id);
      const activeAccess = rel.status === "active" && Boolean(consent);
      const histAccess = await canReadHistory(rel, ctx.actor);
      const profile = activeAccess && consent?.scopeViewProfile && rel.clientUserId
        ? (await db.select().from(S.users).where(eq(S.users.id, rel.clientUserId)).limit(1))[0] ?? null
        : null;
      const consentHistory = await db.select().from(S.clientConsents).where(eq(S.clientConsents.relationshipId, id)).orderBy(desc(S.clientConsents.grantedAt));
      const paths = histAccess ? await db.select().from(S.counselorPaths).where(eq(S.counselorPaths.relationshipId, id)).orderBy(desc(S.counselorPaths.updatedAt)) : [];
      const metrics = await Promise.all(paths.map((p) => pathMetrics(p.id)));
      const sessions = histAccess ? await db.select().from(S.counselorSessions).where(eq(S.counselorSessions.relationshipId, id)).orderBy(desc(S.counselorSessions.scheduledAt)) : [];
      const notes = activeAccess ? await db.select().from(S.counselorPrivateNotes).where(and(eq(S.counselorPrivateNotes.relationshipId, id), eq(S.counselorPrivateNotes.psychologistUserId, ctx.actor.id), isNull(S.counselorPrivateNotes.archivedAt))).orderBy(desc(S.counselorPrivateNotes.isPinned), desc(S.counselorPrivateNotes.createdAt)) : [];
      const unread = activeAccess ? await db.select({ n: sql<number>`count(*)` }).from(S.counselorMessages).where(and(eq(S.counselorMessages.relationshipId, id), isNull(S.counselorMessages.readAt), sql`${S.counselorMessages.senderUserId} <> ${ctx.actor.id}`)) : [{ n: 0 }];
      const pathIds = paths.map((p) => p.id);
      const events = pathIds.length ? await db.select().from(S.counselorPathEvents).where(inArray(S.counselorPathEvents.pathId, pathIds)).orderBy(desc(S.counselorPathEvents.createdAt)).limit(20) : [];
      const logs = await db.select().from(S.counselorAccessLogs).where(eq(S.counselorAccessLogs.relationshipId, id)).orderBy(desc(S.counselorAccessLogs.createdAt)).limit(15);
      if (activeAccess) await logAccess(rel, ctx.actor, "view_dossier", "psychologist_clients", id);

      return {
        relationship: {
          id: rel.id, status: rel.status, display_label: rel.displayLabel, initiated_by: rel.initiatedBy,
          invite_code: rel.status === "invited" ? rel.inviteCode : null, invite_message: rel.inviteMessage, tags: rel.tags,
          connected_at: rel.connectedAt?.toISOString() ?? null, archived_at: rel.archivedAt?.toISOString() ?? null,
          disconnected_at: rel.disconnectedAt?.toISOString() ?? null, disconnect_reason: rel.disconnectReason,
          last_interaction_at: rel.lastInteractionAt?.toISOString() ?? null, created_at: rel.createdAt.toISOString(),
        },
        client: {
          full_name: profile?.fullName ?? rel.displayLabel, avatar_url: profile?.avatarUrl ?? null,
          username: profile?.username ?? null, last_seen_at: profile?.lastSeenAt?.toISOString() ?? null,
        },
        consent: consent ? { id: consent.id, status: consent.status, granted_at: consent.grantedAt.toISOString(), consent_version: consent.consentVersion, scopes: scopesOf(consent) } : null,
        consent_history: consentHistory.map((c) => ({ id: c.id, status: c.status, granted_at: c.grantedAt.toISOString(), revoked_at: c.revokedAt?.toISOString() ?? null, revoke_reason: c.revokeReason, scope_view_tests: c.scopeViewTests, scope_manage_paths: c.scopeManagePaths })),
        paths: paths.map((p, i) => ({
          id: p.id, relationship_id: p.relationshipId, title: p.title, description: p.description, goal: p.goal,
          planned_steps_count: p.plannedStepsCount, active_step_id: p.activeStepId, status: p.status,
          started_at: p.startedAt?.toISOString() ?? null, paused_at: p.pausedAt?.toISOString() ?? null,
          completed_at: p.completedAt?.toISOString() ?? null, updated_at: p.updatedAt.toISOString(), metrics: metrics[i],
        })),
        sessions: sessions.map((s) => sessionRow(s, profile?.fullName ?? rel.displayLabel)),
        private_notes: notes.map((n) => ({ id: n.id, title: n.title, body: n.body, category: n.category, is_pinned: n.isPinned, created_at: n.createdAt.toISOString(), updated_at: n.updatedAt.toISOString() })),
        unread_messages: Number(unread[0]?.n ?? 0),
        activities: events.map((e) => ({ id: e.id, path_id: e.pathId, actor_kind: e.actorKind, event_type: e.eventType, summary: e.summary, created_at: e.createdAt.toISOString() })),
        access_logs: logs.map((l) => ({ id: l.id, action: l.action, resource_type: l.resourceType, created_at: l.createdAt.toISOString() })),
      };
    },

    async pro_client_test_overview(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(id, ctx.actor);
      if (rel.psychologistUserId !== ctx.actor.id) throw forbidden("پرونده یافت نشد");
      const canView = await hasScope(id, "tests", ctx.actor);
      const canAssign = await hasScope(id, "assign_tests", ctx.actor);
      if (!canView && !canAssign) throw forbidden("مراجع مجوز دسترسی به آزمون‌ها یا نتایج را فعال نکرده است یا ارتباط فعال نیست");
      const assignments = await db.select().from(S.counselorTestAssignments).where(eq(S.counselorTestAssignments.relationshipId, id)).orderBy(desc(S.counselorTestAssignments.assignedAt));
      const testIds = [...new Set(assignments.map((a) => a.testId))];
      const testsRows = testIds.length ? await db.select().from(S.tests).where(inArray(S.tests.id, testIds)) : [];
      const tById = new Map(testsRows.map((t) => [t.id, t]));
      const results = canView && rel.clientUserId
        ? await db.select().from(S.testResults).where(eq(S.testResults.userId, rel.clientUserId)).orderBy(asc(S.testResults.computedAt))
        : [];
      const rTestIds = [...new Set(results.map((r) => r.testId))];
      const rTests = rTestIds.length ? await db.select().from(S.tests).where(inArray(S.tests.id, rTestIds)) : [];
      const rById = new Map(rTests.map((t) => [t.id, t]));
      const versions = results.map((r) => r.versionId).filter(Boolean) as string[];
      const vRows = versions.length ? await db.select().from(S.testVersions).where(inArray(S.testVersions.id, versions)) : [];
      const vById = new Map(vRows.map((v) => [v.id, v]));
      if (canView) await logAccess(rel, ctx.actor, "view_test_results", "test_results", rel.clientUserId);
      return {
        can_view_results: canView, can_assign: canAssign,
        assignments: assignments.map((a) => ({
          id: a.id, test_id: a.testId, test_slug: tById.get(a.testId)?.slug ?? "", test_title: tById.get(a.testId)?.titleFa ?? "",
          duration_minutes: tById.get(a.testId)?.durationMinutes ?? null, note_for_client: a.noteForClient,
          due_date: a.dueDate, status: a.status, attempt_id: a.attemptId, assigned_at: a.assignedAt.toISOString(),
          completed_at: a.completedAt?.toISOString() ?? null,
        })),
        results: results.map((r) => ({
          attempt_id: r.attemptId, test_id: r.testId, test_slug: rById.get(r.testId)?.slug, test_title: rById.get(r.testId)?.titleFa ?? "آزمون",
          version_id: r.versionId, version_label: r.versionId ? (vById.get(r.versionId)?.versionLabel ?? "نسخه‌ی آزمون") : "نسخه‌ی آزمون",
          total_score: Number(r.totalScore), min_score: r.minScore === null ? null : Number(r.minScore), max_score: r.maxScore === null ? null : Number(r.maxScore),
          dimension_scores: r.dimensionScores, interpretation: r.interpretation, computed_at: r.computedAt.toISOString(),
        })),
      };
    },

    async pro_assign_test(args, ctx) {
      const id = uuidOf(args.p_relationship_id);
      const rel = await requireScope(id, "assign_tests", ctx.actor);
      const testId = uuidOf(args.p_test_id);
      const [test] = await db.select().from(S.tests).where(eq(S.tests.id, testId)).limit(1);
      if (!test || test.status !== "published") throw badRequest("فقط آزمون منتشرشده قابل اختصاص است.");
      const [row] = await db.insert(S.counselorTestAssignments).values({
        relationshipId: id, psychologistUserId: ctx.actor.id, clientUserId: rel.clientUserId!, testId,
        noteForClient: optStr(args.p_note), dueDate: optStr(args.p_due_date), status: "assigned",
      }).$returningId();
      await db.insert(S.notifications).values({ userId: rel.clientUserId!, kind: "test_assigned", title: "آزمون جدید اختصاص داده شد", body: `«${test.titleFa}» برای شما در نظر گرفته شده است.`, link: `/tests/${test.slug}`, relatedId: row.id });
      publishToUser(rel.clientUserId!, "test_assigned", { id: row.id });
      await logAccess(rel, ctx.actor, "assign_test", "counselor_test_assignments", row.id);
      return row.id;
    },

    async pro_cancel_test_assignment(args, ctx) {
      const id = uuidOf(args.p_assignment_id);
      const [a] = await db.select().from(S.counselorTestAssignments).where(eq(S.counselorTestAssignments.id, id)).limit(1);
      if (!a || a.psychologistUserId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست");
      await db.update(S.counselorTestAssignments).set({ status: "cancelled", updatedAt: new Date() }).where(eq(S.counselorTestAssignments.id, id));
      return true;
    },

    async pro_client_progress_report(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(id, ctx.actor);
      if (!(await canReadHistory(rel, ctx.actor))) throw forbidden("دسترسی به گزارش این مراجع مجاز نیست");
      const days = Math.min(Math.max(num(args.p_days, 30), 7), 365);
      const curFrom = new Date(Date.now() - days * 86400_000);
      const prevFrom = new Date(Date.now() - days * 2 * 86400_000);
      const canTests = await hasScope(id, "tests", ctx.actor);
      const canPaths = (await hasScope(id, "paths", ctx.actor)) || (rel.status === "archived" && (await canReadHistory(rel, ctx.actor)));
      const paths = canPaths ? await db.select().from(S.counselorPaths).where(eq(S.counselorPaths.relationshipId, id)) : [];
      const pathIds = paths.map((p) => p.id);
      const exercises = pathIds.length ? await db.select().from(S.counselorPathExercises).where(inArray(S.counselorPathExercises.pathId, pathIds)) : [];
      const steps = pathIds.length ? await db.select().from(S.counselorPathSteps).where(inArray(S.counselorPathSteps.pathId, pathIds)) : [];
      const subs = await db.select().from(S.counselorExerciseSubmissions).where(eq(S.counselorExerciseSubmissions.relationshipId, id)).orderBy(desc(S.counselorExerciseSubmissions.createdAt)).limit(40);
      const results = canTests && rel.clientUserId ? await db.select().from(S.testResults).where(eq(S.testResults.userId, rel.clientUserId)).orderBy(asc(S.testResults.computedAt)) : null;
      const testIds = results ? [...new Set(results.map((r) => r.testId))] : [];
      const tRows = testIds.length ? await db.select().from(S.tests).where(inArray(S.tests.id, testIds)) : [];
      const tById = new Map(tRows.map((t) => [t.id, t]));
      const notes = ctx.actor.id === rel.psychologistUserId
        ? await db.select().from(S.counselorPrivateNotes).where(and(eq(S.counselorPrivateNotes.relationshipId, id), isNull(S.counselorPrivateNotes.archivedAt))).orderBy(desc(S.counselorPrivateNotes.createdAt)).limit(20)
        : [];
      const metrics = await Promise.all(paths.map((p) => pathMetrics(p.id)));
      if (rel.status === "active") await logAccess(rel, ctx.actor, "view_progress", "progress_report", id, { days });

      return {
        period_days: days,
        exercise_participation: canPaths ? {
          total_assigned: exercises.filter((e) => e.status !== "archived").length,
          completed_total: exercises.filter((e) => e.status === "completed").length,
          remaining_total: exercises.filter((e) => ["pending", "in_progress", "needs_revision"].includes(e.status)).length,
          skipped_total: exercises.filter((e) => e.status === "skipped").length,
          steps_completed: steps.filter((s) => s.status === "completed").length,
          steps_total: steps.filter((s) => s.status !== "archived").length,
          submissions_current_period: subs.filter((s) => s.createdAt >= curFrom).length,
          submissions_previous_period: subs.filter((s) => s.createdAt >= prevFrom && s.createdAt < curFrom).length,
          paths: paths.map((p, i) => ({ id: p.id, title: p.title, status: p.status, metrics: metrics[i] })),
        } : null,
        test_results: results ? results.map((r) => ({
          attempt_id: r.attemptId, test_id: r.testId, test_title: tById.get(r.testId)?.titleFa ?? "آزمون",
          version_id: r.versionId, version_label: "نسخه‌ی آزمون", total_score: Number(r.totalScore),
          min_score: r.minScore === null ? null : Number(r.minScore), max_score: r.maxScore === null ? null : Number(r.maxScore),
          dimension_scores: r.dimensionScores, interpretation: r.interpretation, computed_at: r.computedAt.toISOString(),
        })) : null,
        self_reports: subs.map((s) => {
          const ex = exercises.find((e) => e.id === s.exerciseId);
          const p = paths.find((x) => x.id === s.pathId);
          return {
            id: s.id, exercise_id: s.exerciseId, exercise_title: ex?.title ?? "تمرین", exercise_type: ex?.exerciseType ?? "reflection",
            path_title: p?.title ?? "", submission_date: s.submissionDate, status: s.status, response: s.response,
            client_feedback: s.clientFeedback, counselor_feedback: s.counselorFeedback,
            counselor_feedback_at: s.counselorFeedbackAt?.toISOString() ?? null, created_at: s.createdAt.toISOString(),
          };
        }),
        counselor_reports: notes.map((n) => ({ id: n.id, title: n.title, body: n.body, category: n.category, created_at: n.createdAt.toISOString() })),
      };
    },
  });
}

export { sessionRow };
