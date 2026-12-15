import type { RowDataPacket } from "mysql2";
import { pool } from "../../db/index.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/errors.js";
import { can, isAdmin, requirePermission, requireUsable, writeAudit } from "../../core/permissions.js";
import { publishToUser } from "../../core/realtime.js";
import { confirmLoginMethod, requestLoginMethod } from "../auth/service.js";
import { RPC_REGISTRY, defineRpcGroup, num, obj, optStr, str, uuidOf, type RpcContext } from "./types.js";

/**
 * اصلاحیه‌های قرارداد RPC — هم‌تراز با خروجی دقیق توابع اصلی PostgreSQL
 * (supabase/migrations) که فرانت‌اند بر اساس آن نوشته شده است.
 * این ماژول پس از سایر ماژول‌ها ثبت می‌شود و پیاده‌سازی‌های ناسازگار را جایگزین می‌کند.
 */

const TZ = "+03:30"; // ایران از ۱۴۰۱ ساعت تابستانی ندارد
type R = RowDataPacket & Record<string, unknown>;

async function rows(sqlText: string, params: unknown[] = []): Promise<R[]> {
  const [r] = await pool.query<R[]>(sqlText, params);
  return r;
}
async function one(sqlText: string, params: unknown[] = []): Promise<R | undefined> {
  return (await rows(sqlText, params))[0];
}
const n = (v: unknown) => Number(v ?? 0);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ?? null);
const daysArg = (v: unknown) => Math.min(Math.max(num(v, 30), 1), 365);

