import { ArrowLeft, CheckCircle2, PlayCircle, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { safeHref, type AiSectionCfg } from "../lib/landing";
import { SmartLink, Cover } from "./ui";

/**
 * بنر افقی معرفی دستیار هوشمند (مطابق تصویر مرجع):
 * تصویر ربات سمت چپ و متن در سمت راست روی یک بنر یکپارچه با محوشدگی نرم (بدون برش عمودی تیز)
 */
export function AiSection({ cfg }: { cfg: AiSectionCfg }) {
  const img = safeHref(cfg.image.src);
  return (
    <section id="ai" data-tour="ai-companion" className="relative scroll-mt-20 py-4">
      <div className="container-x">
        <div className="lcard relative overflow-hidden rounded-[var(--radius-3xl)]">
          {/* دسکتاپ: تصویر کل پس‌زمینه‌ی بنر و محو نرم به سمت راست */}
          <div className="relative hidden min-h-[21rem] lg:block">
            <Cover src={img} alt={cfg.image.alt} className="absolute inset-0 h-full w-full object-cover object-left" />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(270deg, rgba(244,250,255,0.97) 0%, rgba(238,248,255,0.94) 40%, rgba(232,245,255,0.72) 56%, rgba(226,242,255,0.16) 76%, rgba(226,242,255,0) 100%)",
              }}
            />
            <div className="relative z-[1] max-w-[38rem] p-12 lg:py-14">
              <span className="eyebrow">
                <Sparkles className="h-4 w-4" />
                {cfg.eyebrow}
              </span>
              <h2 className="section-title mt-4">{cfg.title}</h2>
              <p className="section-lead mt-3">{cfg.description}</p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
                {cfg.features.map((f) => (
                  <li key={f.title} className="inline-flex items-center gap-1.5 text-[14px] font-bold text-ink">
                    <CheckCircle2 className="h-4 w-4 text-mint" />
                    {f.title}
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                {cfg.button.enabled && safeHref(cfg.button.href) && (
                  <SmartLink href={cfg.button.href} className="btn btn-primary header-pill-btn">
                    {cfg.button.label}
                    <ArrowLeft className="h-5 w-5" />
                  </SmartLink>
                )}
                {cfg.video.url && (
                  <Link to="/ai#video" className="btn btn-secondary header-pill-btn">
                    <PlayCircle className="h-5 w-5 text-[var(--c-primary)]" />
                    تماشای ویدئو معرفی
                  </Link>
                )}
              </div>
              <p className="mt-5 text-[12px] leading-6 text-fog">{cfg.disclaimer}</p>
            </div>
          </div>

          {/* موبایل و تبلت */}
          <div className="lg:hidden">
            <div className="relative aspect-[16/9] overflow-hidden bg-[#dcecfa]">
              <Cover src={img} alt={cfg.image.alt} className="h-full w-full object-cover object-left" />
              <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-b from-transparent to-white" />
            </div>
            <div className="p-6 sm:p-8">
              <span className="eyebrow">
                <Sparkles className="h-4 w-4" />
                {cfg.eyebrow}
              </span>
              <h2 className="section-title mt-4">{cfg.title}</h2>
              <p className="section-lead mt-3">{cfg.description}</p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
                {cfg.features.map((f) => (
                  <li key={f.title} className="inline-flex items-center gap-1.5 text-[14px] font-bold text-ink">
                    <CheckCircle2 className="h-4 w-4 text-mint" />
                    {f.title}
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                {cfg.button.enabled && safeHref(cfg.button.href) && (
                  <SmartLink href={cfg.button.href} className="btn btn-primary header-pill-btn">
                    {cfg.button.label}
                    <ArrowLeft className="h-5 w-5" />
                  </SmartLink>
                )}
                {cfg.video.url && (
                  <Link to="/ai#video" className="btn btn-secondary header-pill-btn">
                    <PlayCircle className="h-5 w-5 text-[var(--c-primary)]" />
                    تماشای ویدئو معرفی
                  </Link>
                )}
              </div>
              <p className="mt-5 text-[12px] leading-6 text-fog">{cfg.disclaimer}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
