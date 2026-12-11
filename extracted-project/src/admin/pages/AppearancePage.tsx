import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Eye, Loader2, Play, RotateCcw, Save, Send, Sparkles } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import {
  RADIUS_RANGE, SPEED_RANGE, TOKENS_KEY, contrastIssues, defaultTokens, sanitizeTokens, useDesignTokens, type DesignTokens, type StoredTokens,
} from "../../lib/tokens";
import { AppLoader, DsButton } from "../../design/ui";
import { Card, PageHeader, useToast } from "../ui";
import { AuthArtworkCard } from "./AuthArtworkCard";
import { cn } from "../../utils/cn";

/**
 * تنظیمات ظاهر، حرکت و لودینگ — مستقیماً به Design System متصل است:
 * هر مقدار به یک متغیر CSS یا data-attribute روی <html> تبدیل می‌شود (src/lib/tokens.tsx → applyTokens)
 * و در همه‌ی پنل‌ها، دستیار و اجزای مشترک اعمال می‌شود. همان ردیف site_settings («design.tokens»)
 * و همان ساختار {published, draft} تب «ظاهر» مدیریت صفحه‌ی اصلی استفاده می‌شود؛ جدول یا ستون جدیدی لازم نیست.
 * محافظ‌ها: بازه‌های استاندارد، حداقل تضاد رنگ (WCAG) و اولویت همیشگی «کاهش حرکت» سیستم‌عامل کاربر.
 */
function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className={cn("chip !min-h-10 text-[13px]", value === o.value && "is-active")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-white/80 px-4 py-3">
      <span>
        <span className="block text-[13.5px] font-bold text-ink">{label}</span>
        {hint && <span className="block text-[12px] text-body">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" />
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-[15.5px] font-extrabold text-ink">{title}</h2>
      <div className="space-y-3">{children}</div>
    </Card>
  );
}

const COLORS: Array<{ key: "primary" | "primaryDeep" | "accent" | "ink" | "body" | "bg" | "surface"; label: string }> = [
  { key: "primary", label: "رنگ اصلی" },
  { key: "primaryDeep", label: "رنگ اصلی تیره (دکمه‌ها)" },
  { key: "accent", label: "رنگ تأکیدی" },
  { key: "ink", label: "متن اصلی" },
  { key: "body", label: "متن فرعی" },
  { key: "bg", label: "پس‌زمینه" },
  { key: "surface", label: "سطح کارت‌ها" },
];

