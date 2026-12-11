import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ImagePlus, Loader2, Upload } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { AUTH_ARTWORK_KEY, DEFAULT_ARTWORK } from "../../auth/AuthLayout";
import { uploadFile } from "../../media/upload";
import { SmartImage } from "../../design/ui";
import { Card, useToast } from "../ui";
import { cn } from "../../utils/cn";

const BUCKET = "site-media";
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_SIZE = 5 * 1024 * 1024;

interface MediaItem {
  id: string;
  public_url: string | null;
  title: string | null;
  storage_path: string;
}

/**
 * تصویر پنل ورود/ثبت‌نام: انتخاب از کتابخانه‌ی رسانه یا بارگذاری تصویر جدید.
 * در site_settings (کلید auth.artwork) ذخیره می‌شود و بلافاصله در صفحات Login/Register اعمال می‌شود.
 */
export function AuthArtworkCard() {
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can("settings", "write");
  const [current, setCurrent] = useState(DEFAULT_ARTWORK);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [art, media] = await Promise.all([
      supabase.from("site_settings").select("value").eq("key", AUTH_ARTWORK_KEY).maybeSingle(),
      supabase.from("media").select("id,public_url,title,storage_path").eq("bucket", BUCKET).eq("kind", "image").eq("is_public", true).order("created_at", { ascending: false }).limit(24),
    ]);
    const v = (art.data?.value ?? {}) as Record<string, unknown>;
    if (typeof v.image_url === "string" && v.image_url.trim()) setCurrent(v.image_url.trim());
    if (!media.error) setItems((media.data ?? []) as MediaItem[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (url: string) => {
    if (!supabase || !canWrite) return;
    setBusy(true);
    const { error } = await supabase.from("site_settings").upsert({ key: AUTH_ARTWORK_KEY, value: { image_url: url }, is_public: true }, { onConflict: "key" });
    setBusy(false);
    if (error) return notify(/row-level|42501|permission/i.test(error.message) ? "مجوز «settings.write» ندارید." : "ذخیره‌ی تصویر ناموفق بود.", "error");
    setCurrent(url);
    notify("تصویر صفحه‌ی ورود به‌روزرسانی شد و بلافاصله اعمال می‌شود.");
  };

  const upload = async (file: File) => {
    if (!supabase) return;
    setUploading(true);
    setProgress(0);
    const up = await uploadFile(file, { bucket: BUCKET, folder: `uploads/${new Date().getFullYear()}`, allowed: ALLOWED, maxBytes: MAX_SIZE, onProgress: setProgress });
    if (!up.ok || !up.publicUrl || !up.path) {
      setUploading(false);
      setProgress(null);
      return notify(up.message ?? "بارگذاری ناموفق بود.", "error");
    }
    if (!up.duplicate) {
      await supabase.from("media").insert({ bucket: BUCKET, storage_path: up.path, public_url: up.publicUrl, title: file.name, mime_type: up.mime ?? file.type, kind: "image", size_bytes: up.size ?? file.size, width: up.width ?? null, height: up.height ?? null, is_public: true }).then(() => undefined, () => undefined);
    }
    setUploading(false);
    setProgress(null);
    await load();
    await save(up.publicUrl);
  };

  return (
    <Card className="p-5">
      <h2 className="text-[15.5px] font-extrabold text-ink">تصویر صفحه‌ی ورود و ثبت‌نام</h2>
      <p className="mt-1 text-[12.5px] leading-6 text-body">از کتابخانه انتخاب کنید یا تصویر جدید بارگذاری کنید. تصویر هنری مرتبط با روان‌شناسی و آرامش مناسب است. تغییر بلافاصله در صفحات ورود و ثبت‌نام اعمال می‌شود.</p>
      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت…</p>
      ) : (
        <div className="mt-3 grid gap-4 lg:grid-cols-[16rem_1fr]">
          <div>
            <p className="mb-1.5 text-[12.5px] font-bold text-ink">تصویر فعلی</p>
            <SmartImage src={current} alt="تصویر فعلی صفحه ورود" className="aspect-[4/5] rounded-2xl border border-[var(--c-line)]" />
            {current !== DEFAULT_ARTWORK && canWrite && (
              <button type="button" onClick={() => void save(DEFAULT_ARTWORK)} disabled={busy} className="ds-btn ds-btn--ghost ds-btn--sm mt-2">
                بازگشت به تصویر پیش‌فرض
              </button>
            )}
          </div>
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] font-bold text-ink">کتابخانه‌ی رسانه</p>
              {canWrite && (
                <>
                  <input ref={fileRef} type="file" accept={ALLOWED.join(",")} className="hidden" aria-label="بارگذاری تصویر جدید" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || busy} className="ds-btn ds-btn--secondary ds-btn--sm">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    بارگذاری تصویر جدید
                  </button>
                </>
              )}
            </div>
            {uploading && progress !== null && (
              <div className="mb-2" role="status">
                <div className="h-2 overflow-hidden rounded-full bg-steel/10" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="پیشرفت بارگذاری">
                  <div className="h-full rounded-full bg-steel transition-[width] duration-200" style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}
            {items.length === 0 ? (
              <p className="rounded-2xl bg-[var(--c-soft)] px-4 py-4 text-center text-[12.5px] text-body">تصویری در کتابخانه نیست؛ تصویر جدید بارگذاری کنید.</p>
            ) : (
              <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {items.map((m) =>
                  m.public_url ? (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => void save(m.public_url!)}
                        disabled={!canWrite || busy}
                        aria-pressed={current === m.public_url}
                        title={m.title ?? ""}
                        className={cn("relative block w-full overflow-hidden rounded-xl border-2 transition-all", current === m.public_url ? "border-steel shadow-chip" : "border-transparent hover:border-[var(--c-line-strong)]")}
                      >
                        <SmartImage src={m.public_url} alt={m.title ?? "تصویر کتابخانه"} className="aspect-square" />
                        {current === m.public_url && <CheckCircle2 className="absolute right-1.5 top-1.5 h-5 w-5 rounded-full bg-white text-steel" aria-hidden="true" />}
                      </button>
                    </li>
                  ) : null
                )}
              </ul>
            )}
            {!canWrite && <p className="mt-2 text-[12px] text-body">برای تغییر تصویر، مجوز «settings.write» لازم است.</p>}
          </div>
        </div>
      )}
      <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-fog"><ImagePlus className="h-3.5 w-3.5" />تصاویر با lazy loading و fallback نمایش داده می‌شوند؛ اگر تصویری بارگذاری نشود، طراحی پنل خراب نمی‌شود.</p>
    </Card>
  );
}
