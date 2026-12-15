import { Component, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Info, Stethoscope } from "lucide-react";
import type { TestResult } from "../site/testFlow";
import { scoreLabel } from "../site/testFlow";
import { defaultReadyBlocks } from "./schema";
import type { InterpretationRange, ReadyLayoutBlock } from "./types";

class SafeBlock extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    /* ایزوله‌سازی خطای بلوک */
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function isBlockVisible(b: ReadyLayoutBlock, result: TestResult): boolean {
  if (!b.enabled) return false;
  const c = b.condition;
  if (!c) return true;
  const val = c.dimension && c.dimension !== "total" ? result.dimension_scores?.[c.dimension] : result.total_score;
  if (val == null || !Number.isFinite(val)) return false;
  if (c.min != null && val < c.min) return false;
  if (c.max != null && val > c.max) return false;
  if (c.labelIn && c.labelIn.length > 0 && !c.labelIn.includes(result.interpretation?.label ?? "")) return false;
  return true;
}

/**
 * Renderer مشترک و امن تفسیر آماده.
 * • فقط بلوک‌های از پیش تعریف‌شده را رندر می‌کند (بدون HTML/Script).
 * • در تفسیر آماده هرگز پیشنهاد تمرین یا دکمه‌ی «مسیر بهبود من» نمایش داده نمی‌شود.
 * • دکمه‌ی «ارجاع به مشاور و بررسی تخصصی» برای راهنمایی مسئولانه موجود است.
 */
