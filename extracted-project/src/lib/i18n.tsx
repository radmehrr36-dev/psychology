import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { DICTS, dirOf, type Dir, type Lang, type MsgKey } from "./locales";

/**
 * چندزبانگی استاندارد و قابل‌توسعه (فارسی/انگلیسی/عربی).
 * • انتخاب کاربر واردشده در profiles.locale ذخیره می‌شود (اگر ستون/دسترسی بود) تا پس از ورود مجدد بماند؛
 *   مهمان‌ها و حالت نبودِ ستون از localStorage استفاده می‌کنند.
 * • تغییر زبان، lang و dir عنصر <html> را عوض می‌کند؛ همه‌ی اجزا با logical properties و
 *   جهت سراسری کار می‌کنند (بدون dir پراکنده در تک‌تک کامپوننت‌ها).
 * • t() برای کلید گمشده به فارسی برمی‌گردد؛ محتوای علمی ترجمه نمی‌شود.
 */
const LS_KEY = "aria.ui.lang";
const isLang = (v: unknown): v is Lang => v === "fa" || v === "en" || v === "ar";

interface I18nCtx {
  lang: Lang;
  dir: Dir;
  setLang: (l: Lang) => Promise<void>;
  t: (key: MsgKey) => string;
  /** قالب‌بندی عدد/تاریخ متناسب با زبان انتخابی */
  num: (n: number, opts?: Intl.NumberFormatOptions) => string;
  date: (v: string | number | Date, opts?: Intl.DateTimeFormatOptions) => string;
}

const Ctx = createContext<I18nCtx | null>(null);
const LOCALE_OF: Record<Lang, string> = { fa: "fa-IR", en: "en-US", ar: "ar" };

function initialLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LS_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* نادیده */
  }
  return "fa";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dirOf(lang);
    try {
      window.localStorage.setItem(LS_KEY, lang);
    } catch {
      /* نادیده */
    }
  }, [lang]);

  // خواندن انتخاب ذخیره‌شده در پروفایل (پس از ورود)، بدون شکست در صورت نبود ستون
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      const uid = data.session?.user.id;
      if (!uid || cancelled) return;
      void supabase!
        .from("profiles")
        .select("locale")
        .eq("id", uid)
        .maybeSingle()
        .then(({ data: row }) => {
          const v = (row as { locale?: unknown } | null)?.locale;
          if (!cancelled && isLang(v)) setLangState(v);
        });
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_ev, s) => {
      const uid = s?.user.id;
      if (!uid) return;
      void supabase!
        .from("profiles")
        .select("locale")
        .eq("id", uid)
        .maybeSingle()
        .then(({ data: row }) => {
          const v = (row as { locale?: unknown } | null)?.locale;
          if (isLang(v)) setLangState(v);
        });
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  const setLang = useCallback(async (l: Lang) => {
    setLangState(l);
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (uid) await supabase.from("profiles").update({ locale: l }).eq("id", uid);
    } catch {
      /* ستون locale هنوز در دیتابیس نیست؛ انتخاب در localStorage می‌ماند (migration پیشنهادی) */
    }
  }, []);

  const t = useCallback((key: MsgKey) => DICTS[lang][key] ?? DICTS.fa[key] ?? key, [lang]);
  const num = useCallback((n: number, opts?: Intl.NumberFormatOptions) => n.toLocaleString(LOCALE_OF[lang], opts), [lang]);
  const date = useCallback(
    (v: string | number | Date, opts?: Intl.DateTimeFormatOptions) => new Date(v).toLocaleString(LOCALE_OF[lang], opts),
    [lang]
  );

  const value = useMemo(() => ({ lang, dir: dirOf(lang), setLang, t, num, date }), [lang, setLang, t, num, date]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n باید داخل I18nProvider استفاده شود.");
  return v;
}

/** نسخه‌ی امن برای اجزای بیرون از Provider (پیش‌فرض فارسی) */
export function useI18nOptional(): I18nCtx | null {
  return useContext(Ctx);
}
