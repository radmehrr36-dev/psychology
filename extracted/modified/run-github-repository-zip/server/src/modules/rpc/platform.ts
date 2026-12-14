import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, withTransaction } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { can, isAdmin, requirePermission, requireUsable, writeAudit } from "../../core/permissions.js";
import { publish, publishToUser } from "../../core/realtime.js";
import { hashPassword, randomToken, sha256 } from "../../core/crypto.js";
import { env } from "../../env.js";
import { bool, defineRpcGroup, num, obj, optStr, str, uuidOf } from "./types.js";
import { consumeOtp, issueOtp, normalizeEmail, normalizePhone } from "../auth/service.js";

const APP_ROLES = ["super_admin", "admin", "content_manager", "test_manager", "support_agent", "psychology_reviewer"];

export function registerPlatformRpcs(): void {
  defineRpcGroup({
    /* ─────────── عمومی ─────────── */
    async touch_last_seen(_args, ctx) {
      if (!ctx.actor.id) return true;
      await db.update(S.users).set({ lastSeenAt: new Date() }).where(eq(S.users.id, ctx.actor.id));
      const day = new Date().toISOString().slice(0, 10);
      await db.insert(S.userActivityDays).values({ userId: ctx.actor.id, day }).onDuplicateKeyUpdate({ set: { day } });
      return true;
    },

    async has_permission(args, ctx) {
      return can(ctx.actor, str(args.p_resource), str(args.p_action));
    },

    /* ─────────── اعلان‌ها ─────────── */
    async my_notifications(args, ctx) {
      const limit = Math.min(Math.max(num(args.p_limit, 30), 1), 100);
      const rows = await db.select().from(S.notifications).where(eq(S.notifications.userId, ctx.actor.id)).orderBy(desc(S.notifications.createdAt)).limit(limit);
      return rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, related_id: n.relatedId, is_read: n.isRead, created_at: n.createdAt.toISOString() }));
    },
    async my_unread_count(_args, ctx) {
      const [row] = await db.select({ n: sql<number>`count(*)` }).from(S.notifications).where(and(eq(S.notifications.userId, ctx.actor.id), eq(S.notifications.isRead, false)));
      return Number(row?.n ?? 0);
    },
    async mark_notification_read(args, ctx) {
      await db.update(S.notifications).set({ isRead: true }).where(and(eq(S.notifications.id, uuidOf(args.p_id)), eq(S.notifications.userId, ctx.actor.id)));
      publishToUser(ctx.actor.id, "notification_read", { id: args.p_id });
      return true;
    },
    async mark_all_notifications_read(_args, ctx) {
      await db.update(S.notifications).set({ isRead: true }).where(and(eq(S.notifications.userId, ctx.actor.id), eq(S.notifications.isRead, false)));
      publishToUser(ctx.actor.id, "notification_read", { all: true });
      return true;
    },

    /* ─────────── مدیریت حساب‌ها ─────────── */
    async admin_search_accounts_hardening(args, ctx) {
      requirePermission(ctx.actor, "users", "read");
      const search = str(args.p_search).trim().toLowerCase();
      const kind = str(args.p_kind);
      const status = str(args.p_status);
      const page = Math.max(num(args.p_page, 0), 0);
      const pageSize = Math.min(Math.max(num(args.p_page_size, 10), 1), 100);
      const conditions = [];
      if (kind) conditions.push(eq(S.users.accountKind, kind));
      if (status) conditions.push(eq(S.users.accountStatus, status));
      if (search) conditions.push(or(sql`lower(${S.users.fullName}) like ${`%${search}%`}`, sql`lower(${S.users.email}) like ${`%${search}%`}`, sql`${S.users.phone} like ${`%${search}%`}`, sql`lower(${S.users.username}) like ${`%${search}%`}`)!);
      const where = conditions.length ? and(...conditions) : undefined;
      const [total] = await db.select({ n: sql<number>`count(*)` }).from(S.users).where(where);
      const rows = await db.select().from(S.users).where(where).orderBy(desc(S.users.createdAt)).limit(pageSize).offset(page * pageSize);
      return {
        total: Number(total?.n ?? 0),
        page, page_size: pageSize,
        items: rows.map((u) => ({
          id: u.id, email: u.email, phone: u.phone, username: u.username, full_name: u.fullName, avatar_url: u.avatarUrl,
          role: u.role, account_kind: u.accountKind, account_status: u.accountStatus,
          contact_verified_at: u.contactVerifiedAt?.toISOString() ?? null, last_seen_at: u.lastSeenAt?.toISOString() ?? null,
          created_at: u.createdAt.toISOString(),
        })),
      };
    },

    async admin_change_account_hardening(args, ctx) {
      requirePermission(ctx.actor, "users", "write");
      const userId = uuidOf(args.p_user_id);
      const kind = optStr(args.p_kind);
      const status = optStr(args.p_status);
      if (userId === ctx.actor.id && status && status !== "active") throw forbidden("تغییر وضعیت حساب خودتان مجاز نیست.");
      if (userId === ctx.actor.id && kind && kind !== ctx.actor.accountKind) throw forbidden("تغییر نوع حساب خودتان مجاز نیست.");
      const [target] = await db.select().from(S.users).where(eq(S.users.id, userId)).limit(1);
      if (!target) throw notFound("کاربر یافت نشد.");
      if (target.role === "super_admin" && status && status !== "active") {
        const [count] = await db.select({ n: sql<number>`count(*)` }).from(S.users).where(and(eq(S.users.role, "super_admin"), eq(S.users.accountStatus, "active")));
        if (Number(count?.n ?? 0) <= 1) throw conflict("آخرین مدیر ارشد فعال قابل تعلیق نیست.");
      }
      await db.update(S.users).set({
        ...(kind && ["user", "psychologist", "support_specialist"].includes(kind) ? { accountKind: kind } : {}),
        ...(status && ["active", "suspended", "pending"].includes(status) ? { accountStatus: status } : {}),
        updatedAt: new Date(),
      }).where(eq(S.users.id, userId));
      if (status === "suspended") {
        await db.update(S.sessions).set({ revokedAt: new Date() }).where(and(eq(S.sessions.userId, userId), isNull(S.sessions.revokedAt)));
      }
      await writeAudit(ctx.actor, "admin.account.change", "users", { resourceId: userId, metadata: { kind, status, reason: optStr(args.p_reason) } });
      return true;
    },

    async admin_set_account_status(args, ctx) {
      requirePermission(ctx.actor, "users", "write");
      const userId = uuidOf(args.p_user_id);
      const status = str(args.p_status);
      if (!["active", "suspended", "pending"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
      if (userId === ctx.actor.id && status !== "active") throw forbidden("تغییر وضعیت حساب خودتان مجاز نیست.");
      const [target] = await db.select().from(S.users).where(eq(S.users.id, userId)).limit(1);
      if (!target) throw notFound("کاربر یافت نشد.");
      if (target.role === "super_admin" && ctx.actor.role !== "super_admin") throw forbidden("تغییر وضعیت مدیر ارشد فقط با مدیر ارشد مجاز است.");
      if (target.role === "super_admin" && status !== "active") {
        const [count] = await db.select({ n: sql<number>`count(*)` }).from(S.users).where(and(eq(S.users.role, "super_admin"), eq(S.users.accountStatus, "active")));
        if (Number(count?.n ?? 0) <= 1) throw conflict("آخرین مدیر ارشد فعال قابل تعلیق نیست.");
      }
      await withTransaction(async (tx) => {
        await tx.update(S.users).set({ accountStatus: status, updatedAt: new Date() }).where(eq(S.users.id, userId));
        // معلق‌شدن حساب باید نشست‌های فعال را فوراً بی‌اعتبار کند
        if (status !== "active") {
          await tx.update(S.sessions).set({ revokedAt: new Date() }).where(and(eq(S.sessions.userId, userId), isNull(S.sessions.revokedAt)));
        }
      });
      await writeAudit(ctx.actor, "admin.account.status", "users", { resourceId: userId, metadata: { status } });
      return true;
    },

    async admin_set_account_kind(args, ctx) {
      requirePermission(ctx.actor, "users", "write");
      const kind = str(args.p_kind);
      if (!["user", "psychologist", "support_specialist"].includes(kind)) throw badRequest("نوع حساب نامعتبر است.");
      const userId = uuidOf(args.p_user_id);
      if (userId === ctx.actor.id) throw forbidden("تغییر نوع حساب خودتان مجاز نیست.");
      await db.update(S.users).set({ accountKind: kind, updatedAt: new Date() }).where(eq(S.users.id, userId));
      await writeAudit(ctx.actor, "admin.account.kind", "users", { resourceId: userId, metadata: { kind } });
      return true;
    },

    async admin_change_admin_role_hardening(args, ctx) {
      if (ctx.actor.role !== "super_admin") throw forbidden("فقط مدیر ارشد می‌تواند نقش مدیریتی را تغییر دهد.");
      const userId = uuidOf(args.p_user_id);
      const role = optStr(args.p_role);
      if (role && !APP_ROLES.includes(role)) throw badRequest("نقش نامعتبر است.");
      const [target] = await db.select().from(S.users).where(eq(S.users.id, userId)).limit(1);
      if (!target) throw notFound("کاربر یافت نشد.");
      if (target.role === "super_admin" && role !== "super_admin") {
        const [count] = await db.select({ n: sql<number>`count(*)` }).from(S.users).where(and(eq(S.users.role, "super_admin"), eq(S.users.accountStatus, "active")));
        if (Number(count?.n ?? 0) <= 1) throw conflict("حذف آخرین مدیر ارشد ممکن نیست.");
      }
      if (userId === ctx.actor.id && role !== "super_admin") throw forbidden("تنزل نقش خودتان مجاز نیست.");
      await db.update(S.users).set({ role, updatedAt: new Date() }).where(eq(S.users.id, userId));
      await writeAudit(ctx.actor, "admin.role.change", "users", { resourceId: userId, metadata: { role } });
      return true;
    },

    async admin_invite_admin(args, ctx) {
      if (ctx.actor.role !== "super_admin") throw forbidden();
      const email = str(args.p_email).trim().toLowerCase();
      const role = str(args.p_role);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw badRequest("ایمیل معتبر نیست.");
      if (!APP_ROLES.includes(role) || role === "super_admin") throw badRequest("نقش دعوت‌شده مجاز نیست.");
      const token = randomToken(24);
      const [row] = await db.insert(S.adminInvites).values({
        email, role, tokenHash: sha256(token), invitedBy: ctx.actor.id, invitedByEmail: ctx.actor.email,
        expiresAt: new Date(Date.now() + 7 * 86400_000),
      }).$returningId();
      await writeAudit(ctx.actor, "admin.invite", "admin_invites", { resourceId: row.id, metadata: { role } });
      return { id: row.id, invite_url: `${env.PUBLIC_APP_URL}/register?invite=${token}`, expires_at: new Date(Date.now() + 7 * 86400_000).toISOString() };
    },

    async admin_accept_invite(args, ctx) {
      const token = str(args.p_token);
      const [invite] = await db.select().from(S.adminInvites).where(and(eq(S.adminInvites.tokenHash, sha256(token)), eq(S.adminInvites.status, "pending"))).limit(1);
      if (!invite || invite.expiresAt.getTime() < Date.now()) throw notFound("دعوت‌نامه معتبر نیست.");
      if (!ctx.actor.email || ctx.actor.email.toLowerCase() !== invite.email) throw forbidden("این دعوت‌نامه برای حساب شما نیست.");
      await withTransaction(async (tx) => {
        await tx.update(S.users).set({ role: invite.role, accountStatus: "active", contactVerifiedAt: new Date() }).where(eq(S.users.id, ctx.actor.id));
        await tx.update(S.adminInvites).set({ status: "accepted", acceptedAt: new Date() }).where(eq(S.adminInvites.id, invite.id));
      });
      await writeAudit(ctx.actor, "admin.invite.accept", "admin_invites", { resourceId: invite.id });
      return true;
    },

    async admin_revoke_invite(args, ctx) {
      requirePermission(ctx.actor, "admins", "write");
      await db.update(S.adminInvites).set({ status: "revoked" }).where(eq(S.adminInvites.id, uuidOf(args.p_id)));
      return true;
    },

    async admin_reset_user_password(args, ctx) {
      requirePermission(ctx.actor, "users", "write");
      const password = str(args.p_password);
      if (password.length < 8) throw badRequest("رمز باید حداقل ۸ کاراکتر باشد.");
      const userId = uuidOf(args.p_user_id);
      if (userId === ctx.actor.id) throw forbidden("برای تغییر رمز خودتان از صفحه‌ی پروفایل استفاده کنید.");
      const [target] = await db.select().from(S.users).where(eq(S.users.id, userId)).limit(1);
      if (!target) throw notFound("کاربر یافت نشد.");
      // جلوگیری از تصاحب حساب مدیر ارشد/مدیران توسط نقش‌های پایین‌تر
      if (target.role && ctx.actor.role !== "super_admin") throw forbidden("ریست رمز حساب‌های مدیریتی فقط با مدیر ارشد مجاز است.");
      const hash = await hashPassword(password);
      await withTransaction(async (tx) => {
        await tx.update(S.users).set({ passwordHash: hash, updatedAt: new Date() }).where(eq(S.users.id, userId));
        await tx.update(S.sessions).set({ revokedAt: new Date() }).where(and(eq(S.sessions.userId, userId), isNull(S.sessions.revokedAt)));
      });
      await writeAudit(ctx.actor, "admin.password.reset", "users", { resourceId: userId });
      return true;
    },

    async admin_add_user_note(args, ctx) {
      requirePermission(ctx.actor, "users", "write");
      const note = str(args.p_note).trim();
      if (note.length < 3 || note.length > 2000) throw badRequest("متن یادداشت باید بین ۳ تا ۲۰۰۰ کاراکتر باشد.");
      const userId = uuidOf(args.p_user_id);
      const [row] = await db.insert(S.userNotes).values({ userId, authorId: ctx.actor.id, authorEmail: ctx.actor.email, note }).$returningId();
      await writeAudit(ctx.actor, "admin.user.note", "user_notes", { resourceId: row.id, metadata: { userId } });
      return true;
    },

    /** DAU/MAU واقعی از جدول user_activity_days — داده‌ی گذشته بازسازی نمی‌شود */
    async admin_active_users(_args, ctx) {
      requirePermission(ctx.actor, "users", "read");
      const dayMs = 86400_000;
      const dayString = (offsetDays: number) => {
        const d = new Date(Date.now() - offsetDays * dayMs);
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
      };
      const today = dayString(0);
      const yesterday = dayString(1);
      const mauStart = dayString(29);
      const prevMauStart = dayString(59);
      const distinct = async (from: string, toExclusive?: string) => {
        const where = toExclusive
          ? and(sql`${S.userActivityDays.day} >= ${from}`, sql`${S.userActivityDays.day} < ${toExclusive}`)
          : sql`${S.userActivityDays.day} >= ${from}`;
        const [row] = await db.select({ n: sql<number>`count(distinct ${S.userActivityDays.userId})` }).from(S.userActivityDays).where(where);
        return Number(row?.n ?? 0);
      };
      const [dau, dauPrev, mau, mauPrev, tracking] = await Promise.all([
        distinct(today), distinct(yesterday), distinct(mauStart), distinct(prevMauStart, mauStart),
        db.select({ first: sql<string | null>`min(${S.userActivityDays.day})` }).from(S.userActivityDays),
      ]);
      const trackingSince = tracking[0]?.first ?? null;
      return {
        dau, dau_prev: dauPrev, mau, mau_prev: mauPrev,
        tracking_since: trackingSince ? String(trackingSince).slice(0, 10) : null,
        as_of: today,
        definitions: { dau: "کاربران یکتای دارای رخداد فعالیت امروز (به وقت تهران)", mau: "کاربران یکتای ۳۰ روز اخیر", prev_window: "۳۰ روز پیش از بازه‌ی جاری" },
      };
    },

    async admin_dashboard_overview(args, ctx) {
      if (!isAdmin(ctx.actor)) throw forbidden();
      const days = Math.min(Math.max(num(args.p_days, 30), 1), 365);
      const since = new Date(Date.now() - days * 86400_000);
      const prevSince = new Date(Date.now() - days * 2 * 86400_000);
      const countOf = async (table: Parameters<typeof db.select>[0] extends never ? never : any, where?: ReturnType<typeof eq>) => {
        const [row] = await db.select({ n: sql<number>`count(*)` }).from(table).where(where);
        return Number(row?.n ?? 0);
      };
      const out: Record<string, unknown> = { period_days: days };
      if (can(ctx.actor, "users", "read")) {
        const [usersTotal] = await db.select({ n: sql<number>`count(*)` }).from(S.users);
        const [newUsers] = await db.select({ n: sql<number>`count(*)` }).from(S.users).where(sql`${S.users.createdAt} >= ${since}`);
        const [prevNewUsers] = await db.select({ n: sql<number>`count(*)` }).from(S.users)
          .where(and(sql`${S.users.createdAt} >= ${prevSince}`, sql`${S.users.createdAt} < ${since}`));
        const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() - offset * 86400_000));
        const [activeToday] = await db.select({ n: sql<number>`count(distinct ${S.userActivityDays.userId})` }).from(S.userActivityDays).where(eq(S.userActivityDays.day, day(0)));
        const [activePrev] = await db.select({ n: sql<number>`count(distinct ${S.userActivityDays.userId})` }).from(S.userActivityDays).where(eq(S.userActivityDays.day, day(1)));
        out.users_total = Number(usersTotal?.n ?? 0);
        out.users_new = Number(newUsers?.n ?? 0);
        out.users_new_prev = Number(prevNewUsers?.n ?? 0);
        out.users_active = Number(activeToday?.n ?? 0);
        out.users_active_prev = Number(activePrev?.n ?? 0);
      }
      if (can(ctx.actor, "tests", "read")) {
        const [attempts] = await db.select({ n: sql<number>`count(*)` }).from(S.testAttempts).where(sql`${S.testAttempts.startedAt} >= ${since}`);
        const [prevAttempts] = await db.select({ n: sql<number>`count(*)` }).from(S.testAttempts)
          .where(and(sql`${S.testAttempts.startedAt} >= ${prevSince}`, sql`${S.testAttempts.startedAt} < ${since}`));
        const [completed] = await db.select({ n: sql<number>`count(*)` }).from(S.testAttempts).where(and(eq(S.testAttempts.status, "completed"), sql`${S.testAttempts.completedAt} >= ${since}`));
        const [prevCompleted] = await db.select({ n: sql<number>`count(*)` }).from(S.testAttempts)
          .where(and(eq(S.testAttempts.status, "completed"), sql`${S.testAttempts.completedAt} >= ${prevSince}`, sql`${S.testAttempts.completedAt} < ${since}`));
        const [attemptsTotal] = await db.select({ n: sql<number>`count(*)` }).from(S.testAttempts);
        out.attempts_started = Number(attempts?.n ?? 0);
        out.attempts_started_prev = Number(prevAttempts?.n ?? 0);
        out.attempts_completed = Number(completed?.n ?? 0);
        out.attempts_completed_prev = Number(prevCompleted?.n ?? 0);
        out.attempts_total = Number(attemptsTotal?.n ?? 0);
        out.tests_published = await countOf(S.tests, eq(S.tests.status, "published"));
      }
      if (can(ctx.actor, "psychologists", "read")) {
        const [psychActive] = await db.select({ n: sql<number>`count(*)` }).from(S.psychologists)
          .where(and(eq(S.psychologists.isActive, true), eq(S.psychologists.verificationStatus, "verified")));
        const [psychPending] = await db.select({ n: sql<number>`count(*)` }).from(S.psychologistApplications).where(eq(S.psychologistApplications.status, "pending"));
        out.psychologists_active = Number(psychActive?.n ?? 0);
        out.applications_pending = Number(psychPending?.n ?? 0);
      }
      if (can(ctx.actor, "support", "read")) {
        const [ticketsOpen] = await db.select({ n: sql<number>`count(*)` }).from(S.supportMessages).where(inArray(S.supportMessages.status, ["new", "in_progress"]));
        out.tickets_open = Number(ticketsOpen?.n ?? 0);
      }
      if (can(ctx.actor, "content", "read")) {
        out.articles_published = await countOf(S.articles, eq(S.articles.status, "published"));
        out.books_published = await countOf(S.books, eq(S.books.status, "published"));
        out.magazines_published = await countOf(S.magazines, eq(S.magazines.status, "published"));
      }
      return out;
    },

    /** سری زمانی پیوسته‌ی رشد کاربران (بدون بازسازی داده‌ی ثبت‌نشده) */
    async admin_growth_series(args, ctx) {
      requirePermission(ctx.actor, "users", "read");
      const days = Math.min(Math.max(num(args.p_days, 30), 1), 365);
      const start = new Date(Date.now() - (days - 1) * 86400_000);
      const key = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
      const sinceDay = key(start);
      const signupRows = await db.select({ day: sql<string>`date(${S.users.createdAt})`, n: sql<number>`count(*)` })
        .from(S.users).where(sql`${S.users.createdAt} >= ${start}`).groupBy(sql`date(${S.users.createdAt})`);
      const activityRows = await db.select({ day: S.userActivityDays.day, n: sql<number>`count(distinct ${S.userActivityDays.userId})` })
        .from(S.userActivityDays).where(sql`${S.userActivityDays.day} >= ${sinceDay}`).groupBy(S.userActivityDays.day);
      const signupMap = new Map(signupRows.map((r) => [String(r.day).slice(0, 10), Number(r.n)]));
      const activeMap = new Map(activityRows.map((r) => [String(r.day).slice(0, 10), Number(r.n)]));
      const out: Array<{ day: string; signups: number; active: number }> = [];
      for (let i = 0; i < days; i += 1) {
        const k = key(new Date(start.getTime() + i * 86400_000));
        out.push({ day: k, signups: signupMap.get(k) ?? 0, active: activeMap.get(k) ?? 0 });
      }
      return out;
    },

    /* ─────────── اتصال امن روش ورود دوم (ایمیل/موبایل) ─────────── */
    async request_login_method(args, ctx) {
      requireUsable(ctx.actor);
      const kind = str(args.p_kind);
      if (kind !== "email" && kind !== "phone") throw badRequest("نوع روش ورود نامعتبر است.");
      const raw = str(args.p_value).trim();
      const value = kind === "email" ? normalizeEmail(raw) : normalizePhone(raw);
      if (!value) throw badRequest("مقدار واردشده معتبر نیست.");
      if (kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) throw badRequest("ایمیل معتبر نیست.");
      const [duplicate] = await db.select({ id: S.users.id }).from(S.users)
        .where(kind === "email" ? eq(S.users.email, value) : eq(S.users.phone, value)).limit(1);
      if (duplicate && duplicate.id !== ctx.actor.id) throw conflict("این اطلاعات قبلاً در حساب دیگری ثبت شده است.");
      if (duplicate && duplicate.id === ctx.actor.id) throw conflict("این روش ورود از قبل به حساب شما متصل است.");
      const challenge = await issueOtp({
        userId: ctx.actor.id, purpose: "change_contact", destination: value,
        payload: { kind, value }, ip: ctx.ip,
      });
      const masked = kind === "email"
        ? value.replace(/^(.{2}).*(@.*)$/, "$1***$2")
        : value.replace(/^(09\d{3})\d{4}(\d{2})$/, "$1****$2");
      return { ok: true, kind, masked, challenge: challenge.challenge, expires_in: challenge.expiresIn, resend_after: challenge.resendAfter };
    },

    async confirm_login_method(args, ctx) {
      requireUsable(ctx.actor);
      const otp = await consumeOtp(str(args.p_challenge), str(args.p_code), "change_contact");
      if (otp.userId !== ctx.actor.id) throw forbidden("این کد برای حساب شما صادر نشده است.");
      const payload = (otp.payload ?? {}) as { kind?: string; value?: string };
      const kind = payload.kind;
      const value = payload.value;
      if ((kind !== "email" && kind !== "phone") || !value) throw badRequest("درخواست نامعتبر است.");
      const [duplicate] = await db.select({ id: S.users.id }).from(S.users)
        .where(kind === "email" ? eq(S.users.email, value) : eq(S.users.phone, value)).limit(1);
      if (duplicate && duplicate.id !== ctx.actor.id) throw conflict("این اطلاعات قبلاً در حساب دیگری ثبت شده است.");
      const now = new Date();
      await db.update(S.users).set({
        ...(kind === "email" ? { email: value, emailVerifiedAt: now } : { phone: value, phoneVerifiedAt: now }),
        contactVerifiedAt: now, updatedAt: now,
      }).where(eq(S.users.id, ctx.actor.id));
      await writeAudit(ctx.actor, "auth.login_method.add", "users", { resourceId: ctx.actor.id, metadata: { kind } });
      return { ok: true, kind, masked: kind === "email" ? value.replace(/^(.{2}).*(@.*)$/, "$1***$2") : value.replace(/^(09\d{3})\d{4}(\d{2})$/, "$1****$2") };
    },

    /* ─────────── پشتیبانی ─────────── */
    async support_create_ticket(args, ctx) {
      const subject = str(args.p_subject).trim();
      const body = str(args.p_body).trim();
      if (subject.length < 3 || subject.length > 200) throw badRequest("موضوع باید بین ۳ تا ۲۰۰ کاراکتر باشد.");
      if (body.length < 5 || body.length > 5000) throw badRequest("متن پیام باید بین ۵ تا ۵۰۰۰ کاراکتر باشد.");
      const category = ["general", "technical", "account", "test", "billing", "content"].includes(str(args.p_category)) ? str(args.p_category) : "general";
      const [row] = await db.insert(S.supportMessages).values({
        subject, body, category, requesterId: ctx.actor.id || null,
        requesterName: ctx.actor.fullName ?? optStr(args.p_name), requesterEmail: ctx.actor.email ?? str(args.p_email),
        status: "new", channel: "app",
      }).$returningId();
      publish({ kind: "admin", id: "all" }, "ticket", { id: row.id });
      return row.id;
    },

    async support_my_tickets(_args, ctx) {
      const rows = await db.select().from(S.supportMessages).where(eq(S.supportMessages.requesterId, ctx.actor.id)).orderBy(desc(S.supportMessages.createdAt)).limit(50);
      return rows.map((t) => ({ id: t.id, subject: t.subject, status: t.status, priority: t.priority, category: t.category, created_at: t.createdAt.toISOString(), last_reply_at: t.lastReplyAt?.toISOString() ?? null }));
    },

    async support_ticket_get(args, ctx) {
      const id = uuidOf(args.p_id);
      const [t] = await db.select().from(S.supportMessages).where(eq(S.supportMessages.id, id)).limit(1);
      if (!t) throw notFound("تیکت یافت نشد.");
      const specialist = ctx.actor.accountKind === "support_specialist" && ctx.actor.accountStatus === "active";
      const fullStaff = can(ctx.actor, "support", "read");
      if (!fullStaff && specialist && t.requesterId !== ctx.actor.id && t.assignedTo && t.assignedTo !== ctx.actor.id) {
        throw forbidden("این تیکت به کارشناس دیگری تخصیص یافته است.");
      }
      if (!fullStaff && !specialist && t.requesterId !== ctx.actor.id) throw forbidden("دسترسی به این تیکت مجاز نیست.");
      const staff = fullStaff || specialist;
      const replies = await db.select().from(S.supportReplies).where(and(eq(S.supportReplies.messageId, id), staff ? undefined : eq(S.supportReplies.isInternal, false))).orderBy(S.supportReplies.createdAt);
      return {
        ticket: { id: t.id, subject: t.subject, body: t.body, status: t.status, priority: t.priority, category: t.category, requester_name: t.requesterName, requester_email: staff ? t.requesterEmail : null, assigned_to: staff ? t.assignedTo : null, internal_note: staff ? t.internalNote : null, created_at: t.createdAt.toISOString(), last_reply_at: t.lastReplyAt?.toISOString() ?? null },
        replies: replies.map((r) => ({ id: r.id, body: r.body, author_kind: r.authorKind, author_name: r.authorName, is_internal: staff ? r.isInternal : false, created_at: r.createdAt.toISOString() })),
      };
    },

    async support_reply(args, ctx) {
      const id = uuidOf(args.p_id);
      const [t] = await db.select().from(S.supportMessages).where(eq(S.supportMessages.id, id)).limit(1);
      if (!t) throw notFound("تیکت یافت نشد.");
      const fullStaff = can(ctx.actor, "support", "read");
      const specialist = ctx.actor.accountKind === "support_specialist" && ctx.actor.accountStatus === "active";
      if (!fullStaff && specialist && t.requesterId !== ctx.actor.id && t.assignedTo && t.assignedTo !== ctx.actor.id) {
        throw forbidden("این تیکت به کارشناس دیگری تخصیص یافته است.");
      }
      if (!fullStaff && !specialist && t.requesterId !== ctx.actor.id) throw forbidden("دسترسی مجاز نیست.");
      const staff = fullStaff || specialist;
      const body = str(args.p_body).trim();
      if (!body || body.length > 5000) throw badRequest("متن پاسخ نامعتبر است.");
      const isInternal = staff && bool(args.p_internal);
      const authorKind = staff ? (ctx.actor.accountKind === "support_specialist" ? "specialist" : "admin") : "user";
      await withTransaction(async (tx) => {
        await tx.insert(S.supportReplies).values({ messageId: id, authorId: ctx.actor.id || null, authorEmail: ctx.actor.email, authorKind, authorName: ctx.actor.fullName, body, isInternal });
        if (!isInternal) {
          await tx.update(S.supportMessages).set({ status: staff ? "answered" : "in_progress", lastReplyAt: new Date(), updatedAt: new Date() }).where(eq(S.supportMessages.id, id));
        }
      });
      if (!isInternal && staff && t.requesterId) {
        await db.insert(S.notifications).values({ userId: t.requesterId, kind: "support_reply", title: "پاسخ پشتیبانی", body: body.slice(0, 120), link: `/support/${id}`, relatedId: id });
        publishToUser(t.requesterId, "ticket_reply", { id });
      }
      publish({ kind: "support", id }, "ticket_reply", { id });
      publish({ kind: "admin", id: "all" }, "ticket", { id });
      return true;
    },

    async support_user_reply(args, ctx) {
      return await (async () => {
        const id = uuidOf(args.p_id);
        const [t] = await db.select().from(S.supportMessages).where(and(eq(S.supportMessages.id, id), eq(S.supportMessages.requesterId, ctx.actor.id))).limit(1);
        if (!t) throw notFound("تیکت یافت نشد.");
        const body = str(args.p_body).trim();
        if (!body) throw badRequest("متن پیام را بنویسید.");
        await db.insert(S.supportReplies).values({ messageId: id, authorId: ctx.actor.id, authorEmail: ctx.actor.email, authorKind: "user", authorName: ctx.actor.fullName, body });
        await db.update(S.supportMessages).set({ status: "in_progress", lastReplyAt: new Date(), updatedAt: new Date() }).where(eq(S.supportMessages.id, id));
        publish({ kind: "support", id }, "ticket_reply", { id });
        publish({ kind: "admin", id: "all" }, "ticket", { id });
        return true;
      })();
    },

    async support_handoff(args, ctx) {
      if (!(can(ctx.actor, "support", "write") || ctx.actor.accountKind === "support_specialist")) throw forbidden();
      const id = uuidOf(args.p_id);
      const [t] = await db.select().from(S.supportMessages).where(eq(S.supportMessages.id, id)).limit(1);
      if (!t) throw notFound("تیکت یافت نشد.");
      if (t.assignedTo && t.assignedTo !== ctx.actor.id && !can(ctx.actor, "support", "write")) {
        throw forbidden("این تیکت به کارشناس دیگری تخصیص یافته است.");
      }
      await db.update(S.supportMessages).set({ assignedTo: ctx.actor.id, status: "in_progress", updatedAt: new Date() }).where(eq(S.supportMessages.id, id));
      publish({ kind: "admin", id: "all" }, "ticket", { id });
      return true;
    },

    async support_close_ticket(args, ctx) {
      const id = uuidOf(args.p_id);
      const [t] = await db.select().from(S.supportMessages).where(eq(S.supportMessages.id, id)).limit(1);
      if (!t) throw notFound("تیکت یافت نشد.");
      const fullStaff = can(ctx.actor, "support", "write");
      const specialist = ctx.actor.accountKind === "support_specialist" && ctx.actor.accountStatus === "active";
      if (!fullStaff && specialist && t.requesterId !== ctx.actor.id && t.assignedTo && t.assignedTo !== ctx.actor.id) throw forbidden("این تیکت متعلق به کارشناس دیگری است.");
      if (!fullStaff && !specialist && t.requesterId !== ctx.actor.id) throw forbidden();
      await db.update(S.supportMessages).set({ status: "closed", updatedAt: new Date() }).where(eq(S.supportMessages.id, id));
      publish({ kind: "support", id }, "ticket", { id });
      return true;
    },

    async support_ai_status() {
      const [row] = await db.select().from(S.aiSubsystems).where(eq(S.aiSubsystems.key, "support"));
      const pools = await db.select({ n: sql<number>`count(*)` }).from(S.aiPools).where(and(eq(S.aiPools.subsystemKey, "support"), eq(S.aiPools.isActive, true)));
      return { enabled: Boolean(row?.isEnabled) && Number(pools[0]?.n ?? 0) > 0 };
    },

    /* ─────────── نظرات کاربران ─────────── */
    async submit_testimonial(args, ctx) {
      const body = str(args.p_body).trim();
      if (body.length < 20 || body.length > 1200) throw badRequest("متن نظر باید بین ۲۰ تا ۱۲۰۰ کاراکتر باشد.");
      const [row] = await db.insert(S.testimonials).values({
        userId: ctx.actor.id || null, displayName: str(args.p_display_name).trim().slice(0, 80) || (ctx.actor.fullName ?? "کاربر آریاسازه"),
        body, rating: args.p_rating == null ? null : Math.min(Math.max(num(args.p_rating, 5), 1), 5),
        accountKind: ctx.actor.accountKind, avatarUrl: null, status: "pending",
      }).$returningId();
      return row.id;
    },

    async moderate_testimonial(args, ctx) {
      requirePermission(ctx.actor, "content", "write");
      const status = str(args.p_status);
      if (!["published", "rejected", "pending", "archived"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
      await db.update(S.testimonials).set({ status, adminNote: optStr(args.p_note), publishedAt: status === "published" ? new Date() : null, updatedAt: new Date() })
        .where(eq(S.testimonials.id, uuidOf(args.p_id)));
      await writeAudit(ctx.actor, "content.testimonial.moderate", "testimonials", { resourceId: str(args.p_id), metadata: { status } });
      return true;
    },

    async save_site_setting(args, ctx) {
      requirePermission(ctx.actor, "settings", "write");
      const key = str(args.p_key);
      if (!/^[a-z0-9_.-]{2,64}$/.test(key)) throw badRequest("کلید تنظیمات نامعتبر است.");
      const value = obj(args.p_value);
      await db.insert(S.siteSettings).values({ key, value, isPublic: bool(args.p_public), updatedBy: ctx.actor.id, updatedAt: new Date() })
        .onDuplicateKeyUpdate({ set: { value, isPublic: bool(args.p_public), updatedBy: ctx.actor.id, updatedAt: new Date() } });
      await writeAudit(ctx.actor, "settings.save", "site_settings", { resourceId: key });
      return true;
    },

    async publish_site_section(args, ctx) {
      requirePermission(ctx.actor, "content", "publish");
      const id = uuidOf(args.p_id);
      const [section] = await db.select().from(S.siteSections).where(eq(S.siteSections.id, id)).limit(1);
      if (!section) throw notFound("بخش یافت نشد.");
      await db.update(S.siteSections).set({ config: section.draftConfig, status: "published", publishedAt: new Date(), updatedAt: new Date() }).where(eq(S.siteSections.id, id));
      await writeAudit(ctx.actor, "content.section.publish", "site_sections", { resourceId: id });
      return true;
    },
  });
}
