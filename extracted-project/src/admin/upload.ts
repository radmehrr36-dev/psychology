import { supabase } from "../lib/supabase";
import { uploadFile } from "../media/upload";

export const BUCKET = "site-media";
const MAX = 5 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"];

/**
 * آپلود تصویر عمومی در bucket موجود «site-media» (نیازمند مجوز media.write).
 * از زیرساخت مشترک src/media/upload.ts استفاده می‌کند: اعتبارسنجی، بهینه‌سازی، تلاش مجدد و جلوگیری از تکرار.
 */
export async function uploadImage(file: File, folder: string, onProgress?: (percent: number) => void): Promise<{ url: string; error: string | null }> {
  if (!supabase) return { url: "", error: "اتصال به پایگاه داده پیکربندی نشده است." };
  const res = await uploadFile(file, { bucket: BUCKET, folder, allowed: ALLOWED, maxBytes: MAX, onProgress });
  if (!res.ok || !res.publicUrl || !res.path) {
    return { url: "", error: res.message ? `${res.message} می‌توانید نشانی تصویر را مستقیماً هم وارد کنید.` : "آپلود ناموفق بود." };
  }
  if (!res.duplicate) {
    // ثبت در کتابخانه‌ی رسانه (اختیاری؛ خطا مسیر آپلود را نمی‌شکند)
    await supabase
      .from("media")
      .insert({ bucket: BUCKET, storage_path: res.path, public_url: res.publicUrl, title: file.name, alt_text: null, mime_type: res.mime ?? file.type, kind: "image", size_bytes: res.size ?? file.size, width: res.width ?? null, height: res.height ?? null, is_public: true })
      .then(() => undefined, () => undefined);
  }
  return { url: res.publicUrl, error: null };
}
