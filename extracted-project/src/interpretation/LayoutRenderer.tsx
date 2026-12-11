import { Component, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Bot, CheckCircle2, Compass, Layers, Lightbulb, MessagesSquare, Route, Sparkles, Stethoscope } from "lucide-react";
import { Reveal } from "../design/ui";
import { Composer, JumpToLatest, useStickToBottom } from "../design/Composer";
import { cn } from "../utils/cn";
import { blockVisible, type InterpretLayout, type LayoutBlock, type RangeRule, type ResultLike } from "./layout";
import type { AiInterpretation, RangeRow, ResultInfo } from "./guidance";

/** مرز خطا برای هر بلوک: خطای یک قالب، بقیه‌ی صفحه را از کار نمی‌اندازد */
class BlockBoundary extends Component<{ children: ReactNode; title: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    /* خطای قالب فقط همین بلوک را مخفی می‌کند */
  }
  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

function Block({ icon, title, children, tone = "default" }: { icon: ReactNode; title: string; children: ReactNode; tone?: "default" | "warn" }) {
  return (
    <Reveal>
      <section className={cn("ds-card p-5", tone === "warn" && "!bg-[#fffaf0]")}>
        <h2 className="mb-2.5 flex items-center gap-2 text-[16px] font-extrabold text-ink">
          {icon}
          {title}
        </h2>
        {children}
      </section>
    </Reveal>
  );
}

const li = (items: string[]) => (
  <ul className="space-y-1.5 text-[14px] leading-7 text-ink">
    {items.map((x, i) => (
      <li key={i} className="flex gap-2"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--c-primary)]" aria-hidden="true" />{x}</li>
    ))}
  </ul>
);

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
}

const ICONS: Record<string, ReactNode> = {
  summary: <Sparkles className="h-5 w-5 text-steel" aria-hidden="true" />,
  score: <Layers className="h-5 w-5 text-steel" aria-hidden="true" />,
  dimension: <Compass className="h-5 w-5 text-steel" aria-hidden="true" />,
};

function matchRange(ranges: RangeRule[] | undefined, value: number): RangeRule | null {
  return (ranges ?? []).find((r) => value >= r.min && value <= r.max) ?? null;
}

/**
 * رندر تفسیر بر اساس چیدمان طراحی‌شده توسط تیم علمی.
 * فقط بلوک‌های شناخته‌شده رندر می‌شوند؛ داده‌ها از نتیجه‌ی ثبت‌شده و خروجی ذخیره‌شده می‌آیند.
 */
