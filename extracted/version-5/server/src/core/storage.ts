import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { createHmac } from "node:crypto";
import { env } from "../env.js";
import { badRequest, forbidden, notFound } from "./errors.js";

export type Bucket = "site-media" | "private-documents" | "chat-attachments" | "avatars";

export const BUCKETS: Bucket[] = ["site-media", "private-documents", "chat-attachments", "avatars"];
export const PUBLIC_BUCKETS: Bucket[] = ["site-media", "avatars"];

export interface StoredObject {
  bucket: Bucket;
  path: string;
  size: number;
  mime: string;
}

export interface StorageAdapter {
  put(bucket: Bucket, path: string, data: Buffer, mime: string): Promise<StoredObject>;
  get(bucket: Bucket, path: string): Promise<Buffer>;
  stream(bucket: Bucket, path: string): Promise<NodeJS.ReadableStream>;
  delete(bucket: Bucket, path: string): Promise<void>;
  exists(bucket: Bucket, path: string): Promise<boolean>;
  publicUrl(bucket: Bucket, path: string): string | null;
  signedUrl(bucket: Bucket, path: string, ttlSeconds: number): string;
}

/** جلوگیری از Path Traversal — مسیرها فقط در ریشه‌ی خصوصی/عمومی خودشان معنا دارند */
export function safePath(input: string): string {
  const clean = normalize(String(input)).replace(/^([/\\])+/, "").replace(/\\/g, "/");
  if (!clean || clean === "." || clean === ".." || clean.startsWith("../") || clean.includes("/../") || clean.includes("\0")) {
    throw badRequest("مسیر فایل نامعتبر است.");
  }
  return clean;
}

class LocalStorage implements StorageAdapter {
  private rootFor(bucket: Bucket): string {
    // فایل‌های خصوصی خارج از Web Root عمومی نگهداری می‌شوند
    const scope = PUBLIC_BUCKETS.includes(bucket) ? "public" : "private";
    return resolve(env.storageRoot, scope, bucket);
  }

  private full(bucket: Bucket, path: string): string {
    const root = this.rootFor(bucket);
    const target = resolve(root, safePath(path));
    if (target !== root && !target.startsWith(root + sep)) throw forbidden("دسترسی به این مسیر مجاز نیست.");
    return target;
  }

  async put(bucket: Bucket, path: string, data: Buffer, mime: string): Promise<StoredObject> {
    const target = this.full(bucket, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data, { flag: "w" });
    return { bucket, path: safePath(path), size: data.byteLength, mime };
  }

  async get(bucket: Bucket, path: string): Promise<Buffer> {
    try {
      return await readFile(this.full(bucket, path));
    } catch {
      throw notFound("فایل موردنظر یافت نشد.");
    }
  }

  async stream(bucket: Bucket, path: string): Promise<NodeJS.ReadableStream> {
    const target = this.full(bucket, path);
    try {
      await stat(target);
    } catch {
      throw notFound("فایل موردنظر یافت نشد.");
    }
    return createReadStream(target);
  }

  async delete(bucket: Bucket, path: string): Promise<void> {
    await rm(this.full(bucket, path), { force: true });
  }

  async exists(bucket: Bucket, path: string): Promise<boolean> {
    try {
      await stat(this.full(bucket, path));
      return true;
    } catch {
      return false;
    }
  }

  publicUrl(bucket: Bucket, path: string): string | null {
    if (!PUBLIC_BUCKETS.includes(bucket)) return null;
    return `${env.STORAGE_PUBLIC_BASE}/${bucket}/${safePath(path)}`;
  }

  signedUrl(bucket: Bucket, path: string, ttlSeconds: number): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = signUrl(bucket, safePath(path), exp);
    return `${env.API_PREFIX}/storage/signed/${bucket}/${safePath(path)}?exp=${exp}&sig=${sig}`;
  }
}

/**
 * Adapter سازگار با S3 — پیاده‌سازی حداقلی و بدون وابستگی به SDK خاص،
 * با امضای SigV4؛ در production با تنظیم STORAGE_DRIVER=s3 فعال می‌شود.
 */
class S3Storage implements StorageAdapter {
  private readonly endpoint = env.S3_ENDPOINT.replace(/\/$/, "");
  private readonly bucketName = env.S3_BUCKET;

