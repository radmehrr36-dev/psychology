import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, EyeOff, Loader2, RefreshCw, Star } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Card, PageHeader, useToast } from "../ui";
import { cn } from "../../utils/cn";

/**
 * مدیریت نظرات جلسات (session_ratings). نظرات جدید به‌صورت پیش‌فرض منتشر نمی‌شوند؛
 * ادمین تأیید یا عدم نمایش عمومی را تعیین می‌کند. ستون وضعیت به‌صورت تطبیقی تشخیص داده می‌شود
 * (moderation_status / status / is_visible) تا با ساختار واقعی دیتابیس هماهنگ بماند.
 */
type Row = Record<string, unknown> & { id: string; rating: number; comment: string | null; created_at: string; psychologist_user_id?: string };

function visibility(r: Row): "approved" | "rejected" | "pending" {
  const st = (r.moderation_status ?? r.status) as string | undefined;
  if (st) return st === "approved" || st === "published" ? "approved" : st === "rejected" || st === "hidden" ? "rejected" : "pending";
  if (typeof r.is_visible === "boolean") return r.is_visible ? "approved" : "pending";
  return "pending";
}

export function SessionRatingsPage() {
  const { notify } = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error: err } = await supabase.from("session_ratings").select("*").order("created_at", { ascending: false }).limit(200);
    if (err) {
      setError(/permission|row-level/i.test(err.message) ? "مجوز مشاهده‌ی نظرات را ندارید." : "دریافت نظرات ناموفق بود.");
      setLoading(false);
      return;
    }
    const list = (data ?? []) as Row[];
    setRows(list);
    setError(null);
    const ids = [...new Set(list.map((r) => r.psychologist_user_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: ps } = await supabase.from("psychologists").select("user_id,display_name").in("user_id", ids);
      setNames(Object.fromEntries(((ps ?? []) as Array<{ user_id: string; display_name: string }>).map((p) => [p.user_id, p.display_name])));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (r: Row, approve: boolean) => {
    if (!supabase) return;
    setBusy(r.id);
    let patch: Record<string, unknown>;
    if ("moderation_status" in r) patch = { moderation_status: approve ? "approved" : "rejected" };
    else if ("status" in r) patch = { status: approve ? "approved" : "rejected" };
    else patch = { is_visible: approve };
    if ("is_visible" in r && !("is_visible" in patch)) patch.is_visible = approve;
    const { error: err } = await supabase.from("session_ratings").update(patch).eq("id", r.id);
    setBusy(null);
    if (err) return notify("به‌روزرسانی وضعیت نظر ناموفق بود.", "error");
    notify(approve ? "نظر برای نمایش عمومی تأیید شد." : "نظر از نمایش عمومی خارج شد.");
    await load();
  };

  const shown = rows.filter((r) => filter === "all" || visibility(r) === filter);

  return (
    <div className="space-y-5">
      <PageHeader title="نظرات و امتیاز جلسات" description="فقط نظراتی که به جلسه‌ی واقعی و تکمیل‌شده متصل‌اند ثبت می‌شوند. نظر جدید تا تأیید مدیر در صفحه‌ی عمومی متخصص نمایش داده نمی‌شود." />
      <div className="flex flex-wrap items-center gap-2">
        {(["pending", "approved", "rejected", "all"] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={cn("chip !min-h-10 text-[13px]", filter === f && "is-active")}>
            {f === "pending" ? "در انتظار بررسی" : f === "approved" ? "تأییدشده" : f === "rejected" ? "عدم نمایش" : "همه"}
          </button>
        ))}
        <button type="button" onClick={() => void load()} className="btn-secondary min-h-10 px-4 text-[13px]"><RefreshCw className="h-4 w-4" />به‌روزرسانی</button>
      </div>
      {loading ? (
        <p className="flex items-center gap-2 text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت نظرات…</p>
      ) : error ? (
        <Card className="p-5 text-[14px] text-[#8f322d]">{error}</Card>
      ) : shown.length === 0 ? (
        <Card className="p-8 text-center text-[14px] text-body">نظری در این بخش نیست.</Card>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => {
            const v = visibility(r);
            return (
              <Card key={r.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1 text-[14px] font-extrabold text-ink">
                      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn("h-4 w-4", n <= r.rating ? "fill-amber-400 text-amber-400" : "text-ink/20")} />)}
                      <span className="mr-2">{names[r.psychologist_user_id ?? ""] ?? "متخصص"}</span>
                    </p>
                    <p className="mt-0.5 text-[12px] text-fog">{new Date(r.created_at).toLocaleString("fa-IR")}</p>
                  </div>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-bold", v === "approved" ? "bg-[#e7f5f0] text-[#256b5e]" : v === "rejected" ? "bg-ink/8 text-body" : "bg-[#fdf3e0] text-[#8a5a14]")}>
                    {v === "approved" ? "منتشرشده" : v === "rejected" ? "عدم نمایش" : "در انتظار"}
                  </span>
                </div>
                {r.comment && <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-7 text-ink">{r.comment}</p>}
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={busy === r.id || v === "approved"} onClick={() => void setStatus(r, true)} className="btn-primary min-h-9 px-4 text-[12.5px] disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5" />تأیید و انتشار</button>
                  <button type="button" disabled={busy === r.id || v === "rejected"} onClick={() => void setStatus(r, false)} className="btn-secondary min-h-9 px-4 text-[12.5px] disabled:opacity-50"><EyeOff className="h-3.5 w-3.5" />عدم نمایش</button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
