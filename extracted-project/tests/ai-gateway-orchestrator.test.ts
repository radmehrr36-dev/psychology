// تست کنترل‌شده‌ی منطق درگاه AI با Mock (بدون کلید واقعی و بدون تماس شبکه).
// اجرا: npx esbuild tests/ai-gateway-orchestrator.test.ts --bundle --platform=node --format=esm --outfile=/tmp/aigw.test.mjs && node /tmp/aigw.test.mjs
// توجه: اتمیک‌بودن واقعی ai_acquire_slot در Postgres اینجا با یک صف وعده شبیه‌سازی می‌شود؛
// صحت قفل واقعی دیتابیس باید روی Supabase واقعی آزموده شود.
import {
  ProviderError, classifyHttp, normalizeModel, orderPools, runOnPool, runSubsystem, safeError, stagedPrompt,
  type Deps, type PoolRef, type ReportStatus, type Slot,
} from "../supabase/functions/ai-gateway/orchestrator";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}

interface Cred { id: string; active: boolean; cooldownUntil: number; secret: string | null }

function makeDb(poolKeys: Record<string, string[]>) {
  let clock = 1_000_000;
  const creds = new Map<string, Cred>();
  for (const keys of Object.values(poolKeys)) for (const k of keys) if (!creds.has(k)) creds.set(k, { id: k, active: true, cooldownUntil: 0, secret: `AIzaSECRET_${k}_xxxxxxxxxxxx` });
  const cursor = new Map<string, number>();
  const reports: Array<{ cred: string; pool: string; status: ReportStatus }> = [];
  let lock: Promise<unknown> = Promise.resolve();
  const usable = (pool: string) => poolKeys[pool].filter((k) => { const c = creds.get(k)!; return c.active && c.cooldownUntil <= clock; });
  const deps: Deps = {
    maxRetries: 2,
    async acquireSlot(poolId) {
      // شبیه‌سازی اتمیک (row lock) با زنجیره‌ی وعده + تأخیر تصادفی برای القای رقابت
      const run = lock.then(async () => {
        await new Promise((r) => setTimeout(r, Math.random() * 2));
        // Cursor روی فهرست کامل و مرتب Pool؛ کلیدهای غیرقابل‌استفاده رد می‌شوند (نه بازشماره‌گذاری)
        const all = poolKeys[poolId];
        if (usable(poolId).length === 0) return null;
        let pos = cursor.get(poolId) ?? -1;
        for (let step = 0; step < all.length; step++) {
          pos = (pos + 1) % all.length;
          const c = creds.get(all[pos])!;
          if (c.active && c.cooldownUntil <= clock) break;
        }
        cursor.set(poolId, pos);
        const id = all[pos];
        return { credential_id: id, secret_id: `vault-${id}`, provider: "google", model: "m" } as Slot;
      });
      lock = run.catch(() => undefined);
      return run;
    },
    async reportResult(cred, pool, status) {
      reports.push({ cred, pool, status });
      const c = creds.get(cred)!;
      if (status === "rate_limited") c.cooldownUntil = clock + 12 * 3600_000;
      if (status === "auth_error") c.active = false;
    },
    async getSecret(secretId) { return creds.get(secretId.replace("vault-", ""))?.secret ?? null; },
    async sleep() { /* بدون انتظار واقعی */ },
    now: () => clock,
  };
  return { deps, creds, reports, cursor, advance: (ms: number) => { clock += ms; } };
}

const P = (id: string, model = "m"): PoolRef => ({ id, provider: "google", model });

