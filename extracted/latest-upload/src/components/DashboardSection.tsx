import { Fragment } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, CheckCircle2, FileText, Play, Repeat, ScanSearch, TrendingUp } from "lucide-react";
import { SectionHeading } from "./SectionHeading";
import { WaveEdge } from "./WaveEdge";

/* ── حلقه‌ی پیشرفت ── */
function ProgressRing({ value }: { value: number }) {
  const r = 36;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative flex h-24 w-24 items-center justify-center md:h-28 md:w-28">
      <svg viewBox="0 0 88 88" className="absolute inset-0 h-full w-full -rotate-90">
        <circle cx="44" cy="44" r={r} fill="none" stroke="rgba(14, 165, 233, 0.15)" strokeWidth="7" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="url(#progressGrad)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
        />
        <defs>
          <linearGradient id="progressGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#0284c7" />
          </linearGradient>
        </defs>
      </svg>
      <div className="text-center">
        <span className="block text-2xl font-black text-ink">{toFa(value)}٪</span>
      </div>
    </div>
  );
}

/* ── نمودار روند هفتگی ── */
const weekly = [2, 3, 1, 4, 3, 5, 4];
const weekdays = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

function WeeklyBars() {
  const max = Math.max(...weekly);
  return (
    <div className="flex h-24 items-end justify-between gap-2">
      {weekly.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
          <div className="flex h-16 w-full items-end">
            <div
              className={`w-full rounded-t-md transition-all ${
                i === weekly.length - 2
                  ? "bg-gradient-to-t from-[#0284c7] to-[#38bdf8] shadow-sm"
                  : "bg-sky-200/70 hover:bg-sky-300"
              }`}
              style={{ height: `${(v / max) * 100}%` }}
              title={`${toFa(v)} تمرین`}
            />
          </div>
          <span className="text-[13px] font-semibold text-body">{weekdays[i]}</span>
        </div>
      ))}
    </div>
  );
}

function toFa(n: number) {
  return n.toLocaleString("fa-IR", { useGrouping: false });
}

const flow = [
  { icon: ScanSearch, title: "آزمون", desc: "ارزیابی" },
  { icon: FileText, title: "گزارش", desc: "تفسیر" },
  { icon: Repeat, title: "تمرین", desc: "پیشنهاد" },
  { icon: TrendingUp, title: "پیگیری", desc: "روند" },
];

export function DashboardSection() {
  return (
    <section id="dashboard" className="relative pb-24 pt-24 md:pb-32 md:pt-32 scroll-mt-20">
      <WaveEdge from="rgba(240, 247, 255, 0.95)" />

      <div className="relative z-[2] mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          <SectionHeading
            label="داشبورد شما"
            title="یک سفر شخصی، در یک نگاه"
            description="آزمون‌ها، گزارش‌ها، تمرین روزانه و روند پیشرفت، همه در یک صفحه‌ی منظم. داشبورد پس از انجام اولین آزمون برای شما شکل می‌گیرد."
            linkLabel="چطور شروع کنم؟"
            href="#steps"
            className="lg:col-span-4"
          />

          {/* پنجره‌ی داشبورد با گلس مدرن */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.75, ease: "easeOut" }}
            className="card-glass-elevated overflow-hidden p-2.5 lg:col-span-8 lg:p-3"
          >
            <div className="overflow-hidden rounded-[20px] bg-white/70 backdrop-blur-md">
              {/* نوار بالا */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100/70 px-5 py-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex gap-1.5" aria-hidden="true">
                    <i className="h-2.5 w-2.5 rounded-full bg-sky-300" />
                    <i className="h-2.5 w-2.5 rounded-full bg-sky-300" />
                    <i className="h-2.5 w-2.5 rounded-full bg-sky-300" />
                  </span>
                  <span className="text-sm font-bold text-ink">داشبورد شخصی خودشناسی</span>
                </div>
                <span className="rounded-full border border-amber-200/60 bg-amber-50 px-3 py-1 text-[13px] font-bold text-amber-800">
                  داده‌ی نمایشی — نمونه‌ی رابط کاربری
                </span>
              </div>

              <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-5">
                {/* بخش اصلی: تمرین امروز با گرادیان آسمانی */}
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0284c7] via-[#0ea5e9] to-[#38bdf8] p-5 text-white shadow-soft md:col-span-3">
                  <div className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-white/20 blur-2xl" />
                  <p className="mb-1 text-[13.5px] font-semibold text-white/80">تمرین امروز</p>
                  <h3 className="mb-1 text-xl font-extrabold">تنفس آگاهانه و کاهش تنش</h3>
                  <p className="mb-6 text-[13.5px] font-medium text-white/90">۱۰ دقیقه · سطح مبتدی · پیشنهاد بر اساس آزمون مدیریت استرس</p>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white px-4 text-[13.5px] font-bold text-[#0284c7] shadow-sm">
                      <Play className="h-3.5 w-3.5 -translate-x-px" fill="currentColor" />
                      شروع تمرین
                    </span>
                    <span className="text-[13px] font-semibold text-white/90">۳ روز پیاپی</span>
                  </div>
                </div>

                {/* شاخص اصلی */}
                <div className="card-glass flex flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center md:col-span-2">
                  <ProgressRing value={78} />
                  <p className="text-[14px] font-bold text-ink">تکمیل برنامه‌ی این ماه</p>
                  <p className="text-[13px] leading-5 text-body">نسبت تمرین‌های انجام‌شده به برنامه‌ریزی‌شده</p>
                </div>

                {/* آمار خلاصه */}
                <div className="grid grid-cols-2 gap-3 md:col-span-2">
                  <div className="card-glass rounded-2xl p-4">
                    <CheckCircle2 className="mb-2 h-5 w-5 text-[#0284c7]" />
                    <p className="text-xl font-black text-ink">{toFa(4)}</p>
                    <p className="text-[13px] font-semibold text-body">آزمون انجام‌شده</p>
                  </div>
                  <div className="card-glass rounded-2xl p-4">
                    <FileText className="mb-2 h-5 w-5 text-[#0284c7]" />
                    <p className="text-xl font-black text-ink">{toFa(3)}</p>
                    <p className="text-[13px] font-semibold text-body">گزارش آماده</p>
                  </div>
                </div>

                {/* روند هفتگی */}
                <div className="card-glass rounded-2xl p-4 md:col-span-3">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[14px] font-bold text-ink">تمرین‌های هفته‌ی اخیر</p>
                    <span className="text-[13px] font-semibold text-[#0284c7]">۲۲ تمرین</span>
                  </div>
                  <WeeklyBars />
                </div>
              </div>

              {/* مسیر محصول */}
              <div className="mx-4 mb-4 flex items-center justify-between gap-2 rounded-2xl border border-sky-100 bg-sky-50/80 px-4 py-3 sm:mx-5 sm:mb-5">
                {flow.map((f, i) => (
                  <Fragment key={f.title}>
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-[#0284c7] shadow-xs">
                        <f.icon className="h-4 w-4" strokeWidth={1.9} />
                      </span>
                      <span className="hidden sm:block">
                        <span className="block text-[13.5px] font-bold text-ink">{f.title}</span>
                        <span className="block text-[12px] font-medium text-body">{f.desc}</span>
                      </span>
                      <span className="text-[13.5px] font-bold text-ink sm:hidden">{f.title}</span>
                    </div>
                    {i < flow.length - 1 && <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                  </Fragment>
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
