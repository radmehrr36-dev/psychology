import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowLeft, Brain, Clock3, FileText, Fingerprint, ShieldCheck, UsersRound, Wind } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SectionHeading } from "./SectionHeading";
import { Modal } from "./Modal";
import { WaveEdge } from "./WaveEdge";
import type { PublicTest } from "../lib/types";

interface IntroTest {
  id: string;
  icon: LucideIcon;
  title: string;
  desc: string;
  duration: string;
  report: string;
  badge?: string;
}

const introTests: IntroTest[] = [
  { id: "s1", icon: Fingerprint, title: "سنجش شخصیت", desc: "آشنایی با ویژگی‌های شخصیتی و سبک‌های رفتاری خود", duration: "۱۰ دقیقه", report: "خلاصه‌ی شخصیتی", badge: "معرفی" },
  { id: "s2", icon: Brain, title: "شناخت و بازتاب", desc: "شیوه‌ی تمرکز، توجه و پردازش اطلاعات", duration: "۲۰ دقیقه", report: "تحلیل تمرکز", badge: "معرفی" },
  { id: "s3", icon: Wind, title: "مدیریت استرس", desc: "منابع استرس و سبک‌های مقابله‌ی شما", duration: "۸ دقیقه", report: "راهبردهای آرامش", badge: "معرفی" },
  { id: "s4", icon: UsersRound, title: "سبک ارتباطی", desc: "نحوه‌ی تعامل شما در موقعیت‌های مختلف", duration: "۱۵ دقیقه", report: "نقشه‌ی ارتباطی", badge: "معرفی" },
];

