import { supabase } from "../lib/supabase";
import { proRpc, type ClientCareOverview } from "../pro/api";

/**
 * اجراکننده‌های ابزار دستیار. نام‌ها دقیقاً با supabase/functions/ai-gateway/assistant-tools.ts یکی است.
 * همه‌ی فراخوانی‌ها با JWT خود کاربر انجام می‌شود؛ RLS و RPCهای سمت سرور مجوز را کنترل می‌کنند.
 * هیچ داده‌ای ساخته نمی‌شود؛ نتیجه‌ی خالی صادقانه خالی گزارش می‌شود.
 */

export interface CardItem {
  title: string;
  subtitle?: string;
  to?: string;
  actions?: Array<{ label: string; tool: string; args: Record<string, unknown> }>;
}
export type Card = { kind: "list"; title: string; items: CardItem[]; empty?: string } | { kind: "info"; text: string };

export interface ToolOutput {
  /** خلاصه‌ی فشرده و ساختاریافته برای مدل (بدون داده‌ی غیرضروری) */
  data: Record<string, unknown>;
  card?: Card;
  navigate?: string;
}

export const SENSITIVE_TOOLS = new Set(["submit_exercise_feedback", "request_session", "cancel_session", "respond_alternative", "submit_content_request"]);

/**
 * ابزارهای مجاز مهمان (بدون ورود): فقط خواندن محتوای عمومی و ناوبری.
 * محدودیت در منطق هم اعمال می‌شود (runTool)؛ کنترل نهایی دسترسی با RLS و احراز هویت سمت سرور است:
 * ابزارهای شخصی بدون JWT معتبر از سمت سرور رد می‌شوند و توکن Live هم فقط با نشست معتبر صادر می‌شود.
 */
export const GUEST_TOOLS = new Set(["search_tests", "open_test", "search_articles", "search_books", "search_magazines", "search_psychologists", "compare_psychologists", "open_page"]);
export const AUTH_REQUIRED_MESSAGE = "برای استفاده از این قابلیت باید وارد حساب شوید.";

export const PAGE_ROUTES: Record<string, { to: string; label: string }> = {
  tests: { to: "/tests", label: "آزمون‌ها" },
  library: { to: "/library", label: "کتابخانه" },
  articles: { to: "/articles", label: "مقالات" },
  books: { to: "/books", label: "کتاب‌ها" },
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
  if (!supabase) throw new Error("اتصال به پایگاه داده برقرار نیست.");
  return supabase;
}

async function activeRelationships() {
  const res = await proRpc<ClientCareOverview>("client_care_overview");
  if (res.error || !res.data) throw new Error(res.error ?? "دریافت اطلاعات مشاوره ناموفق بود.");
  return res.data;
}