export function ReadyInterpretationRenderer({
  testTitle,
  versionLabel,
  scoringDescription,
  result,
  ranges = [],
  blocks,
}: {
  testTitle: string;
  versionLabel?: string | null;
  scoringDescription?: string | null;
  result: TestResult;
  ranges?: InterpretationRange[];
  blocks?: ReadyLayoutBlock[] | null;
}) {
  const activeBlocks = (blocks && blocks.length > 0 ? blocks : defaultReadyBlocks()).filter((b) => isBlockVisible(b, result));
  const dims = Object.entries(result.dimension_scores ?? {}).filter(([k]) => k !== "total");
  const interp = result.interpretation ?? {};
  const pct =
    result.min_score !== null && result.max_score !== null && result.max_score > result.min_score
      ? Math.round(((result.total_score - result.min_score) / (result.max_score - result.min_score)) * 100)
      : null;

  const renderBlock = (b: ReadyLayoutBlock): ReactNode => {
    switch (b.type) {
      case "header":
        return (
          <div className="mb-5">
            <p className="section-label mb-2">{b.title || "گزارش آزمون"}</p>
            <h1 className="text-2xl font-semibold text-ink">{testTitle}</h1>
            <p className="mt-1 text-[14px] text-body">
              {new Date(result.computed_at).toLocaleString("fa-IR", { dateStyle: "long", timeStyle: "short" })}
              {versionLabel ? ` · نسخه‌ی ${versionLabel}` : ""}
            </p>
          </div>
        );
      case "total_score":
        return (
          <div className="mt-5 rounded-2xl bg-cream p-5">
            <p className="text-[14px] font-semibold text-body">{b.title || "امتیاز کل"}</p>
            <p className="mt-1 text-3xl font-semibold text-ink">{scoreLabel(result.total_score, result.min_score, result.max_score)}</p>
            {pct !== null && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white" role="img" aria-label={`${pct.toLocaleString("fa-IR")} درصد از بازه‌ی ممکن`}>
                <div className="h-full rounded-full bg-steel" style={{ width: `${pct}%` }} />
              </div>
            )}
            {scoringDescription && <p className="mt-2 text-[13px] text-body">{scoringDescription}</p>}
          </div>
        );
      case "status_badge":
        if (!interp.label) return null;
        return (
          <div className="mt-4 flex items-center justify-between rounded-2xl border border-steel/15 bg-steel/5 px-4 py-3">
            <span className="text-[13.5px] font-bold text-body">{b.title || "سطح نتیجه"}</span>
            <span className="rounded-full bg-steel px-3.5 py-1 text-[13px] font-extrabold text-white">{interp.label}</span>
          </div>
        );
      case "standard_interpretation":
        return interp.label ? (
          <div className="mt-5 rounded-2xl border border-steel/15 bg-steel/5 p-5">
            <p className="text-[14px] font-semibold text-steel">{b.title || "تفسیر"}</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">{interp.label}</h2>
            <p className="mt-2 whitespace-pre-line text-base leading-8 text-body">{interp.description}</p>
          </div>
        ) : (
          <p className="mt-5 rounded-2xl bg-cream px-4 py-3 text-[14px] leading-7 text-body">
            برای این بازه‌ی امتیاز، متن تفسیری در نسخه‌ی منتشرشده تعریف نشده است؛ امتیاز شما ذخیره شده و قابل مرور است.
          </p>
        );
      case "subscales_table":
        if (dims.length === 0) return null;
        return (
          <div className="mt-5">
            <h2 className="mb-2 text-[15px] font-bold text-ink">{b.title || "امتیاز ابعاد"}</h2>
            <ul className="divide-y divide-ink/5 rounded-2xl border border-ink/8">
              {dims.map(([k, v]) => {
                const subRange = ranges.find((r) => r.dimension === k && v >= r.min_score && v <= r.max_score);
                return (
                  <li key={k} className="px-4 py-2.5 text-[14px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-body">{k}</span>
                      <span className="font-bold text-ink">
                        {Number(v).toLocaleString("fa-IR", { maximumFractionDigits: 2 })}
                        {subRange ? ` · ${subRange.label}` : ""}
                      </span>
                    </div>
                    {subRange?.description && <p className="mt-1 text-[12.5px] leading-6 text-body">{subRange.description}</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      case "range_message": {
        const hit = ranges.find((r) => r.dimension === "total" && result.total_score >= r.min_score && result.total_score <= r.max_score);
        if (!hit && !b.body) return null;
        return (
          <div className="mt-4 rounded-2xl bg-[var(--c-soft)] p-4">
            <p className="text-[14px] font-extrabold text-ink">{b.title || hit?.label || "توضیح بازه"}</p>
            <p className="mt-1 whitespace-pre-line text-[13.5px] leading-7 text-body">{b.body || hit?.description}</p>
          </div>
        );
      }
      case "text_note":
        if (!b.body) return null;
        return (
          <div className="mt-4 rounded-2xl bg-cream p-4">
            {b.title && <p className="mb-1 text-[14px] font-extrabold text-ink">{b.title}</p>}
            <p className="whitespace-pre-line text-[13.5px] leading-7 text-body">{b.body}</p>
          </div>
        );
      case "scientific_disclaimer":
        return (
          <p className="mt-6 flex items-start gap-2.5 rounded-2xl border border-sky-100 bg-sky-50/80 px-4 py-3 text-[13.5px] leading-7 text-body">
            <Info className="mt-1 h-4 w-4 shrink-0 text-steel" aria-hidden="true" />
            {b.body || "این آزمون برای خودشناسی طراحی شده است؛ ابزار تشخیص پزشکی یا روان‌پزشکی نیست و جایگزین مشاوره‌ی تخصصی نمی‌شود. در صورت نیاز با متخصص سلامت روان مشورت کنید."}
          </p>
        );
      case "specialist_referral":
        return (
          <div className="mt-5 rounded-2xl border border-steel/15 bg-white/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[14.5px] font-extrabold text-ink">
                  <Stethoscope className="h-4.5 w-4.5 text-steel" aria-hidden="true" />
                  {b.title || "ارجاع به مشاور و بررسی تخصصی"}
                </p>
                <p className="mt-1 text-[13px] leading-6 text-body">
                  {b.body || "اگر می‌خواهید این نتیجه را عمیق‌تر بررسی کنید، می‌توانید از متخصصان تأییدشده‌ی سایت وقت بررسی تخصصی بگیرید."}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Link to="/psychologists" className="ds-btn ds-btn--primary ds-btn--sm">مشاهده‌ی متخصصان</Link>
                <Link to="/account/counselor" className="ds-btn ds-btn--secondary ds-btn--sm">درخواست بررسی تخصصی</Link>
              </div>
            </div>
          </div>
        );
      case "divider":
        return <hr className="my-4 border-[var(--c-line)]" aria-hidden="true" />;
      default:
        return null;
    }
  };

  return (
    <div className="card-glass p-6 sm:p-8">
      {activeBlocks.map((b) => (
        <SafeBlock key={b.id}>{renderBlock(b)}</SafeBlock>
      ))}
    </div>
  );
}
