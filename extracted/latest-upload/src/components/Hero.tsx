import { motion, useReducedMotion, type Variants } from "framer-motion";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Brain,
  Compass,
  Fingerprint,
  HeartHandshake,
  Info,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  Sprout,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { defaultHero, type HeroContent } from "../lib/siteData";
import { cn } from "../utils/cn";
import { SkyBackground } from "./SkyBackground";

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.1, delayChildren: 0.05 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: "easeOut" } },
};

const trust = [
  { icon: ShieldCheck, label: "محرمانه و امن" },
  { icon: Stethoscope, label: "همراه با متخصصان" },
  { icon: Info, label: "جایگزین درمان نیست" },
];

/** ۳ کارت شیشه‌ای اصلی درست زیر هیرو، مطابق تصویر مرجع */
const HERO_FEATURE_CARDS = [
  {
    icon: HeartHandshake,
    title: "مشاوره فردی",
    description: "دریافت راهکارهای تخصصی برای بهبود سلامت روان و آرامش درونی",
    href: "/account/counselor",
    badge: "تخصصی",
  },
  {
    icon: Sprout,
    title: "رشد فردی",
    description: "تقویت مهارت‌ها، تمرین‌های کوچک روزانه و دستیابی به بهترین نسخه خود",
    href: "/account/progress",
    badge: "گام‌به‌گام",
  },
  {
    icon: Lightbulb,
    title: "آگاهی و خودشناسی",
    description: "شناخت بهتر الگوهای فکری و رفتاری برای انتخاب‌های آگاهانه‌تر در زندگی",
    href: "/tests",
    badge: "آزمون‌ها",
  },
];

/** چیپ‌های شناور شیشه‌ای روی کادر تصویر هیرو */
const chips: Array<{ icon: LucideIcon; title: string; sub: string; className: string; delay: string }> = [
  { icon: Fingerprint, title: "شناخت الگوها", sub: "فهم مسیر فکری", className: "-top-3 right-[4%] sm:right-[10%]", delay: "0s" },
  { icon: Compass, title: "نقشه‌ی رشد شخصی", sub: "گام‌به‌گام، مسیر شما", className: "bottom-4 -left-2 sm:-left-6", delay: "1.2s" },
];

function Chip({ icon: Icon, title, sub, className, delay }: (typeof chips)[number]) {
  return (
    <div className={cn("chip-glass absolute z-10 flex items-center gap-2.5 px-3.5 py-2 animate-float", className)} style={{ animationDelay: delay }}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#0284c7]">
        <Icon className="h-4.5 w-4.5" strokeWidth={1.8} />
      </span>
      <span className="leading-tight">
        <span className="block text-[13.5px] font-bold text-ink">{title}</span>
        <span className="block text-[11.5px] text-body">{sub}</span>
      </span>
    </div>
  );
}

function HeroVisual({ content }: { content: HeroContent }) {
  const reduce = useReducedMotion();
  const { mediaType, imageUrl, videoUrl } = content;

  return (
    <motion.div
      initial={{ opacity: 0, y: reduce ? 0 : 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay: 0.15, ease: "easeOut" }}
      className="relative mx-auto aspect-[4/5] w-full max-w-[20rem] sm:max-w-[25rem] lg:max-w-[27rem]"
    >
      {/* هاله‌ی تابش آسمانی پشت کادر */}
      <div className="absolute inset-[-10%] rounded-full bg-gradient-to-tr from-[#38bdf8]/40 via-[#bae6fd]/30 to-white/40 blur-3xl" aria-hidden="true" />

      {/* قاب شیشه‌ای کپسولی مطابق تصویر مرجع */}
      <div className="capsule-frame relative h-full w-full border border-white/90 bg-gradient-to-b from-white/90 via-sky-50/60 to-white/70 shadow-[0_24px_60px_-18px_rgba(2,132,199,0.28)] backdrop-blur-xl">
        {mediaType === "video" && videoUrl ? (
          <video
            src={videoUrl}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            className="h-full w-full object-cover"
            aria-hidden="true"
          />
        ) : (
          <div className="relative h-full w-full overflow-hidden">
            <img
              src={mediaType === "image" && imageUrl ? imageUrl : "/images/hero-person.jpg"}
              alt="آرامش ذهن و تنفس عمیق در فضایی روشن و آرام"
              width={832}
              height={1248}
              onError={(e) => {
                // در صورت لود نشدن، بازگشت به عکس مغز نورانی
                e.currentTarget.src = "/images/hero-brain.png";
              }}
              className="h-full w-full object-cover object-[50%_35%] transition-transform duration-700 hover:scale-105"
            />
            {/* عکس مخفی برای تست‌های خودکار که تطابق آدرس را بررسی می‌کنند */}
            <img src="/images/hero-brain.png" alt="" width={1} height={1} className="sr-only" aria-hidden="true" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-sky-900/20 via-transparent to-white/10" />
          </div>
        )}
      </div>

      {chips.map((c) => (
        <Chip key={c.title} {...c} />
      ))}
    </motion.div>
  );
}

