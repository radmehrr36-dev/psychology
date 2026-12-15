// تست منطق خالص فرانت‌اند (بدون شبکه و بدون مرورگر).
import { blockVisible, defaultBlocks, newBlock, nextVersion, parseLayout, sanitizeBlock } from "../src/interpretation/layout";
import { DICTS, dirOf, type Lang } from "../src/lib/locales";
import { AUTH_REQUIRED_MESSAGE, GUEST_TOOLS, SENSITIVE_TOOLS } from "../src/assistant/tools";
import { validateTestPackage } from "../src/tests-engine/schema";
import { evaluatePackage } from "../src/tests-engine/scoring";
import { diffTestVersions, fromPackageFileBundle, toPackageFileBundle } from "../src/tests-engine/adapter";
// اجرا:
//   npx esbuild tests/frontend-logic.test.ts --bundle --platform=node --format=esm --jsx=automatic "--define:import.meta.env={}" --outfile=/tmp/fe.test.mjs && node /tmp/fe.test.mjs
import {
  activateFirstStep, addStep, compareResults, completeStep, emptyDraft, markExerciseDone, moveStep, parsePathDraft, participation, removeStep,
  validateDraft, type ResultRow,
} from "../src/growth/logic";
import { deterministicIntent } from "../src/assistant/intents";
import { contrastIssues, contrastRatio, defaultTokens, sanitizeTokens } from "../src/lib/tokens";
import { buildGuidance, buildInterpretationPrompt, parseInterpretation, type ResultInfo, type TestMeta } from "../src/interpretation/guidance";
import { storagePathFor, validateFile } from "../src/media/upload";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}
const row = (test: string, score: number, at: string, min = 0, max = 30): ResultRow => ({ attempt_id: `${test}-${at}`, test_id: test, total_score: score, min_score: min, max_score: max, interpretation: null, computed_at: at });

console.log("مشارکت در برابر تغییر واقعی نتایج");
{
  const c = compareResults([row("a", 20, "2026-01-01"), row("a", 14, "2026-02-01"), row("b", 5, "2026-01-05")]);
  check("آزمون با یک نتیجه گزارش نمی‌شود (بدون داده‌ی قابل‌مقایسه عددی ساخته نمی‌شود)", c.length === 1 && c[0].test_id === "a");
  check("تغییر نمره = آخرین − اولین", c[0].delta === -6 && c[0].days === 31);
  const v = compareResults([row("a", 20, "2026-01-01", 0, 30), row("a", 40, "2026-02-01", 0, 60)]);
  check("تغییر نسخه/بازه ← مقایسه‌ی عددی نامعتبر", v[0].comparable === false && v[0].delta === null);
  check("بدون نتیجه ← فهرست خالی", compareResults([]).length === 0);
}

console.log("پیش‌نویس مسیر شخصی");
{
  const good = 'متن اضافه ```json {"title":"آرامش روزانه","goal":"کاهش تنش","reason":"با پاسخ‌ها هماهنگ است","minutes_per_day":10,"review_after_days":14,"steps":[{"title":"تنفس","goal":"g","duration_days":7,"exercises":[{"title":"تنفس ۴-۶","instructions":"…","minutes":5,"frequency":"daily"}]},{"title":"خالی","exercises":[]}]} ``` پایان';
  const d = parsePathDraft(good);
  check("استخراج JSON از میان متن و حذف مرحله‌ی بدون تمرین", d !== null && d.steps.length === 1 && d.steps[0].exercises[0].minutes === 5);
  check("پاسخ بدون ساختار معتبر رد می‌شود", parsePathDraft("فقط متن") === null && parsePathDraft('{"title":"x","steps":[]}') === null);
  const huge = parsePathDraft('{"title":"t","minutes_per_day":999,"steps":[{"title":"s","duration_days":900,"exercises":[{"title":"e","minutes":500}]}]}');
  check("مقادیر خارج از محدوده محدود می‌شوند", huge !== null && huge.minutes_per_day === 60 && huge.steps[0].duration_days === 60 && huge.steps[0].exercises[0].minutes === 60);
  let e = emptyDraft(10);
  check("پیش‌نویس خالی نامعتبر است", validateDraft(e) !== null);
  e = addStep(e);
  e.steps[0].title = "اول"; e.steps[1].title = "دوم";
  check("جابه‌جایی ترتیب مراحل", moveStep(e, 0, 1).steps[0].title === "دوم" && moveStep(e, 0, -1) === e);
  check("حذف مرحله", removeStep(e, 0).steps.length === 1);
  const act = activateFirstStep(e.steps);
  check("تأیید ← فقط اولین مرحله فعال", act[0].status === "active" && act[1].status === "pending");
  const done = completeStep(act, 0);
  check("تکمیل مرحله ← مرحله‌ی بعد فعال", done[0].status === "done" && done[1].status === "active");
  const m1 = markExerciseDone(done, 1, 0, "2026-03-01T08:00:00Z");
  const m2 = markExerciseDone(m1, 1, 0, "2026-03-01T20:00:00Z");
  const m3 = markExerciseDone(m2, 1, 0, "2026-03-02T08:00:00Z");
  check("ثبت تمرین در یک روز فقط یک‌بار شمرده می‌شود", m2[1].exercises[0].done_count === 1 && m3[1].exercises[0].done_count === 2);
  const p = participation(m3);
  check("شاخص مشارکت (نه بهبود)", p.sessions === 2 && p.stepsDone === 1 && p.stepsTotal === 2);
}

