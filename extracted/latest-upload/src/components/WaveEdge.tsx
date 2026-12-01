/**
 * لبه‌ی منحنی نرم و ارگانیک با تم آسمان و ابر
 */
export function WaveEdge({
  from = "rgba(240, 247, 255, 0.9)",
  className = "",
}: {
  from?: string;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 z-[1] select-none ${className}`}>
      <svg viewBox="0 0 1440 96" preserveAspectRatio="none" className="block h-10 w-full md:h-18">
        <path
          d="M0 0 H1440 V38 C1310 76 1160 20 980 44 C810 68 690 90 520 62 C380 40 220 18 0 54 Z"
          fill={from}
        />
      </svg>
    </div>
  );
}
