import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * مدیریت سراسری موقعیت اسکرول (تنها نقطه‌ی کنترل؛ هیچ صفحه‌ای جداگانه scrollTo نکند):
 * • رفتن به صفحه‌ی جدید (PUSH): ابتدای محتوا؛ اگر hash داشت، همان لنگر.
 * • تغییر فقط query (فیلتر/تب): بدون جابه‌جایی.
 * • عقب/جلو مرورگر (POP): بازیابی موقعیت ذخیره‌شده‌ی همان صفحه.
 * • بازشدن Modal/Drawer تغییری در اسکرول صفحه نمی‌دهد (قفل اسکرول با overflow است).
 */
export function ScrollManager() {
  const { pathname, search, hash, key } = useLocation();
  const navType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const lastKey = useRef(key);

  useEffect(() => {
    // ذخیره‌ی موقعیت صفحه‌ی قبلی پیش از جابه‌جایی
    if (lastKey.current !== key) {
      positions.current.set(lastKey.current, window.scrollY);
      lastKey.current = key;
    }
    if (navType === "POP") {
      const y = positions.current.get(key);
      if (typeof y === "number") {
        window.scrollTo({ top: y, behavior: "auto" });
        return;
      }
    }
    if (navType === "PUSH" || navType === "REPLACE") {
      if (hash) {
        const id = decodeURIComponent(hash.slice(1));
        const t = window.setTimeout(() => {
          document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
        return () => window.clearTimeout(t);
      }
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search, hash, key]);

  useEffect(() => {
    // ذخیره‌ی پیوسته‌ی موقعیت برای دکمه‌ی عقب مرورگر
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => positions.current.set(lastKey.current, window.scrollY));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return null;
}
