import { supabase } from "../lib/supabase";

export const BUCKET = "site-media";
const MAX = 5 * 1024 * 1024;

/** آپلود تصویر عمومی در bucket موجود «site-media» (نیازمند مجوز media.write) */
export async function uploadImage(file: File, folder: string): Promise<{ url: string; error: string | null }> {
  if (!supabase) return { url: "", error: "اتصال به پایگاه داده پیکربندی نشده است." };
  if (!/^image\/(png|jpe?g|webp|avif|gif)$/.test(file.type)) return { url: "", error: "فقط فایل تصویری (PNG، JPG، WebP، AVIF) مجاز است." };
  if (file.size > MAX) return { url: "", error: "حجم فایل باید کمتر از ۵ مگابایت باشد." };
  const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace("jpeg", "jpg");
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { cacheControl: "3600", upsert: false });
  if (error) {
    const denied = /policy|row-level|42501|permission|bucket/i.test(error.message);
    return { url: "", error: denied ? "مجوز آپلود ندارید یا bucket «site-media» موجود نیست؛ می‌توانید نشانی تصویر را مستقیماً وارد کنید." : "آپلود ناموفق بود." };
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  // ثبت در کتابخانه‌ی رسانه (اختیاری؛ خطا مسیر آپلود را نمی‌شکند)
  await supabase
    .from("media")
    .insert({ bucket: BUCKET, storage_path: path, public_url: data.publicUrl, title: file.name, alt_text: null, mime_type: file.type, kind: "image", size_bytes: file.size, width: null, height: null, is_public: true })
    .then(() => undefined, () => undefined);
  return { url: data.publicUrl, error: null };
}
