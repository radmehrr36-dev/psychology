import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Route,
  Search,
  Unplug,
  UserPlus,
  Users,
} from "lucide-react";
import {
  DEFAULT_SCOPES,
  SCOPE_LABELS,
  dateFa,
  dateTimeFa,
  faNum,
  proRpc,
  type ClientSummary,
  type ConsentScopes,
} from "./api";
import { ProCard, ProNotice, ProSpinner, RelChip, proInput } from "./ui";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";
import { useConfirm } from "../improvement/useConfirm";

export function ProClientsPage() {
  const { row, loading: gateLoading } = usePsychologistProfile();
  const [params, setParams] = useSearchParams();
  const { ask, dialog } = useConfirm();
  const verified = row?.verification_status === "verified";

  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(params.get("status") ?? "");
  const [inviteOpen, setInviteOpen] = useState(params.get("invite") === "1");
  const [inviteForm, setInviteForm] = useState({
    display_label: "",
    identifier: "",
    message: "",
    scopes: { ...DEFAULT_SCOPES } as ConsentScopes,
  });
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<{ code: string; label: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!verified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await proRpc<ClientSummary[]>("pro_list_clients", { p_search: search, p_status: statusFilter });
    if (res.error) setError(res.error);
    else {
      setError(null);
      setClients(res.data ?? []);
    }
    setLoading(false);
  }, [verified, search, statusFilter]);

  useEffect(() => {
    if (!gateLoading) void load();
  }, [gateLoading, load]);

  const submitInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (inviting) return;
    setInviteError(null);
    if (inviteForm.display_label.trim().length < 2) {
      return setInviteError("نام یا عنوان مراجع باید حداقل ۲ کاراکتر باشد.");
    }
    setInviting(true);
    const res = await proRpc<{ id: string; invite_code: string; status: string }>("pro_invite_client", {
      p_identifier: inviteForm.identifier.trim() || null,
      p_display_label: inviteForm.display_label.trim(),
      p_message: inviteForm.message.trim() || null,
      p_scopes: inviteForm.scopes,
    });
    setInviting(false);
    if (res.error || !res.data) return setInviteError(res.error ?? "ایجاد دعوت‌نامه ناموفق بود.");
    setCreatedInvite({ code: res.data.invite_code, label: inviteForm.display_label.trim() });
    setInviteForm({ display_label: "", identifier: "", message: "", scopes: { ...DEFAULT_SCOPES } });
    await load();
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2500);
    } catch {
      setActionMsg({ kind: "info" as "ok", text: `کد دعوت: ${value}` });
    }
  };

  const changeStatus = async (c: ClientSummary, action: "archive" | "restore" | "disconnect" | "request_reconnect") => {
    const promptMeta = {
      archive: {
        title: "بایگانی پرونده‌ی مراجع",
        desc: `پرونده‌ی «${c.client_name}» از فهرست فعال به بایگانی منتقل می‌شود. تمام سوابق مسیرها، جلسات و یادداشت‌ها حفظ می‌شوند و می‌توانید دوباره آن را فعال کنید.`,
        label: "بایگانی",
        danger: false,
      },
      restore: {
        title: "بازگردانی به فهرست فعال",
        desc: `پرونده‌ی «${c.client_name}» دوباره به مراجعان فعال بازمی‌گردد.`,
        label: "بازگردانی",
        danger: false,
      },
      disconnect: {
        title: "قطع ارتباط با مراجع",
        desc: `دسترسی شما و مراجع به ارتباط فعال بسته می‌شود. سوابق تاریخی و نتایج آزمون‌های مراجع در سیستم حفظ می‌شوند و حذف نمی‌شوند. ادامه می‌دهید؟`,
        label: "قطع ارتباط",
        danger: true,
      },
      request_reconnect: {
        title: "ارسال دعوت اتصال مجدد",
        desc: `برای برقراری مجدد ارتباط با «${c.client_name}»، دعوت‌نامه‌ی جدیدی ارسال می‌شود تا مراجع با رضایت مجدد آن را تأیید کند.`,
        label: "ارسال دعوت مجدد",
        danger: false,
      },
    }[action];
    if (!(await ask({ title: promptMeta.title, description: promptMeta.desc, confirmLabel: promptMeta.label, dangerous: promptMeta.danger }))) return;
    setActionMsg(null);
    const res = await proRpc<{ id: string; status: string; invite_code?: string }>("pro_set_relationship_status", {
      p_relationship_id: c.id,
      p_action: action,
    });
    if (res.error) return setActionMsg({ kind: "err", text: res.error });
    setActionMsg({
      kind: "ok",
      text:
        action === "archive"
          ? "پرونده بایگانی شد."
          : action === "restore"
            ? "پرونده به حالت فعال بازگشت."
            : action === "disconnect"
              ? "ارتباط با حفظ سوابق قطع شد."
              : `دعوت اتصال مجدد ارسال شد${res.data?.invite_code ? ` (کد: ${res.data.invite_code})` : ""}.`,
    });
    await load();
  };

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-label mb-1">مدیریت مراجعان</p>
          <h1 className="section-title">فهرست مراجعان من</h1>
          <p className="mt-1 text-[14.5px] leading-7 text-body">هر مشاور تنها به مراجعان متصل به حساب خود دسترسی دارد و اتصال فقط با تأیید و رضایت مراجع فعال می‌شود.</p>
        </div>
        <button
          type="button"
          data-assistant-control="pro.clients.invite_toggle"
          onClick={() => {
            setInviteOpen((v) => !v);
            setCreatedInvite(null);
            setInviteError(null);
            setParams({});
          }}
          className="btn-primary min-h-11 bg-steel-deep px-5 text-[14.5px] hover:bg-steel"
        >
          <Plus className="h-4 w-4" />
          {inviteOpen ? "بستن فرم دعوت" : "افزودن / دعوت مراجع"}
        </button>
      </header>

      {actionMsg && <ProNotice tone={actionMsg.kind === "ok" ? "ok" : "error"}>{actionMsg.text}</ProNotice>}

      {inviteOpen && (
        <ProCard className="border border-steel-deep/20" data-assistant-section="pro.clients.invite">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-ink">
            <UserPlus className="h-5 w-5 text-steel-deep" />
            دعوت مراجع برای اتصال به حساب مشاور
          </h2>
          <p className="mb-4 text-[13.5px] leading-7 text-body">
            اگر ایمیل، شماره‌ی موبایل یا نام کاربری مراجع را وارد کنید، دعوت‌نامه مستقیماً در حساب او نمایش داده می‌شود (در صورت نداشتن حساب، پس از ثبت‌نام با همین اطلاعات یا با کد دعوت متصل می‌شود). اطلاعات حساب دیگران پیش از تأیید مراجع نمایش داده نمی‌شود.
          </p>
          {createdInvite && (
            <div className="mb-4 rounded-2xl border border-steel-deep/25 bg-[#e7f5f0] p-4 text-[14px] text-[#256b5e]">
              <p className="font-bold">دعوت‌نامه برای «{createdInvite.label}» ساخته شد.</p>
              <p className="mt-1">کد دعوت اختصاصی: <code dir="ltr" className="rounded bg-white px-2 py-0.5 font-extrabold text-ink">{createdInvite.code}</code></p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void copyText("code", createdInvite.code)} className="btn-secondary min-h-9 px-3.5 text-[13px]">
                  {copied === "code" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  کپی کد دعوت
                </button>
                <button
                  type="button"
                  onClick={() => void copyText("link", `${window.location.origin}/account/counselor?invite=${createdInvite.code}`)}
                  className="btn-secondary min-h-9 px-3.5 text-[13px]"
                >
                  {copied === "link" ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                  کپی لینک دعوت مستقیم
                </button>
              </div>
            </div>
          )}
          <form onSubmit={submitInvite} className="grid gap-4 sm:grid-cols-2" noValidate>
            <label className="block">
              <span className="mb-1 block text-[13.5px] font-bold text-ink">نام یا عنوان ارجاع مراجع *</span>
              <input
                value={inviteForm.display_label}
                onChange={(e) => setInviteForm({ ...inviteForm, display_label: e.target.value })}
                placeholder="مثلاً: سارا م. یا مراجع شماره ۱۰۴"
                className={proInput}
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[13.5px] font-bold text-ink">ایمیل، موبایل یا نام کاربری مراجع (اختیاری)</span>
              <input
                dir="ltr"
                value={inviteForm.identifier}
                onChange={(e) => setInviteForm({ ...inviteForm, identifier: e.target.value })}
                placeholder="email@example.com / 0912..."
                className={`${proInput} text-left`}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[13.5px] font-bold text-ink">پیام دعوت‌نامه (اختیاری)</span>
              <textarea
                rows={2}
                maxLength={1000}
                value={inviteForm.message}
                onChange={(e) => setInviteForm({ ...inviteForm, message: e.target.value })}
                placeholder="پیام کوتاه جهت معرفی و دلیل دعوت…"
                className={`${proInput} py-2.5 leading-6`}
              />
            </label>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-[13.5px] font-bold text-ink">محدوده‌ی دسترسی درخواستی (مراجع هنگام پذیرش می‌تواند تنظیم کند)</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {SCOPE_LABELS.map((sc) => (
                  <label key={sc.key} className="flex items-start gap-2.5 rounded-xl border border-ink/8 bg-white/80 p-3 text-[13px]">
                    <input
                      type="checkbox"
                      checked={inviteForm.scopes[sc.key]}
                      onChange={(e) => setInviteForm({ ...inviteForm, scopes: { ...inviteForm.scopes, [sc.key]: e.target.checked } })}
                      className="mt-1 h-4 w-4 accent-steel"
                    />
                    <span>
                      <span className="block font-bold text-ink">{sc.label}</span>
                      <span className="block text-[12px] text-body">{sc.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {inviteError && <div className="sm:col-span-2"><ProNotice tone="error">{inviteError}</ProNotice></div>}
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              <button type="submit" disabled={inviting} className="btn-primary min-h-11 bg-steel-deep px-6 hover:bg-steel">
                {inviting && <Loader2 className="h-4 w-4 animate-spin" />}
                ایجاد و ارسال دعوت‌نامه
              </button>
              <button type="button" onClick={() => setInviteOpen(false)} className="btn-secondary min-h-11 px-5">انصراف</button>
            </div>
          </form>
        </ProCard>
      )}

      <ProCard className="p-4" data-assistant-section="pro.clients.filters">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 basis-60">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fog" />
            <input
              type="search"
              data-assistant-control="pro.clients.search_input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجوی نام مراجع یا برچسب…"
              aria-label="جست‌وجوی مراجعان"
              className={`${proInput} pr-10`}
            />
          </div>
          <select data-assistant-control="pro.clients.status_filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${proInput} max-w-[13rem]`} aria-label="فیلتر وضعیت">
            <option value="">وضعیت: همه</option>
            <option value="active">فعال</option>
            <option value="requested_by_client">درخواست مراجع</option>
            <option value="invited">دعوت ارسال‌شده</option>
            <option value="archived">بایگانی‌شده</option>
            <option value="disconnected">قطع ارتباط</option>
            <option value="revoked">لغو رضایت</option>
          </select>
          <span className="text-[13px] font-bold text-body">{faNum(clients.length)} پرونده</span>
        </div>
      </ProCard>

      {error && <ProNotice tone="error">{error}</ProNotice>}

      {loading ? (
        <ProSpinner label="دریافت فهرست مراجعان…" />
      ) : clients.length === 0 ? (
        <ProCard className="py-12 text-center">
          <Users className="mx-auto mb-3 h-7 w-7 text-steel-deep" />
          <p className="text-base font-bold text-ink">هنوز مراجعی در این فیلتر ثبت نشده است</p>
          <p className="mt-1 text-[14px] text-body">با کلیک روی «افزودن / دعوت مراجع» اولین پرونده را ایجاد کنید.</p>
        </ProCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2" data-assistant-section="pro.clients.list">
          {clients.map((c) => (
            <article key={c.id} className="card-glass flex flex-col p-5">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  {c.client_avatar ? (
                    <img src={c.client_avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-steel-deep/12 text-base font-extrabold text-steel-deep">
                      {c.client_name.slice(0, 1)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] font-bold text-ink">{c.client_name}</h2>
                    <p className="text-[12.5px] text-body">
                      {c.connected_at ? `اتصال: ${dateFa(c.connected_at)}` : `ایجاد: ${dateFa(c.created_at)}`}
                      {c.last_interaction_at ? ` · آخرین تعامل: ${dateTimeFa(c.last_interaction_at)}` : ""}
                    </p>
                  </div>
                </div>
                <RelChip status={c.status} />
              </div>

              {c.status === "invited" && c.invite_code && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3.5 py-2 text-[13px]">
                  <span>کد دعوت: <code dir="ltr" className="font-bold text-ink">{c.invite_code}</code></span>
                  <button type="button" onClick={() => void copyText(c.id, `${window.location.origin}/account/counselor?invite=${c.invite_code}`)} className="inline-flex items-center gap-1 font-bold text-steel-deep">
                    {copied === c.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied === c.id ? "کپی شد" : "کپی لینک"}
                  </button>
                </div>
              )}

              {c.status === "active" && (
                <div className="mb-4 grid grid-cols-3 gap-2 rounded-2xl bg-cream/80 p-3 text-center text-[12.5px]">
                  <div><p className="text-fog">مسیر فعال</p><p className="font-bold text-ink">{faNum(c.active_paths_count)}</p></div>
                  <div><p className="text-fog">تمرین تکمیل‌شده</p><p className="font-bold text-ink">{faNum(c.completed_exercises_count)}</p></div>
                  <div><p className="text-fog">پیام جدید</p><p className="font-bold text-ink">{faNum(c.unread_messages_count)}</p></div>
                </div>
              )}

              {c.next_session_at && (
                <p className="mb-3 flex items-center gap-1.5 text-[13px] text-body">
                  <CalendarClock className="h-4 w-4 text-steel-deep" />
                  جلسه‌ی بعدی: <strong className="text-ink">{dateTimeFa(c.next_session_at)}</strong>
                </p>
              )}

              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-ink/6 pt-3">
                <Link to={`/pro/clients/${c.id}`} className="btn-primary min-h-10 bg-steel-deep px-4 text-[13.5px] hover:bg-steel">
                  پرونده مراجع <ArrowLeft className="h-3.5 w-3.5" />
                </Link>
                {c.status === "active" && (
                  <>
                    <Link to={`/pro/clients/${c.id}?tab=paths`} className="btn-secondary min-h-10 px-3 text-[13px]" title="مسیرهای بهبود"><Route className="h-3.5 w-3.5" />مسیرها</Link>
                    <Link to={`/pro/clients/${c.id}?tab=messages`} className="btn-secondary min-h-10 px-3 text-[13px]" title="گفت‌وگو"><MessageSquare className="h-3.5 w-3.5" /></Link>
                    <button type="button" onClick={() => void changeStatus(c, "archive")} className="btn-secondary min-h-10 px-3 text-[13px]" title="بایگانی پرونده"><Archive className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => void changeStatus(c, "disconnect")} className="btn-secondary min-h-10 px-3 text-[13px] !text-[#a33a34]" title="قطع ارتباط"><Unplug className="h-3.5 w-3.5" /></button>
                  </>
                )}
                {c.status === "archived" && (
                  <>
                    <button type="button" onClick={() => void changeStatus(c, "restore")} className="btn-secondary min-h-10 px-3.5 text-[13px]"><RotateCcw className="h-3.5 w-3.5" />بازگردانی</button>
                    <button type="button" onClick={() => void changeStatus(c, "disconnect")} className="btn-secondary min-h-10 px-3.5 text-[13px] !text-[#a33a34]"><Unplug className="h-3.5 w-3.5" />قطع ارتباط</button>
                  </>
                )}
                {(c.status === "disconnected" || c.status === "revoked" || c.status === "declined") && (
                  <button type="button" onClick={() => void changeStatus(c, "request_reconnect")} className="btn-secondary min-h-10 px-3.5 text-[13px]">
                    <RotateCcw className="h-3.5 w-3.5" />ارسال دعوت اتصال مجدد
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {dialog}
    </div>
  );
}