  private urlFor(path: string): string {
    const key = safePath(path);
    return env.S3_FORCE_PATH_STYLE ? `${this.endpoint}/${this.bucketName}/${key}` : `${this.endpoint}/${key}`;
  }

  private async sign(path: string, method: string, body: Buffer | null, mime: string): Promise<Headers> {
    const { createHash } = await import("node:crypto");
    const url = new URL(this.urlFor(path));
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = createHash("sha256").update(body ?? Buffer.alloc(0)).digest("hex");
    const headers = new Headers({ host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate });
    if (mime) headers.set("content-type", mime);
    const signedHeaders = [...headers.keys()].sort().join(";");
    const canonicalHeaders = [...headers.keys()].sort().map((h) => `${h}:${headers.get(h)}\n`).join("");
    const canonicalRequest = [method, url.pathname, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const scope = `${dateStamp}/${env.S3_REGION}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, createHash("sha256").update(canonicalRequest).digest("hex")].join("\n");
    const kDate = createHmac("sha256", `AWS4${env.S3_SECRET_ACCESS_KEY}`).update(dateStamp).digest();
    const kRegion = createHmac("sha256", kDate).update(env.S3_REGION).digest();
    const kService = createHmac("sha256", kRegion).update("s3").digest();
    const kSigning = createHmac("sha256", kService).update("aws4_request").digest();
    const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
    headers.set("authorization", `AWS4-HMAC-SHA256 Credential=${env.S3_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`);
    return headers;
  }

  async put(bucket: Bucket, path: string, data: Buffer, mime: string): Promise<StoredObject> {
    const key = join(bucket, safePath(path));
    const headers = await this.sign(key, "PUT", data, mime);
    const res = await fetch(this.urlFor(key), { method: "PUT", headers, body: new Uint8Array(data) });
    if (!res.ok) throw badRequest("ذخیره‌سازی فایل روی فضای ابری ناموفق بود.");
    return { bucket, path: safePath(path), size: data.byteLength, mime };
  }

  async get(bucket: Bucket, path: string): Promise<Buffer> {
    const key = join(bucket, safePath(path));
    const headers = await this.sign(key, "GET", null, "");
    const res = await fetch(this.urlFor(key), { headers });
    if (!res.ok) throw notFound("فایل موردنظر یافت نشد.");
    return Buffer.from(await res.arrayBuffer());
  }

  async stream(bucket: Bucket, path: string): Promise<NodeJS.ReadableStream> {
    const { Readable } = await import("node:stream");
    return Readable.from(await this.get(bucket, path));
  }

  async delete(bucket: Bucket, path: string): Promise<void> {
    const key = join(bucket, safePath(path));
    const headers = await this.sign(key, "DELETE", null, "");
    await fetch(this.urlFor(key), { method: "DELETE", headers });
  }

  async exists(bucket: Bucket, path: string): Promise<boolean> {
    try {
      await this.get(bucket, path);
      return true;
    } catch {
      return false;
    }
  }

  publicUrl(bucket: Bucket, path: string): string | null {
    if (!PUBLIC_BUCKETS.includes(bucket)) return null;
    return `${env.STORAGE_PUBLIC_BASE}/${bucket}/${safePath(path)}`;
  }

  signedUrl(bucket: Bucket, path: string, ttlSeconds: number): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    return `${env.API_PREFIX}/storage/signed/${bucket}/${safePath(path)}?exp=${exp}&sig=${signUrl(bucket, safePath(path), exp)}`;
  }
}

export function signUrl(bucket: string, path: string, exp: number): string {
  return createHmac("sha256", `${env.SESSION_SECRET}:storage`).update(`${bucket}:${path}:${exp}`).digest("base64url");
}

export const storage: StorageAdapter = env.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage();

export const ALLOWED_MIME: Record<string, string[]> = {
  image: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"],
  document: ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain"],
  audio: ["audio/mpeg", "audio/ogg", "audio/webm", "audio/wav", "audio/mp4"],
  video: ["video/mp4", "video/webm"],
};

export function kindOfMime(mime: string): "image" | "document" | "video" | "audio" | "other" {
  for (const [kind, list] of Object.entries(ALLOWED_MIME)) if (list.includes(mime)) return kind as "image";
  return "other";
}
