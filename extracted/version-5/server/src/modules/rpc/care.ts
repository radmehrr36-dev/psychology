import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { publish, publishToUser } from "../../core/realtime.js";
import { assertNoOverlap, getRelationship, hasScope, requirePsychologist, requireScope, sessionRow } from "./counselor.js";
import { arr, bool, defineRpcGroup, num, obj, optStr, str, uuidOf } from "./types.js";

const MODES = ["online", "in_person", "phone"];

/** بررسی قرارگیری بازه‌ی درخواستی داخل برنامه‌ی فعال مشاور (با تطبیق نوع جلسه) */
async function assertWithinAvailability(psychologistUserId: string, at: Date, durationMinutes: number, mode: string): Promise<void> {
  const slots = await db.select().from(S.counselorAvailability)
    .where(and(eq(S.counselorAvailability.psychologistUserId, psychologistUserId), eq(S.counselorAvailability.isActive, true)));
  if (slots.length === 0) throw forbidden("مشاور در حال حاضر برنامه‌ی نوبت‌دهی فعالی ندارد.");
  const end = new Date(at.getTime() + durationMinutes * 60_000);
  const iso = at.toISOString().slice(0, 10);
  const weekday = (at.getUTCDay() + 1) % 7;
  const fits = slots.some((s) => {
    if (s.isBlocked) return false;
    if (s.specificDate ? s.specificDate !== iso : s.weekday !== weekday) return false;
    if (s.sessionMode !== mode) return false;
    const [sh, sm] = s.startTime.split(":").map(Number);
    const [eh, em] = s.endTime.split(":").map(Number);
    const open = new Date(`${iso}T00:00:00Z`).getTime() + (sh * 60 + sm) * 60_000;
    const close = new Date(new Date(`${iso}T00:00:00Z`).getTime() + (eh * 60 + em) * 60_000);
    return at.getTime() >= open && end.getTime() <= close;
  });
  if (!fits) throw forbidden("زمان انتخابی خارج از برنامه‌ی اعلام‌شده‌ی مشاور است یا نوع جلسه با آن بازه تطبیق ندارد.");
}

