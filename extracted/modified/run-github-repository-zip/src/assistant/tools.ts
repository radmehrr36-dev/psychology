import { backend } from "../lib/backend";
import { SESSION_STATUS_LABEL, dateTimeFa, proRpc, type ClientCareOverview, type SessionStatus } from "../pro/api";
import { runProTool, type ProToolDeps } from "./proTools";
import {
  GUEST_ACTION_IDS,
  SENSITIVE_ACTION_IDS,
  buildPageUrl,
  canRoleExecute,
  getActionContract,
  getPageById,
  getSectionById,
  resolvePageByKey,
} from "./registry";
import type { AssistantRole, Card, CardItem, PageContext, PathDraftState, ToolOutput } from "./types";

/**
 * اجراکننده‌ی واحد ابزارهای دستیار (عمومی، کاربر عادی و مشاور).
 * همه‌ی فراخوانی‌ها با JWT خود کاربر انجام می‌شود؛ RLS و RPCهای سمت سرور مجوز را کنترل می‌کنند.
 * هیچ داده‌ای ساخته نمی‌شود؛ نتیجه‌ی خالی صادقانه خالی گزارش می‌شود.
 */

export type { Card, CardItem, ToolOutput };

export const SENSITIVE_TOOLS = SENSITIVE_ACTION_IDS;
export const GUEST_TOOLS = GUEST_ACTION_IDS;
export const AUTH_REQUIRED_MESSAGE = "برای استفاده از این قابلیت باید وارد حساب شوید.";

/** نگاشت سازگار با نسخه‌ی قبلی (برای کاربر عادی)؛ مسیر‌یابی واقعی نقش‌محور از registry.ts خوانده می‌شود */
export const PAGE_ROUTES: Record<string, { to: string; label: string }> = {
  tests: { to: "/tests", label: "آزمون‌ها" },
  library: { to: "/library", label: "کتابخانه" },
  articles: { to: "/articles", label: "مقالات" },
  books: { to: "/books", label: "کتاب‌ها" },
  magazines: { to: "/magazines", label: "مجلات" },
  psychologists: { to: "/psychologists", label: "متخصصان" },
  sessions: { to: "/account/sessions", label: "جلسات من" },
  messages: { to: "/account/messages", label: "پیام‌ها" },
  dossier: { to: "/account/dossier", label: "پرونده‌ی من" },
  growth: { to: "/account/growth", label: "مسیر رشد" },
  profile: { to: "/account/profile", label: "پروفایل و تنظیمات" },
  support: { to: "/support", label: "پشتیبانی" },
  dashboard: { to: "/account", label: "داشبورد" },
};

const fa = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const s = (v: unknown) => (typeof v === "string" ? v : "");
const like = (q: string) => `%${q.replace(/[%_,()]/g, " ").trim()}%`;

function db() {
  if (!backend) throw new Error("اتصال به پایگاه داده برقرار نیست.");
  return backend;
}

async function activeRelationships() {
  const res = await proRpc<ClientCareOverview>("client_care_overview");
  if (res.error || !res.data) throw new Error(res.error ?? "دریافت اطلاعات مشاوره ناموفق بود.");
  return res.data;
}

export interface RunToolOptions {
  guest?: boolean;
  role?: AssistantRole;
  proVerified?: boolean | null;
  context?: PageContext;
  getDraft?: () => PathDraftState | null;
  proDeps?: Partial<ProToolDeps>;
}

