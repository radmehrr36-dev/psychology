import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, Clock3, Loader2, RefreshCw, Search, XCircle } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { Card, DataTable, PageHeader, useToast, type Column } from "../ui";
import { Sheet } from "../../design/ui";
import { cn } from "../../utils/cn";

type ReqStatus = "new" | "reviewing" | "accepted" | "rejected";
type ReqKind = "test" | "book" | "article" | "magazine";
interface ReqRow {
  id: string;
  user_id: string | null;
  title: string;
  kind: ReqKind;
  note: string | null;
  source_query: string | null;
  status: ReqStatus;
  admin_note: string | null;
  created_at: string;
}

const KIND_FA: Record<ReqKind, string> = { test: "آزمون", book: "کتاب", article: "مقاله", magazine: "مجله" };
const STATUS_FA: Record<ReqStatus, string> = { new: "جدید", reviewing: "در حال بررسی", accepted: "پذیرفته‌شده", rejected: "ردشده" };
const STATUS_CLS: Record<ReqStatus, string> = {
  new: "bg-steel/10 text-steel-deep",
  reviewing: "bg-[#fdf3e0] text-[#8a5a14]",
  accepted: "bg-[#e7f5f0] text-[#256b5e]",
  rejected: "bg-ink/8 text-body",
};

/**
 * مدیریت پیشنهادهای محتوای کاربران (ثبت‌شده از دستیار).
 * جدول content_requests در migration پیشنهادی supabase/proposed تعریف شده است؛
 * تا زمان اجرای آن، این صفحه وضعیت را شفاف اعلام می‌کند.
 */
