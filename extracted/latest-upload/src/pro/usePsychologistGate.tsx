import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock3, ShieldAlert } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import type { PsychologistRow } from "../lib/types";
import { ProCard, ProSpinner } from "./ui";

export function usePsychologistProfile() {
  const { session } = useAuth();
  const [row, setRow] = useState<PsychologistRow | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!supabase || !session) return;
    setLoading(true);
    const { data } = await supabase.from("psychologists").select("*").eq("user_id", session.user.id).maybeSingle();
    setRow((data as PsychologistRow | null) ?? null);
    setLoading(false);
  }, [session]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { row, loading, reload };
}

export function PsychologistGateNotice({ row, loading }: { row: PsychologistRow | null; loading: boolean }) {
  if (loading) return <ProSpinner label="بررسی وضعیت حرفه‌ای متخصص…" />;
  if (!row) {
    return (
      <ProCard className="mx-auto max-w-xl text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2f7d77]/12 text-[#2f7d77]">
          <Clock3 className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-semibold text-ink">پروفایل حرفه‌ای شما هنوز فعال نشده است</h2>
        <p className="mt-2 text-[14.5px] leading-7 text-body">
          برای دسترسی به پرونده‌ی مراجعان، طراحی مسیر بهبود، نوبت‌دهی و گفت‌وگو، ابتدا درخواست همکاری و مدارک حرفه‌ای خود را ثبت کنید تا تیم آریاسازه آن را تأیید کند.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link to="/pro/apply" className="btn-primary bg-[#2f7d77] hover:bg-[#246661]">تکمیل درخواست همکاری</Link>
        </div>
      </ProCard>
    );
  }
  if (row.verification_status !== "verified") {
    return (
      <ProCard className="mx-auto max-w-xl text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fdf3e0] text-[#8a5a14]">
          <ShieldAlert className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-semibold text-ink">مدارک حرفه‌ای شما هنوز تأیید نهایی نشده است</h2>
        <p className="mt-2 text-[14.5px] leading-7 text-body">
          امکانات بالینی و مدیریت مراجعان تنها پس از تأیید صلاحیت حرفه‌ای فعال می‌شوند. وضعیت فعلی پرونده‌ی شما در بخش درخواست همکاری قابل پیگیری است.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link to="/pro/apply" className="btn-primary bg-[#2f7d77] hover:bg-[#246661]">مشاهده‌ی وضعیت بررسی</Link>
          <Link to="/pro/profile" className="btn-secondary">پروفایل حرفه‌ای</Link>
        </div>
      </ProCard>
    );
  }
  return null;
}
