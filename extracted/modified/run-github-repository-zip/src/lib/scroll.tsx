import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * مدیریت سراسری موقعیت اسکرول (تنها نقطه‌ی کنترل؛ هیچ صفحه‌ای جداگانه scrollTo نکند):
 * • رفتن به صفحه‌ی جدید (تغییر pathname): ابتدای محتوا؛ اگر hash داشت، همان لنگر.
 * • تغییر فقط query (فیلتر/تب روی همان pathname): موقعیت اسکرول بی‌دلیل ریست نمی‌شود.
 * • عقب/جلو مرورگر (POP): بازیابی موقعیت ذخیره‌شده‌ی همان کلید تاریخچه.
 * • پشتیبانی کامل از prefers-reduced-motion.
 */
export function ScrollManager() {
  const { pathname, hash, key } = useLocation();
  const navType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const lastKey = useRef(key);
  const lastPath = useRef(pathname);

  useEffect(() => {
    const samePath = lastPath.current === pathname;
    if (lastKey.current !== key) {
      positions.current.set(lastKey.current, window.scrollY);
      lastKey.current = key;
    }
    lastPath.current = pathname;

    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (navType === "POP") {
      const y = positions.current.get(key);
      if (typeof y === "number") {
        window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
        return;
      }
    }

    if (hash) {
      const id = decodeURIComponent(hash.slice(1));
      let tries = 0;
      let timer = 0;
      const attempt = () => {
        const target = document.getElementById(id);
        if (target) {
          target.scrollIntoView({ behavior: reduced ? ("instant" as ScrollBehavior) : "smooth", block: "start" });
          return;
        }
        if (tries++ < 6) timer = window.setTimeout(attempt, 80);
      };
      timer = window.setTimeout(attempt, 60);
      return () => window.clearTimeout(timer);
    }

    // تغییر فقط query یا تب روی همان صفحه نباید کاربر را به بالا پرتاب کند
    if (!samePath && (navType === "PUSH" || navType === "REPLACE")) {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, hash, key]);

  useEffect(() => {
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