/** «امروز» به وقت تهران به‌صورت YYYY-MM-DD */
function tehranDay(offsetDays = 0): string {
  const d = new Date(Date.now() + 3.5 * 3600_000 - offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}
function daySeries(d: number): string[] {
  const out: string[] = [];
  for (let i = d - 1; i >= 0; i--) out.push(tehranDay(i));
  return out;
}
const localDate = (col: string) => `date(convert_tz(${col}, '+00:00', '${TZ}'))`;

async function planMetrics(planId: string) {
  const pl = await one("select * from user_improvement_plans where id = ?", [planId]);
  if (!pl) return null;
  const a = await one(
    `select count(*) total, sum(status='completed') done, sum(status='skipped') skipped,
            sum(is_required) req_total, sum(is_required and status='completed') req_done
       from user_plan_activities where plan_id = ?`, [planId]);
  const planned = n((await one("select max(day_number) m from user_plan_steps where plan_id = ?", [planId]))?.m) || 1;
  const started = new Date(String(iso(pl.started_at) ?? new Date().toISOString()));
  const startDay = new Date(started.getTime() + 3.5 * 3600_000).toISOString().slice(0, 10);
  const idx = Math.max(Math.round((Date.parse(tehranDay()) - Date.parse(startDay)) / 86400_000) + 1, 1);
  const due = await one(
    `select sum(a.status <> 'skipped') due_total, sum(a.status='completed') due_done
       from user_plan_activities a join user_plan_steps s on s.id = a.plan_step_id
      where a.plan_id = ? and s.day_number <= ?`, [planId, idx]);
  const total = n(a?.total), done = n(a?.done), skipped = n(a?.skipped);
  const dueTotal = n(due?.due_total), dueDone = n(due?.due_done);
  return {
    total, completed: done, skipped, required_total: n(a?.req_total), required_completed: n(a?.req_done),
    percent: total - skipped <= 0 ? 0 : Math.round((100 * done) / (total - skipped)),
    due_total: dueTotal, due_completed: dueDone, adherence: dueTotal === 0 ? null : Math.round((100 * dueDone) / dueTotal),
    day_index: idx, planned_days: planned,
  };
}

function improvementUserOk(ctx: RpcContext) {
  requireUsable(ctx.actor);
}

export function registerRpcFixes(): void {
  const originalComplete = RPC_REGISTRY.get("complete_plan_activity");

  defineRpcGroup({
    /* ─────────── داشبورد مدیریت ─────────── */
    async admin_dashboard_overview(args, ctx) {
      if (!isAdmin(ctx.actor)) throw forbidden("دسترسی مدیریتی وجود ندارد.");
      const d = daysArg(args.p_days);
      const tStart = new Date(Date.now() - d * 86400_000);
      const tPrev = new Date(Date.now() - 2 * d * 86400_000);
      const dayStart = tehranDay(d), dayPrev = tehranDay(2 * d);
      const res: Record<string, number> = {};
      if (can(ctx.actor, "users", "read")) {
        const u = await one(
          `select (select count(*) from users) total,
                  (select count(*) from users where created_at >= ?) new_,
                  (select count(*) from users where created_at >= ? and created_at < ?) new_prev,
                  (select count(distinct user_id) from user_activity_days where day >= ?) active_,
                  (select count(distinct user_id) from user_activity_days where day >= ? and day < ?) active_prev`,
          [tStart, tPrev, tStart, dayStart, dayPrev, dayStart]);
        Object.assign(res, { users_total: n(u?.total), users_new: n(u?.new_), users_new_prev: n(u?.new_prev), users_active: n(u?.active_), users_active_prev: n(u?.active_prev) });
      }
      if (can(ctx.actor, "tests", "read")) {
        const t = await one(
          `select (select count(*) from test_attempts where started_at >= ?) s,
                  (select count(*) from test_attempts where started_at >= ? and started_at < ?) sp,
                  (select count(*) from test_attempts where status='completed' and completed_at >= ?) c,
                  (select count(*) from test_attempts where status='completed' and completed_at >= ? and completed_at < ?) cp,
                  (select count(*) from test_attempts) total`,
          [tStart, tPrev, tStart, tStart, tPrev, tStart]);
        Object.assign(res, { attempts_started: n(t?.s), attempts_started_prev: n(t?.sp), attempts_completed: n(t?.c), attempts_completed_prev: n(t?.cp), attempts_total: n(t?.total) });
      }
      if (can(ctx.actor, "psychologists", "read")) {
        const p = await one("select count(*) c from psychologists where is_active = 1 and verification_status = 'verified'");
        res.psychologists_active = n(p?.c);
      }
      return res;
    },

    async admin_active_users(_args, ctx) {
      requirePermission(ctx.actor, "users", "read");
      const today = tehranDay();
      const r = await one(
        `select (select count(distinct user_id) from user_activity_days where day = ?) dau,
                (select count(distinct user_id) from user_activity_days where day = ?) dau_prev,
                (select count(distinct user_id) from user_activity_days where day > ? and day <= ?) mau,
                (select count(distinct user_id) from user_activity_days where day > ? and day <= ?) mau_prev,
                (select min(day) from user_activity_days) since_`,
        [today, tehranDay(1), tehranDay(30), today, tehranDay(60), tehranDay(30)]);
      const since = r?.since_;
      return { dau: n(r?.dau), dau_prev: n(r?.dau_prev), mau: n(r?.mau), mau_prev: n(r?.mau_prev), tracking_since: since ? String(since instanceof Date ? since.toISOString().slice(0, 10) : since) : null };
    },

    async admin_growth_series(args, ctx) {
      requirePermission(ctx.actor, "users", "read");
      const d = daysArg(args.p_days);
      const days = daySeries(d);
      const signups = await rows(`select ${localDate("created_at")} day, count(*) c from users where created_at >= ? group by day`, [new Date(Date.now() - (d + 1) * 86400_000)]);
      const active = await rows("select day, count(*) c from user_activity_days where day >= ? group by day", [days[0]]);
      const key = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
      const sMap = new Map(signups.map((r) => [key(r.day), n(r.c)]));
      const aMap = new Map(active.map((r) => [key(r.day), n(r.c)]));
      return days.map((day) => ({ day, signups: sMap.get(day) ?? 0, active: aMap.get(day) ?? 0 }));
    },

    async admin_test_activity(args, ctx) {
      requirePermission(ctx.actor, "tests", "read");
      const d = daysArg(args.p_days);
      const days = daySeries(d);
      const tStart = new Date(Date.now() - d * 86400_000);
      const key = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
      const st = await rows(`select ${localDate("started_at")} day, count(*) c from test_attempts where started_at >= ? group by day`, [new Date(tStart.getTime() - 86400_000)]);
      const co = await rows(`select ${localDate("completed_at")} day, count(*) c from test_attempts where status='completed' and completed_at >= ? group by day`, [new Date(tStart.getTime() - 86400_000)]);
      const sMap = new Map(st.map((r) => [key(r.day), n(r.c)]));
      const cMap = new Map(co.map((r) => [key(r.day), n(r.c)]));
      const total = await one("select count(*) c from test_attempts where started_at >= ?", [tStart]);
      const popular = await rows(
        `select t.id test_id, t.title_fa title, count(*) attempts, sum(a.status='completed') completed
           from test_attempts a join tests t on t.id = a.test_id where a.started_at >= ?
          group by t.id, t.title_fa order by count(*) desc, t.title_fa limit 6`, [tStart]);
      const abandonment = await rows(
        `select t.id test_id, t.title_fa title, count(*) started, sum(a.status='completed') completed
           from test_attempts a join tests t on t.id = a.test_id where a.started_at >= ?
          group by t.id, t.title_fa having count(*) >= 3
          order by sum(a.status='completed') / count(*) asc, count(*) desc limit 5`, [tStart]);
      return {
        series: days.map((day) => ({ day, started: sMap.get(day) ?? 0, completed: cMap.get(day) ?? 0 })),
        popular: popular.map((r) => ({ test_id: r.test_id, title: r.title, attempts: n(r.attempts), completed: n(r.completed) })),
        abandonment: abandonment.map((r) => ({ test_id: r.test_id, title: r.title, started: n(r.started), completed: n(r.completed) })),
        total_started: n(total?.c),
      };
    },

    async admin_test_quality(_args, ctx) {
      requirePermission(ctx.actor, "tests", "read");
      const r = await rows(
        `select t.id test_id, t.slug, t.title_fa title, t.status, t.review_status, t.scientific_lead, t.source_reference,
                t.license_info, t.review_due_at, lv.approved_at last_review_at, lv.version_label,
                nullif(coalesce(nullif(p.full_name,''), p.email), '') reviewer_name
           from tests t
           left join test_versions lv on lv.id = (
             select v.id from test_versions v where v.test_id = t.id and v.approved_at is not null order by v.approved_at desc limit 1)
           left join users p on p.id = lv.approved_by
          where t.status <> 'archived' order by t.title_fa limit 200`);
      return r.map((x) => ({ ...x, review_due_at: iso(x.review_due_at), last_review_at: iso(x.last_review_at) }));
    },

    async admin_search_accounts_hardening(args, ctx) {
      requirePermission(ctx.actor, "users", "read");
      const term = str(args.p_search).trim().toLowerCase()
        .replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
      const kind = str(args.p_kind), status = str(args.p_status);
      const page = num(args.p_page, 0), size = num(args.p_page_size, 10);
      if (term.length > 100 || page < 0 || page > 10000 || size < 1 || size > 100
        || !["", "user", "psychologist", "support_specialist", "admin"].includes(kind)
        || !["", "active", "pending", "suspended"].includes(status)) throw badRequest("فیلتر نامعتبر است.");
      const where: string[] = [];
      const params: unknown[] = [];
      if (status) { where.push("account_status = ?"); params.push(status); }
      if (kind === "admin") where.push("role is not null");
      else if (kind) { where.push("role is null and account_kind = ?"); params.push(kind); }
      if (term) {
        where.push("(instr(lower(coalesce(full_name,'')),?) > 0 or instr(lower(coalesce(email,'')),?) > 0 or instr(lower(coalesce(username,'')),?) > 0 or instr(coalesce(phone,''),?) > 0 or instr(id,?) > 0)");
        params.push(term, term, term, term, term);
      }
      const w = where.length ? `where ${where.join(" and ")}` : "";
      const total = await one(`select count(*) c from users ${w}`, params);
      const items = await rows(
        `select id,email,full_name,avatar_url,role,account_status,account_kind,username,phone,phone_verified_at,contact_verified_at,
                email_verified_at,last_seen_at,created_at,updated_at from users ${w} order by created_at desc, id limit ? offset ?`,
        [...params, size, page * size]);
      return {
        total: n(total?.c),
        items: items.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, iso(v)]))),
      };
    },

    /* ─────────── بهبود فردی ─────────── */
    async admin_improvement_overview(args, ctx) {
      requirePermission(ctx.actor, "paths", "read");
      const d = daysArg(args.p_days);
      const since = new Date(Date.now() - d * 86400_000);
      const p = await one(`select count(*) total, sum(status='published') published, sum(status='draft') draft, sum(status='archived') archived from improvement_paths`);
      const e = await one(`select count(*) total, sum(status='published') published from improvement_exercises`);
      const r = await one(`select count(*) total, sum(is_active) active from improvement_recommendation_rules`);
      const pl = await one(
        `select count(*) total, sum(created_at >= ?) period, sum(status='active') active, sum(status='completed') completed,
                sum(status='paused') paused, sum(status='cancelled') cancelled from user_improvement_plans`, [since]);
      const ac = await one(
        `select count(*) assigned, sum(status='completed') completed, sum(status='completed' and completed_at >= ?) period,
                sum(status <> 'skipped') non_skipped from user_plan_activities`, [since]);
      const popularPaths = await rows(
        `select coalesce(path_id,'deleted') path_id, max(path_title) title, count(*) plans, sum(status='completed') completed
           from user_improvement_plans group by coalesce(path_id,'deleted') order by count(*) desc limit 5`);
      const popularEx = await rows(
        `select coalesce(exercise_id,'deleted') exercise_id, max(title) title, sum(status='completed') completed, count(*) assigned
           from user_plan_activities group by coalesce(exercise_id,'deleted') order by sum(status='completed') desc limit 5`);
      const dropoff = await rows(
        `select max(pl.path_title) path_title, s.day_number, max(s.title) step_title, count(distinct pl.id) count
           from user_improvement_plans pl
           join user_plan_activities a on a.plan_id = pl.id and a.status not in ('completed','skipped')
           join user_plan_steps s on s.id = a.plan_step_id
          where pl.status in ('cancelled','paused')
            and s.day_number = (select min(s2.day_number) from user_plan_activities a2 join user_plan_steps s2 on s2.id = a2.plan_step_id
                                 where a2.plan_id = pl.id and a2.status not in ('completed','skipped'))
          group by pl.path_id, s.day_number order by count desc limit 5`);
      const plTotal = n(pl?.total), nonSkipped = n(ac?.non_skipped);
      return {
        period_days: d,
        paths: { total: n(p?.total), published: n(p?.published), draft: n(p?.draft), archived: n(p?.archived) },
        exercises: { total: n(e?.total), published: n(e?.published) },
        rules: { total: n(r?.total), active: n(r?.active) },
        plans: {
          started_total: plTotal, started_period: n(pl?.period), active: n(pl?.active), completed: n(pl?.completed),
          paused: n(pl?.paused), cancelled: n(pl?.cancelled), completion_rate: plTotal === 0 ? null : Math.round((100 * n(pl?.completed)) / plTotal),
        },
        activities: {
          assigned: n(ac?.assigned), completed: n(ac?.completed), completed_period: n(ac?.period),
          completion_rate: nonSkipped === 0 ? null : Math.round((100 * n(ac?.completed)) / nonSkipped),
        },
        popular_paths: popularPaths.map((x) => ({ path_id: x.path_id, title: x.title, plans: n(x.plans), completed: n(x.completed) })),
        popular_exercises: popularEx.map((x) => ({ exercise_id: x.exercise_id, title: x.title, completed: n(x.completed), assigned: n(x.assigned) })),
        dropoff: dropoff.map((x) => ({ path_title: x.path_title, day_number: n(x.day_number), step_title: x.step_title, count: n(x.count) })),
      };
    },

    async set_improvement_path_status(args, ctx) {
      requirePermission(ctx.actor, "paths", "publish");
      const id = uuidOf(args.p_path_id), status = str(args.p_status);
      if (!["draft", "published", "archived"].includes(status)) throw badRequest("وضعیت نامعتبر است.");
      const p = await one("select * from improvement_paths where id = ?", [id]);
      if (!p) throw notFound("مسیر یافت نشد.");
      if (status === "published") {
        const steps = n((await one("select count(*) c from improvement_path_steps where path_id = ?", [id]))?.c);
        const req = n((await one("select count(*) c from improvement_path_activities a join improvement_path_steps s on s.id = a.step_id where s.path_id = ? and a.is_required = 1", [id]))?.c);
        const bad = n((await one("select count(*) c from improvement_path_steps s where s.path_id = ? and not exists (select 1 from improvement_path_activities a where a.step_id = s.id)", [id]))?.c);
        const unpub = n((await one("select count(*) c from improvement_path_activities a join improvement_path_steps s on s.id = a.step_id join improvement_exercises e on e.id = a.exercise_id where s.path_id = ? and e.status <> 'published'", [id]))?.c);
        if (steps === 0) throw badRequest("مسیر باید حداقل یک مرحله داشته باشد.");
        if (bad > 0) throw badRequest(`${bad} مرحله بدون فعالیت وجود دارد.`);
        if (req === 0) throw badRequest("حداقل یک فعالیت الزامی لازم است.");
        if (unpub > 0) throw badRequest(`${unpub} فعالیت به تمرین منتشرنشده وصل است.`);
        if (p.status === "published") return null;
      }
      await pool.query(
        `update improvement_paths set status = ?, version = if(? = 'published', version + 1, version),
                published_at = if(? = 'published', utc_timestamp(3), published_at), updated_by = ?, updated_at = utc_timestamp(3) where id = ?`,
        [status, status, status, ctx.actor.id, id]);
      await writeAudit(ctx.actor, "set_path_status", "improvement_paths", { resourceId: id, metadata: { status } });
      return null;
    },

    async set_improvement_plan_status(args, ctx) {
      improvementUserOk(ctx);
      const id = uuidOf(args.p_plan_id), status = str(args.p_status);
      const pl = await one("select * from user_improvement_plans where id = ? and user_id = ?", [id, ctx.actor.id]);
      if (!pl) throw forbidden("برنامه یافت نشد.");
      if (status === "paused" && pl.status === "active") {
        await pool.query("update user_improvement_plans set status='paused', paused_at=utc_timestamp(3) where id = ?", [id]);
      } else if (status === "active" && pl.status === "paused") {
        const other = await one("select id from user_improvement_plans where user_id = ? and status = 'active' and id <> ? limit 1", [ctx.actor.id, id]);
        if (other) throw conflict("ابتدا مسیر فعال فعلی را متوقف یا تکمیل کنید.");
        await pool.query("update user_improvement_plans set status='active', paused_at=null where id = ?", [id]);
      } else if (status === "cancelled" && ["active", "paused", "pending"].includes(String(pl.status))) {
        await pool.query("update user_improvement_plans set status='cancelled', cancelled_at=utc_timestamp(3) where id = ?", [id]);
      } else {
        throw badRequest("این تغییر وضعیت برای برنامه مجاز نیست.");
      }
      publishToUser(ctx.actor.id, "plan_activity", { plan_id: id });
      return null;
    },

    async skip_plan_activity(args, ctx) {
      improvementUserOk(ctx);
      const id = uuidOf(args.p_activity_id);
      const a = await one(
        `select x.* from user_plan_activities x join user_improvement_plans p on p.id = x.plan_id
          where x.id = ? and p.user_id = ? and p.status = 'active'`, [id, ctx.actor.id]);
      if (!a) throw forbidden("فعالیت یافت نشد یا برنامه فعال نیست.");
      if (a.is_required) throw badRequest("فعالیت الزامی قابل رد کردن نیست.");
      if (!["completed", "skipped"].includes(String(a.status))) {
        await pool.query("update user_plan_activities set status='skipped', updated_at=utc_timestamp(3) where id = ?", [id]);
        const left = await one("select count(*) c from user_plan_activities where plan_id = ? and is_required = 1 and status not in ('completed','skipped')", [a.plan_id]);
        if (n(left?.c) === 0) await pool.query("update user_improvement_plans set status='completed', completed_at=utc_timestamp(3) where id = ? and status='active'", [a.plan_id]);
        publishToUser(ctx.actor.id, "plan_activity", { plan_id: a.plan_id });
      }
      return planMetrics(String(a.plan_id));
    },

    /** همان رفتار قبلی + بازگرداندن معیارهای برنامه (فرانت‌اند percent/adherence را می‌خواند) */
    async complete_plan_activity(args, ctx) {
      if (!originalComplete) throw notFound("این عملیات در سرور تعریف نشده است.");
      await originalComplete(args, ctx);
      const a = await one("select plan_id from user_plan_activities where id = ?", [uuidOf(args.p_activity_id)]);
      return a ? planMetrics(String(a.plan_id)) : null;
    },

    async result_path_recommendations(args, ctx) {
      improvementUserOk(ctx);
      const attemptId = uuidOf(args.p_attempt_id);
      const owned = await one("select attempt_id from test_results where attempt_id = ? and user_id = ?", [attemptId, ctx.actor.id]);
      if (!owned) throw forbidden("نتیجه‌ی آزمون یافت نشد.");
      const gen = RPC_REGISTRY.get("generate_improvement_recommendations");
      if (gen) await gen({ p_attempt_id: attemptId }, ctx);
      const r = await rows(
        `select x.id, x.attempt_id, p.id path_id, p.title, coalesce(p.user_description, p.description) description, p.goal, p.duration_days,
                x.reason, x.strength, x.rank, x.status,
                (select pl.id from user_improvement_plans pl where pl.user_id = ? and pl.path_id = p.id and pl.status in ('active','paused','pending') limit 1) plan_id
           from improvement_recommendations x join improvement_paths p on p.id = x.path_id
          where x.attempt_id = ? and x.user_id = ? and p.status = 'published' order by x.rank`,
        [ctx.actor.id, attemptId, ctx.actor.id]);
      return r;
    },

    /* ─────────── مشاوره ─────────── */
    async pro_list_sessions(args, ctx) {
      const psych = await one("select id from psychologists where user_id = ? and is_active = 1 and verification_status = 'verified'", [ctx.actor.id]);
      if (!psych || ctx.actor.accountKind !== "psychologist") throw forbidden("دسترسی مجاز نیست.");
      const rel = optStr(args.p_relationship_id), status = str(args.p_status);
      const r = await rows(
        `select s.id, s.relationship_id,
                case when r.status in ('active','archived') and c.id is not null and c.scope_view_profile = 1
                     then coalesce(nullif(pr.full_name,''), r.display_label) else r.display_label end client_name,
                s.title, s.session_mode, s.scheduled_at, s.duration_minutes, s.status, s.meeting_url, s.location_note,
                s.client_note, s.counselor_note, s.cancel_reason, s.requested_by, s.reminder_sent_at, s.created_at
           from counselor_sessions s
           join psychologist_clients r on r.id = s.relationship_id
           left join client_consents c on c.id = (select c2.id from client_consents c2 where c2.relationship_id = r.id and c2.status = 'granted' and c2.revoked_at is null order by c2.created_at desc limit 1)
           left join users pr on pr.id = r.client_user_id
          where s.psychologist_user_id = ? and (? is null or s.relationship_id = ?) and (? = '' or s.status = ?)
          order by s.scheduled_at desc limit 500`,
        [ctx.actor.id, rel, rel, status, status]);
      return r.map((x) => ({ ...x, scheduled_at: iso(x.scheduled_at), reminder_sent_at: iso(x.reminder_sent_at), created_at: iso(x.created_at) }));
    },

    async my_unread_count(_args, ctx) {
      if (!ctx.actor.id) return { notifications: 0, messages: 0, sessions_pending: 0 };
      const u = ctx.actor.id;
      const r = await one(
        `select (select count(*) from notifications where user_id = ? and is_read = 0) notifications,
                (select count(*) from counselor_messages m join psychologist_clients r on r.id = m.relationship_id
                  where m.read_at is null and m.sender_user_id <> ? and (m.client_user_id = ? or m.psychologist_user_id = ?) and r.status = 'active') messages,
                (select count(*) from counselor_sessions s where s.status = 'requested' and (s.client_user_id = ? or s.psychologist_user_id = ?)) sessions_pending`,
        [u, u, u, u, u, u]);
      return { notifications: n(r?.notifications), messages: n(r?.messages), sessions_pending: n(r?.sessions_pending) };
    },

    async psychologist_public_rating(args) {
      const id = uuidOf(args.p_psychologist_id);
      const r = await one(
        `select coalesce(round(avg(r.rating), 2), 0) avg_, count(*) c,
                sum(r.rating=5) d5, sum(r.rating=4) d4, sum(r.rating=3) d3, sum(r.rating=2) d2, sum(r.rating=1) d1
           from session_ratings r join psychologists p on p.user_id = r.psychologist_user_id
          where p.id = ? and r.is_visible = 1`, [id]);
      return { avg: n(r?.avg_), count: n(r?.c), dist: { 5: n(r?.d5), 4: n(r?.d4), 3: n(r?.d3), 2: n(r?.d2), 1: n(r?.d1) } };
    },

    /* ─────────── حساب کاربری ─────────── */
    /** اتصال روش ورود دوم (ایمیل/موبایل) — صدور کد تأیید برای همان حساب */
    async request_login_method(args, ctx) {
      requireUsable(ctx.actor);
      const kind = str(args.p_kind);
      const value = str(args.p_value).trim();
      if (!["email", "phone"].includes(kind)) throw badRequest("نوع روش ورود نامعتبر است.");
      return requestLoginMethod(ctx.actor, kind, value);
    },

    async confirm_login_method(args, ctx) {
      requireUsable(ctx.actor);
      return confirmLoginMethod(ctx.actor, uuidOf(args.p_challenge), str(args.p_code));
    },
  });

  void obj;
}
