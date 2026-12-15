import "./test-env.js";
import assert from "node:assert/strict";
import test from "node:test";
import { evaluateLeaf, evaluateNode, planMetrics, runRecommendationEngine, type EnginePath, type EngineRule } from "../src/modules/rpc/improvement.js";
import { RPC_REGISTRY } from "../src/modules/rpc/types.js";
import { registerAllRpcs } from "../src/modules/rpc/routes.js";

const paths = new Map<string, EnginePath>([
  ["p1", { id: "p1", title: "مسیر یک", exclusiveGroup: null, status: "published", durationDays: 7 }],
  ["p2", { id: "p2", title: "مسیر دو", exclusiveGroup: "focus", status: "published", durationDays: 7 }],
  ["p3", { id: "p3", title: "مسیر سه", exclusiveGroup: "focus", status: "published", durationDays: 7 }],
  ["p4", { id: "p4", title: "مسیر چهار", exclusiveGroup: null, status: "published", durationDays: 7 }],
  ["p5", { id: "p5", title: "مسیر پنج", exclusiveGroup: null, status: "published", durationDays: 7 }],
]);
const rule = (id: string, priority: number, pathId: string, extra: Partial<EngineRule> = {}): EngineRule => ({
  id, title: `قاعده ${id}`, testId: "t1", versionId: null, conditionMode: "all",
  conditions: [{ metric: "total", op: "gte", value: 10 }], pathId, priority,
  strength: "suggested", isActive: true, userNote: null, ...extra,
});

test("شرط metric، between با value2 و exists/not_exists", () => {
  const dims = { anxiety: 7 };
  assert.equal(evaluateLeaf({ metric: "dimension", dimension: "anxiety", op: "between", value: 5, value2: 8 }, dims, 20).matched, true);
  assert.equal(evaluateLeaf({ metric: "total", op: "between", value: 20, value2: 25 }, dims, 20).matched, true);
  assert.equal(evaluateLeaf({ metric: "dimension", dimension: "anxiety", op: "exists" }, dims, 20).matched, true);
  assert.equal(evaluateLeaf({ metric: "dimension", dimension: "unknown", op: "not_exists" }, dims, 20).matched, true);
});

test("گروه تودرتو AND/OR بازگشتی ارزیابی می‌شود", () => {
  const node = {
    mode: "any" as const,
    conditions: [
      { metric: "total" as const, op: "gte", value: 100 },
      { mode: "all" as const, conditions: [
        { metric: "dimension" as const, dimension: "anxiety", op: "gte", value: 5 },
        { metric: "dimension" as const, dimension: "mood", op: "lte", value: 3 },
      ] },
    ],
  };
  assert.equal(evaluateNode(node, { anxiety: 7, mood: 2 }, 20).matched, true);
  assert.equal(evaluateNode(node, { anxiety: 1, mood: 2 }, 20).matched, false);
});

test("اولویت نزولی، قاعده قطعی متوقف‌کننده، تکرار و گروه انحصاری و سقف سه", () => {
  const output = runRecommendationEngine({
    rules: [
      rule("group-a", 500, "p2"),
      rule("group-b", 400, "p3"),
      rule("dup", 300, "p2"),
      rule("definite", 200, "p4", { strength: "definite" }),
      rule("after-definite", 100, "p1"),
    ],
    paths, dims: {}, total: 20, versionId: "v1",
  });
  assert.deepEqual(output.suggested.map((s) => s.path_id), ["p2", "p4"]);
  assert.equal(output.suggested[0].rank, 1);
  const outcomes = Object.fromEntries(output.entries.map((e) => [e.rule_id, e.result]));
  assert.equal(outcomes["group-b"], "exclusive_group");
  assert.equal(outcomes["dup"], "duplicate_path");
  assert.equal(outcomes["after-definite"], "stopped_by_definite");
});

test("سقف سه پیشنهاد و مسیرهای تکراری رعایت می‌شود", () => {
  const output = runRecommendationEngine({
    rules: ["p1", "p2", "p4", "p5"].map((p, i) => rule(`r${i}`, 100 - i, p)),
    paths, dims: {}, total: 20, versionId: "v1",
  });
  assert.equal(output.suggested.length, 3);
  assert.equal(new Set(output.suggested.map((s) => s.path_id)).size, 3);
});

test("قاعده غیرفعال و مخصوص نسخه‌ی دیگر اجرا نمی‌شود", () => {
  const output = runRecommendationEngine({
    rules: [
      rule("inactive", 900, "p1", { isActive: false }),
      rule("other-version", 800, "p4", { versionId: "v2" }),
      rule("caller-disabled", 700, "p5", { isActive: false }),
    ],
    paths, dims: {}, total: 20, versionId: "v1",
  });
  assert.equal(output.suggested.length, 0);
  assert.equal(output.entries.find((e) => e.rule_id === "inactive")?.result, "inactive");
  assert.equal(output.entries.find((e) => e.rule_id === "other-version")?.result, "version_mismatch");
});

test("نرخ تکمیل برنامه فقط از داده‌ی واقعی و با مخرج شفاف محاسبه می‌شود", () => {
  const acts = [
    { status: "completed", isRequired: true, planStepId: "s1" },
    { status: "completed", isRequired: false, planStepId: "s2" },
    { status: "skipped", isRequired: false, planStepId: "s2" },
    { status: "not_started", isRequired: true, planStepId: "s3" },
  ];
  const m = planMetrics(acts, 2, new Map([["s1", 1], ["s2", 2], ["s3", 5]]));
  assert.equal(m.total, 4);
  assert.equal(m.completed, 2);
  assert.equal(m.skipped, 1);
  assert.equal(m.percent, 67); // ۲ از ۳ فعالیت واجد شرایط (بدون ردشده)
  assert.equal(m.required_total, 2);
  assert.equal(m.due_total, 3);
  assert.equal(m.adherence, 67);
});

test("تمام RPCهای موردنیاز جریان‌های اصلی در سرور ثبت شده‌اند", () => {
  registerAllRpcs();
  for (const name of [
    "complete_test_attempt", "result_path_recommendations", "my_improvement_overview",
    "get_improvement_path_detail", "skip_plan_activity", "set_improvement_path_status",
    "set_improvement_plan_status", "admin_improvement_overview", "admin_test_activity",
    "admin_test_quality", "admin_test_recommendation_rules", "admin_active_users",
    "admin_growth_series", "admin_dashboard_overview", "request_login_method",
  ]) assert.ok(RPC_REGISTRY.has(name), `RPC ${name} ثبت نشده است`);
});
