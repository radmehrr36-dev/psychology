import type { SafeFormulaKind, TestPackage, TestPackageQuestion } from "./types";

export interface ComputedTestOutcome {
  total_score: number;
  min_score: number;
  max_score: number;
  dimension_scores: Record<string, number>;
  interpretation: {
    label?: string;
    description?: string;
    dimension?: string;
  };
  subscale_interpretations: Array<{
    dimension: string;
    score: number;
    label?: string;
    description?: string;
  }>;
  version_label: string;
}

function questionScoreRange(q: TestPackageQuestion): { min: number; max: number } {
  const scores = q.options.map((o) => o.score);
  const w = q.weight ?? 1;
  if (q.type === "multi_choice") {
    const min = scores.filter((s) => s < 0).reduce((a, b) => a + b, 0) * w;
    const max = scores.filter((s) => s > 0).reduce((a, b) => a + b, 0) * w;
    return { min, max };
  }
  return { min: Math.min(...scores) * w, max: Math.max(...scores) * w };
}

function scoreQuestion(q: TestPackageQuestion, selectedOptionIds: string[]): { raw: number; answered: boolean } {
  if (!selectedOptionIds || selectedOptionIds.length === 0) return { raw: 0, answered: false };
  const selected = q.options.filter((o) => selectedOptionIds.includes(o.id));
  if (selected.length === 0) return { raw: 0, answered: false };
  const w = q.weight ?? 1;
  if (q.type === "multi_choice") {
    const sum = selected.reduce((a, o) => a + o.score, 0);
    return { raw: sum * w, answered: true };
  }
  let s = selected[0].score;
  if (q.reverse_scored) {
    const min = Math.min(...q.options.map((o) => o.score));
    const max = Math.max(...q.options.map((o) => o.score));
    s = max + min - s;
  }
  return { raw: s * w, answered: true };
}

function applyFormula(formula: SafeFormulaKind, items: Array<{ score: number; min: number; max: number }>): { value: number; min: number; max: number } {
  if (items.length === 0) return { value: 0, min: 0, max: 0 };
  const sum = items.reduce((a, x) => a + x.score, 0);
  const minSum = items.reduce((a, x) => a + x.min, 0);
  const maxSum = items.reduce((a, x) => a + x.max, 0);
  if (formula === "average") {
    return {
      value: Math.round((sum / items.length) * 100) / 100,
      min: Math.round((minSum / items.length) * 100) / 100,
      max: Math.round((maxSum / items.length) * 100) / 100,
    };
  }
  if (formula === "percentage") {
    const span = maxSum - minSum;
    return {
      value: span > 0 ? Math.round(((sum - minSum) / span) * 10000) / 100 : 0,
      min: 0,
      max: 100,
    };
  }
  return { value: Math.round(sum * 100) / 100, min: minSum, max: maxSum };
}

/**
 * موتور امن محاسبه‌ی امتیاز و تفسیر آماده بر اساس بسته‌ی استاندارد آزمون.
 * هیچ کد دلخواهی اجرا نمی‌شود.
 */
export function evaluatePackage(pkg: TestPackage, answers: Record<string, string[]>): ComputedTestOutcome {
  const perQuestion = pkg.questions.map((q) => {
    const res = scoreQuestion(q, answers[q.id] ?? []);
    const rng = questionScoreRange(q);
    return { q, score: res.raw, answered: res.answered, min: rng.min, max: rng.max };
  });

  const totalCalc = applyFormula(
    pkg.scoring.method,
    perQuestion.filter((x) => x.answered || x.q.is_required).map((x) => ({ score: x.score, min: x.min, max: x.max }))
  );
  const minScore = pkg.scoring.min_score ?? totalCalc.min;
  const maxScore = pkg.scoring.max_score ?? totalCalc.max;

  const dimensionScores: Record<string, number> = { total: totalCalc.value };
  const dimNames = new Set<string>();
  for (const q of pkg.questions) if (q.dimension) dimNames.add(q.dimension);

  for (const dim of dimNames) {
    const subDef = pkg.scoring.subscales.find((s) => s.name === dim || s.id === dim);
    const items = perQuestion
      .filter((x) => (subDef?.question_ids?.length ? subDef.question_ids.includes(x.q.id) : x.q.dimension === dim))
      .map((x) => ({ score: x.score, min: x.min, max: x.max }));
    const calc = applyFormula(subDef?.formula ?? pkg.scoring.method, items);
    dimensionScores[dim] = calc.value;
  }

  // خرده‌مقیاس‌هایی که با question_ids تعریف شده‌اند اما نام‌شان در dimension سؤالات نیست
  for (const sub of pkg.scoring.subscales) {
    if (sub.name in dimensionScores) continue;
    const items = perQuestion
      .filter((x) => (sub.question_ids?.length ? sub.question_ids.includes(x.q.id) : x.q.dimension === sub.name))
      .map((x) => ({ score: x.score, min: x.min, max: x.max }));
    if (items.length > 0) dimensionScores[sub.name] = applyFormula(sub.formula, items).value;
  }

  const findRange = (dim: string, val: number) =>
    pkg.interpretations.ranges.find((r) => r.dimension === dim && val >= r.min_score && val <= r.max_score);

  const totalRange = pkg.interpretations.enabled ? findRange("total", totalCalc.value) : undefined;
  const subscaleInterpretations = Object.entries(dimensionScores)
    .filter(([k]) => k !== "total")
    .map(([dim, score]) => {
      const rng = pkg.interpretations.enabled ? findRange(dim, score) : undefined;
      return { dimension: dim, score, label: rng?.label, description: rng?.description };
    });

  return {
    total_score: totalCalc.value,
    min_score: minScore,
    max_score: maxScore,
    dimension_scores: dimensionScores,
    interpretation: totalRange ? { label: totalRange.label, description: totalRange.description, dimension: "total" } : {},
    subscale_interpretations: subscaleInterpretations,
    version_label: pkg.manifest.version,
  };
}
