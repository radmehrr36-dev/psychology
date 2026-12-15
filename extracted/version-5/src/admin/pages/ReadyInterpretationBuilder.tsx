import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Eye, GitCompare, Loader2, Plus, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { backend } from "../../lib/backend";
import { useAuth } from "../../lib/auth";
import type { TestInterpretation, TestOption, TestQuestion, TestRow, TestVersion } from "../../lib/types";
import { Sheet } from "../../design/ui";
import { Button, Card, inputClass, useToast } from "../ui";
import { buildPackageFromDb, diffTestVersions, toPackageFileBundle } from "../../tests-engine/adapter";
import { defaultReadyBlocks, validateTestPackage } from "../../tests-engine/schema";
import type { ReadyBlockType, ReadyLayoutBlock, TestPackage } from "../../tests-engine/types";
import { cn } from "../../utils/cn";

const READY_BLOCK_FA: Record<ReadyBlockType, string> = {
  header: "عنوان و تاریخ نتیجه",
  total_score: "امتیاز کل و نوار پیشرفت",
  status_badge: "کارت وضعیت سطح نتیجه",
  standard_interpretation: "تفسیر استاندارد بازه",
  subscales_table: "جدول خرده‌مقیاس‌ها و ابعاد",
  range_message: "پیام اختصاصی بازه‌ی امتیازی",
  text_note: "متن توضیحی مدیر",
  scientific_disclaimer: "توضیح علمی و سلب مسئولیت",
  specialist_referral: "کارت ارجاع به مشاور",
  divider: "جداکننده",
};

/**
 * ابزار مدیریت بسته‌ی مستقل آزمون + ویرایشگر چیدمان تفسیر آماده + مقایسه و Import/Export:
 * • فعال/غیرفعال‌کردن مستقل تفسیر آماده و تفسیر هوش مصنوعی
 * • ویرایشگر بلوک‌های تفسیر آماده (با پیش‌نمایش امن)
 * • خروجی گرفتن JSON تک‌فایلی یا ساختار چندفایلی (tests/{slug}/...)
 * • واردکردن بسته JSON با اعتبارسنجی کامل پیش از اعمال به پیش‌نویس
 * • مقایسه‌ی دو نسخه از آزمون
 */