console.log("مسیرهای قطعی دستیار (بدون تماس با مدل)");
check("نتایج آزمون‌های من", deterministicIntent("نتایج آزمون‌های من")?.tool === "my_test_results");
check("جلسات من", deterministicIntent("جلسات من را نشان بده")?.tool === "my_sessions");
check("بازکردن صفحه", JSON.stringify(deterministicIntent("برو به پرونده")) === JSON.stringify({ tool: "open_page", args: { page: "dossier" } }));
check("جست‌وجوی آزمون با کلیدواژه", deterministicIntent("آزمون‌های استرس را نشان بده")?.tool === "search_tests" && String(deterministicIntent("آزمون‌های استرس را نشان بده")?.args.query).includes("استرس"));
check("تمرین‌های امروز", deterministicIntent("تمرین‌های امروز من")?.tool === "active_exercises");
check("پرسش آزاد به مدل می‌رود", deterministicIntent("چرا شب‌ها خوابم نمی‌برد؟") === null && deterministicIntent("  ") === null);

console.log("تنظیمات ظاهر: محافظ خوانایی و محدوده‌ها");
check("نسبت تضاد سیاه/سفید = ۲۱", contrastRatio("#000000", "#ffffff") === 21);
check("پیش‌فرض‌ها بدون مشکل تضاد", contrastIssues(defaultTokens).length === 0);
{
  const bad = sanitizeTokens({ ink: "#e8f1fa", radius: 99, motionSpeed: 9, motionLevel: "wild", controlShape: "square" });
  check("متن ناخوانا به مقدار خوانا برمی‌گردد", bad.ink === defaultTokens.ink);
  check("گردی و سرعت در محدوده‌ی استاندارد", bad.radius === 24 && bad.motionSpeed === 1.5);
  check("مقادیر ناشناخته به پیش‌فرض امن", bad.motionLevel === "full" && bad.controlShape === "pill");
  const ok = sanitizeTokens({ motionLevel: "off", pageTransitions: false, loaderStyle: "minimal", controlShape: "rounded", radius: 16 });
  check("تنظیمات معتبر حفظ می‌شوند", ok.motionLevel === "off" && ok.pageTransitions === false && ok.loaderStyle === "minimal" && ok.controlShape === "rounded" && ok.radius === 16);
  check("تنظیمات قدیمی (بدون فیلدهای جدید) سازگار می‌مانند", sanitizeTokens({ radius: 12, primary: "#1d7cc6" }).scrollReveal === true);
}

console.log("تفسیر اختصاصی آزمون");
{
  const test: TestMeta = { id: "t", title: "مقیاس استرس", description: "سنجش استرس ادراک‌شده", short_description: "استرس ادراک‌شده در ماه اخیر", scientific_lead: null, source_reference: "Cohen 1983", ai_guidance: { not_measures: "اختلال اضطرابی را تشخیص نمی‌دهد", forbidden_claims: ["پیش‌بینی فرسودگی شغلی"], allowed_exercises: ["تنفس دیافراگمی"] } };
  const ranges = [{ dimension: "total", min_score: 0, max_score: 13, label: "پایین", description: null }, { dimension: "total", min_score: 14, max_score: 26, label: "متوسط", description: null }];
  const g = buildGuidance(test, ranges);
  check("چارچوب شامل بازه‌های همان آزمون", g.includes("0 تا 13") && g.includes("متوسط"));
  check("چارچوب شامل محدودیت و ادعاهای غیرمجاز اختصاصی و عمومی", g.includes("اختلال اضطرابی را تشخیص نمی‌دهد") && g.includes("پیش‌بینی فرسودگی شغلی") && g.includes("توصیه‌ی دارویی"));
  check("تمرین‌های مجاز همان آزمون", g.includes("تنفس دیافراگمی"));
  const result: ResultInfo = { total_score: 18, min_score: 0, max_score: 40, dimension_scores: { total: 18 }, label: "متوسط", description: null, computed_at: "2026-03-01T00:00:00Z" };
  const others = [{ title: "آزمون خواب", label: "نامنظم", date: "2026-02-01" }];
  check("بدون اجازه، سایر نتایج در پرامپت نمی‌آید", !buildInterpretationPrompt(test, ranges, result, others, false).includes("آزمون خواب"));
  check("با اجازه، سایر نتایج اضافه می‌شود", buildInterpretationPrompt(test, ranges, result, others, true).includes("آزمون خواب"));
  const parsed = parseInterpretation('{"summary":"خلاصه","detailed":"شرح","dimensions":[{"name":"کل","note":"n"},{"name":""}],"strengths":["a"],"attention":[],"connections":"","limitations":["l"],"suggestions":[{"title":"تنفس","how":"۵ دقیقه"}],"path_hint":"h","referral":""}');
  check("تجزیه‌ی بخش‌های تفسیر", parsed !== null && parsed.dimensions.length === 1 && parsed.suggestions[0].title === "تنفس");
  check("متن غیر JSON ← null (نمایش متن خام)", parseInterpretation("تفسیر ساده") === null);
}

