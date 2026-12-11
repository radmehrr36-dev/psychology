import { useId } from "react";

export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  // شناسه‌ی یکتا: اگر نمونه‌ی دیگری از لوگو در بخش پنهان صفحه باشد، گرادیان این نمونه از کار نمی‌افتد
  const gid = `lotus${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg viewBox="0 0 40 40" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
      </defs>
      {/* گل نیلوفر / نماد آرامش ذهن ۴ پر با هسته نورانی */}
      <path
        d="M20 3 C25.5 9 25.5 15.5 20 21 C14.5 15.5 14.5 9 20 3 Z"
        fill={`url(#${gid})`}
        fillOpacity="0.9"
      />
      <path
        d="M20 37 C25.5 31 25.5 24.5 20 19 C14.5 24.5 14.5 31 20 37 Z"
        fill={`url(#${gid})`}
        fillOpacity="0.9"
      />
      <path
        d="M3 20 C9 14.5 15.5 14.5 21 20 C15.5 25.5 9 25.5 3 20 Z"
        fill={`url(#${gid})`}
        fillOpacity="0.9"
      />
      <path
        d="M37 20 C31 14.5 24.5 14.5 19 20 C24.5 25.5 31 25.5 37 20 Z"
        fill={`url(#${gid})`}
        fillOpacity="0.9"
      />
      {/* قطره یا پرتوهای ظریف مرکزی */}
      <circle cx="20" cy="20" r="3.2" fill="#ffffff" />
      <circle cx="20" cy="20" r="1.8" fill="#0284c7" />
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <a href="/#top" className="group flex items-center gap-2.5 transition-opacity hover:opacity-95">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/80 bg-white/70 shadow-sm backdrop-blur-md transition-transform duration-300 group-hover:scale-105">
        <LogoMark className="h-7 w-7" />
      </div>
      {!compact && (
        <span className="leading-tight">
          <span className="block text-[19px] font-extrabold tracking-tight text-ink">آریاسازه</span>
          <span className="block text-[12.5px] font-semibold text-[#0369a1]">به سوی شکوفه پنهان تو</span>
        </span>
      )}
    </a>
  );
}
