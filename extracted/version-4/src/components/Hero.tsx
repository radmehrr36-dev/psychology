import { ArrowLeft, ChevronLeft, PlayCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { safeHref, type HeroSection } from "../lib/landing";
import { SmartLink } from "./ui";

/**
 * مسیر قاب موج‌دار ارگانیک دقیقاً مطابق عکس مرجع دوم
 * در فضای 0..1 (objectBoundingBox) و فضای 600×390 برای حاشیه‌ی سفید نرم
 */
const ORGANIC_UNIT =
  "M 0.145,0.068 C 0.28,0.018 0.415,0.042 0.515,0.092 C 0.605,0.136 0.675,0.118 0.775,0.064 C 0.885,0.008 0.985,0.125 0.992,0.34 C 0.998,0.54 0.965,0.745 0.875,0.855 C 0.785,0.962 0.675,0.975 0.545,0.935 C 0.435,0.902 0.375,0.968 0.255,0.945 C 0.125,0.92 0.028,0.765 0.018,0.535 C 0.008,0.305 0.032,0.11 0.145,0.068 Z";

const ORGANIC_BORDER =
  "M 87,26.5 C 168,7 249,16.4 309,35.9 C 363,53 405,46 465,25 C 531,3.1 591,48.8 595.2,132.6 C 598.8,210.6 579,290.6 525,333.5 C 471,375.2 405,380.3 327,364.7 C 261,351.8 225,377.5 153,368.6 C 75,358.8 16.8,298.4 10.8,208.7 C 4.8,119 19.2,42.9 87,26.5 Z";

/** Hero: راست = عنوان/توضیح/دکمه‌ها · چپ = قاب موج‌دار ارگانیک (بدون نقطه‌ی نورانی یا دایره‌های اضافی) */
export function Hero({ cfg }: { cfg: HeroSection }) {
  const desktop = safeHref(cfg.image.desktop) ?? "/images/landing/hero-woman.webp";
  const mobile = safeHref(cfg.image.mobile) ?? desktop;
  const idx = cfg.titleHighlight ? cfg.title.indexOf(cfg.titleHighlight) : -1;
  const parts = idx >= 0 ? [cfg.title.slice(0, idx), cfg.titleHighlight, cfg.title.slice(idx + cfg.titleHighlight.length)] : [cfg.title, "", ""];

  const title = (
    <h1 className="text-[2.15rem] font-extrabold leading-[1.35] text-ink md:text-[3rem] lg:text-[3.4rem] lg:leading-[1.3]">
      {parts[0]}
      {parts[1] && <span className="text-[var(--c-primary)]">{parts[1]}</span>}
      {parts[2]}
    </h1>
  );
  const description = <p className="mx-auto mt-5 max-w-xl text-[1.05rem] leading-9 text-body lg:mx-0">{cfg.description}</p>;
  const buttons = (
    <div className="mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
      {cfg.primary.enabled && safeHref(cfg.primary.href) && (
        <SmartLink href={cfg.primary.href} className="btn btn-primary btn-lg header-pill-btn">
          {cfg.primary.label}
          <ArrowLeft className="h-5 w-5" />
        </SmartLink>
      )}
      {cfg.secondary.enabled && safeHref(cfg.secondary.href) && (
        <SmartLink href={cfg.secondary.href} className="btn btn-secondary btn-lg header-pill-btn">
          <PlayCircle className="h-5 w-5 text-[var(--c-primary)]" />
          {cfg.secondary.label}
        </SmartLink>
      )}
    </div>
  );

  const allowed = ["title", "description", "buttons"] as const;
  type Part = (typeof allowed)[number];
  const fromMode = (cfg.orderMode ?? "").split(",").map((s) => s.trim()).filter((s): s is Part => (allowed as readonly string[]).includes(s));
  const base: Part[] = fromMode.length ? fromMode : cfg.order.length ? cfg.order : ["title", "description", "buttons"];
  const order: Part[] = [...base, ...allowed.filter((k) => !base.includes(k))];

  return (
    <section id="top" className="relative">
      {/* تعریف clipPath یک‌بار در DOM */}
      <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
        <defs>
          <clipPath id="hero-organic-clip" clipPathUnits="objectBoundingBox">
            <path d={ORGANIC_UNIT} />
          </clipPath>
        </defs>
      </svg>

      <div className="container-x grid items-center gap-10 pb-12 pt-28 md:pb-16 md:pt-36 lg:grid-cols-12 lg:gap-8">
        <div className="text-center lg:col-span-6 lg:text-right">
          {cfg.eyebrow && <span className="eyebrow">{cfg.eyebrow}</span>}
          <div className="mt-5">
            {order.map((k) => (k === "title" ? <div key="title">{title}</div> : k === "description" ? <div key="description">{description}</div> : <div key="buttons">{buttons}</div>))}
          </div>
        </div>

        <div className="relative lg:col-span-6">
          <div className="hero-organic mx-auto max-w-[36rem] lg:max-w-none">
            <picture>
              <source media="(max-width: 767px)" srcSet={mobile} />
              <img src={desktop} alt={cfg.image.alt || "تصویر اصلی"} loading="eager" fetchPriority="high" decoding="async" className="hero-organic-img" />
            </picture>
            {/* حاشیه سفید ظریف و تمیز روی لبه‌ی قاب موج‌دار — بدون هیچ نقطه نورانی یا دایره‌ی اضافی */}
            <svg viewBox="0 0 600 390" preserveAspectRatio="none" aria-hidden="true" className="hero-organic-ring">
              <path d={ORGANIC_BORDER} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="4" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ChevronLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-[14px] font-bold text-[var(--c-primary-deep)]">
      {children}
      <ChevronLeft className="h-4 w-4" />
    </Link>
  );
}
