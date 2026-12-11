import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Eye, History, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { Button, Card, inputClass, useToast } from "../ui";
import { Sheet } from "../../design/ui";
import { cn } from "../../utils/cn";
import {
  BLOCK_FA, BLOCK_TYPES, BLOCK_VARIANTS, DEFAULT_VARIANT, MAX_HISTORY, blockVisible, defaultBlocks, newBlock, newId, nextVersion,
  parseLayout, sanitizeBlock, type BlockType, type InterpretLayout, type LayoutBlock, type ResultLike,
} from "../../interpretation/layout";

/**
 * «طراحی اختصاصی تفسیر هوش مصنوعی» — Visual Interpretation Builder امن برای هر آزمون.
 * • فقط بلوک‌های از پیش تعریف‌شده؛ بدون eval، بدون HTML/CSS دلخواه، بدون اجرای کد.
 * • ذخیره‌سازی در tests.ai_guidance.layout با نسخه‌بندی و تاریخچه‌ی قابل بازیابی.
 * • پیش‌نمایش با داده‌ی آزمایشی پیش از انتشار؛ نتایج واقعی کاربران دست‌نخورده می‌مانند
 *   چون خروجی ذخیره‌شده‌ی هر نتیجه رندر می‌شود، نه قالب زنده.
 */
const SAMPLE_RESULT: ResultLike = { total_score: 18, dimension_scores: { total: 18, اضطراب: 12, خلق: 6 }, label: "متوسط" };
const SAMPLE_INTERP = {
  summary: "خلاصه‌ی نمونه: نمره در بازه‌ی متوسط قرار دارد.",
  detailed: "متن تفصیلی نمونه برای پیش‌نمایش چیدمان.",
  dimensions: [{ name: "اضطراب", note: "توضیح نمونه‌ی بُعد." }],
  strengths: ["نقطه‌ی قوت نمونه"], attention: ["حوزه‌ی نمونه"], limitations: ["محدودیت نمونه"],
  suggestions: [{ title: "تمرین نمونه", how: "شیوه‌ی انجام نمونه." }],
};

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12.5px] font-bold text-ink">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-[11.5px] text-body">{hint}</span>}
    </label>
  );
}

