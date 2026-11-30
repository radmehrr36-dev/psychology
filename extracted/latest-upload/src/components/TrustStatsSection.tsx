import { motion } from "framer-motion";
import { Award, Smile, Users } from "lucide-react";

const STATS = [
  {
    number: "01",
    title: "کارشناسان مجرب",
    subtitle: "در حوزه روانشناسی و سلامت ذهن",
    icon: Users,
  },
  {
    number: "02",
    title: "مشتریان راضی",
    subtitle: "بیش از ۱۰ هزار همراه خودآگاهی",
    icon: Smile,
  },
  {
    number: "03",
    title: "سال‌ها تجربه و اعتماد",
    subtitle: "در کنار شما برای رشد پایدار",
    icon: Award,
  },
];

export function TrustStatsSection() {
  return (
    <section className="relative py-12">
      <div className="mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        {/* خط جداکننده با عنوان مرکزی الهام‌گرفته از تصویر مرجع */}
        <div className="relative mb-10 flex items-center justify-center">
          <div className="absolute inset-x-0 h-px bg-gradient-to-r from-transparent via-sky-300/60 to-transparent" />
          <span className="relative rounded-full border border-sky-200/80 bg-white/90 px-6 py-2 text-[14px] font-bold text-[#0369a1] shadow-chip backdrop-blur-md">
            با آریاسازه قدمی به سوی آرامش بردارید
          </span>
        </div>

        {/* ۳ کارت شیشه‌ای با شماره و آیکون هماهنگ با طراحی مرجع */}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {STATS.map((s, idx) => (
            <motion.div
              key={s.number}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-40px" }}
              transition={{ duration: 0.5, delay: idx * 0.1, ease: "easeOut" }}
              className="card-glass group flex items-center justify-between p-6 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-card"
            >
              <div className="min-w-0">
                <span className="mb-1 block text-3xl font-black text-[#38bdf8] transition-colors group-hover:text-[#0284c7]">
                  {s.number}
                </span>
                <h3 className="text-lg font-bold text-ink">{s.title}</h3>
                <p className="mt-0.5 text-[13px] text-body">{s.subtitle}</p>
              </div>

              <span className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-sky-100 to-white text-[#0284c7] shadow-sm transition-transform duration-300 group-hover:scale-110">
                <s.icon className="h-6 w-6" strokeWidth={1.8} />
              </span>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
