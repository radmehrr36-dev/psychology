import "./test-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreSnapshot } from "../src/modules/rpc/tests.js";

const snap = {
  questions: [
    { id: "q1", prompt: "سؤال ۱", help_text: null, type: "likert", is_required: true, dimension: "استرس", sort_order: 0, options: [{ id: "a", label: "کم", value: null, score: 1, sort_order: 0 }, { id: "b", label: "زیاد", value: null, score: 5, sort_order: 1 }] },
    { id: "q2", prompt: "سؤال معکوس", help_text: null, type: "likert", is_required: true, reverse_scored: true, dimension: "آرامش", sort_order: 1, options: [{ id: "c", label: "اصلاً", value: null, score: 1, sort_order: 0 }, { id: "d", label: "همیشه", value: null, score: 5, sort_order: 1 }] },
    { id: "q3", prompt: "چندگزینه‌ای", help_text: null, type: "multi_choice", is_required: false, dimension: "علائم", sort_order: 2, options: [{ id: "e", label: "الف", value: null, score: 2, sort_order: 0 }, { id: "f", label: "ب", value: null, score: 3, sort_order: 1 }] },
  ],
  interpretations: [
    { id: "r1", dimension: "total", min_score: 0, max_score: 6, label: "پایین", description: "وضعیت متعادل" },
    { id: "r2", dimension: "total", min_score: 7, max_score: 20, label: "بالا", description: "نیازمند توجه" },
    { id: "r3", dimension: "استرس", min_score: 4, max_score: 5, label: "شدید", description: "استرس بالا" },
  ],
  scoring_rules: { method: "sum" },
};

test("محاسبه امتیاز کل و بُعد با نمره‌گذاری معکوس", () => {
  const out = scoreSnapshot(snap, { q1: ["b"], q2: ["d"] });
  assert.equal(out.dimension_scores["استرس"], 5);
  assert.equal(out.dimension_scores["آرامش"], 1);
  assert.equal(out.total_score, 6);
  assert.equal(out.interpretation.label, "پایین");
});

test("جمع نمرات در سؤال چندگزینه‌ای", () => {
  const out = scoreSnapshot(snap, { q1: ["a"], q2: ["c"], q3: ["e", "f"] });
  assert.equal(out.dimension_scores["علائم"], 5);
  // q1=1 ، q2 معکوس(۱→۵) ، q3=۲+۳=۵ → مجموع ۱۱
  assert.equal(out.total_score, 11);
  assert.equal(out.interpretation.label, "بالا");
});

test("تفسیر خرده‌مقیاس جدا از نمره کل استخراج می‌شود", () => {
  const out = scoreSnapshot(snap, { q1: ["b"], q2: ["d"] });
  const stress = out.subscale_interpretations.find((s) => s.dimension === "استرس");
  assert.equal(stress?.label, "شدید");
  assert.equal(out.subscale_interpretations.some((s) => s.dimension === "total"), false);
});

test("بازه حداقل و حداکثر ممکن محاسبه می‌شود", () => {
  const out = scoreSnapshot(snap, {});
  assert.equal(out.min_score, 2);
  assert.equal(out.max_score, 15);
  assert.equal(out.total_score, 0);
});

test("پاسخ بدون گزینه معتبر صفر منظور می‌شود نه NaN", () => {
  const out = scoreSnapshot(snap, { q1: ["نامعتبر"] });
  assert.equal(Number.isNaN(out.total_score), false);
  assert.equal(out.total_score, 0);
});