export function ContentRequestsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can("content", "write");
  const [rows, setRows] = useState<ReqRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<"" | ReqKind>("");
  const [statusFilter, setStatusFilter] = useState<"" | ReqStatus>("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<ReqRow | null>(null);
  const [adminNote, setAdminNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error: err } = await supabase.from("content_requests").select("*").order("created_at", { ascending: false }).limit(200);
    if (err) {
      if (/relation|does not exist|schema cache|42P01/i.test(err.message)) setMissing(true);
      else setError("دریافت پیشنهادها ناموفق بود.");
      setLoading(false);
      return;
    }
    setMissing(false);
    setError(null);
    setRows((data ?? []) as ReqRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!kindFilter || r.kind === kindFilter) &&
        (!statusFilter || r.status === statusFilter) &&
        (!needle || r.title.toLowerCase().includes(needle) || (r.note ?? "").toLowerCase().includes(needle))
    );
  }, [rows, kindFilter, statusFilter, q]);

  // تشخیص پیشنهادهای تکراری: عنوان یکسان (نرمالیزه‌شده) در یک نوع محتوا
  const duplicatesOf = (row: ReqRow) => {
    const norm = row.title.trim().replace(/\s+/g, " ").toLowerCase();
    return rows.filter((r) => r.id !== row.id && r.kind === row.kind && r.title.trim().replace(/\s+/g, " ").toLowerCase() === norm);
  };

  const openDetail = (row: ReqRow) => {
    setSelected(row);
    setAdminNote(row.admin_note ?? "");
  };

  const saveStatus = async (status: ReqStatus) => {
    if (!supabase || !selected || !canWrite) return;
    setBusy(true);
    const { error: err } = await supabase.from("content_requests").update({ status, admin_note: adminNote.trim() || null }).eq("id", selected.id);
    setBusy(false);
    if (err) return notify("ذخیره‌ی وضعیت ناموفق بود.", "error");
    setSelected({ ...selected, status, admin_note: adminNote.trim() || null });
    setRows((prev) => prev.map((r) => (r.id === selected.id ? { ...r, status, admin_note: adminNote.trim() || null } : r)));
    notify("وضعیت پیشنهاد به‌روزرسانی شد.");
  };

  const columns: Array<Column<ReqRow>> = [
    {
      key: "title", header: "عنوان درخواستی",
      render: (r) => (
        <button type="button" onClick={() => openDetail(r)} className="text-right font-bold text-ink hover:text-steel-deep">
          {r.title}
          <span className="block text-[11.5px] font-semibold text-fog">{new Date(r.created_at).toLocaleString("fa-IR", { dateStyle: "medium" })}</span>
        </button>
      ),
    },
    { key: "kind", header: "نوع", render: (r) => <span className="rounded-full bg-mist px-2.5 py-0.5 text-[11.5px] font-bold text-ink">{KIND_FA[r.kind] ?? r.kind}</span> },
    { key: "status", header: "وضعیت", render: (r) => <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold", STATUS_CLS[r.status])}>{r.status === "new" ? <Clock3 className="h-3 w-3" /> : r.status === "accepted" ? <CheckCircle2 className="h-3 w-3" /> : r.status === "rejected" ? <XCircle className="h-3 w-3" /> : null}{STATUS_FA[r.status]}</span> },
    { key: "user", header: "کاربر", render: (r) => <span dir="ltr" className="font-mono text-[11px] text-body">{r.user_id ? `${r.user_id.slice(0, 8)}…` : "—"}</span> },
  ];

  if (missing) {
    return (
      <div className="space-y-5">
        <PageHeader title="پیشنهادهای محتوا" description="پیشنهادهای ثبت‌شده‌ی کاربران برای آزمون، کتاب، مقاله و مجله‌ی جدید." />
        <Card className="p-6">
          <p className="flex items-start gap-2 text-[13.5px] leading-7 text-[#8a5a14]">
            <Clock3 className="mt-1 h-4 w-4 shrink-0" />
            جدول <code dir="ltr">content_requests</code> هنوز در پایگاه داده ساخته نشده است. فایل migration پیشنهادی در <code dir="ltr">supabase/proposed/</code> آماده است؛ پس از اجرای آن توسط مسئول پروژه، پیشنهادهای ثبت‌شده از دستیار همین‌جا نمایش داده می‌شوند.
          </p>
          <button type="button" onClick={() => void load()} className="ds-btn ds-btn--secondary ds-btn--sm mt-4">
            <RefreshCw className="h-4 w-4" />بررسی دوباره
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="پیشنهادهای محتوا"
        description="کاربر وقتی محتوای موردنظر را در سایت پیدا نکند، از طریق دستیار پیشنهاد ثبت می‌کند. هر پیشنهاد به حساب کاربر متصل است."
        actions={
          <button type="button" onClick={() => void load()} className="ds-btn ds-btn--secondary ds-btn--sm">
            <RefreshCw className="h-4 w-4" />به‌روزرسانی
          </button>
        }
      />
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap gap-2">
          <div className="search min-w-52 flex-1 !min-h-11">
            <Search className="h-4 w-4 shrink-0 text-fog" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در عنوان و توضیح…" aria-label="جست‌وجو در پیشنهادها" />
          </div>
          <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as "" | ReqKind)} className="input w-auto" aria-label="فیلتر نوع">
            <option value="">همه‌ی انواع</option>
            {(Object.keys(KIND_FA) as ReqKind[]).map((k) => <option key={k} value={k}>{KIND_FA[k]}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | ReqStatus)} className="input w-auto" aria-label="فیلتر وضعیت">
            <option value="">همه‌ی وضعیت‌ها</option>
            {(Object.keys(STATUS_FA) as ReqStatus[]).map((k) => <option key={k} value={k}>{STATUS_FA[k]}</option>)}
          </select>
        </div>
        {loading ? (
          <p className="flex items-center gap-2 py-8 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت پیشنهادها…</p>
        ) : error ? (
          <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[13.5px] font-semibold text-[#8f322d]">{error}</p>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl bg-[var(--c-soft)] px-4 py-10 text-center">
            <ClipboardList className="mx-auto mb-2 h-6 w-6 text-fog" />
            <p className="text-[14px] font-bold text-ink">پیشنهادی یافت نشد</p>
          </div>
        ) : (
          <DataTable columns={columns} rows={filtered} />
        )}
      </Card>

      <Sheet open={!!selected} onClose={() => setSelected(null)} title={selected ? `پیشنهاد: ${selected.title}` : ""} size="lg">
        {selected && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full bg-mist px-2.5 py-1 text-[12px] font-bold text-ink">{KIND_FA[selected.kind]}</span>
              <span className={cn("rounded-full px-2.5 py-1 text-[12px] font-bold", STATUS_CLS[selected.status])}>{STATUS_FA[selected.status]}</span>
              <span className="text-[12px] text-fog">{new Date(selected.created_at).toLocaleString("fa-IR", { dateStyle: "medium", timeStyle: "short" })}</span>
            </div>
            {selected.note && (
              <div className="rounded-2xl bg-white/80 p-3.5">
                <p className="mb-1 text-[12.5px] font-bold text-ink">توضیح کاربر</p>
                <p className="whitespace-pre-line text-[13.5px] leading-7 text-body">{selected.note}</p>
              </div>
            )}
            {selected.source_query && <p className="text-[12.5px] text-body">عبارت جست‌وجوشده: <strong className="text-ink">«{selected.source_query}»</strong></p>}
            {duplicatesOf(selected).length > 0 && (
              <p className="rounded-2xl bg-[#fdf6e8] px-3.5 py-2.5 text-[12.5px] font-semibold leading-6 text-[#8a5a14]">
                {duplicatesOf(selected).length.toLocaleString("fa-IR")} پیشنهاد مشابه با همین عنوان در همین نوع محتوا وجود دارد (احتمال تکراری بودن).
              </p>
            )}
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-bold text-ink">یادداشت داخلی (فقط برای تیم)</span>
              <textarea value={adminNote} onChange={(e) => setAdminNote(e.target.value)} rows={3} maxLength={1000} disabled={!canWrite} className="input" placeholder="نتیجه‌ی بررسی، دلیل رد/پذیرش…" />
            </label>
            <div className="flex flex-wrap gap-2">
              {(["reviewing", "accepted", "rejected"] as ReqStatus[]).map((st) => (
                <button key={st} type="button" onClick={() => void saveStatus(st)} disabled={!canWrite || busy || selected.status === st} className={st === "accepted" ? "ds-btn ds-btn--primary ds-btn--sm" : st === "rejected" ? "ds-btn ds-btn--danger ds-btn--sm" : "ds-btn ds-btn--secondary ds-btn--sm"}>
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {st === "reviewing" ? "در حال بررسی" : st === "accepted" ? "پذیرفته شد" : "رد شد"}
                </button>
              ))}
            </div>
            {!canWrite && <p className="text-[12px] text-body">برای تغییر وضعیت، مجوز «content.write» لازم است.</p>}
          </div>
        )}
      </Sheet>
    </div>
  );
}
