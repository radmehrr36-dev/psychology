import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { extname } from "node:path";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.js";
import * as S from "../../db/schema/index.js";
import { env } from "../../env.js";
import { badRequest, forbidden, notFound, AppError } from "../../core/errors.js";
import { accountUsable, isAdmin, requireAuth, writeAudit } from "../../core/permissions.js";
import { ALLOWED_MIME, BUCKETS, PUBLIC_BUCKETS, kindOfMime, safePath, signUrl, storage, type Bucket } from "../../core/storage.js";

const EXT_BY_MIME: Record<string, string> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif",
  "application/pdf": ".pdf", "text/plain": ".txt", "audio/mpeg": ".mp3", "audio/webm": ".webm", "video/mp4": ".mp4",
};

export async function storageRoutes(app: FastifyInstance): Promise<void> {
  /** آپلود با اعتبارسنجی MIME/حجم و جلوگیری از تکرار با Hash */
  app.post("/storage/upload", async (req) => {
    requireAuth(req.actor);
    if (!accountUsable(req.actor)) throw forbidden("حساب شما فعال نیست.");
    const file = await req.file({ limits: { fileSize: env.maxUploadBytes, files: 1 } });
    if (!file) throw badRequest("فایلی ارسال نشده است.");
    const fields = file.fields as Record<string, { value?: string } | undefined>;
    const bucketRaw = String(fields.bucket?.value ?? "site-media");
    if (!BUCKETS.includes(bucketRaw as Bucket)) throw badRequest("فضای ذخیره‌سازی نامعتبر است.");
    const bucket = bucketRaw as Bucket;
    if (PUBLIC_BUCKETS.includes(bucket) && !isAdmin(req.actor) && bucket !== "avatars") {
      throw forbidden("آپلود در فضای عمومی فقط برای مدیران مجاز است.");
    }

    const allowed = Object.values(ALLOWED_MIME).flat();
    if (!allowed.includes(file.mimetype)) throw badRequest("نوع فایل مجاز نیست.");
    const buffer = await file.toBuffer();
    if (buffer.byteLength === 0) throw badRequest("فایل خالی است.");
    if (buffer.byteLength > env.maxUploadBytes) throw new AppError("payload_too_large", "حجم فایل بیش از حد مجاز است.");

    const hash = createHash("sha256").update(buffer).digest("hex");
    const prefix = bucket === "private-documents" ? `docs/${req.actor.id}` : bucket === "chat-attachments" ? `chat/${req.actor.id}` : bucket === "avatars" ? `avatars/${req.actor.id}` : `uploads/${new Date().getFullYear()}`;
    const ext = EXT_BY_MIME[file.mimetype] ?? extname(file.filename || "").slice(0, 8) ?? "";
    const path = safePath(`${prefix}/${hash.slice(0, 32)}${ext}`);

    // جلوگیری از تکرار: همان bucket + همان مسیر قطعی (مشتق از hash) از قبل ثبت شده است
    const existing = await db.select().from(S.media).where(and(eq(S.media.bucket, bucket), eq(S.media.storagePath, path))).limit(1);
    if (existing[0]) {
      return { ok: true, deduplicated: true, media: serializeMedia(existing[0]) };
    }
    await storage.put(bucket, path, buffer, file.mimetype);
    const publicUrl = storage.publicUrl(bucket, path);

    const [row] = await db.insert(S.media).values({
      bucket, storagePath: path, publicUrl, mimeType: file.mimetype, kind: kindOfMime(file.mimetype),
      sizeBytes: buffer.byteLength, contentHash: hash, isPublic: PUBLIC_BUCKETS.includes(bucket),
      title: String(fields.title?.value ?? file.filename ?? "").slice(0, 240) || null,
      altText: String(fields.alt?.value ?? "").slice(0, 300) || null,
      uploadedBy: req.actor.id,
    }).$returningId();

    const [created] = await db.select().from(S.media).where(eq(S.media.id, row.id)).limit(1);
    await writeAudit(req.actor, "storage.upload", "media", { resourceId: row.id, metadata: { bucket, size: buffer.byteLength } });
    return { ok: true, deduplicated: false, media: serializeMedia(created) };
  });

  /** فایل عمومی */
  app.get("/storage/public/:bucket/*", async (req, reply) => {
    const { bucket } = req.params as { bucket: string };
    const path = (req.params as { "*": string })["*"];
    if (!PUBLIC_BUCKETS.includes(bucket as Bucket)) throw forbidden("این فضا عمومی نیست.");
    const data = await storage.get(bucket as Bucket, path);
    const mime = mimeFromPath(path);
    reply.header("Content-Type", mime);
    reply.header("Cache-Control", "public, max-age=31536000, immutable");
    return reply.send(data);
  });

  /** لینک امضاشده‌ی موقت برای فایل خصوصی */
  app.get("/storage/signed/:bucket/*", async (req, reply) => {
    const { bucket } = req.params as { bucket: string };
    const path = (req.params as { "*": string })["*"];
    const q = z.object({ exp: z.coerce.number(), sig: z.string() }).safeParse(req.query);
    if (!q.success) throw badRequest("لینک نامعتبر است.");
    if (q.data.exp * 1000 < Date.now()) throw forbidden("مهلت این لینک به پایان رسیده است.");
    if (signUrl(bucket, safePath(path), q.data.exp) !== q.data.sig) throw forbidden("امضای لینک معتبر نیست.");
    const data = await storage.get(bucket as Bucket, path);
    reply.header("Content-Type", mimeFromPath(path));
    reply.header("Cache-Control", "private, no-store");
    return reply.send(data);
  });

  /** دریافت فایل خصوصی با بررسی مجوز مالکیت/نقش */
  app.get("/storage/private/:bucket/*", async (req, reply) => {
    requireAuth(req.actor);
    const { bucket } = req.params as { bucket: string };
    const path = safePath((req.params as { "*": string })["*"]);
    if (PUBLIC_BUCKETS.includes(bucket as Bucket)) throw badRequest("این فضا عمومی است.");
    const [row] = await db.select().from(S.media).where(eq(S.media.storagePath, path)).limit(1);
    const allowed = isAdmin(req.actor) || row?.uploadedBy === req.actor.id || await canAccessDocument(req.actor.id, path, isAdmin(req.actor));
    if (!allowed) throw forbidden("دسترسی به این فایل مجاز نیست.");
    const data = await storage.get(bucket as Bucket, path);
    reply.header("Content-Type", row?.mimeType ?? mimeFromPath(path));
    reply.header("Cache-Control", "private, no-store");
    reply.header("Content-Disposition", `inline; filename="${path.split("/").pop()}"`);
    return reply.send(data);
  });

  /** ساخت لینک موقت (جایگزین createSignedUrl) */
  app.post("/storage/sign", async (req) => {
    requireAuth(req.actor);
    const parsed = z.object({ bucket: z.string(), path: z.string(), ttl: z.number().min(10).max(3600).default(300) }).safeParse(req.body);
    if (!parsed.success) throw badRequest("درخواست لینک نامعتبر است.");
    const { bucket, path, ttl } = parsed.data;
    const clean = safePath(path);
    const [row] = await db.select().from(S.media).where(eq(S.media.storagePath, clean)).limit(1);
    const allowed = PUBLIC_BUCKETS.includes(bucket as Bucket) || isAdmin(req.actor) || row?.uploadedBy === req.actor.id || await canAccessDocument(req.actor.id, clean, false);
    if (!allowed) throw forbidden("دسترسی به این فایل مجاز نیست.");
    return { ok: true, url: storage.signedUrl(bucket as Bucket, clean, ttl), expires_in: ttl };
  });

  app.delete("/storage/:bucket/*", async (req) => {
    const { bucket } = req.params as { bucket: string };
    const path = safePath((req.params as { "*": string })["*"]);
    const [row] = await db.select().from(S.media).where(eq(S.media.storagePath, path)).limit(1);
    if (!row) throw notFound("فایل یافت نشد.");
    if (!isAdmin(req.actor) && row.uploadedBy !== req.actor.id) throw forbidden("حذف این فایل مجاز نیست.");
    await storage.delete(bucket as Bucket, path);
    await db.delete(S.media).where(eq(S.media.id, row.id));
    await writeAudit(req.actor, "storage.delete", "media", { resourceId: row.id });
    return { ok: true };
  });

  app.post("/storage/list", async (req) => {
    requireAuth(req.actor);
    const parsed = z.object({ bucket: z.string().default("site-media"), prefix: z.string().max(200).optional() }).safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest("درخواست نامعتبر است.");
    const rows = await db.select().from(S.media).where(eq(S.media.bucket, parsed.data.bucket)).limit(200);
    const visible = rows.filter((r) => r.isPublic || isAdmin(req.actor) || r.uploadedBy === req.actor.id);
    return { ok: true, items: visible.map(serializeMedia) };
  });
}

