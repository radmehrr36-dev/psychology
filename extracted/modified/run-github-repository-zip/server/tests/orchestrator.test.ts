import "./test-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ProviderError, classifyHttp, normalizeModel, orderPools, runOnPool, runSubsystem, safeError, stagedPrompt, type Deps, type PoolRef, type Slot } from "../src/modules/ai/orchestrator.js";

function makeDb(keys: Record<string, string[]>) {
  let clock = 1_000_000;
  const state = new Map<string, { active: boolean; cooldown: number }>();
  for (const list of Object.values(keys)) for (const k of list) if (!state.has(k)) state.set(k, { active: true, cooldown: 0 });
  const cursor = new Map<string, number>();
  const reports: Array<{ cred: string; status: string }> = [];
  let lock: Promise<unknown> = Promise.resolve();
  const deps: Deps = {
    maxRetries: 2,
    async acquireSlot(pool) {
      const run = lock.then(async () => {
        await new Promise((r) => setTimeout(r, Math.random() * 2));
        const all = keys[pool];
        const usable = all.filter((k) => state.get(k)!.active && state.get(k)!.cooldown <= clock);
        if (usable.length === 0) return null;
        let pos = cursor.get(pool) ?? -1;
        for (let i = 0; i < all.length; i++) {
          pos = (pos + 1) % all.length;
          const s = state.get(all[pos])!;
          if (s.active && s.cooldown <= clock) break;
        }
        cursor.set(pool, pos);
        return { credential_id: all[pos], secret_id: `vault-${all[pos]}`, provider: "google", model: "m" } as Slot;
      });
      lock = run.catch(() => undefined);
      return run;
    },
    async reportResult(cred, _pool, status) {
      reports.push({ cred, status });
      const s = state.get(cred)!;
      if (status === "rate_limited") s.cooldown = clock + 12 * 3600_000;
      if (status === "auth_error") s.active = false;
    },
    async getSecret(id) { return `AIzaSECRET_${id.replace("vault-", "")}`; },
    async sleep() { /* بدون انتظار */ },
    now: () => clock,
  };
  return { deps, state, reports, advance: (ms: number) => { clock += ms; } };
}
const P = (id: string, model = "m"): PoolRef => ({ id, provider: "google", model });

test("چرخش کلید A→B→C→A", async () => {
  const db = makeDb({ p: ["A", "B", "C"] });
  const used: string[] = [];
  for (let i = 0; i < 4; i++) await runOnPool(db.deps, P("p"), async (s) => { used.push(s.credential_id); return "ok"; });
  assert.equal(used.join(""), "ABCA");
});

test("RateLimit کلید را وارد Cooldown می‌کند و به کلید بعد می‌رود", async () => {
  const db = makeDb({ p: ["A", "B", "C"] });
  const used: string[] = [];
  const call = async (s: Slot) => { used.push(s.credential_id); if (s.credential_id === "B") throw new ProviderError("rate_limited", "429"); return "ok"; };
  await runOnPool(db.deps, P("p"), call);
  const r = await runOnPool(db.deps, P("p"), call);
  assert.ok(r.ok);
  assert.equal(used.slice(1).join(""), "BC");
  assert.ok(db.state.get("B")!.cooldown > 0);
});

test("خطای احراز هویت کلید را غیرفعال می‌کند", async () => {
  const db = makeDb({ p: ["A", "B"] });
  const r = await runOnPool(db.deps, P("p"), async (s) => { if (s.credential_id === "A") throw new ProviderError("auth_error", "401"); return "ok"; });
  assert.ok(r.ok);
  assert.equal(db.state.get("A")!.active, false);
});

test("خطای شبکه فقط روی همان کلید Retry محدود دارد", async () => {
  const db = makeDb({ p: ["A"] });
  let n = 0;
  const r = await runOnPool(db.deps, P("p"), async () => { n++; if (n < 3) throw new ProviderError("network_error", "timeout"); return "ok"; });
  assert.ok(r.ok);
  assert.equal(n, 3);
});

test("نبود کلید سالم منجر به نیاز به صف می‌شود", async () => {
  const db = makeDb({ p: ["A"] });
  const r = await runSubsystem(db.deps, [P("p")], "first_success", () => "q", async () => { throw new ProviderError("rate_limited", "429"); });
  assert.equal(r.ok, false);
  assert.equal(r.needsQueue, true);
});

test("اجرای ترتیبی مدل‌ها بدون اجرای موازی", async () => {
  const db = makeDb({ g: ["A"], b: ["B"], s: ["C"] });
  let active = 0; let max = 0; const order: string[] = []; const prompts: string[] = [];
  const r = await runSubsystem(db.deps, [P("g"), P("b"), P("s")], "sequential_all", (prev) => stagedPrompt("سؤال", prev), async (slot, _k, prompt) => {
    active++; max = Math.max(max, active);
    await new Promise((res) => setTimeout(res, 3));
    order.push(slot.credential_id); prompts.push(prompt); active--;
    return `پاسخ-${slot.credential_id}`;
  });
  assert.equal(order.join(""), "ABC");
  assert.equal(max, 1);
  assert.ok(prompts[2].includes("پاسخ-A") && prompts[2].includes("پاسخ-B"));
  assert.equal(r.text, "پاسخ-C");
});

test("۵۰ درخواست هم‌زمان بین ۵ کلید مساوی تقسیم می‌شود", async () => {
  const keys = ["K0", "K1", "K2", "K3", "K4"];
  const db = makeDb({ p: keys });
  const picks: string[] = [];
  await Promise.all(Array.from({ length: 50 }, () => runOnPool(db.deps, P("p"), async (s) => { picks.push(s.credential_id); return "ok"; })));
  for (const k of keys) assert.equal(picks.filter((x) => x === k).length, 10);
});

test("دسته‌بندی خطای HTTP و عدم افشای کلید", () => {
  assert.equal(classifyHttp(429, ""), "rate_limited");
  assert.equal(classifyHttp(403, ""), "auth_error");
  assert.equal(classifyHttp(404, "model not found"), "config_error");
  assert.equal(classifyHttp(400, "SAFETY blocked"), "upstream_error");
  assert.equal(classifyHttp(200, ""), null);
  const leaked = safeError("auth_error", "bad key AIzaSyABCDEFGHIJKLMNOP and gsk_abcdefghijklmnop and key=XYZ");
  assert.ok(!/AIzaSy|gsk_abc|XYZ/.test(leaked));
});

test("ترتیب Pool از execution_order و نگاشت مدل", () => {
  assert.equal(normalizeModel("gpt-oss-120b"), "openai/gpt-oss-120b");
  const ordered = orderPools([P("1", "openai/gpt-oss-20b"), P("2", "gemini-flash-lite"), P("3", "openai/gpt-oss-120b")], ["gemini-flash-lite", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  assert.equal(ordered.map((p) => p.id).join(""), "231");
  assert.equal(orderPools([P("1", "gemini-live"), P("2", "x")], ["gemini-live"]).length, 1);
});
