import { backend } from "../lib/backend";
import { loadPublishedVersion, type PublishedVersion } from "../site/testFlow";
import { packageToPublishedVersion } from "./adapter";
import { validateTestPackage } from "./schema";
import type { ReadyLayoutBlock, TestPackage } from "./types";

/**
 * لایه‌ی بارگذاری یکپارچه‌ی آزمون (Runtime Loader).
 * ۱. اگر برای آزمون، آدرس بسته‌ی خارجی معتبر در تنظیمات ثبت شده باشد (یا در آینده از CDN/API دریافت شود)،
 *    بسته با `validateTestPackage` اعتبارسنجی شده و در موتور مشترک اجرا می‌شود.
 * ۲. در غیر این صورت (حالت فعلی)، از `public_test_version` در بک‌اند بارگذاری می‌شود؛
 *    بنابراین همه‌ی آزمون‌ها و نتایج قبلی بدون هیچ اختلالی کار می‌کنند.
 */
export interface LoadedTestRuntime {
  source: "package" | "backend";
  version: PublishedVersion;
  pkg: TestPackage | null;
  readyEnabled: boolean;
  aiEnabled: boolean;
  readyBlocks: ReadyLayoutBlock[] | null;
}

function safeExternalPackageUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const s = url.trim();
  // فقط مسیر امن داخلی یا HTTPS مجاز است؛ هر URL مشکوک رد می‌شود
  if (/^\/tests-packages\/[a-z0-9-]+\/package\.json$/i.test(s)) return s;
  if (/^https:\/\/[a-z0-9.-]+\//i.test(s) && s.endsWith(".json")) return s;
  return null;
}

export async function loadTestRuntime(testId: string): Promise<LoadedTestRuntime> {
  // خواندن تنظیمات سبک آزمون (در صورت دسترسی؛ خطا اجرای اصلی را متوقف نمی‌کند)
  let guidance: Record<string, unknown> = {};
  if (backend) {
    try {
      const { data } = await backend.from("tests").select("*").eq("id", testId).maybeSingle();
      const row = data as { ai_guidance?: unknown } | null;
      if (row?.ai_guidance && typeof row.ai_guidance === "object") {
        guidance = row.ai_guidance as Record<string, unknown>;
      }
    } catch {
      /* فیلد اختیاری است */
    }
  }

  const readyCfg = (guidance.ready_interpretation && typeof guidance.ready_interpretation === "object"
    ? guidance.ready_interpretation
    : {}) as Record<string, unknown>;
  const readyEnabled = readyCfg.enabled !== false;
  const aiEnabled = guidance.ai_enabled !== false;
  const readyBlocks = Array.isArray((readyCfg.layout as Record<string, unknown> | undefined)?.blocks)
    ? ((readyCfg.layout as { blocks: ReadyLayoutBlock[] }).blocks)
    : null;

  // اگر آدرس پکیج خارجی امن برای این آزمون تنظیم شده بود، ابتدا آن را اعتبارسنجی و بارگذاری می‌کنیم
  const pkgUrl = safeExternalPackageUrl(guidance.external_package_url);
  if (pkgUrl) {
    try {
      const res = await fetch(pkgUrl, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const raw = await res.json();
        const check = validateTestPackage(raw);
        if (check.valid && check.sanitized) {
          return {
            source: "package",
            version: packageToPublishedVersion(check.sanitized),
            pkg: check.sanitized,
            readyEnabled: check.sanitized.interpretations.enabled,
            aiEnabled: check.sanitized.ai_interpretation.enabled,
            readyBlocks: check.sanitized.interpretations.layout?.blocks ?? readyBlocks,
          };
        }
      }
    } catch {
      /* در صورت در دسترس نبودن سرور خارجی، بدون توقف به نسخه‌ی پایدار سرور برمی‌گردد */
    }
  }

  // مسیر استاندارد فعلی (بک‌اند مستقل)
  const version = await loadPublishedVersion(testId);
  return { source: "backend", version, pkg: null, readyEnabled, aiEnabled, readyBlocks };
}
