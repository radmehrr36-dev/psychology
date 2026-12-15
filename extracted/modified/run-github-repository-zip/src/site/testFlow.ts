import { friendlyError, backend } from "../lib/backend";
import { isMissingBackend } from "../admin/backend";
import {
  TestFlowError,
  interpretPublishedPayload,
  parseAttemptId,
  rpcFlowError,
  type PublishedVersion,
} from "./publishedVersion";

export type { PublishedVersion, SnapshotOption, SnapshotQuestion } from "./publishedVersion";
export { TestFlowError } from "./publishedVersion";

export interface TestResult {
  attempt_id: string;
  test_id: string;
  version_id: string | null;
  total_score: number;
  min_score: number | null;
  max_score: number | null;
  dimension_scores: Record<string, number>;
  interpretation: { label?: string; description?: string; dimension?: string };
  computed_at: string;
}

export const flowUnavailable = "اجرای آزمون نیازمند ساختار جدید پایگاه داده است (migration شماره ۷). تا اعمال آن، فقط معرفی آزمون در دسترس است.";

export function flowError(e: unknown): string {
  // خطاهای مرحله‌ای (نسخه / شروع) از قبل پیام کامل و واقعی دارند؛ هرگز به پیام عمومی تبدیل نمی‌شوند
  if (e instanceof TestFlowError) return e.message;
  if (isMissingBackend(e)) return flowUnavailable;
  const msg = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "";
  // پیام‌های فارسی توابع پایگاه داده مستقیماً قابل نمایش‌اند
  if (/[\u0600-\u06FF]/.test(msg)) return msg;
  return friendlyError(e);
}

/**
 * نسخه‌ی منتشرشده‌ی یک آزمون از طریق RPC امن `public_test_version` (SECURITY DEFINER).
 * `testId` باید همان `tests.id` باشد، نه شناسه‌ی نسخه یا slug.
 * SELECT مستقیم از `test_versions` عمداً استفاده نمی‌شود: RLS آن برای کاربران عمومی نتیجه‌ی خالی برمی‌گرداند.
 */
export async function loadPublishedVersion(testId: string): Promise<PublishedVersion> {
  if (!backend) throw new TestFlowError("rpc", "ارتباط با سرور برقرار نیست.");
  const { data, error } = await backend.rpc("public_test_version", { p_test_id: testId });
  if (error) {
    console.error("[test-flow] public_test_version failed", { testId, code: error.code, message: error.message, details: error.details, hint: error.hint });
    throw rpcFlowError("version", error);
  }
  return interpretPublishedPayload(data);
}

/** ساخت یا ادامه‌ی تلاش آزمون. `testId` همان `tests.id` است. */
export async function startAttempt(testId: string): Promise<string> {
  if (!backend) throw new TestFlowError("start", "ارتباط با سرور برقرار نیست.");
  const { data, error } = await backend.rpc("start_test_attempt", { p_test_id: testId });
  if (error) {
    console.error("[test-flow] start_test_attempt failed", { testId, code: error.code, message: error.message, details: error.details, hint: error.hint });
    throw rpcFlowError("start", error);
  }
  return parseAttemptId(data);
}

export async function saveAnswer(attemptId: string, questionId: string, optionIds: string[]): Promise<void> {
  if (!backend) throw new TestFlowError("save", "ارتباط با سرور برقرار نیست.");
  const { error } = await backend.rpc("save_test_answer", { p_attempt_id: attemptId, p_question_id: questionId, p_option_ids: optionIds });
  if (error) throw new TestFlowError("save", error.message || "ذخیره‌ی پاسخ ناموفق بود.");
}

/** قرارداد واحد: خروجی همیشه TestResult با attempt_id معتبر است */
export async function completeAttempt(attemptId: string): Promise<TestResult> {
  if (!backend) throw new TestFlowError("complete", "ارتباط با سرور برقرار نیست.");
  const { data, error } = await backend.rpc("complete_test_attempt", { p_attempt_id: attemptId });
  if (error) throw new TestFlowError("complete", error.message || "تکمیل آزمون ناموفق بود.");
  if (!data || typeof data !== "object" || typeof (data as { attempt_id?: unknown }).attempt_id !== "string" || !(data as { attempt_id: string }).attempt_id) {
    throw new TestFlowError("complete", "پاسخ سرور برای نتیجه‌ی آزمون معتبر نیست. لطفاً دوباره تلاش کنید.");
  }
  const result = data as TestResult;
  if (result.attempt_id !== attemptId) {
    throw new TestFlowError("complete", "نتیجه‌ی دریافتی با این تلاش آزمون هم‌خوانی ندارد.");
  }
  return result;
}

export async function abandonAttempt(attemptId: string): Promise<void> {
  if (!backend) throw new TestFlowError("abandon", "ارتباط با سرور برقرار نیست.");
  const { error } = await backend.rpc("abandon_test_attempt", { p_attempt_id: attemptId });
  if (error) throw new TestFlowError("abandon", error.message || "رهاکردن آزمون ناموفق بود.");
}

/** پاسخ‌های ذخیره‌شده دقیقاً بازیابی می‌شوند؛ خطا هرگز با آرایه/شیء خالی پنهان نمی‌شود. */
export async function loadExistingAnswers(attemptId: string): Promise<Record<string, string[]>> {
  if (!backend) throw new TestFlowError("answers", "ارتباط با سرور برقرار نیست.");
  const { data, error } = await backend.from("test_answers").select("question_id,option_ids").eq("attempt_id", attemptId);
  if (error) throw new TestFlowError("answers", error.message || "دریافت پاسخ‌های قبلی ناموفق بود.");
  if (!Array.isArray(data)) throw new TestFlowError("answers", "ساختار پاسخ‌های ذخیره‌شده معتبر نیست.");
  const out: Record<string, string[]> = {};
  for (const row of data as Array<{ question_id?: unknown; option_ids?: unknown }>) {
    if (typeof row?.question_id !== "string" || !Array.isArray(row.option_ids)) {
      throw new TestFlowError("answers", "یکی از پاسخ‌های ذخیره‌شده ساختار معتبری ندارد.");
    }
    out[row.question_id] = row.option_ids.map(String);
  }
  return out;
}

export function scoreLabel(score: number, min: number | null, max: number | null): string {
  const s = score.toLocaleString("fa-IR", { maximumFractionDigits: 2 });
  if (min !== null && max !== null) return `${s} از ${max.toLocaleString("fa-IR")} (کمینه ${min.toLocaleString("fa-IR")})`;
  return s;
}
