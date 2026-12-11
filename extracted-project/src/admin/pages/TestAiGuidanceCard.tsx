import { useCallback, useEffect, useState } from "react";
import { Loader2, Save, Sparkles } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { Button, Card, inputClass, useToast } from "../ui";

/**
 * دستورالعمل تفسیری اختصاصی همین آزمون برای «تفسیر تخصصی با هوش مصنوعی».
 * در ستون tests.ai_guidance ذخیره می‌شود (Migration پیشنهادی: supabase/proposed/...). اگر ستون هنوز ساخته نشده باشد،
 * این کارت فقط وضعیت را اعلام می‌کند و تفسیر AI از مشخصات و بازه‌های استاندارد همین آزمون استفاده می‌کند.
 */
interface Form {
  measures: string;
  not_measures: string;
  scoring_notes: string;
  forbidden_claims: string;
  allowed_exercises: string;
  referral_criteria: string;
}
const EMPTY: Form = { measures: "", not_measures: "", scoring_notes: "", forbidden_claims: "", allowed_exercises: "", referral_criteria: "" };
const FIELDS: Array<{ key: keyof Form; label: string; hint: string; rows: number }> = [
  { key: "measures", label: "این آزمون چه چیزی را می‌سنجد؟", hint: "سازه و بازه‌ی زمانی مورد سنجش", rows: 2 },
  { key: "not_measures", label: "چه چیزی را نمی‌تواند مشخص کند؟", hint: "مثلاً: وجود یا نبود اختلال را تشخیص نمی‌دهد", rows: 2 },
  { key: "scoring_notes", label: "نکات تفسیر نمره", hint: "جهت نمره، نمره‌گذاری معکوس، معنای ابعاد", rows: 2 },
  { key: "forbidden_claims", label: "ادعاهای غیرمجاز (هر خط یک مورد)", hint: "مواردی که مدل هرگز نباید درباره‌ی این آزمون بگوید", rows: 3 },
  { key: "allowed_exercises", label: "تمرین‌های قابل پیشنهاد (هر خط یک مورد)", hint: "فقط تمرین‌های تأییدشده برای این آزمون", rows: 3 },
  { key: "referral_criteria", label: "چه زمانی کاربر باید به متخصص ارجاع داده شود؟", hint: "معیار روشن ارجاع", rows: 2 },
];
const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12);

export function TestAiGuidanceCard({ testId }: { testId: string }) {
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can("tests", "write");
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !testId) return;
    const { data, error } = await supabase.from("tests").select("*").eq("id", testId).maybeSingle();
    const row = (data ?? null) as Record<string, unknown> | null;
    if (error || !row) {
      setLoading(false);
      return;
    }
    setAvailable("ai_guidance" in row);
    const g = (row.ai_guidance && typeof row.ai_guidance === "object" ? row.ai_guidance : {}) as Record<string, unknown>;
    const s = (k: string) => (typeof g[k] === "string" ? (g[k] as string) : "");
    const l = (k: string) => (Array.isArray(g[k]) ? (g[k] as unknown[]).filter((x) => typeof x === "string").join("\n") : "");
    setForm({ measures: s("measures"), not_measures: s("not_measures"), scoring_notes: s("scoring_notes"), forbidden_claims: l("forbidden_claims"), allowed_exercises: l("allowed_exercises"), referral_criteria: s("referral_criteria") });
    setLoading(false);
  }, [testId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!supabase) return;
    setSaving(true);
    const ai_guidance = {
      measures: form.measures.trim(),
      not_measures: form.not_measures.trim(),
      scoring_notes: form.scoring_notes.trim(),
      forbidden_claims: lines(form.forbidden_claims),
      allowed_exercises: lines(form.allowed_exercises),
      referral_criteria: form.referral_criteria.trim(),
    };
    const { error } = await supabase.from("tests").update({ ai_guidance }).eq("id", testId);
    setSaving(false);
    if (error) return notify(/row-level|permission|42501/i.test(error.message) ? "مجوز ویرایش این آزمون را ندارید." : "ذخیره‌ی دستورالعمل تفسیر ناموفق بود.", "error");
    notify("دستورالعمل تفسیر AI این آزمون ذخیره شد.");
  };

  return (
    <Card className="mt-5 p-5">
      <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
        <Sparkles className="h-4.5 w-4.5 text-steel" aria-hidden="true" />
        دستورالعمل تفسیر هوش مصنوعی (اختصاصی این آزمون)
      </h2>
      <p className="mt-1 text-[12.5px] leading-6 text-body">
        مدل فقط در این چارچوب، به‌همراه بازه‌های استاندارد همین نسخه، نتیجه را تفسیر می‌کند. ادعاهای عمومی ممنوع (تشخیص، دارو، پیش‌بینی قطعی) همیشه و مستقل از این فرم اعمال می‌شوند.
      </p>
      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت…</p>
      ) : !available ? (
        <p className="mt-3 rounded-2xl bg-[#fdf6e8] px-4 py-3 text-[12.5px] leading-7 text-[#8a5a14]">
          ستون <code dir="ltr">tests.ai_guidance</code> هنوز در پایگاه داده اضافه نشده است (Migration پیشنهادی در <code dir="ltr">supabase/proposed</code>). تا آن زمان تفسیر AI فقط از مشخصات، منبع علمی و بازه‌های استاندارد همین آزمون استفاده می‌کند.
        </p>
      ) : (
        <>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {FIELDS.map((f) => (
              <label key={f.key} className="block">
                <span className="mb-1 block text-[12.5px] font-bold text-ink">{f.label}</span>
                <textarea value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} rows={f.rows} maxLength={1200} disabled={!canWrite} className={`${inputClass} min-h-0 py-2 leading-7`} />
                <span className="mt-0.5 block text-[11.5px] text-body">{f.hint}</span>
              </label>
            ))}
          </div>
          <Button className="mt-3" onClick={() => void save()} loading={saving} disabled={!canWrite}>
            <Save className="h-4 w-4" />
            ذخیره‌ی دستورالعمل
          </Button>
        </>
      )}
    </Card>
  );
}