async function canAccessDocument(userId: string, path: string, admin: boolean): Promise<boolean> {
  if (admin) return true;
  const docs = await db.select({ id: S.psychologistDocuments.id }).from(S.psychologistDocuments)
    .innerJoin(S.psychologists, eq(S.psychologists.id, S.psychologistDocuments.psychologistId))
    .where(eq(S.psychologistDocuments.storagePath, path)).limit(1);
  if (docs.length === 0) return path.includes(`/${userId}/`) || path.startsWith(`docs/${userId}`) || path.startsWith(`chat/${userId}`);
  const owned = await db.select({ id: S.psychologists.id }).from(S.psychologists).where(eq(S.psychologists.userId, userId)).limit(1);
  return owned.length > 0;
}

function serializeMedia(m: typeof S.media.$inferSelect) {
  return {
    id: m.id, bucket: m.bucket, storage_path: m.storagePath,
    public_url: m.isPublic ? m.publicUrl : null,
    title: m.title, alt_text: m.altText, mime_type: m.mimeType, kind: m.kind,
    size_bytes: m.sizeBytes, width: m.width, height: m.height, is_public: m.isPublic,
    uploaded_by: m.uploadedBy, created_at: m.createdAt.toISOString(),
  };
}

function mimeFromPath(path: string): string {
  const ext = extname(path).toLowerCase();
  const hit = Object.entries(EXT_BY_MIME).find(([, e]) => e === ext);
  return hit?.[0] ?? "application/octet-stream";
}
