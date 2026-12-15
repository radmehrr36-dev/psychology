import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarClock,
  ClipboardList,
  FileText,
  LockKeyhole,
  MessageSquare,
  Minus,
  Pin,
  Plus,
  Route,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserRound,
} from "lucide-react";
import { backend } from "../lib/backend";
import { useAuth } from "../lib/auth";
import { useSiteData } from "../lib/siteData";
import { cn } from "../utils/cn";
import { useConfirm } from "../improvement/useConfirm";
import {
  NOTE_CATEGORY_LABEL,
  SCOPE_LABELS,
  SESSION_MODE_LABEL,
  dateFa,
  dateTimeFa,
  faNum,
  proError,
  proRpc,
  type AuthorizedTestResult,
  type ClientDossier,
  type ClientProgressReport,
  type PrivateNote,
  type SessionMode,
  type TestAssignmentRow,
} from "./api";
import { PathChip, ProBar, ProCard, ProNotice, ProSpinner, RelChip, ScoreSparkline, SessionChip, proInput } from "./ui";
import { CounselorThread } from "./CounselorThread";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";
import { useAssistant } from "../assistant/AssistantProvider";

type TabKey = "overview" | "paths" | "tests" | "progress" | "notes" | "sessions" | "messages";

const TABS: Array<{ key: TabKey; label: string; icon: typeof UserRound }> = [
  { key: "overview", label: "پرونده و رضایت‌نامه", icon: UserRound },
  { key: "paths", label: "مسیرهای بهبود", icon: Route },
  { key: "tests", label: "آزمون‌ها و نتایج", icon: ClipboardList },
  { key: "progress", label: "گزارش پیشرفت", icon: Activity },
  { key: "notes", label: "یادداشت‌های خصوصی", icon: LockKeyhole },
  { key: "sessions", label: "جلسات", icon: CalendarClock },
  { key: "messages", label: "پیام‌ها", icon: MessageSquare },
];

