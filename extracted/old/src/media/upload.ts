import { backend } from "../lib/backend";
import { API_BASE } from "../lib/api/client";

/**
 * آپلود قابل‌اتکا برای رسانه‌ها (تصویر جلد، تصویر صفحات، PDF کتاب/مجله):
 * اعتبارسنجی نوع و حجم · بهینه‌سازی و تغییر اندازه‌ی تصویر (WebP وقتی واقعاً کوچک‌تر شود) ·
 * درصد پیشرفت واقعی (XHR به سرویس ذخیره‌سازی مستقل با نشست کاربر) · تلاش مجدد برای خطای شبکه ·
 * جلوگیری از بارگذاری تکراری با هش SHA-256 محتوا (نام فایل = هش).
 * مجوزها در بک‌اند و بر اساس فضای عمومی/خصوصی بررسی می‌شوند.
 */
export type UploadStage = "validating" | "optimizing" | "hashing" | "uploading" | "done";

export interface UploadOptions {
  bucket: string;
  folder: string;
  allowed: string[];
  maxBytes: number;
  /** پیش‌فرض true: فقط JPEG/PNG و فقط اگر خروجی کوچک‌تر شود */
  optimizeImages?: boolean;
  cacheSeconds?: number;
  retries?: number;
  onProgress?: (percent: number) => void;
  onStage?: (stage: UploadStage) => void;
  signal?: AbortSignal;
}

export interface UploadResult {
  ok: boolean;
  message?: string;
  /** خطای موقت (شبکه/سرور): تلاش دوباره معنا دارد */
  retryable?: boolean;
  path?: string;
  publicUrl?: string;
  mime?: string;
  size?: number;
  width?: number | null;
  height?: number | null;
  /** همین محتوا قبلاً در کتابخانه‌ی رسانه ثبت شده است */
  duplicate?: boolean;
  optimized?: boolean;
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif", "application/pdf": "pdf",
};

export function validateFile(file: { type: string; size: number }, allowed: string[], maxBytes: number): string | null {
  if (!allowed.includes(file.type)) return "نوع این فایل مجاز نیست.";
  if (file.size === 0) return "فایل خالی است.";
  if (file.size > maxBytes) return `حجم فایل باید کمتر از ${(maxBytes / (1024 * 1024)).toLocaleString("fa-IR", { maximumFractionDigits: 1 })} مگابایت باشد.`;
  return null;
}

/** مسیر قطعی بر اساس هش محتوا؛ فایل یکسان همیشه به یک مسیر می‌رسد */
export function storagePathFor(folder: string, hashHex: string, mime: string): string {
  return `${folder.replace(/^\/+|\/+$/g, "")}/${hashHex.slice(0, 32)}.${EXT[mime] ?? "bin"}`;
}

export async function sha256Hex(blob: Blob): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    // بدون Web Crypto (محیط ناامن) هش ممکن نیست؛ نام تصادفی و بدون تشخیص تکرار
    return Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 10)).join("");
  }
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** تغییر اندازه و تبدیل به WebP — فقط وقتی خروجی واقعاً کوچک‌تر باشد؛ در غیر این صورت فایل اصلی حفظ می‌شود */
export async function prepareImage(file: File, optimize: boolean, maxDim = 2000, quality = 0.86): Promise<{ blob: Blob; mime: string; width: number | null; height: number | null; optimized: boolean }> {
  const original = { blob: file as Blob, mime: file.type, width: null as number | null, height: null as number | null, optimized: false };
  if (!file.type.startsWith("image/") || typeof createImageBitmap !== "function") return original;
  try {
    const bitmap = await createImageBitmap(file);
    original.width = bitmap.width;
    original.height = bitmap.height;
    if (!optimize || !/^image\/(jpeg|png)$/.test(file.type)) {
      bitmap.close();
      return original;
    }
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return original;
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob || blob.type !== "image/webp" || blob.size >= file.size * 0.95) return original;
    return { blob, mime: "image/webp", width: w, height: h, optimized: true };
  } catch {
    return original;
  }
}

