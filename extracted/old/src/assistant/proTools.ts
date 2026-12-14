import { invokeAi, type AiInvokeResult, type AiPurpose } from "../lib/ai";
import {
  EX_STATUS_LABEL,
  EX_TYPE_LABEL,
  PATH_STATUS_LABEL,
  RECURRENCE_LABEL,
  REL_STATUS_LABEL,
  SESSION_MODE_LABEL,
  SESSION_STATUS_LABEL,
  dateFa,
  dateTimeFa,
  faNum,
  proRpc,
  type AuthorizedTestResult,
  type ClientDossier,
  type ClientProgressReport,
  type ClientSummary,
  type CounselorExerciseStatus,
  type CounselorExerciseType,
  type CounselorPathStep,
  type CounselorPathSummary,
  type CounselorSessionRow,
  type ProDashboardOverview,
  type RecurrenceType,
  type SessionStatus,
  type TestAssignmentRow,
} from "../pro/api";
import {
  EX_TYPES,
  applyDraftPatch,
  buildDraftRevisionPrompt,
  countDraftExercises,
  extractPlanDraft,
  publishPlanPath,
  savePlanDraftToDb,
  type DraftPatchInput,
} from "./planDraft";
import { normalizeFa } from "./registry";
import { newId } from "./store";
import type { CardAction, CardItem, DossierSummaryCard, PageContext, PathDraftState, RpcFn, SelectedClientContext, ToolOutput } from "./types";

export type InvokeAiFn = (purpose: AiPurpose, input: string, opts?: { relationshipId?: string }) => Promise<AiInvokeResult>;

export interface ProToolDeps {
  rpc: RpcFn;
  invokeAi: InvokeAiFn;
  now: () => Date;
  getDraft: () => PathDraftState | null;
}

const defaultDeps: ProToolDeps = {
  rpc: proRpc,
  invokeAi,
  now: () => new Date(),
  getDraft: () => null,
};

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const s = (v: unknown) => (typeof v === "string" ? v : "");

function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function statusTone(status: string): CardItem["badgeTone"] {
  if (status === "active" || status === "confirmed" || status === "completed") return "ok";
  if (status === "requested" || status === "requested_by_client" || status === "invited" || status === "in_progress") return "info";
  if (status === "alternative_proposed" || status === "pending" || status === "paused" || status === "needs_revision") return "warn";
  if (status === "cancelled" || status === "rejected" || status === "revoked" || status === "disconnected" || status === "no_show") return "danger";
  return "neutral";
}

function sessionActions(ses: CounselorSessionRow): CardAction[] {
  const label = `${ses.client_name ?? "مراجع"} — ${ses.title} (${dateTimeFa(ses.scheduled_at)})`;
  const list: CardAction[] = [];
  if (ses.status === "requested") {
    list.push({ label: "تأیید", tool: "respond_session_request", args: { session_id: ses.id, action: "confirm", session_label: label }, variant: "primary" });
    list.push({ label: "زمان جایگزین", tool: "open_alternative_session_form", args: { session_id: ses.id, client_name: ses.client_name ?? "مراجع", session_title: ses.title, current_scheduled_at: ses.scheduled_at }, variant: "secondary" });
    list.push({ label: "رد", tool: "respond_session_request", args: { session_id: ses.id, action: "reject", session_label: label }, variant: "danger" });
  } else if (ses.status === "confirmed") {
    list.push({ label: "ثبت برگزاری", tool: "respond_session_request", args: { session_id: ses.id, action: "complete", session_label: label }, variant: "primary" });
    list.push({ label: "زمان جایگزین", tool: "open_alternative_session_form", args: { session_id: ses.id, client_name: ses.client_name ?? "مراجع", session_title: ses.title, current_scheduled_at: ses.scheduled_at }, variant: "secondary" });
    list.push({ label: "لغو", tool: "respond_session_request", args: { session_id: ses.id, action: "cancel", session_label: label, reason: "لغو توسط مشاور از طریق دستیار" }, variant: "danger" });
  }
  return list;
}

function formatSessionItem(ses: CounselorSessionRow): CardItem {
  return {
    title: `${ses.client_name ? `${ses.client_name} — ` : ""}${ses.title}`,
    subtitle: `${dateTimeFa(ses.scheduled_at)} · ${faNum(ses.duration_minutes)} دقیقه · ${SESSION_MODE_LABEL[ses.session_mode] ?? ses.session_mode}`,
    badge: SESSION_STATUS_LABEL[ses.status as SessionStatus] ?? ses.status,
    badgeTone: statusTone(ses.status),
    meta: [
      ...(ses.client_note ? [`یادداشت مراجع: ${ses.client_note}`] : []),
      ...(ses.cancel_reason ? [`توضیح: ${ses.cancel_reason}`] : []),
      ...(ses.session_mode === "in_person" && ses.location_note ? [`محل: ${ses.location_note}`] : []),
    ],
    to: `/pro/clients/${ses.relationship_id}?tab=sessions`,
    toLabel: "مدیریت جلسه",
    actions: sessionActions(ses),
  };
}

function clientToItem(c: ClientSummary): CardItem {
  const meta: string[] = [];
  if (c.status === "active") {
    meta.push(`${faNum(c.active_paths_count)} مسیر فعال`);
    meta.push(`${faNum(c.completed_exercises_count)} تمرین انجام‌شده`);
    if (c.unread_messages_count > 0) meta.push(`${faNum(c.unread_messages_count)} پیام جدید`);
  }
  if (c.next_session_at) meta.push(`جلسه بعدی: ${dateTimeFa(c.next_session_at)}`);
  return {
    title: c.client_name,
    subtitle: c.connected_at ? `اتصال: ${dateFa(c.connected_at)}` : `ایجاد: ${dateFa(c.created_at)}`,
    badge: REL_STATUS_LABEL[c.status] ?? c.status,
    badgeTone: statusTone(c.status),
    meta,
    to: `/pro/clients/${c.id}`,
    toLabel: "بازکردن پرونده",
    actions: [
      { label: "انتخاب", tool: "select_pro_client", args: { relationship_id: c.id }, variant: "primary" },
      ...(c.status === "active" || c.status === "archived"
        ? [{ label: "خلاصه پرونده", tool: "get_client_dossier_summary", args: { relationship_id: c.id }, variant: "secondary" as const }]
        : []),
      ...(c.status === "requested_by_client"
        ? [
            { label: "تأیید درخواست", tool: "respond_client_request", args: { relationship_id: c.id, accept: true, client_name: c.client_name }, variant: "primary" as const },
            { label: "رد درخواست", tool: "respond_client_request", args: { relationship_id: c.id, accept: false, client_name: c.client_name }, variant: "danger" as const },
          ]
        : []),
    ],
  };
}

function noClientSelectedOutput(hint?: string): ToolOutput {
  return {
    data: { ok: false, reason: "no_client_selected" },
    card: {
      kind: "info",
      tone: "warn",
      text: hint ?? "هنوز مراجع مشخصی انتخاب نشده است. ابتدا نام مراجع را جست‌وجو کنید یا از فهرست مراجعان یکی را انتخاب کنید.",
      actions: [{ label: "نمایش مراجعان من", tool: "list_pro_clients", args: { status: "active" }, variant: "primary" }],
    },
  };
}

