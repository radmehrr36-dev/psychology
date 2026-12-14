import "./test-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { POLICIES, policyFor } from "../src/modules/data/policies.js";
import { TABLES } from "../src/db/schema/index.js";
import { anonymous, type Actor } from "../src/core/permissions.js";

function actor(patch: Partial<Actor> = {}): Actor {
  return { ...anonymous, id: "u-1", accountStatus: "active", contactVerifiedAt: new Date(), permissions: new Set(), ...patch };
}
const admin = actor({ role: "admin", permissions: new Set(["content.write", "content.read", "tests.read", "paths.read", "psychologists.read", "support.read", "users.read"]) });
const user = actor({ accountKind: "user" });
const pro = actor({ accountKind: "psychologist" });

test("هیچ جدولی بدون سیاست قابل دسترسی نیست (Deny by default)", () => {
  assert.equal(policyFor("auth_tokens_not_defined"), null);
  const missing = Object.keys(TABLES).filter((t) => !POLICIES[t]);
  assert.deepEqual(missing, [], `جدول‌های بدون سیاست: ${missing.join(", ")}`);
});

test("جدول‌های حساس احراز هویت هرگز از API داده خوانده نمی‌شوند", async () => {
  for (const table of ["sessions", "auth_otps", "oauth_states", "auth_rate_events"]) {
    const p = policyFor(table)!;
    assert.equal(await p.read!({ actor: admin }), false, table);
  }
});

test("هش رمز و توکن نشست هرگز به کلاینت برنمی‌گردد", () => {
  assert.ok(policyFor("users")!.hiddenColumns?.includes("password_hash"));
  assert.ok(policyFor("sessions")!.hiddenColumns?.includes("token_hash"));
  assert.ok(policyFor("ai_credentials")!.hiddenColumns?.includes("secret_ref"));
});

test("کاربر نمی‌تواند نقش یا وضعیت حساب خود را تغییر دهد", () => {
  const protectedCols = policyFor("users")!.protectedColumns ?? [];
  for (const col of ["role", "account_status", "account_kind", "password_hash"]) {
    assert.ok(protectedCols.includes(col), col);
  }
});

test("محتوای عمومی برای مهمان فقط منتشرشده است", async () => {
  for (const table of ["articles", "books", "magazines", "pages", "tests"]) {
    const scope = await policyFor(table)!.read!({ actor: anonymous });
    assert.notEqual(scope, true, `${table} نباید برای مهمان نامحدود باشد`);
    assert.notEqual(scope, false, `${table} باید برای مهمان قابل خواندن باشد`);
  }
  assert.equal(await policyFor("articles")!.read!({ actor: admin }), true);
});

test("مهمان به داده‌ی شخصی هیچ کاربری دسترسی ندارد", async () => {
  for (const table of ["test_results", "test_attempts", "notifications", "user_improvement_plans", "assistant_conversations", "user_ai_paths"]) {
    assert.equal(await policyFor(table)!.read!({ actor: anonymous }), false, table);
  }
});

test("یادداشت خصوصی مشاور فقط برای خود مشاور است", async () => {
  const p = policyFor("counselor_private_notes")!;
  assert.equal(await p.read!({ actor: user }), false);
  assert.equal(await p.read!({ actor: anonymous }), false);
  assert.notEqual(await p.read!({ actor: pro }), false);
  assert.ok(p.protectedColumns?.includes("psychologist_user_id"));
});

test("مدیریت کلیدهای AI فقط از مسیر مدیریت و بدون نوشتن مستقیم کلید", async () => {
  const p = policyFor("ai_credentials")!;
  assert.equal(await p.read!({ actor: user }), false);
  assert.equal(await p.read!({ actor: admin }), true);
  assert.equal(await p.insert!({ actor: admin }), false, "ثبت کلید فقط از RPC رمزنگاری‌شده مجاز است");
});

test("نوشتن مستقیم در نتایج و پاسخ‌های آزمون مسدود است", async () => {
  for (const table of ["test_results", "test_answers"]) {
    const p = policyFor(table)!;
    assert.equal(await p.insert!({ actor: user }), false, table);
    assert.equal(await p.update!({ actor: user }), false, table);
  }
});

test("جلسات و پیام‌ها فقط از طریق عملیات سرور تغییر می‌کنند", async () => {
  for (const table of ["counselor_sessions", "counselor_messages", "psychologist_clients", "client_consents"]) {
    const p = policyFor(table)!;
    assert.equal(await p.insert!({ actor: pro }), false, table);
    assert.equal(await p.delete!({ actor: pro }), false, table);
  }
});

test("همه‌ی جداول اصلی دامنه در Schema تعریف شده‌اند", () => {
  const required = [
    "users", "sessions", "auth_otps", "user_identities", "role_permissions", "audit_logs", "admin_invites",
    "pages", "site_sections", "site_navigation", "categories", "articles", "books", "magazines", "media", "testimonials",
    "tests", "test_versions", "test_questions", "test_question_options", "test_interpretations", "test_attempts", "test_answers", "test_results",
    "improvement_exercises", "improvement_paths", "improvement_path_steps", "improvement_path_activities",
    "improvement_recommendation_rules", "improvement_recommendations", "user_improvement_plans", "user_plan_steps", "user_plan_activities",
    "psychologists", "psychologist_applications", "psychologist_documents", "psychologist_clients", "client_consents",
    "counselor_paths", "counselor_path_steps", "counselor_path_exercises", "counselor_exercise_submissions",
    "counselor_private_notes", "counselor_test_assignments", "counselor_availability", "counselor_sessions",
    "counselor_session_reminders", "counselor_messages", "session_ratings", "counseling_centers", "center_memberships", "center_services",
    "support_messages", "support_replies", "notifications",
    "ai_subsystems", "ai_credentials", "ai_pools", "ai_pool_members", "ai_rotation_state", "ai_request_logs", "ai_request_queue", "ai_prompts",
    "assistant_conversations", "assistant_messages", "user_ai_paths", "content_requests", "service_settings",
  ];
  const missing = required.filter((t) => !TABLES[t]);
  assert.deepEqual(missing, [], `جداول غایب: ${missing.join(", ")}`);
});