export function LayoutRenderer({
  layout, interp, result, resultLabel, ranges, testTitle,
  turns, asking, question, onQuestion, onAsk, canChat,
}: {
  layout: InterpretLayout;
  interp: AiInterpretation;
  result: ResultInfo;
  resultLabel: string | null;
  ranges: RangeRow[];
  testTitle: string;
  turns: ChatTurn[];
  asking: boolean;
  question: string;
  onQuestion: (v: string) => void;
  onAsk: () => void;
  canChat: boolean;
}) {
  const { ref: logRef, showJump, jump } = useStickToBottom([turns.length, asking]);
  const like: ResultLike = { total_score: result.total_score, dimension_scores: result.dimension_scores, label: resultLabel };
  const visible = layout.blocks.filter((b) => blockVisible(b, like));
  const pct = result.min_score !== null && result.max_score !== null && result.max_score > result.min_score
    ? Math.round(((result.total_score - result.min_score) / (result.max_score - result.min_score)) * 100)
    : null;

  const renderBlock = (b: LayoutBlock): ReactNode => {
    const title = (t: string) => b.title || t;
    switch (b.type) {
      case "intro":
        return (
          <section className="ds-card p-5">
            <p className="section-label mb-1">تفسیر تخصصی با هوش مصنوعی</p>
            <h2 className="text-[1.35rem] font-extrabold leading-snug text-ink">{b.title || testTitle}</h2>
            {b.note && <p className="mt-1.5 whitespace-pre-line text-[13.5px] leading-7 text-body">{b.note}</p>}
          </section>
        );
      case "text":
        if (!b.note) return null;
        return <Block icon={<Layers className="h-5 w-5 text-steel" aria-hidden="true" />} title={title("توضیح")}><p className="whitespace-pre-line text-[14px] leading-8 text-ink">{b.note}</p></Block>;
      case "warning":
        if (!b.note) return null;
        return <Block tone="warn" icon={<AlertTriangle className="h-5 w-5 text-[#b7791f]" aria-hidden="true" />} title={title("توجه")}><p className="whitespace-pre-line text-[14px] leading-8 text-ink">{b.note}</p></Block>;
      case "divider":
        return b.variant === "line" ? <hr className="border-[var(--c-line)]" aria-hidden="true" /> : <div className="h-1" aria-hidden="true" />;
      case "summary":
        return <Block icon={ICONS.summary} title={title("خلاصه‌ی نتیجه")}><p className="text-[14.5px] leading-8 text-ink">{interp.summary}</p></Block>;
      case "score":
        return (
          <Block icon={ICONS.score} title={title("امتیاز و سطح")}>
            <p className="text-[20px] font-black text-ink">
              {result.total_score.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}
              {result.max_score !== null && <span className="text-[14px] font-bold text-body"> از {result.max_score.toLocaleString("fa-IR")}</span>}
            </p>
            {resultLabel && <span className="mt-1 inline-block rounded-full bg-steel/10 px-3 py-1 text-[13px] font-extrabold text-steel-deep">{resultLabel}</span>}
            {pct !== null && (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-steel/10" role="img" aria-label={`${pct.toLocaleString("fa-IR")} درصد از بازه‌ی ممکن`}>
                <div className="h-full rounded-full bg-steel" style={{ width: `${pct}%` }} />
              </div>
            )}
          </Block>
        );
      case "status_card":
        if (!resultLabel) return null;
        return (
          <div className="ds-card p-4 text-center">
            <p className="text-[12.5px] font-bold text-body">{title("وضعیت نتیجه")}</p>
            <p className="mt-1 inline-block rounded-full bg-steel/10 px-5 py-1.5 text-[16px] font-black text-steel-deep">{resultLabel}</p>
          </div>
        );
      case "dimension": {
        const dimName = b.dimension?.trim();
        const aiNote = interp.dimensions.find((d) => d.name === dimName)?.note;
        const value = dimName ? result.dimension_scores[dimName] : undefined;
        const hit = value != null ? matchRange(b.ranges, value) : null;
        return (
          <Block icon={ICONS.dimension} title={title(dimName ? `بُعد ${dimName}` : "تحلیل بُعد")}>
            {b.dimensionNote && <p className="mb-2 whitespace-pre-line text-[13.5px] leading-7 text-body">{b.dimensionNote}</p>}
            {value != null && <p className="mb-1 text-[14px] font-extrabold text-ink">نمره‌ی این بُعد: {value.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}</p>}
            {hit ? (
              <div className="rounded-2xl bg-[var(--c-soft)] px-4 py-3">
                <p className="text-[14px] font-extrabold text-ink">{hit.label} <span className="font-semibold text-body">({hit.min.toLocaleString("fa-IR")} تا {hit.max.toLocaleString("fa-IR")})</span></p>
                <p className="mt-1 whitespace-pre-line text-[13.5px] leading-7 text-body">{hit.text}</p>
              </div>
            ) : (
              <p className="text-[13px] text-body">برای این نمره، تفسیر اختصاصی بُعد تعریف نشده است.</p>
            )}
            {aiNote && <p className="mt-2 whitespace-pre-line text-[14px] leading-8 text-ink">{aiNote}</p>}
          </Block>
        );
      }
      case "strengths":
        if (interp.strengths.length === 0) return null;
        return <Block icon={<CheckCircle2 className="h-5 w-5 text-[#2f8d7c]" aria-hidden="true" />} title={title("نقاط قوت")}>{li(interp.strengths)}</Block>;
      case "attention":
        if (interp.attention.length === 0) return null;
        return <Block icon={<Lightbulb className="h-5 w-5 text-[#b7791f]" aria-hidden="true" />} title={title("حوزه‌های نیازمند توجه")}>{li(interp.attention)}</Block>;
      case "limitations":
        if (interp.limitations.length === 0) return null;
        return <Block icon={<AlertTriangle className="h-5 w-5 text-body" aria-hidden="true" />} title={title("محدودیت‌های علمی این آزمون و تفسیر")}>{li(interp.limitations)}</Block>;
      case "range_note": {
        const hit = matchRange(b.ranges, result.total_score);
        if (!hit) return null;
        return (
          <Block icon={<Layers className="h-5 w-5 text-steel" aria-hidden="true" />} title={title("توضیح بازه‌ی امتیازی شما")}>
            <p className="text-[14px] font-extrabold text-ink">{hit.label} <span className="font-semibold text-body">({hit.min.toLocaleString("fa-IR")} تا {hit.max.toLocaleString("fa-IR")})</span></p>
            <p className="mt-1 whitespace-pre-line text-[14px] leading-8 text-ink">{hit.text}</p>
          </Block>
        );
      }
      case "referral": {
        const text = b.referral?.trim() || interp.referral;
        if (!text) return null;
        return (
          <Block tone="warn" icon={<Stethoscope className="h-5 w-5 text-[#b7791f]" aria-hidden="true" />} title={title("مشورت با متخصص")}>
            <p className="whitespace-pre-line text-[14px] leading-8 text-ink">{text}</p>
            <Link to="/psychologists" className="ds-btn ds-btn--secondary ds-btn--sm mt-3">مشاهده‌ی متخصصان تأییدشده</Link>
          </Block>
        );
      }
      case "followups":
        return (
          <section className="ds-card flex flex-col overflow-hidden" aria-label="گفت‌وگو درباره‌ی این نتیجه">
            <h2 className="flex items-center gap-2 px-5 pt-5 text-[16px] font-extrabold text-ink"><MessagesSquare className="h-5 w-5 text-steel" aria-hidden="true" />{title("پرسش‌های تکمیلی درباره‌ی همین نتیجه")}</h2>
            <p className="px-5 pt-1 text-[12.5px] text-body">لازم نیست آزمون را دوباره توضیح دهید؛ این گفت‌وگو به همین نتیجه متصل است و در حساب شما می‌ماند.</p>
            <div ref={logRef} className="ds-chat__log max-h-[24rem] min-h-[6rem]" role="log" aria-live="polite">
              {turns.length === 0 && <p className="py-4 text-center text-[13px] text-body">هنوز پرسشی نپرسیده‌اید.</p>}
              {turns.map((t) => (
                <div key={t.id} className={cn("ds-bubble", t.role === "user" ? "ds-bubble--user" : "ds-bubble--assistant")}>
                  {t.role === "assistant" && <Bot className="mb-0.5 inline h-3.5 w-3.5 text-steel" aria-hidden="true" />} {t.text}
                </div>
              ))}
              {asking && <div className="ds-bubble ds-bubble--assistant" role="status"><span className="ds-typing"><i /><i /><i /></span></div>}
              <JumpToLatest visible={showJump} onJump={jump} />
            </div>
            <div className="ds-chat__composer">
              <Composer value={question} onChange={(v) => onQuestion(v.slice(0, 1500))} onSubmit={onAsk} placeholder="مثلاً: این نمره در بُعد دوم یعنی چه؟" busy={asking} disabled={!canChat} ariaLabel="پرسش درباره‌ی نتیجه" />
            </div>
          </section>
        );
      case "path_cta":
        return (
          <Block icon={<Route className="h-5 w-5 text-steel" aria-hidden="true" />} title={title("ساخت مسیر بهبود من با گفت‌وگو")}>
            {interp.path_hint && <p className="mb-3 text-[14px] leading-8 text-ink">{interp.path_hint}</p>}
            {!interp.path_hint && <p className="mb-3 text-[14px] leading-8 text-body">بر اساس همین نتیجه، با چند پرسش کوتاه مسیری متناسب با زمان و شرایط خودتان بسازید.</p>}
            <div className="flex flex-wrap gap-2">
              <Link to="/account/growth/builder" className="ds-btn ds-btn--primary"><MessagesSquare className="h-4 w-4" aria-hidden="true" />شروع گفت‌وگو برای ساخت مسیر</Link>
              <Link to="/account/growth" className="ds-btn ds-btn--secondary ds-btn--sm">مسیر بهبود من</Link>
            </div>
          </Block>
        );
      default:
        return null;
    }
  };

  void ranges;
  return (
    <>
      {visible.map((b) => (
        <BlockBoundary key={b.id} title={b.title || b.type}>
          {renderBlock(b)}
        </BlockBoundary>
      ))}
    </>
  );
}