export async function runTool(name: string, args: Record<string, unknown>, opts?: { guest?: boolean }): Promise<ToolOutput> {
  if (opts?.guest && !GUEST_TOOLS.has(name)) {
    throw new Error(AUTH_REQUIRED_MESSAGE);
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
        data: { count: rows.length, tests: rows.map((r) => ({ slug: r.slug, title: r.title_fa, minutes: r.duration_minutes })) },
        card: { kind: "list", title: "آزمون‌های مرتبط", empty: "آزمونی با این مشخصات یافت نشد.", items: rows.map((r) => ({ title: r.title_fa, subtitle: r.short_description ?? undefined, to: `/tests/${r.slug}` })) },
      };
    }
    case "open_test": {
      const slug = s(args.slug).trim();
      const { data } = await db().from("tests").select("slug,title_fa").eq("status", "published").eq("slug", slug).maybeSingle();
      if (!data) return { data: { ok: false, reason: "test_not_found" }, card: { kind: "info", text: "این آزمون یافت نشد." } };
      return { data: { ok: true, opened: slug }, navigate: `/tests/${slug}` };
    }
    case "my_test_results": {
      const { data, error } = await db().from("test_results").select("attempt_id,test_id,total_score,max_score,interpretation,computed_at").order("computed_at", { ascending: false }).limit(8);
      if (error) throw new Error("دریافت نتایج ناموفق بود.");
      const rows = (data ?? []) as Array<{ attempt_id: string; test_id: string; total_score: number; max_score: number | null; interpretation: { label?: string } | null; computed_at: string }>;
      const ids = [...new Set(rows.map((r) => r.test_id))];
      const { data: t } = ids.length ? await db().from("tests").select("id,slug,title_fa").in("id", ids) : { data: [] };
      const map = new Map(((t ?? []) as Array<{ id: string; slug: string; title_fa: string }>).map((x) => [x.id, x]));
      return {
        data: { count: rows.length, results: rows.map((r) => ({ test: map.get(r.test_id)?.title_fa ?? "آزمون", score: r.total_score, max: r.max_score, label: r.interpretation?.label ?? null, date: r.computed_at.slice(0, 10) })), note: "نتایج آموزشی‌اند و تشخیص قطعی نیستند." },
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
        data: { count: rows.length, items: rows.map((r) => ({ slug: r.slug, title: r.title })) },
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
        data: { count: rows.length, items: rows.map((r) => ({ slug: r.slug, title: r.title })) },
        card: { kind: "list", title: "مجلات", empty: "مجله‌ای با این عنوان یافت نشد.", items: rows.map((r) => ({ title: r.title, subtitle: [r.issue_number ? `شماره ${r.issue_number}` : "", r.description ?? ""].filter(Boolean).join(" · ") || undefined, to: `/magazines/${r.slug}` })) },
      };
    }
    case "growth_overview":
    case "active_exercises": {
      const { data, error } = await db().rpc("my_improvement_overview");
      if (error) throw new Error("دریافت مسیر رشد ناموفق بود.");
      const ov = (data ?? {}) as { active_plan?: { id: string; title: string; metrics?: { percent?: number; completed?: number; total?: number }; today?: Array<{ id: string; title: string; status: string; duration_minutes?: number | null }>; overdue?: Array<{ id: string; title: string; status: string }> } | null };
      const p = ov.active_plan;
      if (!p) return { data: { active_plan: null }, card: { kind: "list", title: "مسیر رشد", empty: "مسیر فعالی ندارید.", items: [{ title: "شروع مسیر رشد", to: "/account/growth" }] } };
      if (name === "growth_overview") {
        return {
          data: { plan: p.title, percent: Math.round(p.metrics?.percent ?? 0), completed: p.metrics?.completed ?? 0, total: p.metrics?.total ?? 0, note: "تکمیل فعالیت‌ها به‌تنهایی معیار پیشرفت روان‌شناختی نیست." },
          card: { kind: "list", title: "مسیر رشد من", items: [{ title: p.title, subtitle: `${Math.round(p.metrics?.percent ?? 0).toLocaleString("fa-IR")}٪ فعالیت‌های برنامه انجام شده`, to: `/account/plans/${p.id}` }] },
        };
      }
      const items = [...(p.today ?? []).map((a) => ({ ...a, tag: "امروز" })), ...(p.overdue ?? []).map((a) => ({ ...a, tag: "معوق" }))];
      return {
        data: { activities: items.map((a) => ({ id: a.id, title: a.title, status: a.status, tag: a.tag })) },
        card: { kind: "list", title: "تمرین‌های فعال", empty: "تمرین بازی برای امروز ندارید.", items: items.map((a) => ({ title: a.title, subtitle: a.tag, to: `/account/plans/${p.id}/activities/${a.id}`, actions: [{ label: "ثبت انجام و بازخورد", tool: "submit_exercise_feedback", args: { activity_id: a.id } }] })) },
      };
    }
    case "submit_exercise_feedback": {
      const { error } = await db().rpc("complete_plan_activity", { p_activity_id: s(args.activity_id), p_response: {}, p_note: s(args.note) || null });
      if (error) throw new Error("ثبت بازخورد ناموفق بود.");
      return { data: { ok: true }, card: { kind: "info", text: "انجام فعالیت و بازخورد شما ثبت شد." } };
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
        data: { count: rated.length, psychologists: rated.map((r) => ({ id: r.id, name: r.display_name, title: r.title, specialties: r.specialties ?? [], years: r.years_experience ?? null, modes: r.consultation_modes ?? [], accepting: r.accepting_clients ?? null, rating_avg: r.count > 0 ? r.avg : null, rating_count: r.count })) },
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
        data: { relationship_id: rel.id, counselor: rel.counselor_name, slots: slots.map((x) => ({ at: x.scheduled_at, mode: x.session_mode, minutes: x.duration_minutes })) },
        card: { kind: "list", title: `زمان‌های آزاد ${rel.counselor_name}`, empty: "زمان آزادی برای ۱۴ روز آینده ثبت نشده است.", items: slots.map((x) => ({ title: fa(x.scheduled_at), subtitle: x.session_mode === "online" ? "آنلاین" : x.session_mode === "in_person" ? "حضوری" : "تلفنی", actions: [{ label: "رزرو این زمان", tool: "request_session", args: { relationship_id: rel.id, scheduled_at: x.scheduled_at, mode: x.session_mode } }] })) },
      };
    }
    case "my_sessions": {
      const ov = await activeRelationships();
      const list = ov.sessions.slice(0, 10);
      return {
        data: { sessions: list.map((x) => ({ id: x.id, title: x.title, at: x.scheduled_at, status: x.status, counselor: x.counselor_name })) },
        card: {
          kind: "list", title: "جلسات من", empty: "جلسه‌ای ثبت نشده است.",
          items: list.map((x) => ({
            title: `${x.title}${x.counselor_name ? ` — ${x.counselor_name}` : ""}`,
            subtitle: `${fa(x.scheduled_at)} · ${x.status}`,
            to: "/account/sessions",
            actions: [
              ...(x.status === "requested" || x.status === "confirmed" ? [{ label: "لغو جلسه", tool: "cancel_session", args: { session_id: x.id } }] : []),
              ...(x.status === "alternative_proposed" ? [{ label: "پذیرش زمان جایگزین", tool: "respond_alternative", args: { session_id: x.id, accept: true } }, { label: "رد پیشنهاد", tool: "respond_alternative", args: { session_id: x.id, accept: false } }] : []),
            ],
          })),
        },
      };
    }
    case "request_session": {
      const res = await proRpc("client_request_session", { p_relationship_id: s(args.relationship_id), p_scheduled_at: s(args.scheduled_at), p_mode: s(args.mode) || "online", p_note: s(args.note) || null });
      if (res.error) throw new Error(/تداخل|overlap|conflict/i.test(res.error) ? "این زمان با جلسه‌ی دیگری تداخل دارد؛ زمان دیگری انتخاب کنید." : res.error);
      return { data: { ok: true }, card: { kind: "info", text: "درخواست جلسه ثبت شد و برای مشاور ارسال شد." } };
    }
    case "cancel_session": {
      const res = await proRpc("client_cancel_session", { p_session_id: s(args.session_id) });
      if (res.error) throw new Error(res.error);
      return { data: { ok: true }, card: { kind: "info", text: "جلسه لغو شد." } };
    }
    case "respond_alternative": {
      const res = await proRpc("client_respond_alternative", { p_session_id: s(args.session_id), p_accept: args.accept === true });
      if (res.error) throw new Error(res.error);
      return { data: { ok: true }, card: { kind: "info", text: args.accept === true ? "زمان جایگزین پذیرفته شد." : "پیشنهاد زمان جایگزین رد شد." } };
    }
    case "open_page": {
      const page = PAGE_ROUTES[s(args.page)];
      if (!page) return { data: { ok: false, reason: "page_not_allowed" } };
      return { data: { ok: true, opened: page.label }, navigate: page.to };
    }
    case "submit_content_request": {
      // ثبت پیشنهاد محتوای جدید (آزمون/کتاب/مقاله/مجله) — نیازمند ورود؛ فقط کاربر واردشده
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
      return { data: { ok: true }, card: { kind: "info", text: "پیشنهاد شما ثبت شد و پس از بررسی تیم علمی، وضعیت آن اطلاع‌رسانی می‌شود. سپاس از همراهی شما." } };
    }
    default:
      return { data: { ok: false, reason: "unknown_tool" } };
  }
}