export function ProClientDossierPage() {
  const { relationshipId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { tests } = useSiteData();
  const { row, loading: gateLoading } = usePsychologistProfile();
  const { ask, dialog } = useConfirm();
  const { reportPageClient } = useAssistant();

  const initialTab = (params.get("tab") as TabKey) || "overview";
  const [tab, setTab] = useState<TabKey>(TABS.some((t) => t.key === initialTab) ? initialTab : "overview");

  // همگام‌سازی تب با تغییر کوئری (مثلاً وقتی دستیار هوشمند بخش خاصی را باز می‌کند)
  useEffect(() => {
    const next = (params.get("tab") as TabKey) || "overview";
    if (TABS.some((t) => t.key === next)) setTab(next);
  }, [params]);

  const [dossier, setDossier] = useState<ClientDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // مسیر جدید
  const [newPathOpen, setNewPathOpen] = useState(false);
  const [pathForm, setPathForm] = useState({ title: "", goal: "", description: "", planned_steps_count: "4" });
  const [creatingPath, setCreatingPath] = useState(false);

  // آزمون‌ها
  const [testOverview, setTestOverview] = useState<{
    can_view_results: boolean;
    can_assign: boolean;
    assignments: TestAssignmentRow[];
    results: AuthorizedTestResult[];
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [assignForm, setAssignForm] = useState({ test_id: "", due_date: "", note: "" });
  const [assigning, setAssigning] = useState(false);

  // گزارش پیشرفت
  const [reportDays, setReportDays] = useState(30);
  const [progress, setProgress] = useState<ClientProgressReport | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);

  // یادداشت خصوصی
  const [noteForm, setNoteForm] = useState({ id: null as string | null, title: "", body: "", category: "session", is_pinned: false });
  const [savingNote, setSavingNote] = useState(false);

  // جلسه جدید
  const [sessionForm, setSessionForm] = useState({
    title: "جلسه‌ی مشاوره فردی",
    date: "",
    time: "10:00",
    duration: "50",
    mode: "online" as SessionMode,
    meeting_url: "",
    location_note: "",
    counselor_note: "",
  });
  const [savingSession, setSavingSession] = useState(false);

  const verified = row?.verification_status === "verified";

  const switchTab = (next: TabKey) => {
    setTab(next);
    setParams(next === "overview" ? {} : { tab: next });
  };

  const loadDossier = useCallback(async () => {
    if (!verified || !relationshipId) return;
    setLoading(true);
    const res = await proRpc<ClientDossier>("pro_client_dossier", { p_relationship_id: relationshipId });
    if (res.error || !res.data) {
      setError(res.error ?? "پرونده یافت نشد.");
      setLoading(false);
      return;
    }
    setError(null);
    setDossier(res.data);
    setLoading(false);
  }, [verified, relationshipId]);

  const loadTests = useCallback(async () => {
    if (!verified || !relationshipId) return;
    const res = await proRpc<{
      can_view_results: boolean;
      can_assign: boolean;
      assignments: TestAssignmentRow[];
      results: AuthorizedTestResult[];
    }>("pro_client_test_overview", { p_relationship_id: relationshipId });
    if (res.error) {
      setTestError(res.error);
      setTestOverview(null);
    } else {
      setTestError(null);
      setTestOverview(res.data);
    }
  }, [verified, relationshipId]);

  const loadProgress = useCallback(async () => {
    if (!verified || !relationshipId) return;
    const res = await proRpc<ClientProgressReport>("pro_client_progress_report", {
      p_relationship_id: relationshipId,
      p_days: reportDays,
    });
    if (res.error) {
      setProgressError(res.error);
      setProgress(null);
    } else {
      setProgressError(null);
      setProgress(res.data);
    }
  }, [verified, relationshipId, reportDays]);

  useEffect(() => {
    if (!gateLoading) void loadDossier();
  }, [gateLoading, loadDossier]);

  // اعلام مراجعِ تأییدشده‌ی این صفحه به دستیار هوشمند؛ با خروج از صفحه بلافاصله پاک می‌شود
  useEffect(() => {
    if (dossier) {
      reportPageClient({
        relationshipId: dossier.relationship.id,
        name: dossier.client.full_name || dossier.relationship.display_label,
        status: dossier.relationship.status,
        scopes: dossier.consent?.scopes ?? null,
      });
    } else if (error) {
      reportPageClient(null);
    }
    return () => {
      reportPageClient(null);
    };
  }, [dossier, error, reportPageClient]);

  useEffect(() => {
    if (tab === "tests" && dossier?.relationship.status === "active") void loadTests();
    if (tab === "progress" && dossier) void loadProgress();
  }, [tab, dossier, loadTests, loadProgress]);

  const createPath = async (e: FormEvent) => {
    e.preventDefault();
    if (pathForm.title.trim().length < 2) return setMsg({ kind: "err", text: "عنوان مسیر حداقل ۲ کاراکتر است." });
    setCreatingPath(true);
    setMsg(null);
    const res = await proRpc<string>("pro_save_counselor_path", {
      p_relationship_id: relationshipId,
      p_path_id: null,
      p_payload: {
        title: pathForm.title.trim(),
        goal: pathForm.goal.trim(),
        description: pathForm.description.trim(),
        planned_steps_count: Number(pathForm.planned_steps_count) || null,
        status: "draft",
      },
    });
    setCreatingPath(false);
    if (res.error || !res.data) return setMsg({ kind: "err", text: res.error ?? "ساخت مسیر ناموفق بود." });
    navigate(`/pro/clients/${relationshipId}/paths/${res.data}`);
  };

  const assignTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignForm.test_id) return setMsg({ kind: "err", text: "ابتدا یک آزمون انتخاب کنید." });
    setAssigning(true);
    setMsg(null);
    const res = await proRpc("pro_assign_test", {
      p_relationship_id: relationshipId,
      p_test_id: assignForm.test_id,
      p_due_date: assignForm.due_date || null,
      p_note: assignForm.note.trim() || null,
    });
    setAssigning(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setAssignForm({ test_id: "", due_date: "", note: "" });
    setMsg({ kind: "ok", text: "آزمون برای مراجع اختصاص داده شد." });
    await loadTests();
  };

  const cancelAssignment = async (id: string) => {
    const res = await proRpc("pro_cancel_test_assignment", { p_assignment_id: id });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "تخصیص آزمون لغو شد." });
    await loadTests();
  };

  const savePrivateNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!backend || !session || !noteForm.body.trim()) return;
    setSavingNote(true);
    setMsg(null);
    const payload = {
      relationship_id: relationshipId,
      psychologist_user_id: session.user.id,
      title: noteForm.title.trim() || null,
      body: noteForm.body.trim(),
      category: noteForm.category,
      is_pinned: noteForm.is_pinned,
    };
    const { error: err } = noteForm.id
      ? await backend.from("counselor_private_notes").update(payload).eq("id", noteForm.id)
      : await backend.from("counselor_private_notes").insert(payload);
    setSavingNote(false);
    if (err) return setMsg({ kind: "err", text: proError(err) });
    setNoteForm({ id: null, title: "", body: "", category: "session", is_pinned: false });
    setMsg({ kind: "ok", text: "یادداشت خصوصی ذخیره شد." });
    await loadDossier();
  };

  const archiveNote = async (n: PrivateNote) => {
    if (!backend) return;
    if (!(await ask({ title: "بایگانی یادداشت", description: "این یادداشت خصوصی بایگانی شود؟", confirmLabel: "بایگانی", dangerous: true }))) return;
    const { error: err } = await backend.from("counselor_private_notes").update({ archived_at: new Date().toISOString() }).eq("id", n.id);
    if (err) return setMsg({ kind: "err", text: proError(err) });
    await loadDossier();
  };

  const createSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionForm.date || !sessionForm.time) return setMsg({ kind: "err", text: "تاریخ و ساعت جلسه را مشخص کنید." });
    setSavingSession(true);
    setMsg(null);
    const scheduled = new Date(`${sessionForm.date}T${sessionForm.time}:00`).toISOString();
    const res = await proRpc("pro_create_session", {
      p_relationship_id: relationshipId,
      p_scheduled_at: scheduled,
      p_duration_minutes: Number(sessionForm.duration) || 50,
      p_mode: sessionForm.mode,
      p_title: sessionForm.title.trim() || "جلسه‌ی مشاوره",
      p_meeting_url: sessionForm.meeting_url.trim() || null,
      p_location_note: sessionForm.location_note.trim() || null,
      p_counselor_note: sessionForm.counselor_note.trim() || null,
    });
    setSavingSession(false);
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setSessionForm({ ...sessionForm, date: "", meeting_url: "", counselor_note: "" });
    setMsg({ kind: "ok", text: "جلسه ثبت و تأیید شد." });
    await loadDossier();
  };

  const updateSession = async (id: string, action: string) => {
    setMsg(null);
    const res = await proRpc("pro_update_session", { p_session_id: id, p_action: action });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "وضعیت جلسه به‌روزرسانی شد." });
    await loadDossier();
  };

  const sendReminder = async (id: string) => {
    const res = await proRpc("pro_send_session_reminder", { p_session_id: id });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "یادآوری درون‌برنامه‌ای برای مراجع ثبت شد." });
    await loadDossier();
  };

  const changeRelStatus = async (action: "archive" | "restore" | "disconnect" | "request_reconnect") => {
    const res = await proRpc("pro_set_relationship_status", { p_relationship_id: relationshipId, p_action: action });
    if (res.error) return setMsg({ kind: "err", text: res.error });
    setMsg({ kind: "ok", text: "وضعیت پرونده به‌روزرسانی شد." });
    await loadDossier();
  };

  // گروه‌بندی نتایج آزمون فقط بر اساس test_id + version_id برای مقایسه‌ی علمی دقیق
  const groupedTests = useMemo(() => {
    const list = testOverview?.results ?? progress?.test_results ?? [];
    const map = new Map<string, AuthorizedTestResult[]>();
    for (const r of list) {
      const k = `${r.test_id}::${r.version_id ?? "none"}`;
      map.set(k, [...(map.get(k) ?? []), r]);
    }
    return [...map.entries()].map(([key, rows]) => ({
      key,
      test_title: rows[0].test_title,
      version_label: rows[0].version_label,
      rows,
    }));
  }, [testOverview?.results, progress?.test_results]);

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;
  if (loading) return <ProSpinner label="دریافت پرونده‌ی مراجع…" />;
  if (error || !dossier) {
    return (
      <ProCard className="space-y-3 text-center">
        <ProNotice tone="error">{error ?? "پرونده یافت نشد."}</ProNotice>
        <Link to="/pro/clients" className="btn-secondary inline-flex">بازگشت به فهرست مراجعان</Link>
      </ProCard>
    );
  }

  const rel = dossier.relationship;
  const active = rel.status === "active" && Boolean(dossier.consent);
  const scopes = dossier.consent?.scopes;

  return (
      <div className="space-y-5" data-assistant-section={`pro.client_dossier.${tab}`}>
      <Link to="/pro/clients" className="inline-flex items-center gap-1.5 text-[14px] font-bold text-steel-deep">
        <ArrowRight className="h-4 w-4" />
        بازگشت به مراجعان
      </Link>

      <ProCard>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            {dossier.client.avatar_url ? (
              <img src={dossier.client.avatar_url} alt="" className="h-14 w-14 rounded-full object-cover" />
            ) : (
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-steel-deep/12 text-xl font-extrabold text-steel-deep">
                {dossier.client.full_name.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-2xl font-semibold text-ink">{dossier.client.full_name}</h1>
                <RelChip status={rel.status} />
              </div>
              <p className="mt-1 text-[13px] text-body">
                {rel.connected_at ? `شروع اتصال: ${dateFa(rel.connected_at)}` : `ثبت: ${dateFa(rel.created_at)}`}
                {dossier.client.last_seen_at ? ` · آخرین فعالیت حساب: ${dateTimeFa(dossier.client.last_seen_at)}` : ""}
                {rel.last_interaction_at ? ` · آخرین تعامل: ${dateTimeFa(rel.last_interaction_at)}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {rel.status === "active" && (
              <>
                <button type="button" onClick={() => void changeRelStatus("archive")} className="btn-secondary min-h-10 px-4 text-[13px]">بایگانی</button>
                <button type="button" onClick={() => void changeRelStatus("disconnect")} className="btn-secondary min-h-10 px-4 text-[13px] !text-[#a33a34]">قطع ارتباط</button>
              </>
            )}
            {rel.status === "archived" && (
              <button type="button" onClick={() => void changeRelStatus("restore")} className="btn-primary min-h-10 bg-steel-deep px-4 text-[13px]">بازگردانی به فعال</button>
            )}
            {(rel.status === "disconnected" || rel.status === "revoked") && (
              <button type="button" onClick={() => void changeRelStatus("request_reconnect")} className="btn-primary min-h-10 bg-steel-deep px-4 text-[13px]">ارسال دعوت اتصال مجدد</button>
            )}
          </div>
        </div>

        {(rel.status === "revoked" || rel.status === "disconnected") && (
          <div className="mt-4">
            <ProNotice tone="info">
              ارتباط یا رضایت این پرونده غیرفعال است. مطابق قوانین حریم خصوصی، دسترسی به اطلاعات و نتایج مراجع مسدود شده است و سوابق قبلی بدون حذف نگه داشته شده‌اند.
            </ProNotice>
          </div>
        )}
      </ProCard>

      {/* نوار تب‌های پرونده */}
      <nav aria-label="بخش‌های پرونده مراجع" className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              data-assistant-control={`pro.dossier.tab.${t.key}`}
              onClick={() => switchTab(t.key)}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-[13.5px] font-bold transition-colors",
                on ? "bg-steel-deep text-white shadow-soft" : "border border-white/80 bg-white/80 text-body hover:text-ink"
              )}
            >
              <t.icon className="h-4 w-4" />
              {t.label}
              {t.key === "messages" && dossier.unread_messages > 0 && (
                <span className="rounded-full bg-[#fbeceb] px-2 py-0.5 text-[11px] font-extrabold text-[#a33a34]">{faNum(dossier.unread_messages)}</span>
              )}
            </button>
          );
        })}
      </nav>

      {msg && <ProNotice tone={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</ProNotice>}

      {/* ─── تب ۱: پرونده و رضایت‌نامه ─── */}
      {tab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-12">
          <ProCard className="lg:col-span-6">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
              <ShieldCheck className="h-5 w-5 text-steel-deep" />
              وضعیت رضایت‌نامه و سطح دسترسی
            </h2>
            {dossier.consent ? (
              <div className="space-y-2.5">
                <p className="text-[13px] text-body">رضایت فعال از: <strong className="text-ink">{dateTimeFa(dossier.consent.granted_at)}</strong></p>
                <ul className="space-y-1.5 text-[13.5px]">
                  {SCOPE_LABELS.map((s) => {
                    const allowed = dossier.consent!.scopes[s.key];
                    return (
                      <li key={s.key} className="flex items-center justify-between gap-2 rounded-xl bg-cream px-3 py-2">
                        <span className="font-semibold text-ink">{s.label}</span>
                        <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-bold", allowed ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-ink/8 text-fog")}>
                          {allowed ? "مجاز" : "غیرمجاز"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p className="rounded-2xl bg-cream p-4 text-[13.5px] text-body">رضایت‌نامه‌ی فعالی برای این پرونده وجود ندارد.</p>
            )}
          </ProCard>

          <ProCard className="lg:col-span-6">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
              <Activity className="h-5 w-5 text-steel-deep" />
              تاریخچه‌ی فعالیت‌ها و ثبت دسترسی حساس
            </h2>
            {dossier.activities.length === 0 && dossier.access_logs.length === 0 ? (
              <p className="rounded-2xl bg-cream p-4 text-[13.5px] text-body">هنوز فعالیتی ثبت نشده است.</p>
            ) : (
              <div className="space-y-4">
                {dossier.activities.length > 0 && (
                  <ul className="divide-y divide-ink/6 text-[13px]">
                    {dossier.activities.slice(0, 8).map((a) => (
                      <li key={a.id} className="flex justify-between gap-2 py-2">
                        <span className="font-semibold text-ink">{a.summary}</span>
                        <span className="shrink-0 text-[12px] text-fog">{dateTimeFa(a.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {dossier.access_logs.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[12.5px] font-bold text-fog">گزارش ثبت‌شده‌ی دسترسی به اطلاعات حساس</p>
                    <ul className="space-y-1 text-[12px] text-body">
                      {dossier.access_logs.slice(0, 6).map((l) => (
                        <li key={l.id} className="flex justify-between rounded-lg bg-cream px-2.5 py-1">
                          <span>{l.action} ({l.resource_type})</span>
                          <span>{dateTimeFa(l.created_at)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </ProCard>
        </div>
      )}

      {/* ─── تب ۲: مسیرهای بهبود اختصاصی ─── */}
      {tab === "paths" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink">مسیرهای بهبود اختصاصی</h2>
            {active && scopes?.manage_paths && (
              <button type="button" onClick={() => setNewPathOpen((v) => !v)} className="btn-primary min-h-10 bg-steel-deep px-4 text-[13.5px] hover:bg-steel">
                <Plus className="h-4 w-4" />ساخت مسیر اختصاصی جدید
              </button>
            )}
          </div>

          {newPathOpen && (
            <ProCard>
              <form onSubmit={createPath} className="grid gap-3.5 sm:grid-cols-2" noValidate>
                <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان مسیر *</span><input value={pathForm.title} onChange={(e) => setPathForm({ ...pathForm, title: e.target.value })} placeholder="مثلاً: مسیر ۵ مرحله‌ای مدیریت استرس" className={proInput} required /></label>
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">هدف کلی مسیر</span><input value={pathForm.goal} onChange={(e) => setPathForm({ ...pathForm, goal: e.target.value })} className={proInput} /></label>
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تعداد مراحل پیش‌بینی‌شده</span><input type="number" min={1} max={100} value={pathForm.planned_steps_count} onChange={(e) => setPathForm({ ...pathForm, planned_steps_count: e.target.value })} className={proInput} /></label>
                <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">توضیحات</span><textarea rows={2} value={pathForm.description} onChange={(e) => setPathForm({ ...pathForm, description: e.target.value })} className={`${proInput} py-2`} /></label>
                <div className="sm:col-span-2 flex gap-2">
                  <button type="submit" disabled={creatingPath} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ساخت و ورود به ویرایشگر مراحل</button>
                  <button type="button" onClick={() => setNewPathOpen(false)} className="btn-secondary min-h-10 px-4 text-[13.5px]">انصراف</button>
                </div>
              </form>
            </ProCard>
          )}

          {dossier.paths.length === 0 ? (
            <ProCard className="py-10 text-center">
              <Route className="mx-auto mb-2 h-6 w-6 text-steel-deep" />
              <p className="font-bold text-ink">هنوز مسیر اختصاصی برای این مراجع طراحی نشده است</p>
            </ProCard>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {dossier.paths.map((cp) => (
                <ProCard key={cp.id}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-ink">{cp.title}</h3>
                    <PathChip status={cp.status} />
                  </div>
                  {cp.goal && <p className="mb-2 text-[13.5px] text-body"><strong className="text-ink">هدف:</strong> {cp.goal}</p>}
                  <div className="mb-1 flex justify-between text-[12.5px] font-bold">
                    <span>{faNum(cp.metrics.percent)}٪ تکمیل</span>
                    <span className="text-body">{faNum(cp.metrics.steps_completed)} از {faNum(cp.metrics.steps_total)} مرحله</span>
                  </div>
                  <ProBar value={cp.metrics.percent} />
                  <div className="mt-4 flex justify-between text-[13px]">
                    <span className="text-body">{faNum(cp.metrics.exercises_completed)} تمرین انجام‌شده</span>
                    <Link to={`/pro/clients/${relationshipId}/paths/${cp.id}`} className="inline-flex items-center gap-1 font-bold text-steel-deep">
                      طراحی و مدیریت مراحل <ArrowLeft className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </ProCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── تب ۳: آزمون‌ها و نتایج مجاز ─── */}
      {tab === "tests" && (
        <div className="space-y-5">
          {testError ? (
            <ProNotice tone="info">{testError}</ProNotice>
          ) : !active ? (
            <ProNotice tone="info">برای دسترسی به آزمون‌ها و نتایج، ارتباط باید فعال باشد.</ProNotice>
          ) : (
            <>
              {testOverview?.can_assign && (
                <ProCard>
                  <h2 className="mb-3 text-lg font-semibold text-ink">اختصاص آزمون روان‌شناختی</h2>
                  <form onSubmit={assignTest} className="grid gap-3 sm:grid-cols-3" noValidate>
                    <label className="block">
                      <span className="mb-1 block text-[13px] font-bold text-ink">انتخاب آزمون منتشرشده *</span>
                      <select value={assignForm.test_id} onChange={(e) => setAssignForm({ ...assignForm, test_id: e.target.value })} className={proInput}>
                        <option value="">یک آزمون انتخاب کنید…</option>
                        {tests.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                      </select>
                    </label>
                    <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">مهلت انجام (اختیاری)</span><input type="date" value={assignForm.due_date} onChange={(e) => setAssignForm({ ...assignForm, due_date: e.target.value })} className={proInput} /></label>
                    <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">توضیح برای مراجع</span><input value={assignForm.note} onChange={(e) => setAssignForm({ ...assignForm, note: e.target.value })} className={proInput} placeholder="مثلاً پیش از جلسه‌ی بعد انجام شود" /></label>
                    <div className="sm:col-span-3">
                      <button type="submit" disabled={assigning} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">اختصاص آزمون</button>
                    </div>
                  </form>
                </ProCard>
              )}

              <ProCard>
                <h2 className="mb-3 text-lg font-semibold text-ink">وضعیت آزمون‌های اختصاص‌یافته</h2>
                {!testOverview || testOverview.assignments.length === 0 ? (
                  <p className="text-[13.5px] text-body">آزمونی توسط شما برای این مراجع اختصاص نیافته است.</p>
                ) : (
                  <ul className="divide-y divide-ink/6 text-[13.5px]">
                    {testOverview.assignments.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <p className="font-bold text-ink">{a.test_title}</p>
                          <p className="text-[12px] text-body">
                            تخصیص: {dateFa(a.assigned_at)}{a.due_date ? ` · مهلت: ${dateFa(a.due_date)}` : ""}
                            {a.completed_at ? ` · تکمیل: ${dateFa(a.completed_at)}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-cream px-2.5 py-0.5 text-[12px] font-bold text-ink">
                            {a.status === "completed" ? "تکمیل‌شده" : a.status === "started" ? "نیمه‌تمام / در حال انجام" : a.status === "cancelled" ? "لغوشده" : "در انتظار شروع"}
                          </span>
                          {(a.status === "assigned" || a.status === "started") && (
                            <button type="button" onClick={() => void cancelAssignment(a.id)} className="text-[12.5px] font-bold text-[#a33a34]">لغو</button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </ProCard>

              <ProCard>
                <h2 className="mb-1 text-lg font-semibold text-ink">نتایج و مقایسه‌ی آزمون‌های مجاز</h2>
                <p className="mb-4 text-[13px] text-body">امتیازدهی و تفسیر از سرور معتبر آزمون خوانده می‌شوند؛ مقایسه فقط بین نتایج یک آزمون و یک نسخه‌ی یکسان انجام می‌شود.</p>
                {!testOverview?.can_view_results ? (
                  <ProNotice tone="info">مراجع اجازه‌ی مشاهده‌ی نتایج آزمون‌ها را در رضایت‌نامه فعال نکرده است.</ProNotice>
                ) : groupedTests.length === 0 ? (
                  <p className="text-[13.5px] text-body">هنوز نتیجه‌ی تکمیل‌شده‌ای ثبت نشده است.</p>
                ) : (
                  <div className="space-y-4">
                    {groupedTests.map((g) => {
                      const first = g.rows[0];
                      const last = g.rows[g.rows.length - 1];
                      const delta = Number(last.total_score) - Number(first.total_score);
                      return (
                        <div key={g.key} className="rounded-2xl border border-ink/8 bg-white/80 p-4">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-bold text-ink">{g.test_title} <span className="text-[12.5px] font-normal text-body">· {g.version_label}</span></h3>
                            <span className="text-[12.5px] text-body">{faNum(g.rows.length)} نتیجه</span>
                          </div>
                          {g.rows.length >= 2 && (
                            <div className="mb-3 space-y-2">
                              <div className="flex flex-wrap gap-4 text-[13px] text-body">
                                <span>اولین: <strong className="text-ink">{faNum(first.total_score, 2)}</strong></span>
                                <span>آخرین: <strong className="text-ink">{faNum(last.total_score, 2)}</strong></span>
                                <span className="inline-flex items-center gap-1 font-bold text-ink">
                                  {delta > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : delta < 0 ? <TrendingDown className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
                                  تغییر: {delta > 0 ? "+" : ""}{faNum(delta, 2)}
                                </span>
                              </div>
                              <ScoreSparkline values={g.rows.map((r) => Number(r.total_score))} />
                            </div>
                          )}
                          <ul className="space-y-1.5 text-[13px]">
                            {g.rows.map((r) => (
                              <li key={r.attempt_id} className="rounded-xl bg-cream px-3 py-2">
                                <div className="flex flex-wrap justify-between gap-2">
                                  <span>{dateFa(r.computed_at)}</span>
                                  <span>امتیاز: <strong className="text-ink">{faNum(r.total_score, 2)}</strong>{r.max_score !== null ? ` از ${faNum(r.max_score, 2)}` : ""}</span>
                                </div>
                                {r.interpretation?.label && <p className="mt-1 font-bold text-steel">{r.interpretation.label}</p>}
                                {r.interpretation?.description && <p className="mt-0.5 text-[12.5px] text-body">{r.interpretation.description}</p>}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                )}
              </ProCard>
            </>
          )}
        </div>
      )}

      {/* ─── تب ۴: گزارش پیشرفت مراجع (بخش‌های تفکیک‌شده) ─── */}
      {tab === "progress" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">گزارش پیشرفت مراجع</h2>
              <p className="text-[13px] text-body">مشارکت در تمرین‌ها، روند نمره‌ی آزمون‌ها و خوداظهاری‌های مراجع به‌صورت جداگانه گزارش می‌شوند.</p>
            </div>
            <select value={reportDays} onChange={(e) => setReportDays(Number(e.target.value))} className={`${proInput} w-auto`} aria-label="بازه‌ی مقایسه">
              <option value={30}>مقایسه ۳۰ روز اخیر با ۳۰ روز قبل</option>
              <option value={90}>مقایسه ۹۰ روز اخیر با ۹۰ روز قبل</option>
              <option value={180}>مقایسه ۶ ماه اخیر</option>
            </select>
          </div>

          {progressError ? (
            <ProNotice tone="info">{progressError}</ProNotice>
          ) : !progress ? (
            <ProSpinner label="دریافت گزارش پیشرفت…" />
          ) : (
            <>
              {progress.exercise_participation && (
                <ProCard>
                  <h3 className="mb-3 text-base font-bold text-ink">۱. مشارکت در تمرین‌ها و مراحل</h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      ["تمرین‌های انجام‌شده", `${faNum(progress.exercise_participation.completed_total)} از ${faNum(progress.exercise_participation.total_assigned)}`],
                      ["تمرین‌های باقی‌مانده", faNum(progress.exercise_participation.remaining_total)],
                      ["مراحل تکمیل‌شده", `${faNum(progress.exercise_participation.steps_completed)} از ${faNum(progress.exercise_participation.steps_total)}`],
                      [`ثبت تمرین در ${faNum(progress.period_days)} روز اخیر`, `${faNum(progress.exercise_participation.submissions_current_period)} (دوره قبل: ${faNum(progress.exercise_participation.submissions_previous_period)})`],
                    ].map(([l, v]) => (
                      <div key={l} className="rounded-2xl bg-cream p-3.5">
                        <p className="text-[12.5px] text-body">{l}</p>
                        <p className="mt-1 text-lg font-bold text-ink">{v}</p>
                      </div>
                    ))}
                  </div>
                </ProCard>
              )}

              <ProCard>
                <h3 className="mb-3 text-base font-bold text-ink">۲. روند نتایج آزمون‌های معتبر</h3>
                {progress.test_results === null ? (
                  <p className="text-[13.5px] text-body">مجوز مشاهده‌ی نتایج آزمون‌ها توسط مراجع فعال نیست.</p>
                ) : groupedTests.length === 0 ? (
                  <p className="text-[13.5px] text-body">نتیجه‌ای ثبت نشده است.</p>
                ) : (
                  <div className="space-y-3">
                    {groupedTests.map((g) => (
                      <div key={g.key} className="rounded-2xl bg-cream p-4">
                        <p className="font-bold text-ink">{g.test_title} · {g.version_label}</p>
                        {g.rows.length >= 2 ? (
                          <ScoreSparkline values={g.rows.map((r) => Number(r.total_score))} />
                        ) : (
                          <p className="mt-1 text-[13px] text-body">یک نتیجه ثبت شده: {faNum(g.rows[0].total_score, 2)} ({dateFa(g.rows[0].computed_at)})</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </ProCard>

              <div className="grid gap-5 lg:grid-cols-2">
                <ProCard>
                  <h3 className="mb-3 text-base font-bold text-ink">۳. خوداظهاری و بازخوردهای ثبت‌شده توسط مراجع</h3>
                  {progress.self_reports.length === 0 ? (
                    <p className="text-[13.5px] text-body">گزارش خوداظهاری یا بازخوردی ثبت نشده است.</p>
                  ) : (
                    <ul className="space-y-2.5 text-[13px]">
                      {progress.self_reports.slice(0, 12).map((sr) => (
                        <li key={sr.id} className="rounded-2xl bg-cream p-3">
                          <div className="flex justify-between gap-2 font-bold text-ink">
                            <span>{sr.exercise_title}</span>
                            <span className="text-[12px] text-fog">{dateFa(sr.created_at)}</span>
                          </div>
                          {typeof sr.response?.rating === "number" && <p className="mt-1 text-steel">امتیاز خوداظهاری: {faNum(sr.response.rating)}</p>}
                          {sr.client_feedback && <p className="mt-1 text-body">{sr.client_feedback}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </ProCard>

                <ProCard>
                  <h3 className="mb-3 text-base font-bold text-ink">۴. گزارش‌ها و مشاهدات ثبت‌شده توسط مشاور</h3>
                  {progress.counselor_reports.length === 0 ? (
                    <p className="text-[13.5px] text-body">گزارش ارزیابی یا جلسه‌ای در یادداشت‌های خصوصی ثبت نشده است.</p>
                  ) : (
                    <ul className="space-y-2.5 text-[13px]">
                      {progress.counselor_reports.map((cr) => (
                        <li key={cr.id} className="rounded-2xl bg-cream p-3">
                          <p className="font-bold text-ink">{cr.title || NOTE_CATEGORY_LABEL[cr.category]}</p>
                          <p className="mt-1 line-clamp-3 text-body">{cr.body}</p>
                          <p className="mt-1 text-[11.5px] text-fog">{dateTimeFa(cr.created_at)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </ProCard>
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── تب ۵: یادداشت‌های خصوصی مشاور ─── */}
      {tab === "notes" && (
        <div className="space-y-4">
          <ProNotice tone="info">یادداشت‌های این بخش کاملاً محرمانه هستند و به هیچ عنوان در پنل مراجع یا گزارش‌های عمومی نمایش داده نمی‌شوند.</ProNotice>
          {rel.status === "active" && (
            <ProCard>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
                <FileText className="h-5 w-5 text-steel-deep" />
                {noteForm.id ? "ویرایش یادداشت خصوصی" : "ثبت یادداشت بالینی خصوصی"}
              </h2>
              <form onSubmit={savePrivateNote} className="grid gap-3 sm:grid-cols-2" noValidate>
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان (اختیاری)</span><input value={noteForm.title} onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })} className={proInput} /></label>
                <label className="block">
                  <span className="mb-1 block text-[13px] font-bold text-ink">دسته‌بندی</span>
                  <select value={noteForm.category} onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value })} className={proInput}>
                    {Object.entries(NOTE_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">متن یادداشت *</span><textarea rows={4} value={noteForm.body} onChange={(e) => setNoteForm({ ...noteForm, body: e.target.value })} className={`${proInput} py-2.5 leading-7`} required /></label>
                <label className="flex items-center gap-2 text-[13.5px] font-semibold text-ink sm:col-span-2">
                  <input type="checkbox" checked={noteForm.is_pinned} onChange={(e) => setNoteForm({ ...noteForm, is_pinned: e.target.checked })} className="h-4 w-4 accent-steel" />
                  سنجاق‌کردن در بالای یادداشت‌ها
                </label>
                <div className="sm:col-span-2 flex gap-2">
                  <button type="submit" disabled={savingNote || !noteForm.body.trim()} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ذخیره یادداشت</button>
                  {noteForm.id && (
                    <button type="button" onClick={() => setNoteForm({ id: null, title: "", body: "", category: "session", is_pinned: false })} className="btn-secondary min-h-10 px-4 text-[13.5px]">انصراف</button>
                  )}
                </div>
              </form>
            </ProCard>
          )}

          <ProCard>
            <h3 className="mb-3 text-base font-bold text-ink">یادداشت‌های ثبت‌شده ({faNum(dossier.private_notes.length)})</h3>
            {dossier.private_notes.length === 0 ? (
              <p className="text-[13.5px] text-body">هنوز یادداشتی ثبت نشده است.</p>
            ) : (
              <ul className="space-y-3">
                {dossier.private_notes.map((n) => (
                  <li key={n.id} className="rounded-2xl border border-ink/8 bg-white/80 p-4">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-bold text-ink">
                        {n.is_pinned && <Pin className="h-3.5 w-3.5 text-steel-deep" />}
                        {n.title || NOTE_CATEGORY_LABEL[n.category]}
                      </span>
                      <span className="text-[12px] text-fog">{NOTE_CATEGORY_LABEL[n.category]} · {dateTimeFa(n.created_at)}</span>
                    </div>
                    <p className="whitespace-pre-line text-[14px] leading-7 text-body">{n.body}</p>
                    <div className="mt-3 flex gap-3 text-[12.5px] font-bold">
                      <button type="button" onClick={() => setNoteForm({ id: n.id, title: n.title ?? "", body: n.body, category: n.category, is_pinned: n.is_pinned })} className="text-steel">ویرایش</button>
                      <button type="button" onClick={() => void archiveNote(n)} className="text-[#a33a34]">بایگانی</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ProCard>
        </div>
      )}

      {/* ─── تب ۶: جلسات ─── */}
      {tab === "sessions" && (
        <div className="space-y-4">
          {active && scopes?.sessions && (
            <ProCard>
              <h2 className="mb-3 text-lg font-semibold text-ink">ثبت جلسه‌ی جدید برای مراجع</h2>
              <form onSubmit={createSession} className="grid gap-3 sm:grid-cols-3" noValidate>
                <label className="block sm:col-span-2"><span className="mb-1 block text-[13px] font-bold text-ink">عنوان جلسه</span><input value={sessionForm.title} onChange={(e) => setSessionForm({ ...sessionForm, title: e.target.value })} className={proInput} /></label>
                <label className="block">
                  <span className="mb-1 block text-[13px] font-bold text-ink">نوع برگزاری</span>
                  <select value={sessionForm.mode} onChange={(e) => setSessionForm({ ...sessionForm, mode: e.target.value as SessionMode })} className={proInput}>
                    {Object.entries(SESSION_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">تاریخ *</span><input type="date" value={sessionForm.date} onChange={(e) => setSessionForm({ ...sessionForm, date: e.target.value })} className={proInput} required /></label>
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">ساعت *</span><input type="time" value={sessionForm.time} onChange={(e) => setSessionForm({ ...sessionForm, time: e.target.value })} className={proInput} required /></label>
                <label className="block"><span className="mb-1 block text-[13px] font-bold text-ink">مدت (دقیقه)</span><input type="number" min={15} max={240} value={sessionForm.duration} onChange={(e) => setSessionForm({ ...sessionForm, duration: e.target.value })} className={proInput} /></label>
                {sessionForm.mode === "online" ? (
                  <label className="block sm:col-span-3"><span className="mb-1 block text-[13px] font-bold text-ink">لینک جلسه‌ی آنلاین (فقط HTTPS معتبر بیرونی، در صورت نیاز)</span><input dir="ltr" value={sessionForm.meeting_url} onChange={(e) => setSessionForm({ ...sessionForm, meeting_url: e.target.value })} placeholder="https://..." className={`${proInput} text-left`} /></label>
                ) : (
                  <label className="block sm:col-span-3"><span className="mb-1 block text-[13px] font-bold text-ink">آدرس یا توضیح هماهنگی</span><input value={sessionForm.location_note} onChange={(e) => setSessionForm({ ...sessionForm, location_note: e.target.value })} className={proInput} /></label>
                )}
                <div className="sm:col-span-3">
                  <button type="submit" disabled={savingSession} className="btn-primary min-h-10 bg-steel-deep px-5 text-[13.5px]">ثبت و تأیید جلسه</button>
                </div>
              </form>
            </ProCard>
          )}

          <ProCard>
            <h3 className="mb-3 text-base font-bold text-ink">تاریخچه و جلسات پیش رو ({faNum(dossier.sessions.length)})</h3>
            {dossier.sessions.length === 0 ? (
              <p className="text-[13.5px] text-body">جلسه‌ای ثبت نشده است.</p>
            ) : (
              <ul className="space-y-3">
                {dossier.sessions.map((ses) => (
                  <li key={ses.id} className="rounded-2xl border border-ink/8 bg-white/80 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-ink">{ses.title}</p>
                        <p className="text-[13px] text-body">{dateTimeFa(ses.scheduled_at)} · {faNum(ses.duration_minutes)} دقیقه · {SESSION_MODE_LABEL[ses.session_mode]}</p>
                      </div>
                      <SessionChip status={ses.status} />
                    </div>
                    {ses.client_note && <p className="mt-2 text-[13px] text-body">یادداشت مراجع: {ses.client_note}</p>}
                    {ses.meeting_url && (
                      <a href={ses.meeting_url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[13px] font-bold text-steel underline">ورود به لینک جلسه‌ی آنلاین</a>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {ses.status === "requested" && (
                        <>
                          <button type="button" onClick={() => void updateSession(ses.id, "confirm")} className="btn-primary min-h-9 bg-steel-deep px-3.5 text-[12.5px]">تأیید نوبت</button>
                          <button type="button" onClick={() => void updateSession(ses.id, "reject")} className="btn-secondary min-h-9 px-3.5 text-[12.5px] !text-[#a33a34]">رد</button>
                        </>
                      )}
                      {ses.status === "confirmed" && (
                        <>
                          <button type="button" onClick={() => void updateSession(ses.id, "complete")} className="btn-primary min-h-9 bg-steel-deep px-3.5 text-[12.5px]">ثبت برگزاری</button>
                          <button type="button" onClick={() => void updateSession(ses.id, "no_show")} className="btn-secondary min-h-9 px-3.5 text-[12.5px]">عدم حضور</button>
                          <button type="button" onClick={() => void sendReminder(ses.id)} className="btn-secondary min-h-9 px-3.5 text-[12.5px]"><Bell className="h-3.5 w-3.5" />ارسال یادآوری</button>
                          <button type="button" onClick={() => void updateSession(ses.id, "cancel")} className="btn-secondary min-h-9 px-3.5 text-[12.5px] !text-[#a33a34]">لغو</button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ProCard>
        </div>
      )}

      {/* ─── تب ۷: پیام‌ها ─── */}
      {tab === "messages" && (
        <ProCard>
          <CounselorThread
            relationshipId={relationshipId}
            mode="psychologist"
            canSend={active && Boolean(scopes?.messaging)}
            peerName={dossier.client.full_name}
            onRead={() => void loadDossier()}
          />
        </ProCard>
      )}

      {dialog}
    </div>
  );
}