function resolveRelationshipId(args: Record<string, unknown>, ctx?: PageContext): { id: string } | { error: ToolOutput } {
  const raw = s(args.relationship_id).trim();
  if (raw) {
    if (!UUID_RE.test(raw)) {
      return {
        error: {
          data: { ok: false, reason: "invalid_relationship_id" },
          card: { kind: "info", tone: "error", text: "شناسه‌ی پرونده‌ی مراجع نامعتبر است." },
        },
      };
    }
    return { id: raw };
  }
  if (ctx?.selectedClient?.relationshipId && UUID_RE.test(ctx.selectedClient.relationshipId)) {
    return { id: ctx.selectedClient.relationshipId };
  }
  return { error: noClientSelectedOutput() };
}

function buildDossierCard(d: ClientDossier, now: Date): DossierSummaryCard {
  const nowMs = now.getTime();
  const upcoming = (d.sessions ?? [])
    .filter((x) => new Date(x.scheduled_at).getTime() >= nowMs && (x.status === "confirmed" || x.status === "requested" || x.status === "alternative_proposed"))
    .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
  const next = upcoming[0] ?? null;
  const paths = d.paths ?? [];
  return {
    kind: "dossier_summary",
    relationshipId: d.relationship.id,
    clientName: d.client.full_name || d.relationship.display_label,
    status: d.relationship.status,
    connectedAt: d.relationship.connected_at,
    lastInteractionAt: d.relationship.last_interaction_at,
    consentGranted: Boolean(d.consent),
    scopes: d.consent?.scopes ?? null,
    stats: {
      activePaths: paths.filter((p) => p.status === "active").length,
      draftPaths: paths.filter((p) => p.status === "draft").length,
      upcomingSessions: upcoming.length,
      unreadMessages: d.unread_messages ?? 0,
      recentActivities: (d.activities ?? []).length,
    },
    nextSession: next
      ? { id: next.id, title: next.title, scheduledAt: next.scheduled_at, mode: next.session_mode, status: next.status }
      : null,
    paths: paths.slice(0, 5).map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      percent: Math.round(p.metrics?.percent ?? 0),
      exercisesCompleted: p.metrics?.exercises_completed ?? 0,
      exercisesTotal: p.metrics?.exercises_total ?? 0,
    })),
    dossierUrl: `/pro/clients/${d.relationship.id}`,
  };
}

function toSelectedClient(d: ClientDossier, source: "route" | "manual"): SelectedClientContext {
  return {
    relationshipId: d.relationship.id,
    name: d.client.full_name || d.relationship.display_label,
    status: d.relationship.status,
    scopes: d.consent?.scopes ?? null,
    source,
  };
}