/** شرح خوانای عملیات حساس برای کارت تأیید */
export function describeSensitive(name: string, args: Record<string, unknown>): string[] {
  switch (name) {
    case "request_session":
      return ["ثبت درخواست جلسه", `زمان: ${fa(s(args.scheduled_at))}`, `نوع: ${s(args.mode) === "in_person" ? "حضوری" : s(args.mode) === "phone" ? "تلفنی" : "آنلاین"}`, ...(s(args.note) ? [`توضیح: ${s(args.note)}`] : [])];
    case "cancel_session":
      return ["لغو جلسه", `شناسه‌ی جلسه: ${s(args.session_id).slice(0, 8)}…`, "طبق قوانین مشاور ممکن است قابل بازگشت نباشد."];
    case "respond_alternative":
      return [args.accept === true ? "پذیرش زمان جایگزین پیشنهادی مشاور" : "رد زمان جایگزین پیشنهادی مشاور"];
    case "submit_exercise_feedback":
      return ["ثبت انجام فعالیت برنامه", ...(s(args.note) ? [`بازخورد: ${s(args.note)}`] : [])];
    case "submit_content_request": {
      const kindFa = s(args.kind) === "test" ? "آزمون" : s(args.kind) === "book" ? "کتاب" : s(args.kind) === "magazine" ? "مجله" : "مقاله";
      return ["ثبت پیشنهاد محتوای جدید", `عنوان: ${s(args.title)}`, `نوع: ${kindFa}`, ...(s(args.note) ? [`توضیح: ${s(args.note)}`] : [])];
    }
    default:
      return [name];
  }
}