async function main() {
  console.log("چرخش API");
  {
    const db = makeDb({ p1: ["A", "B", "C"] });
    const used: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await runOnPool(db.deps, P("p1"), async (s) => { used.push(s.credential_id); return "ok"; });
      check(`درخواست ${i + 1} موفق`, r.ok);
    }
    check("چرخش پس از پاسخ موفق A→B→C→A", used.join("") === "ABCA", used.join(""));
  }
  {
    const db = makeDb({ p1: ["A", "B", "C"] });
    const used: string[] = [];
    const call = async (s: Slot) => { used.push(s.credential_id); if (s.credential_id === "B") throw new ProviderError("rate_limited", "429"); return "ok"; };
    await runOnPool(db.deps, P("p1"), call); // A
    const r2 = await runOnPool(db.deps, P("p1"), call); // B(429) → C
    check("RateLimit → انتقال به کلید بعدی", r2.ok && used.slice(1).join("") === "BC", used.join(""));
    check("کلید B وارد Cooldown ۱۲ ساعته شد", db.creds.get("B")!.cooldownUntil > 0);
    used.length = 0;
    for (let i = 0; i < 4; i++) await runOnPool(db.deps, P("p1"), call);
    check("کلید در Cooldown رد می‌شود", !used.includes("B"), used.join(""));
    db.advance(12 * 3600_000 + 1);
    used.length = 0;
    for (let i = 0; i < 3; i++) await runOnPool(db.deps, P("p1"), async (s) => { used.push(s.credential_id); return "ok"; });
    check("بازگشت کلید پس از پایان Cooldown", used.includes("B"), used.join(""));
  }
  {
    const db = makeDb({ p1: ["A", "B"] });
    const r = await runOnPool(db.deps, P("p1"), async (s) => { if (s.credential_id === "A") throw new ProviderError("auth_error", "401"); return "ok"; });
    check("خطای احراز هویت → غیرفعال‌سازی و ادامه با کلید بعدی", r.ok && db.creds.get("A")!.active === false);
  }
  {
    const db = makeDb({ p1: ["A"] });
    let n = 0;
    const r = await runOnPool(db.deps, P("p1"), async () => { n++; if (n < 3) throw new ProviderError("network_error", "timeout"); return "ok"; });
    check("خطای شبکه: تلاش مجدد محدود روی همان کلید", r.ok && n === 3 && db.reports.filter((x) => x.status === "ok").length === 1);
  }
  {
    const db = makeDb({ p1: ["A", "B"] });
    const r = await runOnPool(db.deps, P("p1"), async () => { throw new ProviderError("content_error", "empty"); });
    check("خطای محتوایی RateLimit محسوب نمی‌شود", !r.ok && r.reason === "content_error" && db.creds.get("A")!.cooldownUntil === 0);
  }
  {
    const db = makeDb({ p1: ["A", "B", "C", "D", "E", "F", "G"] });
    const r = await runOnPool(db.deps, P("p1"), async () => { throw new ProviderError("rate_limited", "429"); });
    check("بدون سقف ثابت ۴: هر ۷ کلید امتحان شد", !r.ok && r.tried === 7, `tried=${!r.ok ? r.tried : "-"}`);
  }

  console.log("هم‌زمانی");
  {
    const keys = Array.from({ length: 5 }, (_, i) => `K${i}`);
    const db = makeDb({ p1: keys });
    const picks: string[] = [];
    await Promise.all(Array.from({ length: 50 }, () => runOnPool(db.deps, P("p1"), async (s) => { picks.push(s.credential_id); return "ok"; })));
    const counts = keys.map((k) => picks.filter((p) => p === k).length);
    check("۵۰ درخواست هم‌زمان: توزیع دقیق ۱۰ به ازای هر کلید", counts.every((c) => c === 10), counts.join(","));
  }

  console.log("اجرای ترتیبی مدل‌ها");
  {
    const db = makeDb({ g: ["A"], b: ["B"], s: ["C"] });
    let active = 0; let maxActive = 0; const order: string[] = []; const prompts: string[] = [];
    const call = async (s: Slot, _k: string, prompt: string) => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 3));
      order.push(s.credential_id); prompts.push(prompt); active--;
      return `پاسخ-${s.credential_id}`;
    };
    const r = await runSubsystem(db.deps, [P("g"), P("b"), P("s")], "sequential_all", (prev) => stagedPrompt("سؤال", prev), call);
    check("sequential_all: هر سه مدل به ترتیب اجرا شدند", order.join("") === "ABC", order.join(""));
    check("هیچ اجرای موازی‌ای رخ نداد", maxActive === 1, `max=${maxActive}`);
    check("مدل سوم نتایج دو مدل قبل را دریافت کرد", prompts[2].includes("پاسخ-A") && prompts[2].includes("پاسخ-B"));
    check("خروجی نهایی = جمع‌بندی آخرین مدل", r.ok && r.text === "پاسخ-C");
  }
  {
    const db = makeDb({ g: ["A"], b: ["B"], s: ["C"] });
    const order: string[] = [];
    const r = await runSubsystem(db.deps, [P("g"), P("b"), P("s")], "first_success", (prev) => stagedPrompt("q", prev), async (s) => { order.push(s.credential_id); return "x"; });
    check("first_success: پس از اولین پاسخ معتبر متوقف شد", r.ok && order.join("") === "A", order.join(""));
  }
  {
    const db = makeDb({ g: ["A", "A2"], b: ["B"], s: ["C"] });
    const order: string[] = [];
    const r = await runSubsystem(db.deps, [P("g"), P("b"), P("s")], "sequential_all", (prev) => stagedPrompt("q", prev), async (s) => {
      order.push(s.credential_id);
      if (s.credential_id.startsWith("A")) throw new ProviderError("rate_limited", "429");
      return `r-${s.credential_id}`;
    });
    check("مدل بدون کلید سالم رد و اجرا با مدل بعدی ادامه یافت", r.ok && r.steps[0].status === "exhausted" && r.text === "r-C", JSON.stringify(r.steps));
  }
  {
    const db = makeDb({ g: ["A"], b: ["B"] });
    const r = await runSubsystem(db.deps, [P("g"), P("b")], "sequential_all", (prev) => stagedPrompt("q", prev), async () => { throw new ProviderError("rate_limited", "429"); });
    check("نبود هیچ API سالم → نیاز به صف", !r.ok && r.needsQueue);
  }

  console.log("پیکربندی و امنیت");
  check("نگاشت gemini-live → gemini-4-live", normalizeModel("gemini-live") === "gemini-4-live");
  check("نگاشت flash-lite → gemini-3.5-flash-lite", normalizeModel("flash-lite") === "gemini-3.5-flash-lite");
  check("ترتیب از execution_order دیتابیس", orderPools([P("1", "openai/gpt-oss-20b"), P("2", "gemini-3.5-flash-lite"), P("3", "openai/gpt-oss-120b")], ["flash-lite", "gpt-oss-120b", "gpt-oss-20b"]).map((p) => p.id).join("") === "231");
  check("Pool خارج از execution_order اجرا نمی‌شود", orderPools([P("1", "gemini-4-live"), P("2", "gemini-3.5-flash-lite")], ["gemini-4-live"]).length === 1);
  check("classify: 429 → rate_limited", classifyHttp(429, "") === "rate_limited");
  check("classify: 403 → auth_error", classifyHttp(403, "") === "auth_error");
  check("classify: 400 safety → upstream (نه RateLimit)", classifyHttp(400, "SAFETY blocked") === "upstream_error");
  check("classify: 404 مدل → config_error (کلید غیرفعال نمی‌شود)", classifyHttp(404, "model not found") === "config_error");
  const leaked = safeError("auth_error", "bad key AIzaSyABCDEFGHIJKLMNOP and gsk_abcdefghijklmnop and key=XYZ");
  check("عدم افشای Secret در پیام خطا", !/AIzaSy|gsk_abc|XYZ/.test(leaked), leaked);
  {
    const db = makeDb({ p1: ["A"] });
    await runOnPool(db.deps, P("p1"), async () => { throw new ProviderError("auth_error", "rejected AIzaSECRET_A_xxxxxxxxxxxx"); });
    check("گزارش‌های ثبت‌شده حاوی کلید نیستند", !JSON.stringify(db.reports).includes("AIzaSECRET"));
  }

  console.log(`\nنتیجه: ${passed} موفق، ${failed} ناموفق`);
  if (failed > 0) process.exit(1);
}

void main();
