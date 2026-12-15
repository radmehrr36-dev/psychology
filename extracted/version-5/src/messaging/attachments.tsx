import { useState } from "react";
import { FileText, ImageIcon, Loader2 } from "lucide-react";
import { backend } from "../lib/backend";
import { proRpc } from "../pro/api";

/** Bucket خصوصی پیوست‌ها — هرگز Public نیست؛ نمایش فقط با Signed URL کوتاه‌مدت */
export const ATTACHMENT_BUCKET = "chat-attachments";
/** سقف محافظه‌کارانه‌ی UI (سقف Bucket ده مگابایت است) */
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const ALLOWED_ATTACHMENT_TYPES: Record<string, "image" | "file"> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
  "application/pdf": "file",
  "text/plain": "file",
  "application/msword": "file",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "file",
};
export const ATTACHMENT_ACCEPT = Object.keys(ALLOWED_ATTACHMENT_TYPES).join(",");
const SIGNED_TTL_SECONDS = 120;

function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) : "bin";
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${base}.${ext}`;
}

/**
 * بارگذاری پیوست در مسیر دقیق relationship_id/user_id/file_name و ثبت پیام با RPC.
 * هیچ Signed URL در متن پیام ذخیره نمی‌شود؛ فقط مسیر Storage.
 */
export async function uploadAndSendAttachment(relationshipId: string, userId: string, file: File, caption: string): Promise<{ ok: boolean; message?: string }> {
  if (!backend) return { ok: false, message: "اتصال برقرار نیست." };
  const kind = ALLOWED_ATTACHMENT_TYPES[file.type];
  if (!kind) return { ok: false, message: "نوع فایل مجاز نیست (تصویر JPG/PNG/WEBP/GIF، PDF، TXT یا Word)." };
  if (file.size > MAX_ATTACHMENT_BYTES) return { ok: false, message: "حجم فایل باید کمتر از ۸ مگابایت باشد." };
  if (file.size === 0) return { ok: false, message: "فایل خالی است." };
  // بک‌اند مسیر واقعی فایل را تولید می‌کند؛ همان مسیر واقعی در RPC استفاده می‌شود
  const up = await backend.storage.from(ATTACHMENT_BUCKET).upload(`${relationshipId}/${userId}/${safeFileName(file.name)}`, file, { contentType: file.type, upsert: false });
  if (up.error || !up.data) return { ok: false, message: /row-level|permission|Unauthorized/i.test(up.error?.message ?? "") ? "مجوز بارگذاری فایل در این گفت‌وگو را ندارید." : "بارگذاری فایل ناموفق بود." };
  const path = (up.data as { path: string }).path;
  const res = await proRpc<string>("send_counselor_attachment", {
    p_relationship_id: relationshipId,
    p_attachment_path: path,
    p_attachment_kind: kind,
    p_attachment_size: file.size,
    p_caption: caption.trim() || null,
  });
  if (res.error) {
    // فایل بدون پیام باقی نماند
    await backend.storage.from(ATTACHMENT_BUCKET).remove([path]).catch(() => undefined);
    return { ok: false, message: res.error };
  }
  return { ok: true };
}

/** نمایش پیوست با Signed URL کوتاه‌مدت که فقط هنگام درخواست کاربر ساخته می‌شود */
export function AttachmentView({ path, kind, mine }: { path: string; kind: string | null; mine: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isImage = kind === "image";

  const open = async () => {
    if (!backend || loading) return;
    setLoading(true);
    setErr(null);
    const { data, error } = await backend.storage.from(ATTACHMENT_BUCKET).createSignedUrl(path, SIGNED_TTL_SECONDS);
    setLoading(false);
    if (error || !data?.signedUrl) return setErr("دسترسی به فایل ممکن نیست.");
    if (isImage) setUrl(data.signedUrl);
    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  if (isImage && url) {
    return <img src={url} alt="پیوست تصویر" className="my-1 max-h-60 max-w-full rounded-xl border border-ink/10" onError={() => { setUrl(null); setErr("پیوند موقت منقضی شد؛ دوباره باز کنید."); }} />;
  }
  return (
    <span className="my-1 block">
      <button type="button" onClick={() => void open()} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-bold ${mine ? "bg-white/15 text-white" : "bg-cream text-ink"}`}>
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isImage ? <ImageIcon className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
        {isImage ? "نمایش تصویر پیوست" : "بازکردن فایل پیوست"}
      </button>
      {err && <span className="mt-0.5 block text-[11.5px] opacity-80">{err}</span>}
    </span>
  );
}
