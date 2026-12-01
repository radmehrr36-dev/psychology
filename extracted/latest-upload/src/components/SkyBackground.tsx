export function SkyBackground({
  variant = "hero",
  className = "",
}: {
  variant?: "hero" | "subtle" | "dashboard";
  className?: string;
}) {
  if (variant === "dashboard") {
    return (
      <div className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden ${className}`} aria-hidden="true">
        {/* گرادیان پایه‌ی داشبورد: آسمانی بسیار آرام و خوانا */}
        <div className="absolute inset-0 bg-gradient-to-br from-[#f0f7ff] via-[#e8f3fe] to-[#f4f9ff]" />
        {/* هاله‌های نرم نوری */}
        <div className="absolute -top-32 right-[-10%] h-[32rem] w-[32rem] rounded-full bg-sky-200/35 blur-3xl" />
        <div className="absolute bottom-[-10%] left-[-8%] h-[28rem] w-[28rem] rounded-full bg-sky-100/50 blur-3xl" />
        <div className="absolute top-[35%] left-[15%] h-[20rem] w-[20rem] rounded-full bg-cyan-100/30 blur-2xl" />
      </div>
    );
  }

  if (variant === "subtle") {
    return (
      <div className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden ${className}`} aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-b from-[#e0f2fe] via-[#f0f7ff] to-[#ffffff]" />
        <div className="absolute -top-24 right-[10%] h-80 w-80 rounded-full bg-sky-300/25 blur-3xl" />
        <div className="absolute top-1/2 left-[-5%] h-96 w-96 rounded-full bg-sky-200/30 blur-3xl" />
      </div>
    );
  }

  // حالت قهرمان (Hero / Landing Page) — مطابق زبان بصری تصویر مرجع
  return (
    <div className={`pointer-events-none absolute inset-0 -z-10 overflow-hidden select-none ${className}`} aria-hidden="true">
      {/* گرادیان آسمان واقعی: از آبی فیروزه‌ای آسمانی به نیلگون ملایم به افق سفید */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_120%_90%_at_50%_-10%,#38bdf8_0%,#7dd3fc_22%,#bae6fd_48%,#e0f2fe_75%,#f0f7ff_100%)]" />

      {/* هاله‌های درخشش ملایم نور خورشید */}
      <div className="absolute -top-32 left-1/2 h-[38rem] w-[46rem] -translate-x-1/2 rounded-full bg-white/40 blur-[80px]" />
      <div className="absolute top-24 -right-24 h-96 w-96 rounded-full bg-sky-100/50 blur-3xl animate-breathe" />
      <div className="absolute top-48 -left-20 h-80 w-80 rounded-full bg-cyan-100/40 blur-2xl animate-float" />

      {/* ابرهای لایه‌ای ارگانیک در پس‌زمینه */}
      <svg
        viewBox="0 0 1440 640"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-x-0 top-0 h-[48rem] w-full opacity-65 md:h-[56rem]"
        preserveAspectRatio="none"
      >
        <g filter="url(#cloudBlur)">
          {/* لایه‌ی ابر بالایی */}
          <path
            d="M-80 180 C80 120 220 190 360 140 C500 90 620 160 760 120 C900 80 1060 170 1200 130 C1340 90 1460 160 1560 120 L1560 -40 L-80 -40 Z"
            fill="url(#cloudGrad1)"
          />
          {/* لایه‌ی ابر میانی */}
          <path
            d="M-60 310 C90 240 250 300 420 230 C580 170 720 260 890 200 C1050 150 1210 260 1380 210 C1480 180 1580 240 1660 210 L1660 -40 L-60 -40 Z"
            fill="url(#cloudGrad2)"
          />
          {/* لایه‌ی ابر پایینی افق */}
          <path
            d="M-40 480 C140 410 320 470 520 390 C700 320 860 430 1060 360 C1240 300 1400 420 1600 370 L1600 640 L-40 640 Z"
            fill="url(#cloudGrad3)"
          />
        </g>
        <defs>
          <filter id="cloudBlur" x="-100" y="-60" width="1800" height="740" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="16" />
          </filter>
          <linearGradient id="cloudGrad1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#bae6fd" stopOpacity="0.15" />
          </linearGradient>
          <linearGradient id="cloudGrad2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#e0f2fe" stopOpacity="0.25" />
          </linearGradient>
          <linearGradient id="cloudGrad3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#f0f7ff" stopOpacity="0.98" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}