export function TestPackageTools({
  test,
  versions,
  activeVersion,
  questions,
  options,
  interpretations,
  onImportedDraft,
}: {
  test: TestRow & { ai_guidance?: Record<string, unknown> | null };
  versions: TestVersion[];
  activeVersion: TestVersion | null;
  questions: TestQuestion[];
  options: TestOption[];
  interpretations: TestInterpretation[];
  onImportedDraft: (versionId: string) => Promise<void>;
}) {
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can("tests", "write");

  const [readyEnabled, setReadyEnabled] = useState(true);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [externalUrl, setExternalUrl] = useState("");
  const [blocks, setBlocks] = useState<ReadyLayoutBlock[]>(defaultReadyBlocks);
  const [addType, setAddType] = useState<ReadyBlockType>("text_note");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<{ errors: string[]; warnings: string[]; pkg: TestPackage | null } | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareWithId, setCompareWithId] = useState<string>("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const g = (test.ai_guidance ?? {}) as Record<string, unknown>;
    setAiEnabled(g.ai_enabled !== false);
    setExternalUrl(typeof g.external_package_url === "string" ? g.external_package_url : "");
    const ready = (g.ready_interpretation && typeof g.ready_interpretation === "object" ? g.ready_interpretation : {}) as Record<string, unknown>;
    setReadyEnabled(ready.enabled !== false);
    const b = (ready.layout as { blocks?: ReadyLayoutBlock[] } | undefined)?.blocks;
    setBlocks(Array.isArray(b) && b.length > 0 ? b : defaultReadyBlocks());
  }, [test]);

  const saveConfig = async () => {
    if (!backend || !canWrite) return;
    const url = externalUrl.trim();
    if (url && !/^(\/tests-packages\/[a-z0-9-]+\/package\.json|https:\/\/[a-z0-9.-]+\/.*\.json)$/i.test(url)) {
      return notify("آدرس بسته باید مسیر امن /tests-packages/.../package.json یا لینک https://...*.json باشد.", "error");
    }
    setSaving(true);
    const { data } = await backend.from("tests").select("ai_guidance").eq("id", test.id).maybeSingle();
    const cur = ((data as { ai_guidance?: unknown } | null)?.ai_guidance ?? {}) as Record<string, unknown>;
    const nextGuidance = {
      ...cur,
      ai_enabled: aiEnabled,
      external_package_url: url || null,
      ready_interpretation: {
        enabled: readyEnabled,
        layout: {
          version: (((cur.ready_interpretation as Record<string, unknown> | undefined)?.layout as { version?: number } | undefined)?.version ?? 0) + 1,
          updated_at: new Date().toISOString(),
          blocks,
        },
      },
    };
    const { error } = await backend.from("tests").update({ ai_guidance: nextGuidance }).eq("id", test.id);
    setSaving(false);
    if (error) return notify("ذخیره تنظیمات بسته ناموفق بود (مطمئن شوید ستون ai_guidance در دیتابیس موجود است).", "error");
    notify("تنظیمات مستقل تفسیر آماده و بسته ذخیره شد.");
  };

  const downloadJson = (multiFile: boolean) => {
    const pkg = buildPackageFromDb({ test, version: activeVersion, questions, options, interpretations });
    const data = multiFile ? toPackageFileBundle(pkg) : pkg;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${test.slug}-${pkg.manifest.version}${multiFile ? "-bundle" : "-package"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    notify(multiFile ? "خروجی ساختار چندفایلی (tests/{id}/...) آماده شد." : "خروجی استاندارد TestPackage آماده شد.");
  };

  const handleImportFile = async (file: File) => {
    setImportReport(null);
    if (file.size > 2 * 1024 * 1024) return notify("حجم فایل بسته باید کمتر از ۲ مگابایت باشد.", "error");
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as Record<string, unknown>;
      // پشتیبانی از هر دو فرمت تک‌فایلی و چندفایلی
      const normalized =
        "manifest.json" in raw
          ? {
              manifest: raw["manifest.json"],
              metadata: raw["metadata.json"],
              questions: raw["questions.json"],
              scoring: raw["scoring.json"],
              interpretations: raw["interpretations.json"],
              ai_interpretation: raw["ai-interpretation.json"],
              references: raw["references.json"],
            }
          : raw;
      const res = validateTestPackage(normalized);
      setImportReport({ errors: res.errors, warnings: res.warnings, pkg: res.sanitized });
      if (!res.valid) notify("فایل بسته دارای خطای اعتبارسنجی است؛ وارد نشد تا آزمون خراب نشود.", "error");
      else notify("بسته اعتبارسنجی شد؛ آماده‌ی واردکردن به‌عنوان نسخه‌ی پیش‌نویس جدید.");
    } catch {
      notify("فایل JSON معتبر نیست.", "error");
    }
  };

  const applyImportedAsNewDraft = async () => {
    if (!backend || !importReport?.pkg || !canWrite) return;
    const pkg = importReport.pkg;
    setImporting(true);
    try {
      const label = `${pkg.manifest.version.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 12) || "imp"}-${Date.now().toString(36).slice(-4)}`;
      const { data: ver, error: vErr } = await backend
        .from("test_versions")
        .insert({
          test_id: test.id,
          version_label: label,
          status: "draft",
          scoring_rules: { method: pkg.scoring.method, description: pkg.scoring.description },
        })
        .select("id")
        .single();
      if (vErr || !ver) throw vErr ?? new Error("version_create_failed");

      for (const [qi, q] of pkg.questions.entries()) {
        const mappedType = q.type === "multi_choice" ? "multi_choice" : q.type === "likert" ? "likert" : "single_choice";
        const { data: qRow, error: qErr } = await backend
          .from("test_questions")
          .insert({
            version_id: ver.id,
            prompt: q.prompt,
            help_text: q.help_text ?? null,
            type: mappedType,
            is_required: q.is_required,
            dimension: q.dimension ?? null,
            sort_order: qi,
          })
          .select("id")
          .single();
        if (qErr || !qRow) throw qErr ?? new Error("question_insert_failed");
        if (q.options.length > 0) {
          const { error: oErr } = await backend.from("test_question_options").insert(
            q.options.map((o, oi) => ({
              question_id: qRow.id,
              label: o.label,
              value: o.value,
              score: o.score,
              sort_order: oi,
            }))
          );
          if (oErr) throw oErr;
        }
      }

      if (pkg.interpretations.ranges.length > 0) {
        const { error: iErr } = await backend.from("test_interpretations").insert(
          pkg.interpretations.ranges.map((r, ri) => ({
            version_id: ver.id,
            dimension: r.dimension || "total",
            min_score: r.min_score,
            max_score: r.max_score,
            label: r.label,
            description: r.description || r.label,
            sort_order: ri,
          }))
        );
        if (iErr) throw iErr;
      }

      setImportReport(null);
      notify(`نسخه‌ی پیش‌نویس جدید (${label}) از روی بسته ساخته شد. نسخه‌ی منتشرشده‌ی فعلی دست‌نخورده ماند.`);
      await onImportedDraft(ver.id);
    } catch {
      notify("واردکردن بسته ناموفق بود. نسخه‌ی فعلی تغییری نکرد.", "error");
    } finally {
      setImporting(false);
    }
  };

  const moveBlock = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  };

  const compareTarget = versions.find((v) => v.id === compareWithId) ?? null;
  const compareSnapshot = (compareTarget?.snapshot ?? null) as { questions?: Array<{ prompt: string; type: string; dimension?: string | null }>; interpretations?: unknown[] } | null;
  const diff = compareTarget
    ? diffTestVersions(
        {
          questions: compareSnapshot?.questions ?? [],
          scoringMethod: String((compareTarget.scoring_rules as { method?: string } | null)?.method ?? "sum"),
          interpretationsCount: Array.isArray(compareSnapshot?.interpretations) ? compareSnapshot.interpretations.length : 0,
        },
        {
          questions: questions.map((q) => ({ prompt: q.prompt, type: q.type, dimension: q.dimension })),
          scoringMethod: String((activeVersion?.scoring_rules as { method?: string } | null)?.method ?? "sum"),
          interpretationsCount: interpretations.length,
        }
      )
    : null;

  return (
    <Card className="mt-5 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-extrabold text-ink">معماری مستقل آزمون و تنظیمات تفسیر آماده</h2>
          <p className="mt-0.5 text-[12.5px] leading-6 text-body">
            تفسیر آماده و تفسیر هوش مصنوعی مستقل از هم هستند؛ خروجی استاندارد بسته برای سرور خارجی، واردکردن پیش‌نویس جدید و مقایسه‌ی نسخه‌ها.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => downloadJson(false)}><Download className="h-3.5 w-3.5" />خروجی JSON</Button>
          <Button variant="secondary" size="sm" onClick={() => downloadJson(true)}><Download className="h-3.5 w-3.5" />ساختار پوشه‌ای</Button>
          {versions.length > 1 && (
            <Button variant="secondary" size="sm" onClick={() => { setCompareWithId(versions.find((v) => v.id !== activeVersion?.id)?.id ?? ""); setCompareOpen(true); }}>
              <GitCompare className="h-3.5 w-3.5" />مقایسه نسخه‌ها
            </Button>
          )}
        </div>
      </div>

      {/* فعال/غیرفعال‌سازی مستقل دو سیستم تفسیر + نشانی بسته‌ی خارجی */}
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl bg-[var(--c-soft)] px-4 py-3 text-[13px] font-bold text-ink">
          <span>فعال‌بودن تفسیر آماده</span>
          <input type="checkbox" checked={readyEnabled} onChange={(e) => setReadyEnabled(e.target.checked)} disabled={!canWrite} className="h-4 w-4" />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl bg-[var(--c-soft)] px-4 py-3 text-[13px] font-bold text-ink">
          <span>فعال‌بودن تفسیر هوش مصنوعی</span>
          <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} disabled={!canWrite} className="h-4 w-4" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] font-bold text-ink">آدرس بسته‌ی مستقل (اختیاری)</span>
          <input dir="ltr" value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} disabled={!canWrite} placeholder="/tests-packages/stress/package.json" className={`${inputClass} text-left text-[12px]`} />
        </label>
      </div>

      {/* واردکردن فایل JSON امن */}
      {canWrite && (
        <div className="mb-4 rounded-2xl border border-dashed border-[var(--c-line-strong)] bg-white/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-bold text-ink">واردکردن بسته‌ی JSON به نسخه‌ی پیش‌نویس جدید</p>
              <p className="text-[12px] text-body">فایل ابتدا کامل اعتبارسنجی می‌شود؛ هیچ فایل نامعتبری آزمون منتشرشده را خراب نمی‌کند.</p>
            </div>
            <div>
              <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handleImportFile(f); }} />
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}><Upload className="h-3.5 w-3.5" />انتخاب فایل بسته</Button>
            </div>
          </div>
          {importReport && (
            <div className="mt-3 rounded-xl bg-white p-3 text-[12.5px]">
              {importReport.errors.length > 0 ? (
                <ul className="list-inside list-disc text-[#a33a34]">
                  {importReport.errors.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              ) : importReport.pkg ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#256b5e]">
                    بسته‌ی معتبر: «{importReport.pkg.metadata.title_fa}» · {importReport.pkg.questions.length.toLocaleString("fa-IR")} سؤال · {importReport.pkg.interpretations.ranges.length.toLocaleString("fa-IR")} بازه
                  </span>
                  <Button size="sm" onClick={() => void applyImportedAsNewDraft()} loading={importing}>ساخت نسخه‌ی پیش‌نویس جدید</Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* ویرایشگر چیدمان تفسیر آماده */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13.5px] font-extrabold text-ink">طراحی اختصاصی چیدمان تفسیر آماده</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(true)}><Eye className="h-3.5 w-3.5" />پیش‌نمایش چیدمان</Button>
          <Button size="sm" onClick={() => void saveConfig()} loading={saving} disabled={!canWrite}><Save className="h-3.5 w-3.5" />ذخیره‌ی چیدمان آماده</Button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-2 rounded-2xl bg-[var(--c-soft)] p-3">
        <label className="block min-w-52 flex-1">
          <span className="mb-1 block text-[12px] font-bold text-ink">افزودن بلوک به تفسیر آماده</span>
          <select value={addType} onChange={(e) => setAddType(e.target.value as ReadyBlockType)} className={inputClass} disabled={!canWrite}>
            {(Object.keys(READY_BLOCK_FA) as ReadyBlockType[]).map((t) => <option key={t} value={t}>{READY_BLOCK_FA[t]}</option>)}
          </select>
        </label>
        <Button variant="secondary" size="sm" disabled={!canWrite} onClick={() => { const b: ReadyLayoutBlock = { id: `rb-${Date.now().toString(36)}`, type: addType, enabled: true }; setBlocks([...blocks, b]); setEditingId(b.id); }}>
          <Plus className="h-3.5 w-3.5" />افزودن
        </Button>
        <Button variant="ghost" size="sm" disabled={!canWrite} onClick={() => setBlocks(defaultReadyBlocks())}><RotateCcw className="h-3.5 w-3.5" />پیش‌فرض</Button>
      </div>

      <ol className="space-y-2">
        {blocks.map((b, i) => (
          <li key={b.id} className={cn("rounded-2xl border p-3", b.enabled ? "border-[var(--c-line)] bg-white/70" : "border-dashed border-[var(--c-line-strong)] opacity-70")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setEditingId(editingId === b.id ? null : b.id)} className="text-right">
                <span className="text-[13px] font-extrabold text-ink">{(i + 1).toLocaleString("fa-IR")}. {b.title || READY_BLOCK_FA[b.type]}</span>
                <span className="mr-2 text-[11.5px] text-fog">({READY_BLOCK_FA[b.type]})</span>
              </button>
              <span className="flex items-center">
                <button type="button" onClick={() => moveBlock(i, -1)} disabled={i === 0 || !canWrite} className="ds-icon-btn !h-8 !w-8" aria-label="بالا"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => moveBlock(i, 1)} disabled={i === blocks.length - 1 || !canWrite} className="ds-icon-btn !h-8 !w-8" aria-label="پایین"><ArrowDown className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, enabled: !x.enabled } : x)))} disabled={!canWrite} className="ds-btn ds-btn--ghost ds-btn--sm !min-h-8 !px-2 text-[12px]">{b.enabled ? "غیرفعال" : "فعال"}</button>
                <button type="button" onClick={() => setBlocks(blocks.filter((x) => x.id !== b.id))} disabled={!canWrite} className="ds-icon-btn !h-8 !w-8 text-[#a33a34]" aria-label="حذف"><Trash2 className="h-3.5 w-3.5" /></button>
              </span>
            </div>
            {editingId === b.id && (
              <div className="mt-2.5 grid gap-2 border-t border-[var(--c-line)] pt-2.5 md:grid-cols-2">
                <input value={b.title ?? ""} onChange={(e) => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, title: e.target.value } : x)))} placeholder="عنوان سفارشی" className={inputClass} />
                <input type="number" value={b.condition?.min ?? ""} onChange={(e) => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, condition: { ...(x.condition ?? {}), min: e.target.value === "" ? null : Number(e.target.value) } } : x)))} placeholder="شرط: حداقل نمره (اختیاری)" className={inputClass} />
                {(b.type === "text_note" || b.type === "scientific_disclaimer" || b.type === "specialist_referral" || b.type === "range_message") && (
                  <textarea value={b.body ?? ""} onChange={(e) => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, body: e.target.value } : x)))} rows={2} placeholder="متن سفارشی" className={`${inputClass} md:col-span-2 min-h-0 py-2`} />
                )}
              </div>
            )}
          </li>
        ))}
      </ol>

      <Sheet open={compareOpen} onClose={() => setCompareOpen(false)} title="مقایسه‌ی نسخه‌ها" size="lg">
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-bold text-ink">مقایسه‌ی نسخه‌ی فعلی ({activeVersion?.version_label}) با:</span>
            <select value={compareWithId} onChange={(e) => setCompareWithId(e.target.value)} className={inputClass}>
              {versions.filter((v) => v.id !== activeVersion?.id).map((v) => (
                <option key={v.id} value={v.id}>{v.version_label} ({v.status})</option>
              ))}
            </select>
          </label>
          {diff ? (
            <div className="rounded-2xl bg-[var(--c-soft)] p-4 text-[13px] leading-7">
              <p className="font-bold text-ink">
                اضافه‌شده: {diff.questionsAdded.toLocaleString("fa-IR")} · حذف‌شده: {diff.questionsRemoved.toLocaleString("fa-IR")} · تغییریافته: {diff.questionsChanged.toLocaleString("fa-IR")}
              </p>
              {diff.details.length === 0 ? (
                <p className="mt-1 text-body">تفاوتی یافت نشد (توجه: مقایسه‌ی نسخه‌ی غیرمنتشرشده فقط پس از انتشار snapshot کامل دارد).</p>
              ) : (
                <ul className="mt-2 space-y-1 text-body">{diff.details.map((d, i) => <li key={i}>{d}</li>)}</ul>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-body">نسخه‌ی دیگری برای مقایسه نیست.</p>
          )}
        </div>
      </Sheet>

      <Sheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="پیش‌نمایش ترتیب بلوک‌های تفسیر آماده">
        <ol className="space-y-2">
          {blocks.filter((b) => b.enabled).map((b, i) => (
            <li key={b.id} className="rounded-xl bg-[var(--c-soft)] px-4 py-2.5 text-[13px] font-bold text-ink">
              {(i + 1).toLocaleString("fa-IR")}. {b.title || READY_BLOCK_FA[b.type]}
            </li>
          ))}
        </ol>
      </Sheet>
      {importing && <Loader2 className="mt-2 h-4 w-4 animate-spin" />}
    </Card>
  );
}
