import { LIVE_MODEL, callText, loadPools, loadPrompt, loadSubsystem, makeDeps, normalizeModel, orderPools, runSubsystem, stagedPrompt } from "./service.js";

const DEFAULT_PROMPTS: Record<string, string> = {
  test_interpret: "تو موتور تفسیر آموزشی آزمون‌های آریاسازه هستی. فقط بر اساس داده‌ی معتبر توضیح بده و تشخیص قطعی نده. پاسخ فارسی.",
  ai_counsel: "تو دستیار تخصصی مشاوره‌ی آریاسازه هستی. تمرین‌های کوتاه و علمی پیشنهاد بده. پاسخ فارسی.",
  support: "تو دستیار پشتیبانی آریاسازه هستی. پاسخ فارسی و کوتاه.",
};

const PRO_PLAN_FORMAT = `خروجی را فقط به‌صورت یک شیء JSON معتبر با کلیدهای title, goal, description, duration_days, tracking_indicators, steps برگردان.`;

export async function runTextForQueue(subsystem: string, purpose: string, input: string, context: string, userId: string | null) {
  const sys = await loadSubsystem(subsystem);
  if (!sys?.isEnabled) return { ok: false, text: "", needsQueue: true };
  const pools = orderPools(await loadPools(subsystem), sys.executionOrder).filter((p) => normalizeModel(p.model) !== LIVE_MODEL);
  if (pools.length === 0) return { ok: false, text: "", needsQueue: true };
  const system = await loadPrompt(subsystem, DEFAULT_PROMPTS[subsystem] ?? "");
  const base = [`هدف درخواست: ${purpose}`, context ? `زمینه:\n${context}` : "", `درخواست:\n${input}`, purpose === "pro_plan" ? PRO_PLAN_FORMAT : ""].filter(Boolean).join("\n\n");
  const deps = makeDeps(subsystem, Math.min(Math.max(sys.maxRetries ?? 2, 0), 5), base.length, userId);
  const strategy = sys.executionStrategy === "first_success" ? "first_success" : "sequential_all";
  const out = await runSubsystem(deps, pools, strategy, (prev) => stagedPrompt(base, prev), (slot, key, prompt) => callText(slot.provider, slot.model, key, system, prompt, purpose === "pro_plan" ? 4096 : 1500));
  return { ok: out.ok, text: out.text, needsQueue: out.needsQueue };
}