export function AppearancePage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const { setLivePreview, reload } = useDesignTokens();
  const canWrite = can("settings", "write");
  const [published, setPublished] = useState<DesignTokens>(defaultTokens);
  const [draft, setDraft] = useState<DesignTokens>(defaultTokens);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "publish" | null>(null);
  const [live, setLive] = useState(true);
  const [replay, setReplay] = useState(0);
  const [loaderDemo, setLoaderDemo] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.from("site_settings").select("value").eq("key", TOKENS_KEY).maybeSingle();
    if (error) {
      setLoadError(/permission|row-level/i.test(error.message) ? "مجوز مشاهده‌ی تنظیمات را ندارید." : "دریافت تنظیمات ظاهری ناموفق بود.");
      setLoading(false);
      return;
    }
    const stored = (data?.value ?? {}) as StoredTokens;
    const pub = sanitizeTokens(stored.published ?? data?.value ?? defaultTokens);
    setPublished(pub);
    setDraft(sanitizeTokens(stored.draft ?? stored.published ?? data?.value ?? defaultTokens));
    setLoadError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // پیش‌نمایش زنده فقط در همین مرورگر؛ با خروج از صفحه به مقدار منتشرشده برمی‌گردد
  useEffect(() => {
    setLivePreview(live ? draft : null);
  }, [draft, live, setLivePreview]);
  useEffect(() => () => setLivePreview(null), [setLivePreview]);

  useEffect(() => {
    if (!loaderDemo) return;
    const t = window.setTimeout(() => setLoaderDemo(false), 2200);
    return () => window.clearTimeout(t);
  }, [loaderDemo]);

  const issues = useMemo(() => contrastIssues(draft), [draft]);
  const dirty = JSON.stringify(sanitizeTokens(draft)) !== JSON.stringify(published);
  const set = <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async (publish: boolean) => {
    if (!supabase) return;
    if (issues.length > 0) return notify("ابتدا مشکل تضاد رنگ‌ها را برطرف کنید؛ خوانایی سایت نباید کاهش یابد.", "error");
    const clean = sanitizeTokens(draft);
    setBusy(publish ? "publish" : "draft");
    const value: StoredTokens = { published: publish ? clean : published, draft: clean };
    const { error } = await supabase.from("site_settings").upsert({ key: TOKENS_KEY, value, is_public: true }, { onConflict: "key" });
    setBusy(null);
    if (error) return notify(/row-level|42501|permission/i.test(error.message) ? "مجوز «settings.write» ندارید." : "ذخیره‌ی تنظیمات ناموفق بود.", "error");
    setDraft(clean);
    if (publish) {
      setPublished(clean);
      await reload();
    }
    notify(publish ? "تنظیمات ظاهر و حرکت منتشر شد و در کل سایت اعمال می‌شود." : "پیش‌نویس ذخیره شد (پیش‌نمایش برای مدیران با ?preview=1).");
  };

  if (loading) return <div className="flex items-center gap-2 py-10 text-body"><Loader2 className="h-5 w-5 animate-spin" />دریافت تنظیمات ظاهری…</div>;
  if (loadError) return <Card className="p-6 text-[14px] font-semibold text-[#8f322d]">{loadError}</Card>;

  return (
    <div className="space-y-5">
      <PageHeader
        title="ظاهر، حرکت و لودینگ"
        description="این تنظیمات به Design System مشترک متصل‌اند و در پنل کاربر، متخصص، پشتیبانی، مدیریت و دستیار اعمال می‌شوند. رنگ‌ها و تصویر پس‌زمینه‌ی لندینگ همچنان از «مدیریت صفحه‌ی اصلی ← ظاهر» هم قابل ویرایش‌اند (همان منبع داده)."
        actions={
          <>
            <label className="flex items-center gap-2 text-[13px] font-bold text-ink">
              <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="h-4 w-4" />
              <Eye className="h-4 w-4" aria-hidden="true" />
              پیش‌نمایش زنده
            </label>
            <DsButton variant="ghost" size="sm" onClick={() => setDraft({ ...defaultTokens, backgroundImage: draft.backgroundImage })} title="بازگشت به مقادیر پیش‌فرض (ذخیره نمی‌شود تا تأیید کنید)">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              پیش‌فرض
            </DsButton>
            <DsButton variant="secondary" size="sm" loading={busy === "draft"} disabled={!canWrite || busy !== null} onClick={() => void save(false)}>
              <Save className="h-4 w-4" aria-hidden="true" />
              ذخیره‌ی پیش‌نویس
            </DsButton>
            <DsButton size="sm" loading={busy === "publish"} disabled={!canWrite || busy !== null || !dirty} onClick={() => void save(true)}>
              <Send className="h-4 w-4" aria-hidden="true" />
              انتشار
            </DsButton>
          </>
        }
      />

      {!canWrite && <p className="rounded-2xl bg-[#fdf6e8] px-4 py-3 text-[13px] font-semibold text-[#8a5a14]">شما فقط مجوز مشاهده دارید؛ برای ذخیره، مجوز «settings.write» لازم است.</p>}
      {issues.length > 0 && (
        <div role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[13px] leading-7 text-[#8f322d]">
          <p className="flex items-center gap-2 font-extrabold"><AlertTriangle className="h-4 w-4" aria-hidden="true" />این ترکیب رنگ خوانایی را کاهش می‌دهد و قابل ذخیره نیست:</p>
          <ul className="mt-1 list-inside list-disc">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Group title="حرکت و انیمیشن">
          <div>
            <p className="mb-1.5 text-[13px] font-bold text-ink">شدت انیمیشن‌ها</p>
            <Segmented label="شدت انیمیشن" value={draft.motionLevel} onChange={(v) => set("motionLevel", v)} options={[{ value: "full", label: "کامل" }, { value: "subtle", label: "ملایم" }, { value: "off", label: "خاموش" }]} />
          </div>
          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-[13px] font-bold text-ink">
              سرعت انیمیشن‌ها
              <span className="text-body">{draft.motionSpeed < 0.95 ? "آرام‌تر" : draft.motionSpeed > 1.05 ? "سریع‌تر" : "عادی"} · ×{draft.motionSpeed.toLocaleString("fa-IR")}</span>
            </span>
            <input type="range" min={SPEED_RANGE.min} max={SPEED_RANGE.max} step={0.05} value={draft.motionSpeed} onChange={(e) => set("motionSpeed", Number(e.target.value))} className="w-full" aria-label="سرعت انیمیشن" />
          </label>
          <Toggle checked={draft.pageTransitions} onChange={(v) => set("pageTransitions", v)} label="انیمیشن ورود صفحات" hint="ظاهرشدن نرم و پلکانی بخش‌ها هنگام جابه‌جایی بین صفحات" />
          <Toggle checked={draft.scrollReveal} onChange={(v) => set("scrollReveal", v)} label="ظهور تدریجی هنگام اسکرول" hint="هر بخش فقط یک‌بار و هنگام رسیدن به آن ظاهر می‌شود" />
          <Toggle checked={draft.hoverLift} onChange={(v) => set("hoverLift", v)} label="بالاآمدن کارت‌های قابل کلیک" hint="افکت غیرضروری؛ در دستگاه‌های لمسی اثری ندارد" />
          <p className="rounded-2xl bg-[var(--c-soft)] px-4 py-2.5 text-[12px] leading-6 text-body">اگر کاربر در سیستم‌عامل خود «کاهش حرکت» را فعال کرده باشد، انیمیشن‌ها برای او مستقل از این تنظیمات خاموش می‌مانند.</p>
        </Group>

        <Group title="شکل و گردی گوشه‌ها">
          <div>
            <p className="mb-1.5 text-[13px] font-bold text-ink">شکل دکمه‌ها و چیپ‌ها</p>
            <Segmented label="شکل دکمه‌ها" value={draft.controlShape} onChange={(v) => set("controlShape", v)} options={[{ value: "pill", label: "کپسولی" }, { value: "rounded", label: "گوشه‌گرد" }]} />
          </div>
          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-[13px] font-bold text-ink">
              گردی پایه‌ی کارت‌ها و فیلدها
              <span className="text-body">{draft.radius.toLocaleString("fa-IR")} پیکسل</span>
            </span>
            <input type="range" min={RADIUS_RANGE.min} max={RADIUS_RANGE.max} step={1} value={draft.radius} onChange={(e) => set("radius", Number(e.target.value))} className="w-full" aria-label="گردی گوشه‌ها" />
            <span className="mt-1 block text-[12px] text-body">محدوده‌ی استاندارد: {RADIUS_RANGE.min.toLocaleString("fa-IR")} تا {RADIUS_RANGE.max.toLocaleString("fa-IR")} پیکسل</span>
          </label>
        </Group>

        <Group title="رنگ‌ها">
          <div className="grid gap-2 sm:grid-cols-2">
            {COLORS.map((c) => (
              <label key={c.key} className="flex items-center justify-between gap-2 rounded-2xl bg-white/80 px-3.5 py-2.5 text-[13px] font-bold text-ink">
                {c.label}
                <span className="flex items-center gap-2">
                  <span dir="ltr" className="font-mono text-[11.5px] text-body">{draft[c.key]}</span>
                  <input type="color" value={draft[c.key]} onChange={(e) => set(c.key, e.target.value)} className="h-8 w-10 cursor-pointer rounded-lg border border-[var(--c-line)] bg-transparent p-0.5" aria-label={c.label} />
                </span>
              </label>
            ))}
          </div>
          <p className="text-[12px] leading-6 text-body">حداقل تضاد متن و پس‌زمینه (WCAG) به‌صورت خودکار کنترل می‌شود؛ ترکیب ناخوانا ذخیره نمی‌شود.</p>
        </Group>

        <Group title="لودینگ">
          <div>
            <p className="mb-1.5 text-[13px] font-bold text-ink">سبک لودینگ ورود</p>
            <Segmented label="سبک لودینگ" value={draft.loaderStyle} onChange={(v) => set("loaderStyle", v)} options={[{ value: "brand", label: "برند (آسمان و ابر)" }, { value: "minimal", label: "ساده" }]} />
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-bold text-ink">متن لودینگ</span>
            <input value={draft.loaderText} onChange={(e) => set("loaderText", e.target.value)} maxLength={80} className="input" />
          </label>
          <DsButton variant="secondary" size="sm" onClick={() => setLoaderDemo(true)}>
            <Play className="h-4 w-4" aria-hidden="true" />
            نمایش لودینگ
          </DsButton>
          <p className="text-[12px] leading-6 text-body">لودینگ تمام‌صفحه فقط برای بارگذاری اولیه و بررسی حساب استفاده می‌شود؛ بارگذاری‌های کوتاه با Skeleton موضعی نمایش داده می‌شوند.</p>
        </Group>
      </div>

      <AuthArtworkCard />

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-extrabold text-ink">پیش‌نمایش اجزای مشترک</h2>
          <DsButton variant="ghost" size="sm" onClick={() => setReplay((n) => n + 1)}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            پخش دوباره‌ی انیمیشن ورود
          </DsButton>
        </div>
        <div key={replay} className="ds-page grid gap-3 md:grid-cols-3">
          <div className="ds-card p-4">
            <p className="text-[14px] font-extrabold text-ink">کارت نمونه</p>
            <p className="mt-1 text-[13px] leading-6 text-body">متن فرعی روی سطح کارت برای بررسی خوانایی.</p>
          </div>
          <div className="ds-card flex flex-wrap items-center gap-2 p-4">
            <DsButton size="sm">دکمه‌ی اصلی</DsButton>
            <DsButton size="sm" variant="secondary">ثانویه</DsButton>
            <DsButton size="sm" variant="danger">خطر</DsButton>
            <span className="chip !min-h-9 text-[12.5px]">چیپ</span>
          </div>
          <div className="ds-card space-y-2 p-4">
            <input className="input" placeholder="فیلد ورودی" aria-label="فیلد نمونه" />
            <div className="ds-skeleton h-3 w-2/3" />
          </div>
        </div>
      </Card>

      {loaderDemo && <AppLoader label={draft.loaderText} />}
    </div>
  );
}