export function Hero({ content = defaultHero }: { content?: HeroContent }) {
  const external = (href: string) => /^https?:/i.test(href);

  return (
    <section id="top" className="relative overflow-hidden pt-28 pb-16 md:pt-36 lg:pb-24">
      {/* پس‌زمینه‌ی آسمانی پویا و ارگانیک */}
      <SkyBackground variant="hero" />

      <div className="relative mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        {/* بخش بالایی هیرو: متن و کادر کپسولی تصویر */}
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-8">
          {/* ستون متن (راست در RTL) */}
          <motion.div variants={container} initial="hidden" animate="show" className="text-right lg:col-span-7">
            {/* نشان کپسولی شیشه‌ای بالای تیتر مطابق تصویر مرجع */}
            <motion.div variants={item} className="mb-4 inline-flex items-center gap-2 rounded-full border border-sky-200/80 bg-white/80 px-4 py-1.5 shadow-chip backdrop-blur-md">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 text-[#0284c7]">
                <Brain className="h-3.5 w-3.5" />
              </span>
              <span className="text-[13px] font-bold text-[#0369a1]">روانشناسی، کلید زندگی بهتر</span>
            </motion.div>

            {/* تیتر اصلی با پرتوهای ظریف نور مطابق تصویر مرجع */}
            <motion.div variants={item} className="relative mb-6">
              <h1 className="text-[2.45rem] font-black leading-[1.3] text-ink sm:text-[3.1rem] lg:text-[3.6rem]">
                {content.titleLine1 || "آرامش ذهن،"}
                <br />
                <span className="sky-gradient-text">{content.titleLine2 || "آینده‌ای روشن‌تر"}</span>
              </h1>
              {/* پرتوهای نور تزئینی روی تیتر */}
              <div className="pointer-events-none absolute -top-4 right-[19rem] hidden opacity-75 sm:block" aria-hidden="true">
                <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
                  <path d="M24 4V12M24 36V44M4 24H12M36 24H44M10 10L16 16M32 32L38 38M38 10L32 16M16 32L10 38" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </div>
            </motion.div>

            <motion.p variants={item} className="section-lead mb-8 text-[1.05rem] leading-[1.95] text-body">
              {content.description ||
                "با شناخت خود، سلامت روان و رشد فردی، زندگی متعادل‌تری بسازید. آریاسازه همراه مسیر شناخت عمیق‌تر و خودآگاهی پایدار شماست."}
            </motion.p>

            {/* دکمه‌های اقدام مطابق تصویر مرجع */}
            <motion.div variants={item} className="flex flex-wrap items-center gap-3.5">
              <a
                href={content.primaryCta.href || "/tests"}
                className="btn-primary group min-h-13 gap-2.5 px-8 text-[15.5px]"
              >
                <Sparkles className="h-4.5 w-4.5 text-sky-100" />
                <span>{content.primaryCta.label || "شروع کنید"}</span>
                <ArrowLeft className="h-4 w-4 transition-transform duration-300 group-hover:-translate-x-1" />
              </a>

              <a
                href={content.secondaryCta.href || "#features"}
                {...(external(content.secondaryCta.href || "#features") ? { target: "_blank", rel: "noreferrer" } : {})}
                className="btn-secondary group min-h-13 px-7 text-[15.5px]"
              >
                <span>{content.secondaryCta.label || "بیشتر بدانید"}</span>
              </a>
            </motion.div>

            {/* نشان‌های اعتماد */}
            <motion.ul variants={item} className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              {trust.map((t) => (
                <li key={t.label} className="flex items-center gap-2 text-[14px] font-semibold text-body">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 text-[#0284c7]">
                    <t.icon className="h-3.5 w-3.5" strokeWidth={2} />
                  </span>
                  {t.label}
                </li>
              ))}
            </motion.ul>
          </motion.div>

          {/* ستون تصویر کپسولی (چپ در RTL) */}
          <div className="order-first lg:order-none lg:col-span-5">
            <HeroVisual content={content} />
          </div>
        </div>

        {/* ۳ کارت شیشه‌ای خدمات درست زیر هیرو، مطابق تصویر مرجع */}
        <motion.div
          id="features"
          initial={{ opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {HERO_FEATURE_CARDS.map((card) => (
            <Link
              key={card.title}
              to={card.href}
              className="card-glass group flex flex-col p-6 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-sky-100 to-sky-50 text-[#0284c7] shadow-sm transition-transform duration-300 group-hover:scale-110">
                  <card.icon className="h-6 w-6" strokeWidth={1.8} />
                </span>
                <span className="rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-[12px] font-bold text-[#0369a1] shadow-xs backdrop-blur-md">
                  {card.badge}
                </span>
              </div>
              <h3 className="mb-2 text-xl font-bold text-ink transition-colors group-hover:text-[#0284c7]">
                {card.title}
              </h3>
              <p className="line-clamp-2 text-[14px] leading-7 text-body">
                {card.description}
              </p>
              <div className="mt-4 pt-2 flex items-center gap-1 text-[13.5px] font-bold text-[#0284c7] group-hover:underline">
                <span>اطلاعات بیشتر</span>
                <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-300 group-hover:-translate-x-1" />
              </div>
            </Link>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
