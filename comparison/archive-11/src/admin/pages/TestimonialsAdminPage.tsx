import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, Trash2, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { formatDate, accountKindLabel } from "../../lib/content";
import { Avatar, Stars } from "../../components/ui";
import { Button, Card, ConfirmDialog, PageHeader, StatusBadge, inputClass } from "../ui";
import { cn } from "../../utils/cn";

type Status = "pending" | "approved" | "rejected";
interface Row {
  id: string;
  display_name: string;
  body: string;
  rating: number | null;
  account_kind: string | null;
  avatar_url: string | null;
  status: Status;
  sort_order: number;
  created_at: string;
  published_at: string | null;
}

export function TestimonialsAdminPage() {
  const { can } = useAuth();
  const canWrite = can("content", "write");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [q, setQ] = useState("");
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("testimonials")
      .select("id,display_name,body,rating,account_kind,avatar_url,status,sort_order,created_at,published_at")
      .order("sort_order", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);
    if (err) {
      setError(/relation|does not exist|42P01/i.test(err.message) ? "جدول «testimonials» هنوز اعمال نشده است؛ فایل supabase/migrations/20261201000000_landing_redesign.sql را اجرا کنید." : "دریافت نظرات ناموفق بود." + (can("content", "read") ? "" : " (مجوز content.read لازم است)"));
      setRows([]);
    } else setRows((data ?? []) as Row[]);
    setLoading(false);
  }, [can]);

  useEffect(() => {
    void load();
  }, [load]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (filter === "all" || r.status === filter) && (!needle || r.display_name.toLowerCase().includes(needle) || r.body.toLowerCase().includes(needle)));
  }, [rows, filter, q]);

  const patch = async (row: Row, p: Partial<Row>, label: string) => {
    if (!supabase) return;
    setBusyId(row.id);
    setNote(null);
    const { error } = await supabase.from("testimonials").update(p).eq("id", row.id);
    setBusyId(null);
    if (error) {
      setNote(/row-level|42501|permission/i.test(error.message) ? "مجوز «content.write» ندارید." : "عملیات ناموفق بود.");
      return;
    }
    setNote(`${label} — «${row.display_name}»`);
    void load();
  };

  const swapOrder = async (a: Row, b: Row) => {
    if (!supabase) return;
    setBusyId(a.id);
    await supabase.from("testimonials").update({ sort_order: b.sort_order }).eq("id", a.id);
    await supabase.from("testimonials").update({ sort_order: a.sort_order }).eq("id", b.id);
    setBusyId(null);
    void load();
  };

  const remove = async () => {
    if (!toDelete || !supabase) return;
    setBusyId(toDelete.id);
    const { error } = await supabase.from("testimonials").delete().eq("id", toDelete.id);
    setBusyId(null);
    setToDelete(null);
    setNote(error ? (/row-level|42501|permission/i.test(error.message) ? "مجوز «content.write» ندارید." : "حذف ناموفق بود.") : "نظر حذف شد.");
    void load();
  };

  const counts = { all: rows.length, pending: rows.filter((r) => r.status === "pending").length, approved: rows.filter((r) => r.status === "approved").length, rejected: rows.filter((r) => r.status === "rejected").length };

  return (
    <div>
      <PageHeader title="نظرات کاربران" description="نظرات ثبت‌شده را بررسی کنید؛ فقط نظرات «تأییدشده» در سایت نمایش داده می‌شوند. ترتیب نمایش با دکمه‌های بالا/پایین تعیین می‌شود." breadcrumb={["پنل مدیریت", "نظرات کاربران"]} actions={<Button variant="secondary" onClick={() => void load()}>بارگذاری مجدد</Button>} />
      {note && <div role="status" className="mb-4 rounded-xl bg-[#e5f4ef] px-4 py-3 text-[13px] font-bold text-success">{note}</div>}
      {!canWrite && <div className="mb-4 rounded-xl bg-[#fdf1df] px-4 py-3 text-[12.5px] font-bold text-warn">برای تغییر وضعیت یا حذف، به مجوز «content.write» نیاز دارید.</div>}

      <Card className="mb-4 flex flex-wrap items-center gap-2 p-3">
        {(["all", "pending", "approved", "rejected"] as const).map((s) => (
          <button key={s} type="button" onClick={() => setFilter(s)} className={cn("min-h-9 rounded-xl border px-3 text-[12.5px] font-bold", filter === s ? "border-[var(--c-primary)] bg-[var(--c-primary)] text-white" : "border-[var(--c-line)] bg-white text-body")}>
            {{ all: "همه", pending: "در انتظار بررسی", approved: "منتشرشده", rejected: "ردشده" }[s]} ({counts[s].toLocaleString("fa-IR")})
          </button>
        ))}
        <input className={cn(inputClass, "ms-auto sm:w-64")} placeholder="جست‌وجو در نام یا متن…" value={q} onChange={(e) => setQ(e.target.value)} />
      </Card>

      {loading ? (
        <div className="adm-skeleton h-64 rounded-3xl" />
      ) : error ? (
        <Card className="p-6 text-center text-[13px] text-danger">{error}</Card>
      ) : list.length === 0 ? (
        <Card className="p-10 text-center text-[13.5px] text-body">{rows.length === 0 ? "هنوز نظری ثبت نشده است. نظرات کاربران پس از ثبت در صفحه‌ی «نظرات» اینجا برای بررسی ظاهر می‌شوند." : "موردی با این فیلتر پیدا نشد."}</Card>
      ) : (
        <ul className="space-y-3">
          {list.map((r, i) => (
            <li key={r.id} className={cn("lcard p-4", r.status === "pending" && "border-[#f3d9a8]")}>
              <div className="flex flex-wrap items-start gap-4">
                <Avatar src={r.avatar_url} name={r.display_name} className="h-12 w-12 text-[16px]" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[14.5px] font-extrabold text-ink">{r.display_name}</p>
                    {r.account_kind && <span className="rounded-full bg-[var(--c-soft)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--c-primary-deep)]">{accountKindLabel(r.account_kind)}</span>}
                    <Stars value={r.rating} />
                    <StatusBadge status={r.status} className="ms-auto" />
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[14px] leading-7 text-body">{r.body}</p>
                  <p className="mt-2 text-[11.5px] text-fog">ثبت: {formatDate(r.created_at, true)}{r.published_at ? ` · انتشار: ${formatDate(r.published_at)}` : ""}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {r.status !== "approved" && (
                    <Button size="sm" onClick={() => void patch(r, { status: "approved", published_at: new Date().toISOString(), sort_order: (rows.find((x) => x.status === "approved")?.sort_order ?? 100) + 1 }, "منتشر شد")} loading={busyId === r.id} disabled={!canWrite}>
                      <Check className="h-4 w-4" /> تأیید و انتشار
                    </Button>
                  )}
                  {r.status !== "rejected" && (
                    <Button size="sm" variant="secondary" onClick={() => void patch(r, { status: "rejected" }, "رد شد")} loading={busyId === r.id} disabled={!canWrite}>
                      <X className="h-4 w-4" /> رد / عدم انتشار
                    </Button>
                  )}
                  {r.status === "approved" && (
                    <>
                      <button type="button" aria-label="بالا" disabled={!canWrite || i === 0} onClick={() => void swapOrder(r, list[i - 1])} className="rounded-lg border border-[var(--c-line)] bg-white p-2 text-body disabled:opacity-40">
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label="پایین" disabled={!canWrite || i === list.length - 1} onClick={() => void swapOrder(r, list[i + 1])} className="rounded-lg border border-[var(--c-line)] bg-white p-2 text-body disabled:opacity-40">
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  <button type="button" aria-label="حذف" disabled={!canWrite} onClick={() => setToDelete(r)} className="rounded-lg border border-[var(--c-line)] bg-white p-2 text-danger disabled:opacity-40">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog open={Boolean(toDelete)} title="حذف نظر" description={`نظر «${toDelete?.display_name ?? ""}» برای همیشه حذف می‌شود. ادامه می‌دهید؟`} confirmLabel="حذف" dangerous busy={busyId === toDelete?.id} onCancel={() => setToDelete(null)} onConfirm={() => void remove()} />
    </div>
  );
}