function xhrUpload(url: string, headers: Record<string, string>, body: FormData, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText ?? "" });
    xhr.onerror = () => reject(new Error("network"));
    xhr.onabort = () => reject(new Error("aborted"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export async function uploadFile(file: File, opts: UploadOptions): Promise<UploadResult> {
  opts.onStage?.("validating");
  const invalid = validateFile(file, opts.allowed, opts.maxBytes);
  if (invalid) return { ok: false, message: invalid };

  const { data: sess } = await backend.auth.getSession();
  if (!sess.session) return { ok: false, message: "برای بارگذاری فایل باید وارد حساب شوید." };

  opts.onStage?.("optimizing");
  const prepared = await prepareImage(file, opts.optimizeImages !== false);

  opts.onStage?.("hashing");
  const hash = await sha256Hex(file);
  const path = storagePathFor(opts.folder, hash, prepared.mime);
  const base: UploadResult = { ok: true, path, mime: prepared.mime, size: prepared.blob.size, width: prepared.width, height: prepared.height, optimized: prepared.optimized };

  opts.onStage?.("uploading");
  opts.onProgress?.(0);
  const csrf = typeof document !== "undefined"
    ? document.cookie.split("; ").find((c) => c.startsWith("aria_csrf="))?.slice("aria_csrf=".length)
    : undefined;

  const retries = Math.min(Math.max(opts.retries ?? 2, 0), 4);
  let lastMessage = "بارگذاری ناموفق بود.";
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const form = new FormData();
      form.append("bucket", opts.bucket);
      form.append("path", path);
      form.append("title", file.name);
      form.append("file", new File([prepared.blob], path.split("/").pop() ?? file.name, { type: prepared.mime }));
      const res = await xhrUpload(
        `${API_BASE}/storage/upload`,
        csrf ? { "x-csrf-token": decodeURIComponent(csrf) } : {},
        form,
        opts.onProgress,
        opts.signal
      );
      let payload: { ok?: boolean; message?: string; deduplicated?: boolean; media?: { storage_path?: string; public_url?: string | null } } = {};
      try { payload = JSON.parse(res.body); } catch { /* پاسخ خالی */ }

      if (res.status >= 200 && res.status < 300 && payload.media) {
        opts.onProgress?.(100);
        opts.onStage?.("done");
        const storedPath = payload.media.storage_path ?? path;
        const publicUrl = payload.media.public_url
          ? (payload.media.public_url.startsWith("http") ? payload.media.public_url : `${API_BASE.replace(/\/api\/v1$/, "")}${payload.media.public_url}`)
          : backend.storage.from(opts.bucket).getPublicUrl(storedPath).data.publicUrl;
        return { ...base, path: storedPath, publicUrl, duplicate: Boolean(payload.deduplicated) };
      }
      if (res.status === 401) return { ok: false, message: "برای بارگذاری فایل باید دوباره وارد حساب شوید." };
      if (res.status === 403) return { ok: false, message: payload.message ?? "مجوز بارگذاری در این بخش را ندارید." };
      if (res.status === 413) return { ok: false, message: "حجم فایل از سقف مجاز این بخش بیشتر است." };
      if (res.status === 400 || res.status === 422) return { ok: false, message: payload.message ?? "نوع یا مشخصات فایل پذیرفته نشد." };
      if (res.status < 500) return { ok: false, message: payload.message ?? "بارگذاری پذیرفته نشد. فایل و مجوزها را بررسی کنید." };
      lastMessage = payload.message ?? "سرور ذخیره‌سازی موقتاً پاسخ نمی‌دهد.";
    } catch (e) {
      if (e instanceof Error && e.message === "aborted") return { ok: false, message: "بارگذاری لغو شد." };
      lastMessage = "ارتباط با سرور ذخیره‌سازی قطع شد.";
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 700 * 2 ** attempt));
  }
  return { ok: false, retryable: true, message: `${lastMessage} می‌توانید دوباره تلاش کنید.` };
}