export async function runTool(name: string, args: Record<string, unknown>, opts?: RunToolOptions): Promise<ToolOutput> {
  const role: AssistantRole = opts?.role ?? (opts?.guest ? "guest" : "user");
  const auth = canRoleExecute(name, role, opts?.proVerified ?? (role === "psychologist" ? true : null));
  if (!auth.allowed) {
    throw new Error(auth.reason ?? AUTH_REQUIRED_MESSAGE);
  }

  const contract = getActionContract(name);
  if (contract && (contract.executor === "pro" || contract.executor === "ui")) {
    return runProTool(name, args, opts?.context, {
      ...opts?.proDeps,
      ...(opts?.getDraft ? { getDraft: opts.getDraft } : {}),
    });
  }

  switch (name) {
    case "search_tests": {
      const q = s(args.query).trim();
      let query = db().from("tests").select("slug,title_fa,short_description,duration_minutes").eq("status", "published").order("sort_order").limit(8);
      if (q) query = query.or(`title_fa.ilike.${like(q)},short_description.ilike.${like(q)}`);
      const { data, error } = await query;
      if (error) throw new Error("جست‌وجوی آزمون ناموفق بود.");
      const rows = (data ?? []) as Array<{ slug: string; title_fa: string; short_description: string | null; duration_minutes: number | null }>;
      return {
        data: { ok: true, count: rows.length, tests: rows.map((r) => ({ slug: r.slug, title: r.title_fa, minutes: r.duration_minutes })) },
        card: { kind: "list", title: "آزمون‌های مرتبط", empty: "آزمونی با این مشخصات یافت نشد.", items: rows.map((r) => ({ title: r.title_fa, subtitle: r.short_description ?? undefined, to: `/tests/${r.slug}` })) },
      };
    }
    case "open_test": {
      const slug = s(args.slug).trim();
      const { data } = await db().from("tests").select("slug,title_fa").eq("status", "published").eq("slug", slug).maybeSingle();
      if (!data) return { data: { ok: false, reason: "test_not_found" }, card: { kind: "info", text: "این آزمون یافت نشد." } };
      return { data: { ok: true, opened: slug }, navigate: `/tests/${slug}`, navigateLabel: String((data as { title_fa?: string }).title_fa ?? "صفحه‌ی آزمون") };
    }
    case "my_test_results": {
      const { data, error } = await db().from("test_results").select("attempt_id,test_id,total_score,max_score,interpretation,computed_at").order("computed_at", { ascending: false }).limit(8);
      if (error) throw new Error("دریافت نتایج ناموفق بود.");
      const rows = (data ?? []) as Array<{ attempt_id: string; test_id: string; total_score: number; max_score: number | null; interpretation: { label?: string } | null; computed_at: string }>;
      const ids = [...new Set(rows.map((r) => r.test_id))];
      const { data: t } = ids.length ? await db().from("tests").select("id,slug,title_fa").in("id", ids) : { data: [] };
      const map = new Map(((t ?? []) as Array<{ id: string; slug: string; title_fa: string }>).map((x) => [x.id, x]));
      return {
        data: { ok: true, count: rows.length, results: rows.map((r) => ({ test: map.get(r.test_id)?.title_fa ?? "آزمون", score: r.total_score, max: r.max_score, label: r.interpretation?.label ?? null, date: r.computed_at.slice(0, 10) })), note: "نتایج آموزشی‌اند و تشخیص قطعی نیستند." },
        card: { kind: "list", title: "نتایج آزمون‌های من", empty: "هنوز آزمونی کامل نکرده‌اید.", items: rows.map((r) => { const x = map.get(r.test_id); return { title: x?.title_fa ?? "آزمون", subtitle: `امتیاز ${r.total_score.toLocaleString("fa-IR")}${r.interpretation?.label ? ` · ${r.interpretation.label}` : ""} · ${fa(r.computed_at)}`, to: x ? `/tests/${x.slug}/result/${r.attempt_id}` : undefined }; }) },
      };
    }
    case "search_articles":
    case "search_books": {
      const isBook = name === "search_books";
      const table = isBook ? "books" : "articles";
      const q = s(args.query).trim();
      let query = db().from(table).select(isBook ? "slug,title,author,description" : "slug,title,author_name,excerpt").eq("status", "published").limit(8);
      if (q) query = query.ilike("title", like(q));
      const { data, error } = await query;
      if (error) throw new Error("جست‌وجوی منابع ناموفق بود.");
      const rows = (data ?? []) as unknown as Array<Record<string, string | null>>;
      return {
        data: { ok: true, count: rows.length, items: rows.map((r) => ({ slug: r.slug, title: r.title })) },
        card: { kind: "list", title: isBook ? "کتاب‌ها و منابع" : "مقالات", empty: "منبعی با این عنوان یافت نشد.", items: rows.map((r) => ({ title: String(r.title), subtitle: (r.author ?? r.author_name ?? r.excerpt ?? r.description ?? "") || undefined, to: `/${table}/${r.slug}` })) },
      };
    }
    case "search_magazines": {
      const q = s(args.query).trim();
      let query = db().from("magazines").select("slug,title,issue_number,description").eq("status", "published").limit(8);
      if (q) query = query.or(`title.ilike.${like(q)},description.ilike.${like(q)}`);
      const { data, error } = await query;
      if (error) throw new Error("جست‌وجوی مجلات ناموفق بود.");
      const rows = (data ?? []) as Array<{ slug: string; title: string; issue_number: string | null; description: string | null }>;
      return {
        data: { ok: true, count: rows.length, items: rows.map((r) => ({ slug: r.slug, title: r.title })) },
        card: { kind: "list", title: "مجلات", empty: "مجله‌ای با این عنوان یافت نشد.", items: rows.map((r) => ({ title: r.title, subtitle: [r.issue_number ? `شماره ${r.issue_number}` : "", r.description ?? ""].filter(Boolean).join(" · ") || undefined, to: `/magazines/${r.slug}` })) },
      };
    }
    case "growth_overview":
    case "active_exercises": {
      const { data, error } = await db().rpc("my_improvement_overview");
      if (error) throw new Error("دریافت مسیر رشد ناموفق بود.");
      const ov = (data ?? {}) as { active_plan?: { id: string; title: string; metrics?: { percent?: number; completed?: number; total?: number }; today?: Array<{ id: string; title: string; status: string; duration_minutes?: number | null }>; overdue?: Array<{ id: string; title: string; status: string }> } | null };
      const p = ov.active_plan;
      if (!p) return { data: { ok: true, active_plan: null }, card: { kind: "list", title: "مسیر رشد", empty: "مسیر فعالی ندارید.", items: [{ title: "شروع مسیر رشد", to: "/account/growth" }] } };
      if (name === "growth_overview") {
        return {
          data: { ok: true, plan: p.title, percent: Math.round(p.metrics?.percent ?? 0), completed: p.metrics?.completed ?? 0, total: p.metrics?.total ?? 0, note: "تکمیل فعالیت‌ها به‌تنهایی معیار پیشرفت روان‌شناختی نیست." },
          card: { kind: "list", title: "مسیر رشد من", items: [{ title: p.title, subtitle: `${Math.round(p.metrics?.percent ?? 0).toLocaleString("fa-IR")}٪ فعالیت‌های برنامه انجام شده`, to: `/account/plans/${p.id}` }] },
        };
      }
      const items = [...(p.today ?? []).map((a) => ({ ...a, tag: "امروز" })), ...(p.overdue ?? []).map((a) => ({ ...a, tag: "معوق" }))];
      return {
        data: { ok: true, activities: items.map((a) => ({ id: a.id, title: a.title, status: a.status, tag: a.tag })) },
        card: { kind: "list", title: "تمرین‌های فعال", empty: "تمرین بازی برای امروز ندارید.", items: items.map((a) => ({ title: a.title, subtitle: a.tag, to: `/account/plans/${p.id}/activities/${a.id}`, actions: [{ label: "ثبت انجام و بازخورد", tool: "submit_exercise_feedback", args: { activity_id: a.id } }] })) },
      };
    }
    case "submit_exercise_feedback": {
      const { error } = await db().rpc("complete_plan_activity", { p_activity_id: s(args.activity_id), p_response: {}, p_note: s(args.note) || null });
      if (error) throw new Error("ثبت بازخورد ناموفق بود.");
      return { data: { ok: true }, card: { kind: "info", tone: "ok", text: "انجام فعالیت و بازخورد شما ثبت شد." } };
    }
    case "search_psychologists":
    case "compare_psychologists": {
      let query = db().from("psychologists").select("id,display_name,title,specialties,years_experience,consultation_modes,accepting_clients").eq("is_active", true).eq("verification_status", "verified").limit(8);
      if (name === "compare_psychologists") {
        const ids = Array.isArray(args.ids) ? (args.ids as unknown[]).map(String).slice(0, 4) : [];
        if (ids.length === 0) return { data: { ok: false, reason: "no_ids" } };
        query = query.in("id", ids);
      } else if (s(args.query).trim()) {
        const q = like(s(args.query));
        query = query.or(`display_name.ilike.${q},title.ilike.${q}`);
      }
      const { data, error } = await query;
      if (error) throw new Error("جست‌وجوی متخصص ناموفق بود.");
      const rows = (data ?? []) as Array<{ id: string; display_name: string; title: string | null; specialties?: string[] | null; years_experience?: number | null; consultation_modes?: string[] | null; accepting_clients?: boolean | null }>;
      const rated = await Promise.all(rows.map(async (r) => {
        const { data: rt } = await db().rpc("psychologist_public_rating", { p_psychologist_id: r.id });
        const x = (Array.isArray(rt) ? rt[0] : rt) as { avg?: number; count?: number } | null;
        return { ...r, avg: Number(x?.avg ?? 0), count: Number(x?.count ?? 0) };
      }));
      return {
        data: { ok: true, count: rated.length, psychologists: rated.map((r) => ({ id: r.id, name: r.display_name, title: r.title, specialties: r.specialties ?? [], years: r.years_experience ?? null, modes: r.consultation_modes ?? [], accepting: r.accepting_clients ?? null, rating_avg: r.count > 0 ? r.avg : null, rating_count: r.count })) },
        card: { kind: "list", title: name === "compare_psychologists" ? "مقایسه‌ی متخصصان" : "متخصصان تأییدشده", empty: "متخصص تأییدشده‌ای یافت نشد.", items: rated.map((r) => ({ title: `${r.display_name}${r.title ? ` · ${r.title}` : ""}`, subtitle: [(r.specialties ?? []).slice(0, 3).join("، "), r.years_experience ? `${r.years_experience.toLocaleString("fa-IR")} سال سابقه` : "", r.count > 0 ? `★ ${r.avg.toLocaleString("fa-IR")} (${r.count.toLocaleString("fa-IR")} جلسه)` : "بدون نظر ثبت‌شده"].filter(Boolean).join(" · "), to: "/psychologists" })) },
      };
    }
    case "available_slots": {
      const ov = await activeRelationships();
      const act = ov.relationships.filter((r) => r.status === "active");
      const rel = act.find((r) => r.id === s(args.relationship_id)) ?? act[0];
      if (!rel) return { data: { ok: false, reason: "no_active_counselor" }, card: { kind: "list", title: "زمان‌های آزاد", empty: "هنوز به مشاوری متصل نیستید.", items: [{ title: "درخواست ارتباط با متخصص", to: "/account/counselor" }] } };
      const from = new Date().toISOString().slice(0, 10);
      const to = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
      const res = await proRpc<Array<{ scheduled_at: string; duration_minutes: number; session_mode: string }>>("client_available_slots", { p_relationship_id: rel.id, p_from: from, p_to: to });
      if (res.error) throw new Error(res.error);
      const slots = (res.data ?? []).slice(0, 10);
      return {
        data: { ok: true, relationship_id: rel.id, counselor: rel.counselor_name, slots: slots.map((x) => ({ at: x.scheduled_at, mode: x.session_mode, minutes: x.duration_minutes })) },
        card: { kind: "list", title: `زمان‌های آزاد ${rel.counselor_name}`, empty: "زمان آزادی برای ۱۴ روز آینده ثبت نشده است.", items: slots.map((x) => ({ title: fa(x.scheduled_at), subtitle: x.session_mode === "online" ? "آنلاین" : x.session_mode === "in_person" ? "حضوری" : "تلفنی", actions: [{ label: "رزرو این زمان", tool: "request_session", args: { relationship_id: rel.id, scheduled_at: x.scheduled_at, mode: x.session_mode } }] })) },
      };
    }
    case "my_sessions": {
      const ov = await activeRelationships();
      const list = ov.sessions.slice(0, 10);
      return {
        data: { ok: true, sessions: list.map((x) => ({ id: x.id, title: x.title, at: x.scheduled_at, status: x.status, counselor: x.counselor_name })) },
        card: {
          kind: "list", title: "جلسات من", empty: "جلسه‌ای ثبت نشده است.",
          items: list.map((x) => ({
            title: `${x.title}${x.counselor_name ? ` — ${x.counselor_name}` : ""}`,
            subtitle: `${fa(x.scheduled_at)} · ${SESSION_STATUS_LABEL[x.status as SessionStatus] ?? x.status}`,
            to: "/account/sessions",
            actions: [
              ...(x.status === "requested" || x.status === "confirmed" ? [{ label: "لغو جلسه", tool: "cancel_session", args: { session_id: x.id }, variant: "danger" as const }] : []),
              ...(x.status === "alternative_proposed" ? [{ label: "پذیرش زمان جایگزین", tool: "respond_alternative", args: { session_id: x.id, accept: true } }, { label: "رد پیشنهاد", tool: "respond_alternative", args: { session_id: x.id, accept: false }, variant: "secondary" as const }] : []),
            ],
          })),
        },
      };
    }
    case "request_session": {
      const res = await proRpc("client_request_session", { p_relationship_id: s(args.relationship_id), p_scheduled_at: s(args.scheduled_at), p_mode: s(args.mode) || "online", p_note: s(args.note) || null });
      if (res.error) throw new Error(/تداخل|overlap|conflict/i.test(res.error) ? "این زمان با جلسه‌ی دیگری تداخل دارد؛ زمان دیگری انتخاب کنید." : res.error);
      return { data: { ok: true }, card: { kind: "info", tone: "ok", text: "درخواست جلسه ثبت شد و برای مشاور ارسال شد." } };
    }
    case "cancel_session": {
      const res = await proRpc("client_cancel_session", { p_session_id: s(args.session_id) });
      if (res.error) throw new Error(res.error);
      return { data: { ok: true }, card: { kind: "info", tone: "ok", text: "جلسه لغو شد." } };
    }
    case "respond_alternative": {
      const res = await proRpc("client_respond_alternative", { p_session_id: s(args.session_id), p_accept: args.accept === true });
      if (res.error) throw new Error(res.error);
      return { data: { ok: true }, card: { kind: "info", tone: "ok", text: args.accept === true ? "زمان جایگزین پذیرفته شد." : "پیشنهاد زمان جایگزین رد شد." } };
    }
    case "open_page": {
      const key = s(args.page).trim();
      const page = resolvePageByKey(key, role);
      if (!page) {
        return {
          data: { ok: false, reason: "page_not_allowed" },
          card: { kind: "info", tone: "warn", text: role === "guest" ? AUTH_REQUIRED_MESSAGE : "این صفحه یافت نشد یا برای نقش شما در دسترس نیست." },
        };
      }
      return { data: { ok: true, opened: page.titleFa, page_id: page.id, route: page.route }, navigate: page.route, navigateLabel: page.titleFa };
    }
    case "open_section": {
      const secId = s(args.section_id).trim();
      const sec = getSectionById(secId);
      if (!sec || !sec.roles.includes(role)) {
        return { data: { ok: false, reason: "section_not_allowed" }, card: { kind: "info", tone: "warn", text: "بخش موردنظر یافت نشد یا برای شما مجاز نیست." } };
      }
      const page = getPageById(sec.pageId);
      if (!page) return { data: { ok: false, reason: "page_not_found" } };
      const params: Record<string, string> = { ...(opts?.context?.routeParams ?? {}) };
      if (s(args.relationship_id).trim()) params.relationshipId = s(args.relationship_id).trim();
      else if (opts?.context?.selectedClient?.relationshipId) params.relationshipId = opts.context.selectedClient.relationshipId;
      const url = buildPageUrl(page, params, sec.query);
      if (!url) {
        return { data: { ok: false, reason: "missing_route_param" }, card: { kind: "info", tone: "warn", text: "برای بازکردن این بخش، ابتدا مراجع یا پرونده‌ی مربوط را انتخاب کنید." } };
      }
      return { data: { ok: true, section_id: sec.id, url }, navigate: url, navigateLabel: `${page.titleFa} — ${sec.titleFa}`, focusSectionId: sec.id };
    }
    case "submit_content_request": {
      const userId = s(args.user_id);
      const title = s(args.title).trim().slice(0, 160);
      const kind = s(args.kind);
      if (!userId) throw new Error(AUTH_REQUIRED_MESSAGE);
      if (title.length < 2) throw new Error("عنوان محتوای درخواستی را بنویسید.");
      if (!["test", "book", "article", "magazine"].includes(kind)) throw new Error("نوع محتوا نامعتبر است.");
      const { error } = await db().from("content_requests").insert({
        user_id: userId, title, kind, note: s(args.note).trim().slice(0, 1000) || null, source_query: s(args.source_query).trim().slice(0, 200) || null, status: "new",
      });
      if (error) {
        if (/relation|does not exist|schema cache|42P01/i.test(error.message)) {
          throw new Error("ثبت پیشنهاد هنوز در پایگاه داده فعال نشده است؛ به‌زودی فعال می‌شود.");
        }
        throw new Error("ثبت پیشنهاد ناموفق بود. کمی بعد دوباره تلاش کنید.");
      }
      return { data: { ok: true }, card: { kind: "info", tone: "ok", text: "پیشنهاد شما ثبت شد و پس از بررسی تیم علمی، وضعیت آن اطلاع‌رسانی می‌شود. سپاس از همراهی شما." } };
    }
    default:
      return { data: { ok: false, reason: "unknown_tool" } };
  }
}

