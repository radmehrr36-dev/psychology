import "./test-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, hashPassword, hmac, maskSecret, safeEqual, verifyPassword } from "../src/core/crypto.js";
import { normalizePhone, parseIdentifier, validatePassword } from "../src/modules/auth/service.js";
import { safePath } from "../src/core/storage.js";
import { redact } from "../src/core/errors.js";

test("رمزنگاری AES-256-GCM رفت‌وبرگشت درست دارد", () => {
  const secret = "AIzaSyTEST_SECRET_VALUE_1234567890";
  const enc = encryptSecret(secret);
  assert.ok(enc.startsWith("v1."));
  assert.ok(!enc.includes(secret));
  assert.equal(decryptSecret(enc), secret);
});

test("دست‌کاری در متن رمزنگاری‌شده تشخیص داده می‌شود", () => {
  const enc = encryptSecret("super-secret-key-value");
  const parts = enc.split(".");
  const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${Buffer.from("tampered-data").toString("base64")}`;
  assert.throws(() => decryptSecret(tampered));
});

test("قالب کلید نامعتبر رد می‌شود", () => {
  assert.throws(() => decryptSecret("not-a-valid-payload"));
});

test("هش رمز عبور قابل بازگشت نیست و تأیید درست کار می‌کند", async () => {
  const hash = await hashPassword("Str0ngPass!2026");
  assert.ok(!hash.includes("Str0ngPass"));
  assert.equal(await verifyPassword(hash, "Str0ngPass!2026"), true);
  assert.equal(await verifyPassword(hash, "wrong-password"), false);
  assert.equal(await verifyPassword(null, "anything"), false);
});

test("HMAC برای OTP پایدار و وابسته به هدف است", () => {
  assert.equal(hmac("123456", "otp:register"), hmac("123456", "otp:register"));
  assert.notEqual(hmac("123456", "otp:register"), hmac("123456", "otp:login"));
  assert.notEqual(hmac("123456", "otp:register"), "123456");
});

test("مقایسه‌ی امن برابرهای نامساوی را رد می‌کند", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
});

test("نمایش ماسک‌شده‌ی کلید فقط ۴ نویسه‌ی آخر را نشان می‌دهد", () => {
  assert.equal(maskSecret("AIzaSyABCDEFGHIJ1234"), "••••1234");
});

test("نرمال‌سازی شماره‌ی موبایل ایران", () => {
  assert.equal(normalizePhone("09121234567"), "09121234567");
  assert.equal(normalizePhone("+98 912 123 4567"), "09121234567");
  assert.equal(normalizePhone("00989121234567"), "09121234567");
  assert.equal(normalizePhone("۰۹۱۲۱۲۳۴۵۶۷"), "09121234567");
  assert.equal(normalizePhone("12345"), null);
});

test("تشخیص نوع شناسه‌ی ورود", () => {
  assert.equal(parseIdentifier("User@Example.com").kind, "email");
  assert.equal(parseIdentifier("User@Example.com").normalized, "user@example.com");
  assert.equal(parseIdentifier("09121234567").kind, "phone");
  assert.equal(parseIdentifier("ali_reza").kind, "username");
  assert.throws(() => parseIdentifier(""));
});

test("سیاست رمز عبور", () => {
  assert.throws(() => validatePassword("short1"));
  assert.throws(() => validatePassword("onlyletters"));
  assert.throws(() => validatePassword("12345678"));
  assert.doesNotThrow(() => validatePassword("Valid1234"));
});

test("مسیر فایل امن‌سازی می‌شود و Path Traversal رد می‌شود", () => {
  assert.equal(safePath("/uploads/2026/a.webp"), "uploads/2026/a.webp");
  assert.throws(() => safePath("../../etc/passwd"));
  assert.throws(() => safePath("uploads/../../etc/passwd"));
  assert.throws(() => safePath(""));
});

test("حذف کلید و توکن از پیام خطا", () => {
  const dirty = "failed AIzaSyABCDEFGHIJKLMNOP gsk_abcdefghijklmnop password=hunter2 token=abc123";
  const clean = redact(dirty);
  assert.ok(!/AIzaSy|gsk_abc|hunter2|abc123/.test(clean));
});