function BlockEditor({ block, onChange }: { block: LayoutBlock; onChange: (b: LayoutBlock) => void }) {
  const set = <K extends keyof LayoutBlock>(k: K, v: LayoutBlock[K]) => onChange({ ...block, [k]: v });
  const variants = BLOCK_VARIANTS[block.type] ?? [DEFAULT_VARIANT];
  const needsRanges = block.type === "dimension" || block.type === "range_note";
  return (
    <div className="space-y-2.5 rounded-2xl border border-[var(--c-line)] bg-white/70 p-3.5">
      <div className="grid gap-2.5 md:grid-cols-2">
        <Field label="عنوان نمایشی (اختیاری)"><input value={block.title ?? ""} onChange={(e) => set("title", e.target.value)} maxLength={120} className={inputClass} placeholder={BLOCK_FA[block.type].title} /></Field>
        {variants.length > 1 && (
          <Field label="قالب نمایش">
            <select value={block.variant ?? DEFAULT_VARIANT} onChange={(e) => set("variant", e.target.value)} className={inputClass}>
              {variants.map((v) => <option key={v} value={v}>{v === "default" ? "پیش‌فرض" : v}</option>)}
            </select>
          </Field>
        )}
      </div>
      {(block.type === "text" || block.type === "warning" || block.type === "intro") && (
        <Field label={block.type === "intro" ? "متن معرفی" : "متن"} hint="متن ساده؛ تگ HTML پذیرفته نیست."><textarea value={block.note ?? ""} onChange={(e) => set("note", e.target.value)} rows={3} maxLength={2000} className={`${inputClass} min-h-0 py-2 leading-7`} /></Field>
      )}
      {block.type === "dimension" && (
        <>
          <div className="grid gap-2.5 md:grid-cols-2">
            <Field label="نام بُعد (دقیقاً مطابق نتیجه)"><input value={block.dimension ?? ""} onChange={(e) => set("dimension", e.target.value)} maxLength={60} className={inputClass} placeholder="مثلاً: اضطراب" /></Field>
          </div>
          <Field label="توضیح علمی اختصاصی این بُعد"><textarea value={block.dimensionNote ?? ""} onChange={(e) => set("dimensionNote", e.target.value)} rows={2} maxLength={1200} className={`${inputClass} min-h-0 py-2 leading-7`} /></Field>
        </>
      )}
      {needsRanges && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-bold text-ink">بازه‌های امتیازی و تفسیر هر بازه</p>
          <ul className="space-y-2">
            {(block.ranges ?? []).map((r, i) => (
              <li key={i} className="grid gap-1.5 rounded-xl bg-[var(--c-soft)] p-2.5 md:grid-cols-[5rem_5rem_1fr] md:items-start">
                <input type="number" value={r.min} onChange={(e) => set("ranges", (block.ranges ?? []).map((x, j) => (j === i ? { ...x, min: Number(e.target.value) } : x)))} className={inputClass} aria-label="از نمره" />
                <input type="number" value={r.max} onChange={(e) => set("ranges", (block.ranges ?? []).map((x, j) => (j === i ? { ...x, max: Number(e.target.value) } : x)))} className={inputClass} aria-label="تا نمره" />
                <div className="space-y-1.5 md:col-span-1">
                  <input value={r.label} onChange={(e) => set("ranges", (block.ranges ?? []).map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} maxLength={80} className={inputClass} placeholder="برچسب بازه" aria-label="برچسب بازه" />
                  <textarea value={r.text} onChange={(e) => set("ranges", (block.ranges ?? []).map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} rows={2} maxLength={1200} className={`${inputClass} min-h-0 py-2`} placeholder="تفسیر این بازه" aria-label="تفسیر بازه" />
                  <button type="button" onClick={() => set("ranges", (block.ranges ?? []).filter((_, j) => j !== i))} className="text-[12px] font-bold text-[#a33a34]">حذف این بازه</button>
                </div>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => set("ranges", [...(block.ranges ?? []), { min: 0, max: 10, label: "", text: "" }])} className="ds-btn ds-btn--ghost ds-btn--sm mt-2"><Plus className="h-3.5 w-3.5" />افزودن بازه</button>
        </div>
      )}
      {block.type === "referral" && (
        <Field label="متن ارجاع به مشاور" hint="آرام، شفاف و مسئولانه؛ بدون تشخیص قطعی."><textarea value={block.referral ?? ""} onChange={(e) => set("referral", e.target.value)} rows={3} maxLength={1200} className={`${inputClass} min-h-0 py-2 leading-7`} /></Field>
      )}
      <details className="rounded-xl bg-[var(--c-soft)] px-3 py-2">
        <summary className="cursor-pointer text-[12.5px] font-bold text-ink">شرط نمایش (اختیاری)</summary>
        <div className="grid gap-2 pb-1 pt-2 md:grid-cols-4">
          <Field label="بُعد"><input value={block.condition?.dimension ?? ""} onChange={(e) => set("condition", { ...(block.condition ?? {}), dimension: e.target.value.trim() || undefined })} maxLength={60} className={inputClass} placeholder="total" /></Field>
          <Field label="حداقل نمره"><input type="number" value={block.condition?.min ?? ""} onChange={(e) => set("condition", { ...(block.condition ?? {}), min: e.target.value === "" ? null : Number(e.target.value) })} className={inputClass} /></Field>
          <Field label="حداکثر نمره"><input type="number" value={block.condition?.max ?? ""} onChange={(e) => set("condition", { ...(block.condition ?? {}), max: e.target.value === "" ? null : Number(e.target.value) })} className={inputClass} /></Field>
          <Field label="برچسب‌ها (با ویرگول)"><input value={(block.condition?.labelIn ?? []).join("، ")} onChange={(e) => set("condition", { ...(block.condition ?? {}), labelIn: e.target.value.split("،").map((x) => x.trim()).filter(Boolean) })} className={inputClass} placeholder="متوسط، بالا" /></Field>
        </div>
      </details>
    </div>
  );
}

/** پیش‌نمایش امن با داده‌ی آزمایشی (همان منطق شرط نمایش نسخه‌ی کاربر) */
function Preview({ blocks }: { blocks: LayoutBlock[] }) {
  const visible = blocks.filter((b) => blockVisible(b, SAMPLE_RESULT));
  if (visible.length === 0) return <p className="rounded-2xl bg-[var(--c-soft)] px-4 py-6 text-center text-[13px] text-body">با داده‌ی آزمایشی (نمره‌ی ۱۸، برچسب «متوسط») هیچ بلوکی نمایش داده نمی‌شود؛ شرط‌ها را بررسی کنید.</p>;
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-fog">داده‌ی آزمایشی: نمره‌ی کل ۱۸ · برچسب «متوسط»</p>
      {visible.map((b) => (
        <div key={b.id} className="rounded-2xl border border-[var(--c-line)] bg-white/85 p-4">
          <p className="text-[13px] font-extrabold text-steel-deep">{b.title || BLOCK_FA[b.type].title}</p>
          {b.type === "summary" && <p className="mt-1 text-[13.5px] leading-7 text-ink">{SAMPLE_INTERP.summary}</p>}
          {b.type === "score" && <p className="mt-1 text-[13.5px] text-body">امتیاز: ۱۸ از ۴۰ · سطح: متوسط</p>}
          {b.type === "status_card" && <span className="mt-1 inline-block rounded-full bg-steel/10 px-3 py-1 text-[12.5px] font-bold text-steel-deep">متوسط</span>}
          {b.type === "dimension" && <p className="mt-1 text-[13px] leading-6 text-body">بُعد: {b.dimension || "—"} · {b.ranges?.length ?? 0} بازه · {b.dimensionNote || "بدون توضیح اختصاصی"}</p>}
          {(b.type === "text" || b.type === "intro" || b.type === "warning") && <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-body">{b.note || "(متن خالی)"}</p>}
          {b.type === "strengths" && <p className="mt-1 text-[13px] text-body">{SAMPLE_INTERP.strengths.join("، ")}</p>}
          {b.type === "attention" && <p className="mt-1 text-[13px] text-body">{SAMPLE_INTERP.attention.join("، ")}</p>}
          {b.type === "limitations" && <p className="mt-1 text-[13px] text-body">{SAMPLE_INTERP.limitations.join("، ")}</p>}
          {b.type === "range_note" && <p className="mt-1 text-[13px] text-body">{b.ranges?.length ?? 0} بازه تعریف شده</p>}
          {b.type === "referral" && <p className="mt-1 text-[13px] leading-6 text-body">{b.referral || "(متن ارجاع خالی)"}</p>}
          {b.type === "followups" && <p className="mt-1 text-[13px] text-body">[بخش گفت‌وگو درباره‌ی نتیجه]</p>}
          {b.type === "path_cta" && <p className="mt-1 text-[13px] text-body">[دکمه‌های ساخت مسیر بهبود]</p>}
          {b.type === "divider" && <hr className="mt-2 border-[var(--c-line)]" />}
        </div>
      ))}
    </div>
  );
}

export function InterpretationBuilder({ testId, testTitle }: { testId: string; testTitle: string }) {
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can("tests", "write");
  const [layout, setLayout] = useState<InterpretLayout | null>(null);
  const [blocks, setBlocks] = useState<LayoutBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addType, setAddType] = useState<BlockType>("text");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !testId) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.from("tests").select("*").eq("id", testId).maybeSingle();
      if (cancelled) return;
      const row = (data ?? null) as Record<string, unknown> | null;
      if (error || !row) {
        setLoading(false);
        return;
      }
      if (!("ai_guidance" in row)) setAvailable(false);
      const g = (row.ai_guidance && typeof row.ai_guidance === "object" ? row.ai_guidance : {}) as Record<string, unknown>;
      const parsed = parseLayout(g.layout);
      setLayout(parsed);
      setBlocks(parsed?.blocks ?? defaultBlocks());
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [testId]);

  const dirty = useMemo(() => JSON.stringify(blocks.map((b) => sanitizeBlock(b))) !== JSON.stringify(layout?.blocks ?? defaultBlocks().map((b) => sanitizeBlock(b))), [blocks, layout]);

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  };

  const save = async () => {
    if (!supabase || !canWrite) return;
    const clean = blocks.map(sanitizeBlock).filter((b): b is LayoutBlock => b !== null);
    if (clean.length === 0) return notify("دست‌کم یک بلوک معتبر لازم است.", "error");
    setSaving(true);
    const { data } = await supabase.from("tests").select("ai_guidance").eq("id", testId).maybeSingle();
    const g = ((data as { ai_guidance?: unknown } | null)?.ai_guidance ?? {}) as Record<string, unknown>;
    const next = nextVersion(parseLayout(g.layout), clean);
    const { error } = await supabase.from("tests").update({ ai_guidance: { ...g, layout: next } }).eq("id", testId);
    setSaving(false);
    if (error) return notify(/row-level|permission|42501/i.test(error.message) ? "مجوز ویرایش این آزمون را ندارید." : "ذخیره‌ی چیدمان ناموفق بود.", "error");
    setLayout(next);
    setBlocks(next.blocks);
    notify(`نسخه‌ی ${next.version.toLocaleString("fa-IR")} چیدمان تفسیر منتشر شد. نتایج قبلی کاربران بدون تغییر می‌مانند.`);
  };

  const restore = (v: number) => {
    const h = layout?.history?.find((x) => x.version === v);
    if (!h) return;
    setBlocks(h.blocks.map((b) => ({ ...b, id: `${b.id}-r${Date.now().toString(36)}` })));
    setHistoryOpen(false);
    notify(`نسخه‌ی ${v.toLocaleString("fa-IR")} بازیابی شد؛ برای اعمال، ذخیره کنید.`);
  };

  if (loading) return <Card className="mt-5 p-5"><p className="flex items-center gap-2 text-[13px] text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت چیدمان تفسیر…</p></Card>;

  return (
    <Card className="mt-5 p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold text-ink">طراحی اختصاصی تفسیر هوش مصنوعی «{testTitle}»</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(true)}><Eye className="h-4 w-4" />پیش‌نمایش</Button>
          {(layout?.history?.length ?? 0) > 0 && <Button variant="secondary" size="sm" onClick={() => setHistoryOpen(true)}><History className="h-4 w-4" />نسخه‌ها ({(layout?.history?.length ?? 0).toLocaleString("fa-IR")})</Button>}
          <Button size="sm" onClick={() => void save()} loading={saving} disabled={!canWrite || !dirty}><Save className="h-4 w-4" />ذخیره‌ی نسخه‌ی جدید</Button>
        </div>
      </div>
      <p className="mb-3 text-[12.5px] leading-6 text-body">
        بلوک‌ها را اضافه، حذف و جابه‌جا کنید. نسخه‌ی فعلی: {((layout?.version ?? 1)).toLocaleString("fa-IR")}
        {layout?.updated_at ? ` · ${new Date(layout.updated_at).toLocaleString("fa-IR", { dateStyle: "medium" })}` : " (پیش‌فرض)"}
        {!available && " · ستون ai_guidance هنوز ساخته نشده؛ پس از اجرای migration پیشنهادی، ذخیره فعال می‌شود."}
      </p>
      {!canWrite && <p className="mb-3 rounded-xl bg-[#fdf6e8] px-3 py-2 text-[12.5px] text-[#8a5a14]">برای ویرایش، مجوز «tests.write» لازم است.</p>}

      <div className="mb-3 flex flex-wrap items-end gap-2 rounded-2xl bg-[var(--c-soft)] p-3">
        <label className="block min-w-52 flex-1">
          <span className="mb-1 block text-[12.5px] font-bold text-ink">بلوک جدید</span>
          <select value={addType} onChange={(e) => setAddType(e.target.value as BlockType)} className={inputClass} disabled={!canWrite}>
            {BLOCK_TYPES.map((t) => <option key={t} value={t}>{BLOCK_FA[t].title} — {BLOCK_FA[t].desc}</option>)}
          </select>
        </label>
        <Button variant="secondary" size="sm" disabled={!canWrite} onClick={() => { const b = newBlock(addType); setBlocks([...blocks, b]); setEditing(b.id); }}>
          <Plus className="h-4 w-4" />افزودن بلوک
        </Button>
        <Button variant="ghost" size="sm" disabled={!canWrite} onClick={() => setBlocks(defaultBlocks())} title="بازنشانی به ترتیب استاندارد">
          <RotateCcw className="h-4 w-4" />چیدمان استاندارد
        </Button>
      </div>

      <ol className="space-y-2.5" aria-label="بلوک‌های تفسیر">
        {blocks.map((b, i) => (
          <li key={b.id} className={cn("rounded-2xl border p-3", b.enabled ? "border-[var(--c-line)] bg-white/60" : "border-dashed border-[var(--c-line-strong)] bg-ink/[0.03] opacity-75")}>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setEditing(editing === b.id ? null : b.id)} className="flex min-w-0 items-center gap-2 text-right" aria-expanded={editing === b.id}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-steel/10 text-[12px] font-black text-steel-deep">{(i + 1).toLocaleString("fa-IR")}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-extrabold text-ink">{b.title || BLOCK_FA[b.type].title}</span>
                  <span className="block text-[11.5px] text-fog">{BLOCK_FA[b.type].desc}{b.enabled ? "" : " · غیرفعال"}</span>
                </span>
              </button>
              <span className="flex shrink-0 items-center">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || !canWrite} className="ds-icon-btn !h-8 !w-8" aria-label="انتقال به بالا"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === blocks.length - 1 || !canWrite} className="ds-icon-btn !h-8 !w-8" aria-label="انتقال به پایین"><ArrowDown className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, enabled: !x.enabled } : x)))} disabled={!canWrite} className="ds-btn ds-btn--ghost ds-btn--sm !min-h-8 !px-2 text-[12px]">{b.enabled ? "غیرفعال" : "فعال"}</button>
                <button type="button" onClick={() => { if (window.confirm("این بلوک حذف شود؟")) setBlocks(blocks.filter((x) => x.id !== b.id)); }} disabled={!canWrite} className="ds-icon-btn !h-8 !w-8 text-[#a33a34]" aria-label="حذف بلوک"><Trash2 className="h-3.5 w-3.5" /></button>
              </span>
            </div>
            {editing === b.id && <BlockEditor block={b} onChange={(nb) => setBlocks(blocks.map((x) => (x.id === b.id ? nb : x)))} />}
          </li>
        ))}
      </ol>

      <Sheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="پیش‌نمایش با داده‌ی آزمایشی" size="lg">
        <Preview blocks={blocks} />
      </Sheet>
      <Sheet open={historyOpen} onClose={() => setHistoryOpen(false)} title={`تاریخچه‌ی نسخه‌ها (حداکثر ${MAX_HISTORY.toLocaleString("fa-IR")})`}>
        <ul className="space-y-2">
          {(layout?.history ?? []).map((h) => (
            <li key={h.version} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/80 px-4 py-3">
              <span className="text-[13px] font-bold text-ink">نسخه‌ی {h.version.toLocaleString("fa-IR")} · {h.blocks.length.toLocaleString("fa-IR")} بلوک{h.updated_at ? ` · ${new Date(h.updated_at).toLocaleString("fa-IR", { dateStyle: "medium" })}` : ""}</span>
              <button type="button" onClick={() => restore(h.version)} disabled={!canWrite} className="ds-btn ds-btn--secondary ds-btn--sm">بازیابی این نسخه</button>
            </li>
          ))}
        </ul>
      </Sheet>
    </Card>
  );
}

export { newId };