/** زمان‌های آزاد واقعی از counselor_availability منهای جلسات رزروشده */
async function availableSlots(relId: string, from: string, to: string) {
  const rel = (await db.select().from(S.psychologistClients).where(eq(S.psychologistClients.id, relId)).limit(1))[0];
  if (!rel) return [];
  const slots = await db.select().from(S.counselorAvailability)
    .where(and(eq(S.counselorAvailability.psychologistUserId, rel.psychologistUserId), eq(S.counselorAvailability.isActive, true)));
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T23:59:59Z`);
  const busy = await db.select().from(S.counselorSessions)
    .where(and(eq(S.counselorSessions.psychologistUserId, rel.psychologistUserId), inArray(S.counselorSessions.status, ["requested", "confirmed"]), sql`${S.counselorSessions.scheduledAt} between ${start} and ${end}`));
  const out: Array<{ scheduled_at: string; duration_minutes: number; session_mode: string; location_note: string | null }> = [];
  const now = Date.now();

  for (let d = new Date(start); d <= end; d = new Date(d.getTime() + 86400_000)) {
    const iso = d.toISOString().slice(0, 10);
    // 0 = شنبه مطابق فرمول قبلی
    const weekday = (d.getUTCDay() + 1) % 7;
    const daySlots = slots.filter((s) => (s.specificDate ? s.specificDate === iso : s.weekday === weekday));
    const blocked = daySlots.some((s) => s.isBlocked && s.specificDate === iso);
    if (blocked) continue;
    for (const s of daySlots) {
      if (s.isBlocked) continue;
      const [sh, sm] = s.startTime.split(":").map(Number);
      const [eh, em] = s.endTime.split(":").map(Number);
      let cursor = new Date(`${iso}T00:00:00Z`);
      cursor = new Date(cursor.getTime() + (sh * 60 + sm) * 60_000);
      const dayEnd = new Date(new Date(`${iso}T00:00:00Z`).getTime() + (eh * 60 + em) * 60_000);
      while (cursor.getTime() + s.slotMinutes * 60_000 <= dayEnd.getTime()) {
        const slotEnd = new Date(cursor.getTime() + s.slotMinutes * 60_000);
        const overlaps = busy.some((b) => b.scheduledAt < slotEnd && b.endsAt > cursor);
        if (!overlaps && cursor.getTime() > now + 3600_000) {
          out.push({ scheduled_at: cursor.toISOString(), duration_minutes: s.slotMinutes, session_mode: s.sessionMode, location_note: s.locationNote });
        }
        cursor = slotEnd;
      }
    }
  }
  return out.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)).slice(0, 120);
}

export function registerCareRpcs(): void {
  defineRpcGroup({
    async pro_manage_availability(args, ctx) {
      const psychId = await requirePsychologist(ctx.actor);
      const action = str(args.p_action);
      if (action === "list") {
        const rows = await db.select().from(S.counselorAvailability).where(eq(S.counselorAvailability.psychologistUserId, ctx.actor.id)).orderBy(asc(S.counselorAvailability.weekday));
        return rows.map((r) => ({
          id: r.id, weekday: r.weekday, specific_date: r.specificDate, start_time: r.startTime, end_time: r.endTime,
          slot_minutes: r.slotMinutes, session_mode: r.sessionMode, location_note: r.locationNote, is_blocked: r.isBlocked, is_active: r.isActive,
        }));
      }
      if (action === "delete") {
        await db.delete(S.counselorAvailability).where(and(eq(S.counselorAvailability.id, uuidOf(args.p_id)), eq(S.counselorAvailability.psychologistUserId, ctx.actor.id)));
        return true;
      }
      if (action === "save") {
        const p = obj(args.p_payload);
        const startTime = str(p.start_time);
        const endTime = str(p.end_time);
        if (!/^\d{2}:\d{2}/.test(startTime) || !/^\d{2}:\d{2}/.test(endTime) || endTime <= startTime) throw badRequest("بازه‌ی زمانی نامعتبر است.");
        const weekday = p.weekday == null || p.weekday === "" ? null : num(p.weekday);
        const specificDate = optStr(p.specific_date);
        if ((weekday === null) === (specificDate === null)) throw badRequest("یا روز هفته یا تاریخ مشخص را انتخاب کنید.");
        const base = {
          psychologistUserId: ctx.actor.id, psychologistId: psychId, weekday, specificDate,
          startTime: startTime.slice(0, 5), endTime: endTime.slice(0, 5),
          slotMinutes: Math.min(Math.max(num(p.slot_minutes, 50), 15), 180),
          sessionMode: MODES.includes(str(p.session_mode)) ? str(p.session_mode) : "online",
          locationNote: optStr(p.location_note), isBlocked: bool(p.is_blocked), isActive: bool(p.is_active, true),
        };
        const id = optStr(args.p_id);
        if (id) {
          await db.update(S.counselorAvailability).set(base).where(and(eq(S.counselorAvailability.id, id), eq(S.counselorAvailability.psychologistUserId, ctx.actor.id)));
          return id;
        }
        const [row] = await db.insert(S.counselorAvailability).values(base).$returningId();
        return row.id;
      }
      throw badRequest("عملیات نامعتبر است");
    },

    async pro_list_sessions(args, ctx) {
      await requirePsychologist(ctx.actor);
      const relId = optStr(args.p_relationship_id);
      const status = str(args.p_status);
      const rows = await db.select().from(S.counselorSessions)
        .where(and(eq(S.counselorSessions.psychologistUserId, ctx.actor.id), relId ? eq(S.counselorSessions.relationshipId, relId) : undefined, status ? eq(S.counselorSessions.status, status) : undefined))
        .orderBy(desc(S.counselorSessions.scheduledAt));
      const relIds = [...new Set(rows.map((r) => r.relationshipId))];
      const rels = relIds.length ? await db.select().from(S.psychologistClients).where(inArray(S.psychologistClients.id, relIds)) : [];
      const relById = new Map(rels.map((r) => [r.id, r]));
      const clientIds = [...new Set(rels.map((r) => r.clientUserId).filter(Boolean))] as string[];
      const profiles = clientIds.length ? await db.select().from(S.users).where(inArray(S.users.id, clientIds)) : [];
      const pById = new Map(profiles.map((p) => [p.id, p]));
      const consents = relIds.length ? await db.select().from(S.clientConsents).where(and(inArray(S.clientConsents.relationshipId, relIds), eq(S.clientConsents.status, "granted"))) : [];
      const cByRel = new Map(consents.map((c) => [c.relationshipId, c]));
      return rows.map((s) => {
        const rel = relById.get(s.relationshipId);
        const c = rel ? cByRel.get(rel.id) : null;
        const profile = rel?.clientUserId ? pById.get(rel.clientUserId) : null;
        const name = rel && c?.scopeViewProfile && ["active", "archived"].includes(rel.status) && profile?.fullName ? profile.fullName : (rel?.displayLabel ?? "");
        return sessionRow(s, name);
      });
    },

    async pro_create_session(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await requireScope(relId, "sessions", ctx.actor);
      const scheduledAt = new Date(str(args.p_scheduled_at));
      if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) throw badRequest("زمان جلسه باید در آینده باشد.");
      const duration = Math.min(Math.max(num(args.p_duration_minutes, 50), 15), 240);
      const mode = MODES.includes(str(args.p_mode)) ? str(args.p_mode) : "online";
      await assertWithinAvailability(ctx.actor.id, scheduledAt, duration, mode);
      const meetingUrl = optStr(args.p_meeting_url);
      if (meetingUrl && !/^https:\/\//i.test(meetingUrl)) throw badRequest("لینک جلسه آنلاین باید آدرس معتبر https:// باشد");
      const id = await withTransaction(async (tx) => {
        await assertNoOverlap(tx, { psychologistUserId: ctx.actor.id, clientUserId: rel.clientUserId!, scheduledAt, durationMinutes: duration });
        const [row] = await tx.insert(S.counselorSessions).values({
          relationshipId: relId, psychologistUserId: ctx.actor.id, clientUserId: rel.clientUserId!, centerId: rel.centerId,
          title: str(args.p_title).trim() || "جلسه‌ی مشاوره", sessionMode: mode, scheduledAt, durationMinutes: duration,
          endsAt: new Date(scheduledAt.getTime() + duration * 60_000), status: "confirmed", meetingUrl,
          locationNote: optStr(args.p_location_note), counselorNote: optStr(args.p_counselor_note), requestedBy: "psychologist",
        }).$returningId();
        await tx.update(S.psychologistClients).set({ lastInteractionAt: new Date() }).where(eq(S.psychologistClients.id, relId));
        await tx.insert(S.notifications).values({ userId: rel.clientUserId!, kind: "session_scheduled", title: "جلسه‌ی جدید ثبت شد", body: "یک جلسه‌ی مشاوره برای شما در تقویم ثبت شد.", link: "/account/sessions", relatedId: row.id });
        return row.id;
      });
      publish({ kind: "counselor", id: relId }, "session", { id, relationship_id: relId, psychologist_user_id: rel.psychologistUserId, client_user_id: rel.clientUserId });
      return id;
    },

    async pro_update_session(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_session_id);
      const action = str(args.p_action);
      const allowed = ["confirm", "reject", "cancel", "complete", "no_show", "reschedule", "update_details"];
      if (!allowed.includes(action)) throw badRequest("عملیات نامعتبر است");
      const meetingUrl = optStr(args.p_meeting_url);
      if (meetingUrl && !/^https:\/\//i.test(meetingUrl)) throw badRequest("لینک جلسه آنلاین باید آدرس معتبر https:// باشد");

      const relId = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.counselorSessions)
          .where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.psychologistUserId, ctx.actor.id))).limit(1).for("update");
        const s = rows[0];
        if (!s) throw notFound("جلسه یافت نشد");
        if (["confirm", "reschedule", "complete", "no_show", "update_details"].includes(action)) {
          if (!(await hasScope(s.relationshipId, "sessions", ctx.actor))) throw forbidden("ارتباط یا مجوز جلسات برای این مراجع فعال نیست");
        }
        const patch: Record<string, unknown> = { updatedAt: new Date() };
        if (action === "confirm") {
          await assertNoOverlap(tx, { psychologistUserId: s.psychologistUserId, clientUserId: s.clientUserId, scheduledAt: s.scheduledAt, durationMinutes: s.durationMinutes, excludeId: s.id });
          patch.status = "confirmed";
          if (meetingUrl) patch.meetingUrl = meetingUrl;
        } else if (action === "reject") { patch.status = "rejected"; patch.cancelReason = optStr(args.p_reason); patch.cancelledBy = ctx.actor.id; }
        else if (action === "cancel") { patch.status = "cancelled"; patch.cancelReason = optStr(args.p_reason); patch.cancelledBy = ctx.actor.id; }
        else if (action === "complete") patch.status = "completed";
        else if (action === "no_show") patch.status = "no_show";
        else if (action === "reschedule") {
          const at = new Date(str(args.p_scheduled_at));
          if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) throw badRequest("زمان جدید باید در آینده باشد");
          await assertWithinAvailability(s.psychologistUserId, at, s.durationMinutes, String(s.sessionMode ?? "online"));
          await assertNoOverlap(tx, { psychologistUserId: s.psychologistUserId, clientUserId: s.clientUserId, scheduledAt: at, durationMinutes: s.durationMinutes, excludeId: s.id });
          patch.scheduledAt = at; patch.endsAt = new Date(at.getTime() + s.durationMinutes * 60_000); patch.status = "confirmed";
          patch.proposedAlternativeAt = null; patch.proposedAlternativeBy = null; patch.proposedAlternativeNote = null;
        } else if (action === "update_details") {
          patch.meetingUrl = meetingUrl; patch.locationNote = optStr(args.p_location_note); patch.counselorNote = optStr(args.p_counselor_note);
        }
        await tx.update(S.counselorSessions).set(patch).where(eq(S.counselorSessions.id, id));
        await tx.update(S.psychologistClients).set({ lastInteractionAt: new Date() }).where(eq(S.psychologistClients.id, s.relationshipId));
        if (["confirmed", "rejected", "cancelled", "completed"].includes(String(patch.status ?? ""))) {
          await tx.insert(S.notifications).values({ userId: s.clientUserId, kind: "session_update", title: "به‌روزرسانی جلسه", body: `وضعیت جلسه‌ی «${s.title}» تغییر کرد.`, link: "/account/sessions", relatedId: id });
        }
        return s.relationshipId;
      });
      publish({ kind: "counselor", id: relId }, "session", { id, relationship_id: relId });
      return true;
    },

    async pro_propose_alternative(args, ctx) {
      await requirePsychologist(ctx.actor);
      const id = uuidOf(args.p_session_id);
      const newAt = new Date(str(args.p_new_at));
      if (Number.isNaN(newAt.getTime()) || newAt.getTime() <= Date.now() + 3600_000) throw badRequest("زمان جایگزین باید حداقل یک ساعت بعد باشد.");
      const relId = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.counselorSessions)
          .where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.psychologistUserId, ctx.actor.id))).limit(1).for("update");
        const s = rows[0];
        if (!s) throw notFound("جلسه یافت نشد");
        if (!["requested", "confirmed"].includes(s.status)) throw conflict("فقط جلسات در انتظار یا تأییدشده قابل جابه‌جایی هستند.");
        await assertNoOverlap(tx, { psychologistUserId: s.psychologistUserId, clientUserId: s.clientUserId, scheduledAt: newAt, durationMinutes: s.durationMinutes, excludeId: s.id });
        await tx.update(S.counselorSessions).set({ status: "alternative_proposed", proposedAlternativeAt: newAt, proposedAlternativeBy: ctx.actor.id, proposedAlternativeNote: optStr(args.p_note), updatedAt: new Date() }).where(eq(S.counselorSessions.id, id));
        await tx.insert(S.notifications).values({ userId: s.clientUserId, kind: "session_alternative", title: "پیشنهاد زمان جایگزین", body: "مشاور زمان جدیدی برای جلسه پیشنهاد داده است.", link: "/account/sessions", relatedId: id });
        return s.relationshipId;
      });
      publish({ kind: "counselor", id: relId }, "session", { id, relationship_id: relId });
      return true;
    },

    async pro_send_session_reminder(args, ctx) {
      const id = uuidOf(args.p_session_id);
      const [s] = await db.select().from(S.counselorSessions).where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.psychologistUserId, ctx.actor.id))).limit(1);
      if (!s) throw notFound("جلسه یافت نشد");
      const message = str(args.p_message).trim() || `یادآوری جلسه‌ی «${s.title}»`;
      const [row] = await db.insert(S.counselorSessionReminders).values({
        sessionId: id, relationshipId: s.relationshipId, psychologistUserId: ctx.actor.id, clientUserId: s.clientUserId, message: message.slice(0, 500),
      }).$returningId();
      await db.update(S.counselorSessions).set({ reminderSentAt: new Date() }).where(eq(S.counselorSessions.id, id));
      await db.insert(S.notifications).values({ userId: s.clientUserId, kind: "session_reminder", title: "یادآوری جلسه", body: message.slice(0, 500), link: "/account/sessions", relatedId: id });
      publishToUser(s.clientUserId, "reminder", { id: row.id });
      return row.id;
    },

    async client_available_slots(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.clientUserId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست");
      if (rel.status !== "active") throw conflict("ارتباط فعال نیست.");
      const from = str(args.p_from) || new Date().toISOString().slice(0, 10);
      const to = str(args.p_to) || new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
      return await availableSlots(relId, from, to);
    },

    async client_request_session(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.clientUserId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست");
      if (!(await hasScope(relId, "sessions", { ...ctx.actor, id: rel.psychologistUserId, accountKind: "psychologist" } as never))) {
        const consent = await db.select().from(S.clientConsents).where(and(eq(S.clientConsents.relationshipId, relId), eq(S.clientConsents.status, "granted"))).limit(1);
        if (rel.status !== "active" || !consent[0]?.scopeSessions) throw forbidden("مجوز جلسات برای این ارتباط فعال نیست.");
      }
      const at = new Date(str(args.p_scheduled_at));
      if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now() + 3600_000) throw badRequest("زمان انتخاب‌شده باید حداقل یک ساعت بعد باشد.");
      const mode = MODES.includes(str(args.p_mode)) ? str(args.p_mode) : "online";
      const duration = 50;
      await assertWithinAvailability(rel.psychologistUserId, at, duration, mode);
      const id = await withTransaction(async (tx) => {
        await assertNoOverlap(tx, { psychologistUserId: rel.psychologistUserId, clientUserId: ctx.actor.id, scheduledAt: at, durationMinutes: duration });
        const [row] = await tx.insert(S.counselorSessions).values({
          relationshipId: relId, psychologistUserId: rel.psychologistUserId, clientUserId: ctx.actor.id, centerId: rel.centerId,
          title: "جلسه‌ی مشاوره", sessionMode: mode, scheduledAt: at, durationMinutes: duration,
          endsAt: new Date(at.getTime() + duration * 60_000), status: "requested", clientNote: optStr(args.p_note), requestedBy: "client",
        }).$returningId();
        await tx.insert(S.notifications).values({ userId: rel.psychologistUserId, kind: "session_request", title: "درخواست نوبت جدید", body: "یک درخواست جلسه در انتظار تأیید شماست.", link: "/pro/sessions", relatedId: row.id });
        return row.id;
      });
      publish({ kind: "counselor", id: relId }, "session", { id, relationship_id: relId });
      return id;
    },

    async client_cancel_session(args, ctx) {
      const id = uuidOf(args.p_session_id);
      const relId = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.counselorSessions)
          .where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.clientUserId, ctx.actor.id))).limit(1).for("update");
        const s = rows[0];
        if (!s) throw notFound("جلسه یافت نشد");
        if (!["requested", "confirmed", "alternative_proposed"].includes(s.status)) throw conflict("این جلسه قابل لغو نیست.");
        await tx.update(S.counselorSessions).set({ status: "cancelled", cancelReason: optStr(args.p_reason) ?? "لغو توسط مراجع", cancelledBy: ctx.actor.id, updatedAt: new Date() }).where(eq(S.counselorSessions.id, id));
        await tx.insert(S.notifications).values({ userId: s.psychologistUserId, kind: "session_cancelled", title: "لغو جلسه", body: `جلسه‌ی «${s.title}» توسط مراجع لغو شد.`, link: "/pro/sessions", relatedId: id });
        return s.relationshipId;
      });
      publish({ kind: "counselor", id: relId }, "session", { id, relationship_id: relId });
      return true;
    },

    async client_respond_alternative(args, ctx) {
      const id = uuidOf(args.p_session_id);
      const accept = bool(args.p_accept);
      const [s0] = await db.select({ psychologistUserId: S.counselorSessions.psychologistUserId, clientUserId: S.counselorSessions.clientUserId })
        .from(S.counselorSessions).where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.clientUserId, ctx.actor.id))).limit(1);
      const relId = await withTransaction(async (tx) => {
        const rows = await tx.select().from(S.counselorSessions)
          .where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.clientUserId, ctx.actor.id))).limit(1).for("update");
        const s = rows[0];
        if (!s) throw notFound("جلسه یافت نشد");
        if (s.status !== "alternative_proposed" || !s.proposedAlternativeAt) throw conflict("پیشنهاد فعالی برای این جلسه وجود ندارد.");
        if (accept) {
          await assertNoOverlap(tx, { psychologistUserId: s.psychologistUserId, clientUserId: s.clientUserId, scheduledAt: s.proposedAlternativeAt, durationMinutes: s.durationMinutes, excludeId: s.id });
          await tx.update(S.counselorSessions).set({
            scheduledAt: s.proposedAlternativeAt, endsAt: new Date(s.proposedAlternativeAt.getTime() + s.durationMinutes * 60_000),
            status: "confirmed", proposedAlternativeAt: null, proposedAlternativeBy: null, proposedAlternativeNote: null, updatedAt: new Date(),
          }).where(eq(S.counselorSessions.id, id));
        } else {
          await tx.update(S.counselorSessions).set({ status: "requested", proposedAlternativeAt: null, proposedAlternativeBy: null, proposedAlternativeNote: null, updatedAt: new Date() }).where(eq(S.counselorSessions.id, id));
        }
        await tx.insert(S.notifications).values({ userId: s.psychologistUserId, kind: "session_alternative_reply", title: accept ? "زمان جایگزین پذیرفته شد" : "زمان جایگزین رد شد", body: `پاسخ مراجع به پیشنهاد جلسه‌ی «${s.title}» ثبت شد.`, link: "/pro/sessions", relatedId: id });
        return s.relationshipId;
      });
      publish({ kind: "counselor", id: relId }, "session", { id, relationship_id: relId, psychologist_user_id: s0?.psychologistUserId, client_user_id: ctx.actor.id });
      return true;
    },

    async client_mark_reminder_read(args, ctx) {
      await db.update(S.counselorSessionReminders).set({ readAt: new Date() })
        .where(and(eq(S.counselorSessionReminders.id, uuidOf(args.p_reminder_id)), eq(S.counselorSessionReminders.clientUserId, ctx.actor.id)));
      return true;
    },

    async rate_session(args, ctx) {
      const id = uuidOf(args.p_session_id);
      const [s] = await db.select().from(S.counselorSessions).where(and(eq(S.counselorSessions.id, id), eq(S.counselorSessions.clientUserId, ctx.actor.id))).limit(1);
      if (!s) throw notFound("جلسه یافت نشد");
      if (s.status !== "completed") throw conflict("امتیاز فقط برای جلسه‌ی تکمیل‌شده ثبت می‌شود.");
      const rating = Math.min(Math.max(num(args.p_rating, 5), 1), 5);
      await db.insert(S.sessionRatings).values({ sessionId: id, raterUserId: ctx.actor.id, psychologistUserId: s.psychologistUserId, rating, comment: optStr(args.p_comment) })
        .onDuplicateKeyUpdate({ set: { rating, comment: optStr(args.p_comment) } });
      return true;
    },

    /* ─────────── پیام‌رسانی مشاور و مراجع ─────────── */
    async send_counselor_message(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.status !== "active") throw conflict("ارتباط فعال نیست.");
      const consent = await db.select().from(S.clientConsents).where(and(eq(S.clientConsents.relationshipId, relId), eq(S.clientConsents.status, "granted"))).limit(1);
      if (!consent[0]?.scopeMessaging) throw forbidden("مجوز پیام‌رسانی برای این ارتباط فعال نیست.");
      const body = str(args.p_body).trim();
      if (!body || body.length > 5000) throw badRequest("متن پیام باید بین ۱ تا ۵۰۰۰ کاراکتر باشد.");
      const senderKind = rel.psychologistUserId === ctx.actor.id ? "psychologist" : "client";
      const [row] = await db.insert(S.counselorMessages).values({
        relationshipId: relId, psychologistUserId: rel.psychologistUserId, clientUserId: rel.clientUserId!,
        senderUserId: ctx.actor.id, senderKind, body,
      }).$returningId();
      await db.update(S.psychologistClients).set({ lastInteractionAt: new Date() }).where(eq(S.psychologistClients.id, relId));
      const peer = senderKind === "psychologist" ? rel.clientUserId! : rel.psychologistUserId;
      await db.insert(S.notifications).values({ userId: peer, kind: "message", title: "پیام جدید", body: body.slice(0, 120), link: senderKind === "psychologist" ? "/account/messages" : "/pro/messages", relatedId: relId });
      publish({ kind: "counselor", id: relId }, "message", { id: row.id, relationship_id: relId, psychologist_user_id: rel.psychologistUserId, client_user_id: rel.clientUserId });
      return row.id;
    },

    async send_counselor_attachment(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.status !== "active") throw conflict("ارتباط فعال نیست.");
      // همان سیاست دسترسی پیام متنی: رضایت پیام‌رسانی لازم است
      const consent = await db.select().from(S.clientConsents).where(and(eq(S.clientConsents.relationshipId, relId), eq(S.clientConsents.status, "granted"))).limit(1);
      if (!consent[0]?.scopeMessaging) throw forbidden("مجوز پیام‌رسانی برای این ارتباط فعال نیست.");
      // قرارداد فرانت‌اند (p_attachment_path/...) و قرارداد قدیمی (p_attachment_url/...) هر دو پذیرفته می‌شوند
      const rawPath = optStr(args.p_attachment_path) ?? str(args.p_attachment_url);
      const path = rawPath.replace(/^\/+/, "");
      if (!path) throw badRequest("آدرس فایل نامعتبر است.");
      // مالکیت فایل: باید همین کاربر در همین نشست آپلود کرده باشد (ردیف media با uploaded_by)
      const [media] = await db.select().from(S.media)
        .where(and(eq(S.media.bucket, "chat-attachments"), eq(S.media.storagePath, path), eq(S.media.uploadedBy, ctx.actor.id))).limit(1);
      if (!media) throw forbidden("فایل متعلق به ارتباط دیگری است یا یافت نشد.");
      const senderKind = rel.psychologistUserId === ctx.actor.id ? "psychologist" : "client";
      const kind = optStr(args.p_attachment_kind);
      const [row] = await db.insert(S.counselorMessages).values({
        relationshipId: relId, psychologistUserId: rel.psychologistUserId, clientUserId: rel.clientUserId!,
        senderUserId: ctx.actor.id, senderKind,
        body: str(args.p_body).trim() || str(args.p_caption).trim() || (optStr(args.p_attachment_title) ?? "فایل پیوست"),
        attachmentUrl: path, attachmentTitle: optStr(args.p_attachment_title), attachmentMime: kind ?? optStr(args.p_attachment_mime) ?? media.mimeType,
        attachmentSize: args.p_attachment_size == null ? media.sizeBytes : num(args.p_attachment_size),
      }).$returningId();
      publish({ kind: "counselor", id: relId }, "message", { id: row.id, relationship_id: relId, psychologist_user_id: rel.psychologistUserId, client_user_id: rel.clientUserId });
      return row.id;
    },

    async mark_counselor_messages_read(args, ctx) {
      const relId = uuidOf(args.p_relationship_id);
      const rel = await getRelationship(relId, ctx.actor);
      if (rel.status !== "active" && rel.status !== "archived") throw conflict("ارتباط فعال نیست.");
      // هماهنگ با سیاست پیام‌رسانی: بدون رضایت پیام‌رسانی، علامت‌گذاری معنا ندارد
      const consent = await db.select().from(S.clientConsents).where(and(eq(S.clientConsents.relationshipId, relId), eq(S.clientConsents.status, "granted"))).limit(1);
      if (!consent[0]?.scopeMessaging) throw forbidden("مجوز پیام‌رسانی برای این ارتباط فعال نیست.");
      await db.update(S.counselorMessages).set({ readAt: new Date() })
        .where(and(eq(S.counselorMessages.relationshipId, relId), isNull(S.counselorMessages.readAt), sql`${S.counselorMessages.senderUserId} <> ${ctx.actor.id}`));
      publish({ kind: "counselor", id: relId }, "read", { relationship_id: relId });
      return true;
    },
  });
}

export { arr };