console.log("آپلود رسانه");
check("نوع غیرمجاز رد می‌شود", validateFile({ type: "image/svg+xml", size: 10 }, ["image/png"], 100) !== null);
check("حجم بیش از سقف رد می‌شود", validateFile({ type: "image/png", size: 101 }, ["image/png"], 100) !== null);
check("فایل خالی رد می‌شود", validateFile({ type: "image/png", size: 0 }, ["image/png"], 100) !== null);
check("فایل معتبر پذیرفته می‌شود", validateFile({ type: "image/png", size: 50 }, ["image/png"], 100) === null);
check("مسیر قطعی بر اساس هش (جلوگیری از تکرار)", storagePathFor("/uploads/2026/", "a".repeat(64), "image/webp") === `uploads/2026/${"a".repeat(32)}.webp`);

console.log("چیدمان تفسیر (Builder امن)");
{
  const good = { version: 2, updated_at: "2026-01-01", blocks: [{ id: "a", type: "summary", enabled: true }, { id: "b", type: "referral", referral: "به متخصص مراجعه کنید", condition: { min: 20 } }] };
  const l = parseLayout(good);
  check("چیدمان معتبر پذیرفته می‌شود", l !== null && l.version === 2 && l.blocks.length === 2);
  check("بلوک ناشناخته حذف می‌شود", parseLayout({ blocks: [{ id: "x", type: "evil" }, { id: "y", type: "text", note: "ok" }] })?.blocks.length === 1);
  check("ورودی نامعتبر رد می‌شود", parseLayout(null) === null && parseLayout({}) === null && parseLayout({ blocks: [] }) === null && parseLayout({ blocks: [{ type: "evil" }] }) === null);
  check("variant نامعتبر به پیش‌فرض برمی‌گردد", sanitizeBlock({ id: "v", type: "text", variant: "<img>" })?.variant === "default");
  check("بازه‌ی وارونه مرتب می‌شود", sanitizeBlock({ id: "r", type: "range_note", ranges: [{ min: 30, max: 10, label: "L", text: "T" }] })?.ranges?.[0].min === 10);
  const r = { total_score: 25, dimension_scores: { total: 25 }, label: "بالا" };
  check("شرط نمره اعمال می‌شود", blockVisible({ ...newBlock("referral"), condition: { min: 20 } }, r) && !blockVisible({ ...newBlock("referral"), condition: { max: 10 } }, r));
  check("شرط برچسب اعمال می‌شود", blockVisible({ ...newBlock("text"), condition: { labelIn: ["بالا"] } }, r) && !blockVisible({ ...newBlock("text"), condition: { labelIn: ["پایین"] } }, r));
  check("بلوک غیرفعال نمایش داده نمی‌شود", !blockVisible({ ...newBlock("text"), enabled: false }, r));
  const v2 = nextVersion(l, l.blocks);
  check("نسخه‌ی جدید + تاریخچه", v2.version === 3 && v2.history?.length === 1 && v2.history[0].version === 2);
  let cur = nextVersion(null, defaultBlocks());
  for (let i = 0; i < 8; i++) cur = nextVersion(cur, cur.blocks);
  check("سقف تاریخچه رعایت می‌شود", cur.history?.length === 5 && cur.version === 9);
  check("پیش‌فرض شامل گفت‌وگو و مسیر است", defaultBlocks().some((b) => b.type === "followups") && defaultBlocks().some((b) => b.type === "path_cta"));
}
console.log("چندزبانگی");
{
  const langs: Lang[] = ["fa", "en", "ar"];
  const keys = Object.keys(DICTS.fa);
  check("هر سه زبان همه‌ی کلیدها را دارند", langs.every((l) => keys.every((k) => typeof (DICTS[l] as Record<string, string>)[k] === "string" && (DICTS[l] as Record<string, string>)[k].length > 0)), `${keys.length} کلید`);
  check("جهت زبان‌ها", dirOf("fa") === "rtl" && dirOf("ar") === "rtl" && dirOf("en") === "ltr");
}
console.log("ابزارهای دستیار");
{
  const personal = ["my_test_results", "growth_overview", "active_exercises", "my_sessions", "available_slots", "submit_content_request"];
  check("ابزار شخصی در دسترس مهمان نیست", personal.every((t) => !GUEST_TOOLS.has(t)));
  check("ابزار عمومی برای مهمان باز است", ["search_tests", "search_articles", "search_books", "search_magazines", "search_psychologists", "open_page"].every((t) => GUEST_TOOLS.has(t)));
  check("ثبت پیشنهاد حساس و نیازمند تأیید است", SENSITIVE_TOOLS.has("submit_content_request"));
  check("پیام نیاز به ورود خالی نیست", AUTH_REQUIRED_MESSAGE.length > 5);
}