export interface SensitiveDescription {
  title: string;
  lines: string[];
  expectedOutcome?: string;
  danger?: boolean;
}

/** شرح ساختاریافته عملیات حساس برای کارت تأیید */
export function describeSensitiveMeta(name: string, args: Record<string, unknown>): SensitiveDescription {
  switch (name) {
    case "request_session":
      return {
        title: "تأیید ثبت درخواست جلسه",
        lines: [`زمان: ${fa(s(args.scheduled_at))}`, `نوع: ${s(args.mode) === "in_person" ? "حضوری" : s(args.mode) === "phone" ? "تلفنی" : "آنلاین"}`, ...(s(args.note) ? [`توضیح: ${s(args.note)}`] : [])],
        expectedOutcome: "درخواست نوبت برای مشاور ارسال می‌شود و در انتظار تأیید قرار می‌گیرد.",
      };
    case "cancel_session":
      return {
        title: "تأیید لغو جلسه",
        lines: [`شناسه‌ی جلسه: ${s(args.session_id).slice(0, 8)}…`],
        expectedOutcome: "جلسه لغو می‌شود و طبق قوانین مشاور ممکن است قابل بازگشت نباشد.",
        danger: true,
      };
    case "respond_alternative":
      return {
        title: args.accept === true ? "تأیید پذیرش زمان جایگزین" : "تأیید رد زمان جایگزین",
        lines: [args.accept === true ? "پذیرش زمان جایگزین پیشنهادی مشاور" : "رد زمان جایگزین پیشنهادی مشاور"],
        expectedOutcome: args.accept === true ? "جلسه در زمان جدید تأیید می‌شود." : "درخواست به وضعیت انتظار بازمی‌گردد.",
      };
    case "submit_exercise_feedback":
      return {
        title: "تأیید ثبت انجام فعالیت",
        lines: ["ثبت انجام فعالیت برنامه", ...(s(args.note) ? [`بازخورد: ${s(args.note)}`] : [])],
      };
    case "submit_content_request": {
      const kindFa = s(args.kind) === "test" ? "آزمون" : s(args.kind) === "book" ? "کتاب" : s(args.kind) === "magazine" ? "مجله" : "مقاله";
      return {
        title: "تأیید ثبت پیشنهاد محتوا",
        lines: [`عنوان: ${s(args.title)}`, `نوع: ${kindFa}`, ...(s(args.note) ? [`توضیح: ${s(args.note)}`] : [])],
      };
    }
    case "respond_client_request": {
      const accept = args.accept === true;
      const who = s(args.client_name).trim() || `شناسه ${s(args.relationship_id).slice(0, 8)}…`;
      return {
        title: accept ? "تأیید درخواست ارتباط مراجع" : "رد درخواست ارتباط مراجع",
        lines: [`مراجع: ${who}`, ...(s(args.note) ? [`توضیح: ${s(args.note)}`] : [])],
        expectedOutcome: accept
          ? "ارتباط فعال می‌شود، رضایت‌نامه‌ی درخواستی ثبت می‌گردد و پرونده در فهرست مراجعان فعال شما قرار می‌گیرد."
          : "درخواست ارتباط رد می‌شود و هیچ دسترسی به اطلاعات مراجع ایجاد نخواهد شد.",
        danger: !accept,
      };
    }
    case "respond_session_request": {
      const act = s(args.action);
      const actFa: Record<string, string> = { confirm: "تأیید جلسه", reject: "رد درخواست جلسه", cancel: "لغو جلسه", complete: "ثبت برگزاری جلسه", no_show: "ثبت عدم حضور" };
      const outcomeFa: Record<string, string> = {
        confirm: "جلسه در تقویم تأیید می‌شود و به مراجع نمایش داده می‌شود.",
        reject: "درخواست جلسه رد می‌شود.",
        cancel: "جلسه لغو می‌شود و مراجع از وضعیت جدید مطلع می‌شود.",
        complete: "وضعیت جلسه به «برگزارشده» تغییر می‌کند.",
        no_show: "وضعیت جلسه به «عدم حضور» تغییر می‌کند.",
      };
      return {
        title: actFa[act] ?? "تغییر وضعیت جلسه",
        lines: [s(args.session_label) || `شناسه‌ی جلسه: ${s(args.session_id).slice(0, 8)}…`, ...(s(args.reason) ? [`توضیح: ${s(args.reason)}`] : [])],
        expectedOutcome: outcomeFa[act],
        danger: act === "reject" || act === "cancel",
      };
    }
    case "propose_alternative_session":
      return {
        title: "تأیید پیشنهاد زمان جایگزین",
        lines: [
          s(args.session_label) || `شناسه‌ی جلسه: ${s(args.session_id).slice(0, 8)}…`,
          `زمان پیشنهادی جدید: ${dateTimeFa(s(args.new_at))}`,
          ...(s(args.note) ? [`توضیح: ${s(args.note)}`] : []),
        ],
        expectedOutcome: "پیشنهاد برای مراجع ارسال می‌شود و جلسه تا پاسخ مراجع در وضعیت «زمان جایگزین پیشنهادشده» می‌ماند.",
      };
    case "save_improvement_path_draft":
      return {
        title: "تأیید ذخیره‌ی پیش‌نویس برنامه",
        lines: [s(args.title) ? `عنوان: ${s(args.title)}` : "ذخیره‌ی پیش‌نویس فعال در پایگاه داده"],
        expectedOutcome: "برنامه فقط به‌صورت پیش‌نویس ذخیره می‌شود و برای مراجع منتشر نمی‌شود.",
      };
    case "publish_improvement_path":
      return {
        title: "تأیید نهایی انتشار برنامه بهبود",
        lines: [
          `برنامه: ${s(args.title) || "پیش‌نویس فعال"}`,
          `مراجع: ${s(args.client_name) || "مراجع انتخاب‌شده"}`,
          ...(typeof args.steps_count === "number" ? [`تعداد مراحل: ${args.steps_count.toLocaleString("fa-IR")}`] : []),
          ...(typeof args.exercises_count === "number" ? [`تعداد تمرین‌ها: ${args.exercises_count.toLocaleString("fa-IR")}`] : []),
        ],
        expectedOutcome: "برنامه فعال می‌شود و بلافاصله در پنل مراجع قابل مشاهده خواهد بود. مسئولیت محتوای نهایی با متخصص است.",
      };
    case "add_path_exercise":
      return {
        title: "تأیید افزودن تمرین به مسیر",
        lines: [`عنوان تمرین: ${s(args.title)}`, ...(s(args.due_date) ? [`مهلت: ${s(args.due_date)}`] : [])],
        expectedOutcome: "تمرین به مرحله‌ی انتخاب‌شده در پایگاه داده افزوده می‌شود.",
      };
    case "update_path_exercise":
      return {
        title: "تأیید ویرایش تمرین مسیر",
        lines: [
          `تمرین: ${s(args.title) || s(args.exercise_id).slice(0, 8) + "…"}`,
          ...(s(args.due_date) ? [`مهلت جدید: ${s(args.due_date)}`] : []),
          ...(s(args.recurrence) ? [`تکرار: ${s(args.recurrence)}`] : []),
        ],
        expectedOutcome: "تغییرات تمرین در مسیر مراجع ذخیره می‌شود.",
      };
    default:
      return { title: "تأیید عملیات حساس", lines: [name] };
  }
}

/** خروجی سازگار با نسخه‌ی قبلی */
export function describeSensitive(name: string, args: Record<string, unknown>): string[] {
  return describeSensitiveMeta(name, args).lines;
}
