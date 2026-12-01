import { motion } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import { defaultStepsItems, sectionOrderDefs } from "../lib/siteData";
import { WaveEdge } from "./WaveEdge";

interface Props {
  heading?: { label: string; title: string; description: string };
  items?: Array<{ step: number; title: string; subtitle: string }>;
}

export function StepsSection({ heading, items = defaultStepsItems }: Props) {
  const normalized = [...items].sort((a, b) => a.step - b.step);

  return (
    <section id="steps" className="relative pb-24 pt-24 md:pb-32 md:pt-32 scroll-mt-20">
      <WaveEdge from="rgba(240, 247, 255, 0.9)" />
      <div className="relative z-[2] mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        <div className="mb-12 max-w-2xl">
          {heading?.label && <p className="section-label mb-3">{heading.label}</p>}
          <h2 className="section-title mb-4">{heading?.title ?? sectionOrderDefs.steps.label}</h2>
          {heading?.description && <p className="section-lead">{heading.description}</p>}
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          {normalized.map((step, i) => (
            <motion.div
              key={step.step}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.55, delay: i * 0.09, ease: "easeOut" }}
              className="card-glass group relative overflow-hidden p-7 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
            >
              {/* شماره‌ی بزرگ با طیف آبی روشن */}
              <span aria-hidden="true" className="select-none text-[4.5rem] font-black leading-none text-sky-200/60 transition-colors group-hover:text-sky-300/80 md:text-[5rem]">
                {String(step.step).length === 1 ? `0${step.step}` : step.step}
              </span>
              <h3 className="mt-4 text-[20px] font-bold text-ink transition-colors group-hover:text-[#0284c7]">{step.title}</h3>
              <p className="mt-2 text-[14.5px] leading-8 text-body">{step.subtitle}</p>

              {/* خط پیوسته با نشانگر آبی فیروزه‌ای */}
              <div className="mt-6 flex items-center gap-2" aria-hidden="true">
                <span className="h-px flex-1 bg-gradient-to-l from-sky-300/60 to-transparent" />
                {i < normalized.length - 1 ? (
                  <ChevronLeft className="h-4 w-4 text-[#0284c7]" />
                ) : (
                  <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-r from-[#0284c7] to-[#38bdf8]" />
                )}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