console.log("معماری مستقل آزمون‌ها (TestPackage)");
{
  const raw = {
    manifest: { test_id: "stress-v1", slug: "stress-v1", version: "v1.0", status: "published", review_status: "approved" },
    metadata: { slug: "stress-v1", title_fa: "آزمون نمونه <b>تگ</b>", duration_minutes: 10 },
    questions: [
      { id: "q1", prompt: "سؤال اول", type: "likert", dimension: "استرس", is_required: true, options: [{ id: "o1", label: "کم", score: 1 }, { id: "o2", label: "زیاد", score: 5 }] },
      { id: "q2", prompt: "سؤال معکوس", type: "single_choice", dimension: "آرامش", reverse_scored: true, is_required: true, options: [{ id: "o3", label: "اصلاً", score: 1 }, { id: "o4", label: "همیشه", score: 5 }] },
    ],
    scoring: { method: "sum", subscales: [{ id: "s1", name: "استرس", formula: "sum" }, { id: "s2", name: "آرامش", formula: "sum" }] },
    interpretations: {
      enabled: true,
      ranges: [
        { id: "r1", dimension: "total", min_score: 2, max_score: 6, label: "مطلوب", description: "وضعیت متعادل" },
        { id: "r2", dimension: "استرس", min_score: 4, max_score: 5, label: "بالا", description: "نیازمند توجه" },
      ],
    },
    ai_interpretation: { enabled: false },
  };
  const v = validateTestPackage(raw);
  check("بسته معتبر تایید و HTML پاک‌سازی می‌شود", v.valid && v.sanitized !== null && v.sanitized.metadata.title_fa === "آزمون نمونه تگ");
  check("بسته نامعتبر (بدون سؤال/اسلاگ) رد می‌شود", !validateTestPackage({ metadata: { slug: "Bad Slug!" }, questions: [] }).valid);
  if (v.sanitized) {
    const out = evaluatePackage(v.sanitized, { q1: ["o2"], q2: ["o4"] }); // q1=5, q2 reverse(5->1), total=6
    check("محاسبه امتیاز کل و نمره‌گذاری معکوس", out.total_score === 6 && out.dimension_scores["استرس"] === 5 && out.dimension_scores["آرامش"] === 1);
    check("استخراج تفسیر آماده و خرده‌مقیاس‌ها", out.interpretation.label === "مطلوب" && out.subscale_interpretations.some((s) => s.dimension === "استرس" && s.label === "بالا"));
    const bundle = toPackageFileBundle(v.sanitized);
    const roundtrip = fromPackageFileBundle(bundle);
    check("تبدیل رفت‌وبرگشت ساختار چندفایلی", roundtrip.valid && roundtrip.sanitized?.questions.length === 2);
    const diff = diffTestVersions(
      { questions: [{ prompt: "سؤال اول", type: "likert", dimension: "استرس" }], scoringMethod: "sum", interpretationsCount: 1 },
      { questions: v.sanitized.questions, scoringMethod: "sum", interpretationsCount: 2 }
    );
    check("تشخیص تغییرات بین دو نسخه", diff.questionsAdded === 1 && diff.interpretationsChanged);
  }
}

console.log(`\nنتیجه: ${passed} موفق، ${failed} ناموفق`);
if (failed > 0) process.exit(1);