/** اجرای ابزارهای اختصاصی مشاور — همگی با JWT خود مشاور و RPCهای دارای کنترل مجوز سمت سرور */
export async function runProTool(
  name: string,
  args: Record<string, unknown>,
  ctx?: PageContext,
  depsOverride?: Partial<ProToolDeps>
): Promise<ToolOutput> {
  const deps: ProToolDeps = { ...defaultDeps, ...depsOverride };
  const now = deps.now();

  switch (name) {
    case "pro_dashboard_summary": {
      const res = await deps.rpc<ProDashboardOverview>("pro_dashboard_overview");
      if (res.error || !res.data) throw new Error(res.error ?? "دریافت خلاصه داشبورد ناموفق بود.");
      const st = res.data.stats;
      const items: CardItem[] = [
        { title: `مراجعان فعال: ${faNum(st.active_clients)}`, subtitle: `${faNum(st.new_clients_30d)} جدید در ۳۰ روز اخیر`, to: "/pro/clients", toLabel: "مراجعان" },
        { title: `درخواست‌های ارتباط جدید: ${faNum(st.pending_client_requests)}`, subtitle: `${faNum(st.pending_session_requests)} درخواست جلسه در انتظار تأیید`, actions: st.pending_client_requests > 0 ? [{ label: "نمایش درخواست‌ها", tool: "list_client_requests", args: {}, variant: "primary" }] : undefined },
        { title: `جلسات پیش‌رو: ${faNum(st.upcoming_sessions)}`, subtitle: `${faNum(st.unread_messages)} پیام خوانده‌نشده`, to: "/pro/sessions", toLabel: "مرکز جلسات" },
        { title: `مسیرهای بهبود فعال: ${faNum(st.active_paths)}`, subtitle: `${faNum(st.completed_exercises)} تمرین تکمیل‌شده · ${faNum(st.pending_exercises)} در انتظار` },
      ];
      return {
        data: { ok: true, stats: st, follow_ups_count: res.data.follow_ups.length },
        card: { kind: "list", title: "خلاصه داشبورد مشاور", items },
      };
    }

    case "list_pro_clients": {
      const status = s(args.status).trim();
      const allowedStatus = ["", "active", "requested_by_client", "invited", "archived", "disconnected", "revoked", "declined"];
      if (!allowedStatus.includes(status)) throw new Error("فیلتر وضعیت مراجع نامعتبر است.");
      const res = await deps.rpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: status });
      if (res.error) throw new Error(res.error);
      const rows = (res.data ?? []).slice(0, 20);
      const title = status ? `مراجعان (${REL_STATUS_LABEL[status as keyof typeof REL_STATUS_LABEL] ?? status})` : "مراجعان من";
      return {
        data: {
          ok: true,
          count: rows.length,
          clients: rows.map((c) => ({ relationship_id: c.id, name: c.client_name, status: c.status, active_paths: c.active_paths_count, next_session_at: c.next_session_at })),
        },
        card: { kind: "list", title, empty: "مراجعی در این فهرست ثبت نشده است.", items: rows.map(clientToItem) },
      };
    }

    case "search_pro_clients": {
      const query = s(args.query).trim();
      if (!query) throw new Error("نام یا شناسه‌ی مراجع را برای جست‌وجو بنویسید.");
      const status = s(args.status).trim();
      const openIfSingle = args.open_if_single === true;
      const selectIfSingle = args.select_if_single === true;

      // اگر UUID کامل داده شد، مستقیم از RPC پرونده‌ی همان ارتباط (با کنترل مالکیت سرور) بررسی می‌کنیم
      if (UUID_RE.test(query)) {
        const dRes = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: query });
        if (dRes.error || !dRes.data) {
          return { data: { ok: false, reason: "not_found" }, card: { kind: "info", tone: "warn", text: dRes.error ?? "مراجعی با این شناسه در پرونده‌های شما یافت نشد." } };
        }
        const card = buildDossierCard(dRes.data, now);
        return {
          data: { ok: true, count: 1, matched_relationship_id: dRes.data.relationship.id, status: dRes.data.relationship.status },
          card,
          selectClient: toSelectedClient(dRes.data, "manual"),
        };
      }

      const res = await deps.rpc<ClientSummary[]>("pro_list_clients", { p_search: query, p_status: status });
      if (res.error) throw new Error(res.error);
      let rows = res.data ?? [];

      // پشتیبانی از تطبیق پیشوند شناسه (حداقل ۶ کاراکتر هگز) در صورت خالی‌بودن جست‌وجوی نام
      if (rows.length === 0 && /^[0-9a-f-]{6,}$/i.test(query)) {
        const allRes = await deps.rpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: status });
        if (!allRes.error && allRes.data) {
          const qLower = query.toLowerCase();
          rows = allRes.data.filter((c) => c.id.toLowerCase().startsWith(qLower));
        }
      }

      if (rows.length === 0) {
        return {
          data: { ok: true, count: 0, clients: [] },
          card: { kind: "info", tone: "neutral", text: `مراجعی با مشخصات «${query}» در فهرست مراجعان شما یافت نشد.` },
        };
      }

      if (rows.length === 1 && (openIfSingle || selectIfSingle)) {
        const hit = rows[0];
        const dRes = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: hit.id });
        if (dRes.error || !dRes.data) throw new Error(dRes.error ?? "دریافت پرونده مراجع ناموفق بود.");
        const selected = toSelectedClient(dRes.data, "manual");
        if (openIfSingle) {
          return {
            data: { ok: true, count: 1, selected_relationship_id: hit.id, status: hit.status },
            message: `خلاصه پرونده «${selected.name}» نمایش داده شد؛ برای مشاهده کامل می‌توانید صفحه پرونده را باز کنید.`,
            card: buildDossierCard(dRes.data, now),
            selectClient: selected,
          };
        }
        return {
          data: { ok: true, count: 1, selected_relationship_id: hit.id, status: hit.status },
          card: { kind: "info", tone: "ok", text: `«${selected.name}» به‌عنوان مراجع فعال گفتگو انتخاب شد.`, to: `/pro/clients/${hit.id}`, toLabel: "بازکردن پرونده" },
          selectClient: selected,
        };
      }

      if (rows.length > 1 && (openIfSingle || selectIfSingle)) {
        return {
          data: { ok: false, reason: "ambiguous_client", count: rows.length, candidates: rows.slice(0, 10).map((c) => ({ relationship_id: c.id, name: c.client_name, status: c.status })) },
          card: {
            kind: "client_picker",
            title: `چند مراجع مشابه «${query}» پیدا شد`,
            prompt: "برای جلوگیری از اشتباه، مراجع دقیق را انتخاب کنید:",
            followUpTool: openIfSingle ? "get_client_dossier_summary" : "select_pro_client",
            items: rows.slice(0, 10).map((c) => ({
              relationshipId: c.id,
              name: c.client_name,
              status: c.status,
              subtitle: c.connected_at ? `اتصال: ${dateFa(c.connected_at)} · کد ${c.id.slice(0, 6)}` : `کد ${c.id.slice(0, 6)}`,
            })),
          },
        };
      }

      return {
        data: { ok: true, count: rows.length, clients: rows.slice(0, 15).map((c) => ({ relationship_id: c.id, name: c.client_name, status: c.status })) },
        card: { kind: "list", title: `نتایج جست‌وجو برای «${query}»`, items: rows.slice(0, 15).map(clientToItem) },
      };
    }

    case "select_pro_client": {
      const id = s(args.relationship_id).trim();
      if (!UUID_RE.test(id)) throw new Error("شناسه‌ی مراجع نامعتبر است.");
      const res = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: id });
      if (res.error || !res.data) throw new Error(res.error ?? "دسترسی به پرونده‌ی این مراجع مجاز نیست.");
      const selected = toSelectedClient(res.data, "manual");
      return {
        data: { ok: true, selected_relationship_id: selected.relationshipId, status: selected.status, has_consent: Boolean(selected.scopes) },
        selectClient: selected,
        card: {
          kind: "info",
          tone: "ok",
          text: `مراجع فعال روی «${selected.name}» (${REL_STATUS_LABEL[selected.status] ?? selected.status}) تنظیم شد.`,
          to: `/pro/clients/${selected.relationshipId}`,
          toLabel: "بازکردن پرونده",
          actions: [
            { label: "خلاصه پرونده", tool: "get_client_dossier_summary", args: { relationship_id: selected.relationshipId }, variant: "secondary" },
            ...(selected.status === "active" && selected.scopes?.manage_paths
              ? [{ label: "تمرین‌ها", tool: "list_client_exercises", args: { relationship_id: selected.relationshipId }, variant: "secondary" as const }]
              : []),
          ],
        },
      };
    }

    case "clear_selected_client": {
      return {
        data: { ok: true },
        clearClient: true,
        card: { kind: "info", tone: "neutral", text: "انتخاب مراجع فعال پاک شد." },
      };
    }

    case "get_selected_client_context": {
      const cur = ctx?.selectedClient;
      if (!cur) return noClientSelectedOutput();
      // بازبینی مجوز و وضعیت واقعی از سرور
      const res = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: cur.relationshipId });
      if (res.error || !res.data) {
        return {
          data: { ok: false, reason: "access_lost" },
          clearClient: true,
          card: { kind: "info", tone: "error", text: res.error ?? "دسترسی به مراجع انتخاب‌شده دیگر معتبر نیست." },
        };
      }
      const card = buildDossierCard(res.data, now);
      return {
        data: {
          ok: true,
          relationship_id: card.relationshipId,
          status: card.status,
          consent_granted: card.consentGranted,
          scopes: card.scopes,
          stats: card.stats,
        },
        selectClient: toSelectedClient(res.data, cur.source),
        card,
      };
    }

    case "list_client_requests": {
      const [ovRes, listRes] = await Promise.all([
        deps.rpc<ProDashboardOverview>("pro_dashboard_overview"),
        deps.rpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "requested_by_client" }),
      ]);
      if (listRes.error && ovRes.error) throw new Error(listRes.error ?? ovRes.error ?? "دریافت درخواست‌ها ناموفق بود.");
      const msgMap = new Map((ovRes.data?.client_requests ?? []).map((r) => [r.id, r.invite_message]));
      const rows = listRes.data ?? (ovRes.data?.client_requests ?? []).map((r) => ({
        id: r.id,
        client_name: r.client_name,
        display_label: r.display_label,
        created_at: r.created_at,
        status: "requested_by_client" as const,
      }));
      return {
        data: { ok: true, count: rows.length, requests: rows.map((r) => ({ relationship_id: r.id, name: r.client_name, created_at: r.created_at })) },
        card: {
          kind: "list",
          title: "درخواست‌های ارتباط در انتظار تأیید",
          empty: "درخواست ارتباط جدیدی ثبت نشده است.",
          items: rows.map((r) => ({
            title: r.client_name,
            subtitle: `ثبت درخواست: ${dateTimeFa(r.created_at)}`,
            badge: "در انتظار پاسخ",
            badgeTone: "info",
            meta: msgMap.get(r.id) ? [`پیام مراجع: ${msgMap.get(r.id)}`] : undefined,
            actions: [
              { label: "تأیید درخواست", tool: "respond_client_request", args: { relationship_id: r.id, accept: true, client_name: r.client_name }, variant: "primary" },
              { label: "رد درخواست", tool: "respond_client_request", args: { relationship_id: r.id, accept: false, client_name: r.client_name }, variant: "danger" },
            ],
          })),
        },
      };
    }

    case "respond_client_request": {
      const id = s(args.relationship_id).trim();
      if (!UUID_RE.test(id)) throw new Error("شناسه‌ی درخواست ارتباط نامعتبر است.");
      if (typeof args.accept !== "boolean") throw new Error("تصمیم تأیید یا رد مشخص نشده است.");
      const note = s(args.note).trim().slice(0, 500) || null;
      const res = await deps.rpc("pro_respond_client_request", { p_relationship_id: id, p_accept: args.accept, p_note: note });
      if (res.error) throw new Error(res.error);
      const who = s(args.client_name).trim() || "مراجع";
      return {
        data: { ok: true, relationship_id: id, accepted: args.accept },
        card: {
          kind: "info",
          tone: args.accept ? "ok" : "neutral",
          text: args.accept ? `درخواست ارتباط «${who}» تأیید و پرونده فعال شد.` : `درخواست ارتباط «${who}» رد شد.`,
          ...(args.accept ? { to: `/pro/clients/${id}`, toLabel: "بازکردن پرونده" } : {}),
        },
      };
    }

    case "list_pro_sessions": {
      const filter = (s(args.filter).trim() || "all") as "all" | "today" | "upcoming" | "requested" | "past";
      const query = normalizeFa(s(args.query));
      const dateArg = s(args.date).trim();
      if (dateArg && !DATE_RE.test(dateArg)) throw new Error("قالب تاریخ باید YYYY-MM-DD باشد.");
      let relId: string | null = null;
      if (s(args.relationship_id).trim()) {
        if (!UUID_RE.test(s(args.relationship_id).trim())) throw new Error("شناسه‌ی مراجع نامعتبر است.");
        relId = s(args.relationship_id).trim();
      } else if (args.use_selected_client === true) {
        if (!ctx?.selectedClient) return noClientSelectedOutput("برای نمایش جلسات این مراجع، ابتدا مراجع را انتخاب کنید.");
        relId = ctx.selectedClient.relationshipId;
      }

      const res = await deps.rpc<CounselorSessionRow[]>("pro_list_sessions", { p_relationship_id: relId, p_status: "" });
      if (res.error) throw new Error(res.error);
      const nowMs = now.getTime();
      const todayKey = localDateKey(now);

      let rows = (res.data ?? []).filter((ses) => {
        const dt = new Date(ses.scheduled_at);
        const t = dt.getTime();
        if (filter === "today" && localDateKey(dt) !== todayKey) return false;
        if (filter === "upcoming" && !(t >= nowMs && (ses.status === "confirmed" || ses.status === "requested" || ses.status === "alternative_proposed"))) return false;
        if (filter === "requested" && !(ses.status === "requested" || ses.status === "alternative_proposed")) return false;
        if (filter === "past" && !(t < nowMs || ["completed", "cancelled", "rejected", "no_show"].includes(ses.status))) return false;
        if (dateArg && localDateKey(dt) !== dateArg && !ses.scheduled_at.startsWith(dateArg)) return false;
        if (query) {
          const hay = normalizeFa(`${ses.client_name ?? ""} ${ses.title}`);
          if (!hay.includes(query)) return false;
        }
        return true;
      });

      rows = rows.sort((a, b) => {
        const da = new Date(a.scheduled_at).getTime();
        const db = new Date(b.scheduled_at).getTime();
        return filter === "past" ? db - da : da - db;
      }).slice(0, 15);

      const titleMap: Record<string, string> = {
        all: "جلسات من",
        today: "جلسات امروز من",
        upcoming: "جلسات پیش‌رو",
        requested: "جلسات در انتظار تأیید",
        past: "جلسات گذشته",
      };
      const title = `${titleMap[filter] ?? "جلسات"}${query ? ` — «${s(args.query).trim()}»` : ""}${relId && ctx?.selectedClient?.relationshipId === relId ? ` (${ctx.selectedClient.name})` : ""}`;

      return {
        data: {
          ok: true,
          filter,
          count: rows.length,
          sessions: rows.map((x) => ({ id: x.id, relationship_id: x.relationship_id, client: x.client_name ?? null, title: x.title, at: x.scheduled_at, status: x.status, mode: x.session_mode })),
        },
        setSessionId: rows.length === 1 ? rows[0].id : undefined,
        card: {
          kind: "list",
          title,
          empty: filter === "today" ? "برای امروز جلسه‌ای ثبت نشده است." : filter === "requested" ? "درخواست جلسه‌ای در انتظار تأیید نیست." : "جلسه‌ای با این مشخصات یافت نشد.",
          items: rows.map(formatSessionItem),
        },
      };
    }

    case "get_session_details": {
      const id = s(args.session_id).trim();
      if (!UUID_RE.test(id)) throw new Error("شناسه‌ی جلسه نامعتبر است.");
      const res = await deps.rpc<CounselorSessionRow[]>("pro_list_sessions", { p_relationship_id: null, p_status: "" });
      if (res.error) throw new Error(res.error);
      const hit = (res.data ?? []).find((x) => x.id === id);
      if (!hit) {
        return { data: { ok: false, reason: "session_not_found" }, card: { kind: "info", tone: "warn", text: "این جلسه یافت نشد یا متعلق به شما نیست." } };
      }
      return {
        data: { ok: true, session: { id: hit.id, relationship_id: hit.relationship_id, title: hit.title, at: hit.scheduled_at, duration_minutes: hit.duration_minutes, status: hit.status, mode: hit.session_mode } },
        setSessionId: hit.id,
        card: { kind: "list", title: "جزئیات جلسه", items: [formatSessionItem(hit)] },
      };
    }

    case "respond_session_request": {
      const id = s(args.session_id).trim();
      const action = s(args.action).trim();
      const allowed = ["confirm", "reject", "cancel", "complete", "no_show"];
      if (!UUID_RE.test(id)) throw new Error("شناسه‌ی جلسه نامعتبر است.");
      if (!allowed.includes(action)) throw new Error("عملیات جلسه نامعتبر است.");
      const reason = s(args.reason).trim().slice(0, 400) || null;
      const res = await deps.rpc("pro_update_session", {
        p_session_id: id,
        p_action: action,
        ...(reason ? { p_reason: reason } : {}),
      });
      if (res.error) {
        if (/تداخل|overlap|conflict|exclusion|23P01/i.test(res.error)) {
          throw new Error("این زمان با جلسه‌ی دیگری تداخل دارد؛ زمان جایگزین پیشنهاد دهید.");
        }
        throw new Error(res.error);
      }
      const msgMap: Record<string, string> = {
        confirm: "درخواست جلسه تأیید شد.",
        reject: "درخواست جلسه رد شد.",
        cancel: "جلسه لغو شد.",
        complete: "وضعیت جلسه به‌عنوان «برگزارشده» ثبت شد.",
        no_show: "وضعیت «عدم حضور» برای جلسه ثبت شد.",
      };
      return {
        data: { ok: true, session_id: id, action },
        card: { kind: "info", tone: action === "confirm" || action === "complete" ? "ok" : "neutral", text: msgMap[action] ?? "وضعیت جلسه به‌روزرسانی شد.", to: "/pro/sessions", toLabel: "مرکز جلسات" },
      };
    }

    case "open_alternative_session_form": {
      const id = s(args.session_id).trim();
      if (!UUID_RE.test(id)) throw new Error("شناسه‌ی جلسه نامعتبر است.");
      return {
        data: { ok: true, form_opened: true, session_id: id },
        card: {
          kind: "session_alt_form",
          sessionId: id,
          clientName: s(args.client_name).trim() || "مراجع",
          sessionTitle: s(args.session_title).trim() || "جلسه مشاوره",
          currentScheduledAt: s(args.current_scheduled_at).trim(),
        },
      };
    }

    case "propose_alternative_session": {
      const id = s(args.session_id).trim();
      const newAt = s(args.new_at).trim();
      if (!UUID_RE.test(id)) throw new Error("شناسه‌ی جلسه نامعتبر است.");
      const parsed = new Date(newAt);
      if (!newAt || Number.isNaN(parsed.getTime())) throw new Error("تاریخ و ساعت جایگزین معتبر نیست.");
      if (parsed.getTime() <= now.getTime() + 3600_000) {
        throw new Error("زمان جایگزین باید حداقل یک ساعت بعد از زمان فعلی باشد.");
      }
      const note = s(args.note).trim().slice(0, 300) || null;
      const res = await deps.rpc("pro_propose_alternative", { p_session_id: id, p_new_at: parsed.toISOString(), p_note: note });
      if (res.error) {
        if (/تداخل|overlap|conflict|exclusion|23P01/i.test(res.error)) {
          throw new Error("زمان پیشنهادی با جلسه‌ی دیگری تداخل دارد.");
        }
        throw new Error(res.error);
      }
      return {
        data: { ok: true, session_id: id, proposed_at: parsed.toISOString() },
        card: { kind: "info", tone: "ok", text: `زمان جایگزین (${dateTimeFa(parsed.toISOString())}) برای مراجع ارسال شد.`, to: "/pro/sessions", toLabel: "مرکز جلسات" },
      };
    }

    case "get_client_dossier_summary": {
      const rel = resolveRelationshipId(args, ctx);
      if ("error" in rel) return rel.error;
      const res = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: rel.id });
      if (res.error || !res.data) throw new Error(res.error ?? "دسترسی به پرونده این مراجع مجاز نیست.");
      const card = buildDossierCard(res.data, now);
      // توجه امنیتی: یادداشت‌های خصوصی و لاگ‌های دسترسی هرگز در data مدل قرار نمی‌گیرند
      return {
        data: {
          ok: true,
          relationship_id: card.relationshipId,
          status: card.status,
          consent_granted: card.consentGranted,
          scopes: card.scopes,
          stats: card.stats,
          next_session: card.nextSession,
          paths: card.paths.map((p) => ({ id: p.id, title: p.title, status: p.status, participation_percent: p.percent })),
        },
        selectClient: toSelectedClient(res.data, ctx?.selectedClient?.relationshipId === rel.id ? ctx.selectedClient.source : "manual"),
        card,
      };
    }

    case "get_client_test_results": {
      const rel = resolveRelationshipId(args, ctx);
      if ("error" in rel) return rel.error;
      // بررسی تازه‌ی رضایت از سرور برای کنترل دقیق view_tests و ai_summary
      const dRes = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: rel.id });
      if (dRes.error || !dRes.data) throw new Error(dRes.error ?? "دسترسی به پرونده این مراجع مجاز نیست.");
      if (dRes.data.relationship.status !== "active" || !dRes.data.consent) {
        return {
          data: { ok: false, reason: "no_active_consent" },
          card: { kind: "info", tone: "warn", text: "ارتباط یا رضایت‌نامه‌ی فعال برای مشاهده‌ی نتایج آزمون این مراجع وجود ندارد." },
        };
      }
      const scopes = dRes.data.consent.scopes;
      if (!scopes.view_tests) {
        return {
          data: { ok: false, reason: "consent_view_tests_required" },
          card: { kind: "info", tone: "warn", text: "مراجع مجوز «مشاهده‌ی نتایج آزمون‌ها» (view_tests) را فعال نکرده است." },
        };
      }
      const tRes = await deps.rpc<{ can_view_results: boolean; can_assign: boolean; assignments: TestAssignmentRow[]; results: AuthorizedTestResult[] }>("pro_client_test_overview", { p_relationship_id: rel.id });
      if (tRes.error || !tRes.data) throw new Error(tRes.error ?? "دریافت نتایج آزمون ناموفق بود.");
      if (!tRes.data.can_view_results) {
        return {
          data: { ok: false, reason: "consent_view_tests_required" },
          card: { kind: "info", tone: "warn", text: "مجوز مشاهده‌ی نتایج آزمون توسط سرور تأیید نشد." },
        };
      }
      const results = [...(tRes.data.results ?? [])].sort((a, b) => new Date(b.computed_at).getTime() - new Date(a.computed_at).getTime());
      const pendingAssignments = (tRes.data.assignments ?? []).filter((a) => a.status === "assigned" || a.status === "started");
      const clientName = dRes.data.client.full_name || dRes.data.relationship.display_label;

      // اگر ai_summary فعال نباشد، نمرات در UI برای خود مشاور نمایش داده می‌شود اما در data مدل قرار نمی‌گیرد
      const allowModelScores = scopes.ai_summary === true;
      const modelData: Record<string, unknown> = allowModelScores
        ? {
            ok: true,
            ai_summary_consent: true,
            count: results.length,
            pending_assignments: pendingAssignments.length,
            results: results.slice(0, 8).map((r) => ({
              test: r.test_title,
              version: r.version_label,
              score: r.total_score,
              max: r.max_score,
              label: r.interpretation?.label ?? null,
              date: r.computed_at.slice(0, 10),
            })),
            note: "نتایج آموزشی/ارزیابی‌اند و تشخیص قطعی نیستند.",
          }
        : {
            ok: true,
            ai_summary_consent: false,
            count: results.length,
            pending_assignments: pendingAssignments.length,
            note: "نتایج برای مشاور در کارت نمایش داده شد؛ به دلیل فعال‌نبودن رضایت ai_summary، جزئیات نمرات در اختیار مدل هوش مصنوعی قرار نگرفت.",
          };

      return {
        data: modelData,
        card: {
          kind: "list",
          title: `نتایج آزمون‌های مجاز — ${clientName}`,
          empty: "هنوز نتیجه‌ی آزمون معتبری برای این مراجع ثبت نشده است.",
          footerNote: `${pendingAssignments.length > 0 ? `${faNum(pendingAssignments.length)} آزمون اختصاص‌یافته‌ی ناتمام · ` : ""}${allowModelScores ? "رضایت ai_summary فعال است." : "رضایت ai_summary غیرفعال است (نمرات به مدل AI ارسال نمی‌شوند)."}`,
          items: results.slice(0, 10).map((r) => ({
            title: `${r.test_title} (${r.version_label})`,
            subtitle: `امتیاز: ${faNum(r.total_score, 2)}${r.max_score !== null ? ` از ${faNum(r.max_score, 2)}` : ""}${r.interpretation?.label ? ` · ${r.interpretation.label}` : ""}`,
            meta: [dateFa(r.computed_at)],
            to: `/pro/clients/${rel.id}?tab=tests`,
            toLabel: "مشاهده در پرونده",
          })),
        },
      };
    }

    case "list_client_exercises": {
      const rel = resolveRelationshipId(args, ctx);
      if ("error" in rel) return rel.error;
      const filter = (s(args.filter).trim() || "all") as "all" | "overdue" | "pending" | "completed";
      const dRes = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: rel.id });
      if (dRes.error || !dRes.data) throw new Error(dRes.error ?? "دسترسی به پرونده مجاز نیست.");
      if (!dRes.data.consent?.scopes?.manage_paths && dRes.data.relationship.status !== "archived") {
        return {
          data: { ok: false, reason: "consent_manage_paths_required" },
          card: { kind: "info", tone: "warn", text: "مراجع مجوز «طراحی مسیر و تمرین‌ها» (manage_paths) را فعال نکرده است." },
        };
      }
      const targetPathId = s(args.path_id).trim();
      const candidatePaths = (dRes.data.paths ?? []).filter((p) => {
        if (targetPathId) return p.id === targetPathId;
        return p.status === "active" || p.status === "draft" || p.status === "paused";
      });
      if (candidatePaths.length === 0) {
        return {
          data: { ok: true, count: 0, paths: 0 },
          card: { kind: "info", tone: "neutral", text: "مسیر فعال یا پیش‌نویسی برای این مراجع ثبت نشده است.", to: `/pro/clients/${rel.id}?tab=paths`, toLabel: "بخش مسیرها" },
        };
      }

      const [details, progRes] = await Promise.all([
        Promise.all(candidatePaths.slice(0, 4).map((p) => deps.rpc<{ path: CounselorPathSummary; steps: CounselorPathStep[] }>("pro_path_detail", { p_path_id: p.id }))),
        deps.rpc<ClientProgressReport>("pro_client_progress_report", { p_relationship_id: rel.id, p_days: 30 }),
      ]);

      const todayKey = localDateKey(now);
      const flat: Array<{ pathId: string; pathTitle: string; pathStatus: string; stepId: string; stepTitle: string; id: string; title: string; type: CounselorExerciseType; status: CounselorExerciseStatus; dueDate: string | null; recurrence: RecurrenceType; isOverdue: boolean; submissionsCount: number }> = [];

      for (const dr of details) {
        if (dr.error || !dr.data) continue;
        for (const st of dr.data.steps ?? []) {
          if (st.status === "archived") continue;
          for (const ex of st.exercises ?? []) {
            if (ex.status === "archived") continue;
            const isOpen = ex.status === "pending" || ex.status === "in_progress" || ex.status === "needs_revision";
            const isOverdue = Boolean(isOpen && ex.due_date && ex.due_date < todayKey);
            flat.push({
              pathId: dr.data.path.id,
              pathTitle: dr.data.path.title,
              pathStatus: dr.data.path.status,
              stepId: st.id,
              stepTitle: st.title,
              id: ex.id,
              title: ex.title,
              type: ex.exercise_type,
              status: ex.status,
              dueDate: ex.due_date,
              recurrence: ex.recurrence,
              isOverdue,
              submissionsCount: (ex.submissions ?? []).length,
            });
          }
        }
      }

      const filtered = flat.filter((e) => {
        if (filter === "overdue") return e.isOverdue;
        if (filter === "pending") return e.status === "pending" || e.status === "in_progress" || e.status === "needs_revision";
        if (filter === "completed") return e.status === "completed";
        return true;
      });

      const ep = progRes.data?.exercise_participation;
      const clientName = dRes.data.client.full_name || dRes.data.relationship.display_label;
      const titleMap = { all: "تمرین‌های اختصاص‌یافته", overdue: "تمرین‌های عقب‌افتاده", pending: "تمرین‌های در انتظار", completed: "تمرین‌های تکمیل‌شده" };

      return {
        data: {
          ok: true,
          filter,
          count: filtered.length,
          overdue_count: flat.filter((e) => e.isOverdue).length,
          participation: ep ? { completed: ep.completed_total, total: ep.total_assigned, remaining: ep.remaining_total, submissions_30d: ep.submissions_current_period } : null,
          note: "آمار بالا فقط «مشارکت در تمرین» است و به‌تنهایی معیار تغییر وضعیت روان‌شناختی یا نتیجه آزمون نیست.",
        },
        card: {
          kind: "list",
          title: `${titleMap[filter]} — ${clientName}`,
          empty: filter === "overdue" ? "تمرین عقب‌افتاده‌ای ثبت نشده است." : "تمرینی در این بخش یافت نشد.",
          footerNote: `${ep ? `مشارکت ثبت‌شده: ${faNum(ep.completed_total)} از ${faNum(ep.total_assigned)} تمرین · ` : ""}توجه: مشارکت در تمرین به‌معنای تغییر وضعیت روان‌شناختی یا نتیجه آزمون نیست.`,
          items: filtered.slice(0, 15).map((e) => ({
            title: e.title,
            subtitle: `${e.pathTitle} › ${e.stepTitle}`,
            badge: e.isOverdue ? "عقب‌افتاده" : EX_STATUS_LABEL[e.status] ?? e.status,
            badgeTone: e.isOverdue ? "danger" : statusTone(e.status),
            meta: [
              EX_TYPE_LABEL[e.type] ?? e.type,
              RECURRENCE_LABEL[e.recurrence] ?? e.recurrence,
              ...(e.dueDate ? [`مهلت: ${dateFa(e.dueDate)}`] : []),
              ...(e.submissionsCount > 0 ? [`${faNum(e.submissionsCount)} گزارش ثبت‌شده`] : []),
            ],
            to: `/pro/clients/${rel.id}/paths/${e.pathId}`,
            toLabel: "ویرایش در مسیر",
          })),
        },
      };
    }

    case "add_path_exercise": {
      const stepId = s(args.step_id).trim();
      const title = s(args.title).trim();
      const instructions = s(args.instructions).trim();
      if (!UUID_RE.test(stepId)) throw new Error("شناسه‌ی مرحله نامعتبر است.");
      if (title.length < 2) throw new Error("عنوان تمرین حداقل ۲ کاراکتر است.");
      if (instructions.length < 2) throw new Error("دستورالعمل تمرین حداقل ۲ کاراکتر است.");
      const exType = EX_TYPES.includes(s(args.exercise_type) as CounselorExerciseType) ? (s(args.exercise_type) as CounselorExerciseType) : "practice";
      const rec = (["none", "daily", "weekly"].includes(s(args.recurrence)) ? s(args.recurrence) : "none") as RecurrenceType;
      const dueDate = s(args.due_date).trim();
      if (dueDate && !DATE_RE.test(dueDate)) throw new Error("قالب تاریخ مهلت باید YYYY-MM-DD باشد.");
      const res = await deps.rpc<string>("pro_save_path_exercise", {
        p_step_id: stepId,
        p_exercise_id: null,
        p_payload: {
          template_exercise_id: null,
          title,
          description: "",
          instructions,
          exercise_type: exType,
          content: {},
          duration_minutes: typeof args.duration_minutes === "number" ? Math.min(Math.max(Math.round(args.duration_minutes), 1), 180) : 15,
          start_date: null,
          due_date: dueDate || null,
          recurrence: rec,
          attachment_title: "",
          attachment_url: "",
          library_item_type: null,
          library_item_slug: null,
          counselor_note: "",
          is_required: args.is_required !== false,
          status: "pending",
        },
      });
      if (res.error || !res.data) throw new Error(res.error ?? "افزودن تمرین ناموفق بود.");
      return {
        data: { ok: true, exercise_id: res.data },
        card: { kind: "info", tone: "ok", text: `تمرین «${title}» به مرحله‌ی انتخاب‌شده اضافه شد.` },
      };
    }

    case "update_path_exercise": {
      const pathId = s(args.path_id).trim();
      const exerciseId = s(args.exercise_id).trim();
      if (!UUID_RE.test(pathId) || !UUID_RE.test(exerciseId)) throw new Error("شناسه‌ی مسیر یا تمرین نامعتبر است.");
      const dRes = await deps.rpc<{ path: CounselorPathSummary; steps: CounselorPathStep[] }>("pro_path_detail", { p_path_id: pathId });
      if (dRes.error || !dRes.data) throw new Error(dRes.error ?? "مسیر یافت نشد.");
      let foundStep: CounselorPathStep | null = null;
      let foundEx = null;
      for (const st of dRes.data.steps ?? []) {
        const hit = (st.exercises ?? []).find((e) => e.id === exerciseId);
        if (hit) {
          foundStep = st;
          foundEx = hit;
          break;
        }
      }
      if (!foundStep || !foundEx) throw new Error("تمرین موردنظر در این مسیر یافت نشد.");
      const startDate = args.start_date !== undefined ? s(args.start_date).trim() : (foundEx.start_date ?? "");
      const dueDate = args.due_date !== undefined ? s(args.due_date).trim() : (foundEx.due_date ?? "");
      if (startDate && !DATE_RE.test(startDate)) throw new Error("قالب تاریخ شروع باید YYYY-MM-DD باشد.");
      if (dueDate && !DATE_RE.test(dueDate)) throw new Error("قالب تاریخ مهلت باید YYYY-MM-DD باشد.");
      const rec = args.recurrence !== undefined && ["none", "daily", "weekly"].includes(s(args.recurrence)) ? s(args.recurrence) : foundEx.recurrence;
      const status = args.status !== undefined && ["pending", "in_progress", "completed", "needs_revision", "skipped", "archived"].includes(s(args.status)) ? s(args.status) : foundEx.status;
      const res = await deps.rpc("pro_save_path_exercise", {
        p_step_id: foundStep.id,
        p_exercise_id: foundEx.id,
        p_payload: {
          template_exercise_id: foundEx.template_exercise_id ?? null,
          title: s(args.title).trim() || foundEx.title,
          description: foundEx.description ?? "",
          instructions: s(args.instructions).trim() || foundEx.instructions,
          exercise_type: foundEx.exercise_type,
          content: foundEx.content ?? {},
          duration_minutes: typeof args.duration_minutes === "number" ? Math.min(Math.max(Math.round(args.duration_minutes), 1), 180) : foundEx.duration_minutes,
          start_date: startDate || null,
          due_date: dueDate || null,
          recurrence: rec,
          attachment_title: foundEx.attachment_title ?? "",
          attachment_url: foundEx.attachment_url ?? "",
          library_item_type: foundEx.library_item_type ?? null,
          library_item_slug: foundEx.library_item_slug ?? null,
          counselor_note: foundEx.counselor_note ?? "",
          is_required: typeof args.is_required === "boolean" ? args.is_required : foundEx.is_required,
          status,
        },
      });
      if (res.error) throw new Error(res.error);
      return {
        data: { ok: true, exercise_id: foundEx.id },
        card: { kind: "info", tone: "ok", text: `تمرین «${s(args.title).trim() || foundEx.title}» به‌روزرسانی شد.` },
      };
    }

    case "generate_improvement_path": {
      const rel = resolveRelationshipId(args, ctx);
      if ("error" in rel) return rel.error;
      const prompt = s(args.prompt).trim();
      if (prompt.length < 4) throw new Error("لطفاً هدف و ویژگی‌های برنامه را کمی کامل‌تر بنویسید.");

      // بررسی ارتباط فعال و رضایت مراجع پیش از فراخوانی AI (سرور هم مجدداً کنترل می‌کند)
      const dRes = await deps.rpc<ClientDossier>("pro_client_dossier", { p_relationship_id: rel.id });
      if (dRes.error || !dRes.data) throw new Error(dRes.error ?? "دسترسی به پرونده این مراجع مجاز نیست.");
      if (dRes.data.relationship.status !== "active") {
        return { data: { ok: false, reason: "relationship_not_active" }, card: { kind: "info", tone: "warn", text: "ارتباط با این مراجع فعال نیست؛ امکان طراحی برنامه وجود ندارد." } };
      }
      if (!dRes.data.consent || !dRes.data.consent.scopes.manage_paths) {
        return { data: { ok: false, reason: "consent_manage_paths_required" }, card: { kind: "info", tone: "warn", text: "مراجع رضایت فعال برای «طراحی مسیر و تمرین‌ها» (manage_paths) نداده است." } };
      }
      const aiUsedTests = Boolean(dRes.data.consent.scopes.ai_summary && dRes.data.consent.scopes.view_tests);
      const clientName = dRes.data.client.full_name || dRes.data.relationship.display_label;

      const aiRes = await deps.invokeAi("pro_plan", prompt, { relationshipId: rel.id });
      if (!aiRes.ok) {
        const text = aiRes.queued
          ? `${aiRes.message ?? "درخواست در صف پردازش قرار گرفت."} پس از آماده شدن اعلان دریافت می‌کنید.`
          : aiRes.message ?? "تولید پیش‌نویس برنامه ناموفق بود.";
        return {
          data: { ok: false, reason: aiRes.queued ? "queued" : "ai_failed", queue_id: aiRes.queueId ?? null },
          card: { kind: "info", tone: aiRes.queued ? "warn" : "error", text },
        };
      }
      const parsed = extractPlanDraft(aiRes.text ?? "");
      if (!parsed) {
        return {
          data: { ok: false, reason: "invalid_ai_json" },
          card: { kind: "info", tone: "error", text: "ساختار پاسخ هوش مصنوعی معتبر نبود. لطفاً دوباره تلاش کنید یا درخواست را شفاف‌تر بنویسید." },
        };
      }
      const draft: PathDraftState = {
        draftId: newId(),
        relationshipId: rel.id,
        clientName,
        plan: parsed,
        savedPathId: null,
        status: "unsaved",
        aiUsedTests,
        aiPrompt: prompt,
        updatedAt: now.toISOString(),
      };
      return {
        data: { ok: true, draft_id: draft.draftId, title: parsed.title, steps_count: parsed.steps.length, exercises_count: countDraftExercises(parsed), published: false, saved: false, ai_used_tests: aiUsedTests },
        message: `پیش‌نویس برنامه برای «${clientName}» آماده شد. هیچ چیز به‌صورت خودکار ذخیره یا منتشر نشده است؛ می‌توانید همین‌جا ویرایش کنید، به‌صورت پیش‌نویس ذخیره کنید یا پس از تأیید نهایی منتشر کنید.`,
        setDraft: draft,
        selectClient: toSelectedClient(dRes.data, ctx?.selectedClient?.relationshipId === rel.id ? ctx.selectedClient.source : "manual"),
        card: { kind: "path_draft", draftId: draft.draftId, snapshot: draft },
      };
    }

    case "update_improvement_path_draft": {
      const current = deps.getDraft();
      if (!current) {
        return {
          data: { ok: false, reason: "no_active_draft" },
          card: { kind: "info", tone: "warn", text: "پیش‌نویس فعالی برای ویرایش وجود ندارد. ابتدا درخواست طراحی یک برنامه بهبود بدهید." },
        };
      }
      if (current.status === "published") {
        return {
          data: { ok: false, reason: "already_published" },
          card: { kind: "info", tone: "warn", text: "این برنامه قبلاً منتشر شده است. برای ویرایش آن از سازنده‌ی مسیر استفاده کنید.", to: current.savedPathId ? `/pro/clients/${current.relationshipId}/paths/${current.savedPathId}` : undefined, toLabel: "سازنده مسیر" },
        };
      }

      // حالت ۱: تغییر ساختاریافته و قطعی (بدون AI)
      if (args.patch && typeof args.patch === "object") {
        const { plan, summary } = applyDraftPatch(current.plan, args.patch as DraftPatchInput);
        const updated: PathDraftState = { ...current, plan, status: "unsaved", error: undefined, updatedAt: now.toISOString() };
        return {
          data: { ok: true, draft_id: updated.draftId, summary, steps_count: plan.steps.length, exercises_count: countDraftExercises(plan) },
          message: `${summary} (تغییرات هنوز در سایت ذخیره نشده‌اند.)`,
          setDraft: updated,
          card: { kind: "path_draft", draftId: updated.draftId, snapshot: updated },
        };
      }

      // حالت ۲: بازبینی به زبان طبیعی با invokeAi("pro_plan")
      const instruction = s(args.instruction).trim();
      if (instruction.length < 3) throw new Error("تغییر موردنظر خود را واضح‌تر بنویسید.");
      const revPrompt = buildDraftRevisionPrompt(current.plan, instruction);
      const aiRes = await deps.invokeAi("pro_plan", revPrompt, { relationshipId: current.relationshipId });
      if (!aiRes.ok) {
        return {
          data: { ok: false, reason: aiRes.queued ? "queued" : "ai_failed" },
          card: { kind: "info", tone: aiRes.queued ? "warn" : "error", text: aiRes.message ?? "به‌روزرسانی پیش‌نویس با هوش مصنوعی ناموفق بود. پیش‌نویس قبلی حفظ شده است." },
        };
      }
      const parsed = extractPlanDraft(aiRes.text ?? "");
      if (!parsed) {
        return {
          data: { ok: false, reason: "invalid_ai_json" },
          card: { kind: "info", tone: "error", text: "پاسخ ویرایش‌شده ساختار معتبری نداشت؛ پیش‌نویس قبلی شما بدون تغییر حفظ شد." },
        };
      }
      const updated: PathDraftState = { ...current, plan: parsed, status: "unsaved", error: undefined, updatedAt: now.toISOString() };
      return {
        data: { ok: true, draft_id: updated.draftId, title: parsed.title, steps_count: parsed.steps.length, exercises_count: countDraftExercises(parsed), published: false },
        message: "پیش‌نویس بر اساس درخواست شما به‌روزرسانی شد. هنوز ذخیره یا منتشر نشده است.",
        setDraft: updated,
        card: { kind: "path_draft", draftId: updated.draftId, snapshot: updated },
      };
    }

    case "save_improvement_path_draft": {
      const current = deps.getDraft();
      if (!current) {
        return {
          data: { ok: false, reason: "no_active_draft" },
          card: { kind: "info", tone: "warn", text: "پیش‌نویس فعالی برای ذخیره وجود ندارد." },
        };
      }
      if (s(args.draft_id) && s(args.draft_id) !== current.draftId) {
        return {
          data: { ok: false, reason: "stale_draft" },
          card: { kind: "info", tone: "warn", text: "این پیش‌نویس دیگر نسخه‌ی فعال نیست. از آخرین کارت پیش‌نویس استفاده کنید." },
        };
      }
      const saved = await savePlanDraftToDb(current.relationshipId, current.plan, current.savedPathId, deps.rpc);
      const next: PathDraftState = {
        ...current,
        savedPathId: saved.pathId,
        status: "saved_draft",
        error: undefined,
        updatedAt: now.toISOString(),
      };
      return {
        data: { ok: true, path_id: saved.pathId, updated: saved.updated, status: "draft", published: false },
        setDraft: next,
        card: {
          kind: "info",
          tone: "ok",
          text: saved.updated
            ? `پیش‌نویس «${current.plan.title}» به‌روزرسانی و ذخیره شد (هنوز برای مراجع منتشر نشده است).`
            : `برنامه «${current.plan.title}» به‌صورت پیش‌نویس برای «${current.clientName}» ذخیره شد (برای مراجع منتشر نشده است).`,
          to: `/pro/clients/${current.relationshipId}/paths/${saved.pathId}`,
          toLabel: "بازبینی در سازنده مسیر",
          actions: [
            { label: "انتشار برای مراجع", tool: "publish_improvement_path", args: { path_id: saved.pathId, draft_id: current.draftId, title: current.plan.title, client_name: current.clientName }, variant: "primary" },
          ],
        },
      };
    }

    case "publish_improvement_path": {
      let pathId = s(args.path_id).trim();
      const current = deps.getDraft();
      let relationshipId = ctx?.selectedClient?.relationshipId ?? current?.relationshipId ?? "";
      let title = s(args.title).trim() || current?.plan.title || "برنامه بهبود";
      let clientName = s(args.client_name).trim() || current?.clientName || "مراجع";

      if (pathId && !UUID_RE.test(pathId)) throw new Error("شناسه‌ی مسیر نامعتبر است.");

      // اگر مسیر هنوز ذخیره نشده یا پیش‌نویس فعال تغییرات ذخیره‌نشده دارد، ابتدا به‌صورت draft ذخیره می‌شود (پس از تأیید صریح!)
      const matchesActiveDraft = Boolean(current && (!pathId || pathId === current.savedPathId || s(args.draft_id) === current.draftId));
      if (current && matchesActiveDraft) {
        if (current.status === "published" && current.savedPathId) {
          return {
            data: { ok: true, path_id: current.savedPathId, already_published: true },
            card: { kind: "info", tone: "neutral", text: `برنامه «${current.plan.title}» قبلاً منتشر شده است.` },
          };
        }
        if (!current.savedPathId || current.status === "unsaved") {
          const saved = await savePlanDraftToDb(current.relationshipId, current.plan, current.savedPathId, deps.rpc);
          pathId = saved.pathId;
        } else if (!pathId) {
          pathId = current.savedPathId;
        }
        relationshipId = current.relationshipId;
        title = current.plan.title;
        clientName = current.clientName;
      }

      if (!pathId) {
        return {
          data: { ok: false, reason: "no_path_to_publish" },
          card: { kind: "info", tone: "warn", text: "مسیر یا پیش‌نویسی برای انتشار مشخص نشده است." },
        };
      }

      // بررسی وضعیت فعلی مسیر قبل از انتشار
      const detail = await deps.rpc<{ path: CounselorPathSummary & { relationship_id: string } }>("pro_path_detail", { p_path_id: pathId });
      if (detail.error || !detail.data) throw new Error(detail.error ?? "مسیر یافت نشد یا مجوز دسترسی ندارید.");
      relationshipId = detail.data.path.relationship_id;
      title = detail.data.path.title;
      if (detail.data.path.status === "active") {
        return {
          data: { ok: true, path_id: pathId, status: "active", already_published: true },
          card: { kind: "info", tone: "neutral", text: `مسیر «${title}» هم‌اکنون در وضعیت «${PATH_STATUS_LABEL.active}» است.`, to: `/pro/clients/${relationshipId}/paths/${pathId}`, toLabel: "مشاهده مسیر" },
        };
      }

      await publishPlanPath(pathId, deps.rpc);
      const nextDraft =
        current && (current.savedPathId === pathId || s(args.draft_id) === current.draftId || !current.savedPathId)
          ? { ...current, savedPathId: pathId, status: "published" as const, error: undefined, updatedAt: now.toISOString() }
          : undefined;

      return {
        data: { ok: true, path_id: pathId, status: "active", published: true },
        ...(nextDraft ? { setDraft: nextDraft } : {}),
        card: {
          kind: "info",
          tone: "ok",
          text: `برنامه «${title}» با تأیید شما برای «${clientName}» منتشر شد و اکنون در پنل مراجع نمایش داده می‌شود.`,
          to: `/pro/clients/${relationshipId}/paths/${pathId}`,
          toLabel: "مشاهده در سازنده مسیر",
        },
      };
    }

    default:
      return { data: { ok: false, reason: "unknown_pro_tool" } };
  }
}