export function TestsSection({
  items = [],
  source = "fallback",
  heading,
}: {
  items?: PublicTest[];
  source?: "db" | "empty" | "fallback";
  heading?: { label: string; title: string; description: string };
}) {
  const [activeIntro, setActiveIntro] = useState<IntroTest | null>(null);
  const [activePublic, setActivePublic] = useState<PublicTest | null>(null);
  const showDb = source === "db" && items.length > 0;

  return (
    <section id="tests" className="relative pb-24 pt-24 md:pb-32 md:pt-32 scroll-mt-20">
      <WaveEdge from="rgba(240, 247, 255, 0.9)" />
      <div className="relative z-[2] mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        <div className="mb-12 lg:flex lg:items-end lg:justify-between">
          <SectionHeading
            label={heading?.label ?? "آزمون‌های ما"}
            title={heading?.title ?? "کتابخانه‌ی آزمون‌ها"}
            description={heading?.description ?? "آزمون‌های کوتاه و کاربردی برای شناخت بهتر شخصیت، عادت‌ها، هیجان‌ها و سبک ارتباطی شما."}
            className="max-w-lg"
          />
          <p className="mt-4 rounded-full border border-sky-200/80 bg-white/80 px-4 py-1.5 text-[13.5px] font-bold text-[#0369a1] shadow-xs backdrop-blur-md lg:pb-1.5">
            {showDb ? `${items.length.toLocaleString("fa-IR")} آزمون معتبر و منتشرشده` : "آزمون‌ها پس از تأیید علمی منتشر می‌شوند"}
          </p>
        </div>

        {source === "empty" ? (
          <div className="card-glass p-8 text-center">
            <ShieldCheck className="mx-auto mb-3 h-7 w-7 text-[#0284c7]" />
            <p className="text-base font-bold text-ink">هنوز آزمونی منتشر نشده است</p>
            <p className="mx-auto mt-2 max-w-md text-[14px] leading-7 text-body">
              آزمون‌ها در پنل مدیریت ساخته می‌شوند و فقط پس از بازبینی علمی و انتشار، در این بخش نمایش داده می‌شوند.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {showDb
              ? items.map((test, i) => (
                  <motion.article
                    key={test.id}
                    initial={{ opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: "-60px" }}
                    transition={{ duration: 0.5, delay: Math.min(i * 0.06, 0.3), ease: "easeOut" }}
                    className="card-glass group flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
                  >
                    {test.cover_url && (
                      <div className="h-40 w-full overflow-hidden">
                        <img
                          src={test.cover_url}
                          alt={test.categoryName ?? test.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      </div>
                    )}
                    <div className="flex flex-1 flex-col p-6">
                      <div className="mb-4 flex items-start justify-between">
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-[#0284c7] transition-colors group-hover:bg-[#0284c7] group-hover:text-white">
                          <FileText className="h-6 w-6" strokeWidth={1.7} />
                        </span>
                        {test.categoryName && (
                          <span className="rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-[12.5px] font-bold text-[#0369a1]">
                            {test.categoryName}
                          </span>
                        )}
                      </div>
                      <h3 className="mb-2 text-lg font-bold text-ink transition-colors group-hover:text-[#0284c7]">
                        {test.title}
                      </h3>
                      <p className="mb-5 line-clamp-3 text-[14px] leading-7 text-body">
                        {test.description ?? "توضیح کوتاه این آزمون ثبت نشده است."}
                      </p>
                      <dl className="mb-5 space-y-2 border-t border-sky-100/80 pt-4 text-[13.5px]">
                        <div className="flex items-center gap-2">
                          <Clock3 className="h-4 w-4 text-[#0284c7]" />
                          <dt className="text-body">زمان تقریبی:</dt>
                          <dd className="font-bold text-ink">{test.duration_minutes ? `${test.duration_minutes.toLocaleString("fa-IR")} دقیقه` : "نامشخص"}</dd>
                        </div>
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-[#0284c7]" />
                          <dt className="text-body">نوع گزارش:</dt>
                          <dd className="font-bold text-ink">{test.report_type ?? "گزارش شخصی"}</dd>
                        </div>
                      </dl>
                      <Link
                        to={`/tests/${test.slug}`}
                        className="btn-secondary mt-auto min-h-11 w-full text-[14px]"
                      >
                        مشاهده و شروع آزمون
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </motion.article>
                ))
              : introTests.map((test, i) => (
                  <motion.article
                    key={test.id}
                    initial={{ opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: "-60px" }}
                    transition={{ duration: 0.5, delay: Math.min(i * 0.06, 0.3), ease: "easeOut" }}
                    className="card-glass group flex flex-col p-6 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
                  >
                    <div className="mb-4 flex items-start justify-between">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-[#0284c7] transition-colors group-hover:bg-[#0284c7] group-hover:text-white">
                        <test.icon className="h-6 w-6" strokeWidth={1.7} />
                      </span>
                      {test.badge && (
                        <span className="rounded-full border border-sky-200/80 bg-white/80 px-3 py-1 text-[12px] font-bold text-[#0369a1]">
                          {test.badge}
                        </span>
                      )}
                    </div>
                    <h3 className="mb-2 text-lg font-bold text-ink transition-colors group-hover:text-[#0284c7]">{test.title}</h3>
                    <p className="mb-5 line-clamp-3 text-[14px] leading-7 text-body">{test.desc}</p>
                    <dl className="mb-5 space-y-2 border-t border-sky-100/80 pt-4 text-[13.5px]">
                      <div className="flex items-center gap-2">
                        <Clock3 className="h-4 w-4 text-[#0284c7]" />
                        <dt className="text-body">زمان تقریبی:</dt>
                        <dd className="font-bold text-ink">{test.duration}</dd>
                      </div>
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[#0284c7]" />
                        <dt className="text-body">گزارش:</dt>
                        <dd className="font-bold text-ink">{test.report}</dd>
                      </div>
                    </dl>
                    <button
                      type="button"
                      onClick={() => setActiveIntro(test)}
                      className="btn-secondary mt-auto min-h-11 w-full text-[14px]"
                    >
                      مشاهده معرفی
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                  </motion.article>
                ))}
          </div>
        )}

        <Modal open={Boolean(activeIntro)} onClose={() => setActiveIntro(null)} title={activeIntro?.title ?? ""}>
          {activeIntro && (
            <div className="space-y-4">
              <p className="text-[15px] leading-8 text-body">{activeIntro.desc}</p>
              <div className="rounded-2xl border border-sky-100 bg-sky-50/80 p-4 text-[13.5px]">
                <p className="font-bold text-[#0369a1]">ویژگی‌های این آزمون:</p>
                <ul className="mt-2 list-inside list-disc space-y-1 text-body">
                  <li>مدت زمان: {activeIntro.duration}</li>
                  <li>نوع گزارش: {activeIntro.report}</li>
                  <li>حفظ کامل حریم خصوصی نتایج در حساب شما</li>
                </ul>
              </div>
              <Link
                to="/tests"
                onClick={() => setActiveIntro(null)}
                className="btn-primary min-h-11 w-full text-[14px]"
              >
                رفتن به کتابخانه‌ی کامل آزمون‌ها
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </div>
          )}
        </Modal>

        <Modal open={Boolean(activePublic)} onClose={() => setActivePublic(null)} title={activePublic?.title ?? ""}>
          {activePublic && (
            <div className="space-y-4">
              <p className="text-[15px] leading-8 text-body">{activePublic.description ?? "توضیح کوتاه این آزمون ثبت نشده است."}</p>
              <Link
                to={`/tests/${activePublic.slug}`}
                onClick={() => setActivePublic(null)}
                className="btn-primary min-h-11 w-full text-[14px]"
              >
                مشاهده و شروع آزمون
              </Link>
            </div>
          )}
        </Modal>
      </div>
    </section>
  );
}
