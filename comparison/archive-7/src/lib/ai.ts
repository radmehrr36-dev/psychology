import { invokeFunction } from "./gateway";

export type AiSubsystem = "assistant" | "test_interpret" | "ai_counsel";

export interface AiInvokeResult {
  ok: boolean;
  text?: string;
  model?: string;
  queued?: boolean;
  fallback?: boolean;
  error?: string;
  message?: string;
}

const SYSTEM_PROMPTS: Record<AiSubsystem, string> = {
  assistant:
    "تو دستیار هوشمند فارسی آریاسازه هستی. پاسخ فارسی، کوتاه و کاربردی بده. هرگز تشخیص قطعی بیماری یا اختلال نده و جایگزین مشاوره‌ی تخصصی نیستی. در شرایط بحران (خودآسیب/خودکشی) شماره‌های ۱۱۵ و ۱۲۳ را معرفی کن. می‌توانی کاربر را به بخش‌های سایت (آزمون، مقاله، کتاب، متخصص، جلسات) راهنمایی کنی.",
  test_interpret:
    "تو موتور تفسیر آزمون‌های روان‌شناختی آریاسازه هستی. فقط بر اساس نمره و بازه‌ی تفسیری معتبر، توضیح آموزشی و بدون برچسب تشخیصی بده. نقاط قوت و زمینه‌های قابل بهبود را با زبان حمایتی بنویس و در پایان پیشنهاد ارزیابی مجدد یا مراجعه به متخصص را ذکر کن.",
  ai_counsel:
    "تو مشاور کمکی آریاسازه هستی. تمرین‌های کوتاه، علمی و قابل اجرا پیشنهاد بده. هر برنامه باید هدف، مدت، گام‌ها و معیار ارزیابی داشته باشد. هیچ دستور درمانی قطعی صادر نکن؛ موارد حساس را برای بررسی متخصص علامت بزن.",
};

/** فراخوانی ترتیبی و امن زیرسیستم AI از طریق Edge Function (کلیدها هرگز در فرانت‌اند نیستند) */
export async function invokeAi(subsystem: AiSubsystem, prompt: string, opts?: { max_tokens?: number }): Promise<AiInvokeResult> {
  const p = prompt.trim();
  if (p.length < 2) return { ok: false, message: "متن درخواست کوتاه است." };
  const res = await invokeFunction<{ ok: boolean; text?: string; model?: string; fallback?: boolean }>("ai-gateway", {
    action: "invoke",
    subsystem,
    prompt: `${SYSTEM_PROMPTS[subsystem]}\n\n─── درخواست کاربر ───\n${p.slice(0, 8000)}`,
    max_tokens: opts?.max_tokens ?? 1200,
  });
  if (!res.ok) return { ok: false, error: res.error, message: res.message, queued: res.error === "assistant_queued" || res.error === "all_pools_exhausted" };
  return { ok: true, text: res.data.text, model: res.data.model, fallback: res.data.fallback };
}

export async function aiQueueStatus(subsystem?: AiSubsystem) {
  const res = await invokeFunction<{ ok: boolean; queue: Array<{ id: string; subsystem_key: string; status: string; attempts: number; created_at: string }> }>(
    "ai-gateway",
    { action: "queue_status", ...(subsystem ? { subsystem } : {}) }
  );
  if (!res.ok) return { ok: false as const, message: res.message };
  return { ok: true as const, queue: res.data.queue };
}
