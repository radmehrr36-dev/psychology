import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

/** کلید ردیف در site_settings (is_public = true) */
export const TOKENS_KEY = "design.tokens";

export interface DesignTokens {
  /** گردی پایه به پیکسل؛ کل مقیاس rounded-* و کارت‌ها/فیلدهای Design System از آن مشتق می‌شود */
  radius: number;
  primary: string;
  primaryDeep: string;
  accent: string;
  ink: string;
  body: string;
  bg: string;
  surface: string;
  /** glass = کپسول شناور شیشه‌ای (پیش‌فرض مرجع) · solid = مات سفید · tinted = مات با ته‌رنگ */
  headerStyle: "glass" | "solid" | "tinted";
  /** همیشه true در طراحی جدید؛ برای سازگاری تنظیمات نگه داشته شده */
  matteSurfaces: boolean;
  /** تصویر آسمان/ابر پس‌زمینه */
  backgroundImage: string;
  /* ───── تنظیمات Design System (ظاهر و حرکت) ───── */
  /** شکل دکمه‌ها و چیپ‌ها: کپسولی یا گوشه‌گرد (تابع radius) */
  controlShape: "pill" | "rounded";
  /** شدت انیمیشن‌ها */
  motionLevel: "off" | "subtle" | "full";
  /** ضریب سرعت انیمیشن (۱ = عادی؛ بزرگ‌تر = سریع‌تر) */
  motionSpeed: number;
  pageTransitions: boolean;
  scrollReveal: boolean;
  hoverLift: boolean;
  loaderStyle: "brand" | "minimal";
  loaderText: string;
}

export const RADIUS_RANGE = { min: 6, max: 24 } as const;
export const SPEED_RANGE = { min: 0.7, max: 1.5 } as const;

export const defaultTokens: DesignTokens = {
  radius: 12,
  primary: "#1d7cc6",
  primaryDeep: "#0d5aa3",
  accent: "#4fb3f6",
  ink: "#10294a",
  body: "#3f5b7a",
  bg: "#e2f0fc",
  surface: "#ffffff",
  headerStyle: "glass",
  matteSurfaces: true,
  backgroundImage: "/images/landing/sky-clouds.webp",
  controlShape: "pill",
  motionLevel: "full",
  motionSpeed: 1,
  pageTransitions: true,
  scrollReveal: true,
  hoverLift: true,
  loaderStyle: "brand",
  loaderText: "در حال آماده‌سازی فضای شما…",
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const IMG = /^(\/images\/.+|https?:\/\/.+)$/i;

export function isHex(v: unknown): v is string {
  return typeof v === "string" && HEX.test(v.trim());
}

/* ───── محافظ خوانایی (WCAG) ───── */
function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
export function luminance(hex: string): number {
  let h = hex.trim().replace("#", "");
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  const n = parseInt(h, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrastRatio(a: string, b: string): number {
  if (!isHex(a) || !isHex(b)) return 1;
  const la = luminance(a);
  const lb = luminance(b);
  return Math.round(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)) * 100) / 100;
}

/** حداقل‌های غیرقابل‌عبور: مدیر نمی‌تواند با تنظیم رنگ، خوانایی را از بین ببرد */
export const CONTRAST_RULES = [
  { key: "ink", against: "surface", min: 4.5, label: "متن اصلی روی سطح کارت" },
  { key: "ink", against: "bg", min: 4.5, label: "متن اصلی روی پس‌زمینه" },
  { key: "body", against: "surface", min: 4.5, label: "متن فرعی روی سطح کارت" },
  { key: "primaryDeep", against: "#ffffff", min: 4.5, label: "متن سفید روی رنگ اصلی تیره (دکمه‌ها)" },
  { key: "primary", against: "#ffffff", min: 3, label: "متن سفید روی رنگ اصلی" },
] as const;

export function contrastIssues(t: DesignTokens): string[] {
  const issues: string[] = [];
  for (const r of CONTRAST_RULES) {
    const fg = t[r.key];
    const bg = r.against.startsWith("#") ? r.against : (t[r.against as "surface" | "bg"] as string);
    if (contrastRatio(fg, bg) < r.min) issues.push(`${r.label}: نسبت ${contrastRatio(fg, bg)} کمتر از حداقل ${r.min}`);
  }
  return issues;
}

export function sanitizeTokens(raw: unknown): DesignTokens {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const color = (v: unknown, d: string) => (isHex(v) ? (v as string).trim() : d);
  const num = (v: unknown, d: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d;
  const speedRaw = typeof o.motionSpeed === "number" && Number.isFinite(o.motionSpeed) ? o.motionSpeed : defaultTokens.motionSpeed;
  const t: DesignTokens = {
    radius: num(o.radius, defaultTokens.radius, RADIUS_RANGE.min, RADIUS_RANGE.max),
    primary: color(o.primary, defaultTokens.primary),
    primaryDeep: color(o.primaryDeep, defaultTokens.primaryDeep),
    accent: color(o.accent, defaultTokens.accent),
    ink: color(o.ink, defaultTokens.ink),
    body: color(o.body, defaultTokens.body),
    bg: color(o.bg, defaultTokens.bg),
    surface: color(o.surface, defaultTokens.surface),
    headerStyle: o.headerStyle === "solid" ? "solid" : o.headerStyle === "tinted" ? "tinted" : "glass",
    matteSurfaces: o.matteSurfaces !== false,
    backgroundImage: typeof o.backgroundImage === "string" && IMG.test(o.backgroundImage.trim()) ? o.backgroundImage.trim() : defaultTokens.backgroundImage,
    controlShape: o.controlShape === "rounded" ? "rounded" : "pill",
    motionLevel: o.motionLevel === "off" ? "off" : o.motionLevel === "subtle" ? "subtle" : "full",
    motionSpeed: Math.round(Math.min(SPEED_RANGE.max, Math.max(SPEED_RANGE.min, speedRaw)) * 100) / 100,
    pageTransitions: o.pageTransitions !== false,
    scrollReveal: o.scrollReveal !== false,
    hoverLift: o.hoverLift !== false,
    loaderStyle: o.loaderStyle === "minimal" ? "minimal" : "brand",
    loaderText: typeof o.loaderText === "string" && o.loaderText.trim().length >= 2 ? o.loaderText.trim().slice(0, 80) : defaultTokens.loaderText,
  };
  // اگر ترکیب رنگ‌ها حداقل تضاد را رعایت نکند، همان رنگ به مقدار پیش‌فرض خوانا برمی‌گردد
  for (const r of CONTRAST_RULES) {
    const bg = r.against.startsWith("#") ? r.against : (t[r.against as "surface" | "bg"] as string);
    if (contrastRatio(t[r.key], bg) < r.min) {
      t[r.key] = defaultTokens[r.key];
      if (!r.against.startsWith("#") && contrastRatio(t[r.key], bg) < r.min) (t[r.against as "surface" | "bg"] as string) = defaultTokens[r.against as "surface" | "bg"];
    }
  }
  return t;
}

/** اعمال توکن‌ها روی <html>؛ همه‌ی کامپوننت‌ها بلافاصله مقدار جدید را می‌گیرند */
export function applyTokens(t: DesignTokens) {
  const root = document.documentElement;
  const s = root.style;
  s.setProperty("--radius-base", `${t.radius}px`);
  s.setProperty("--c-primary", t.primary);
  s.setProperty("--c-primary-deep", t.primaryDeep);
  s.setProperty("--c-accent", t.accent);
  s.setProperty("--c-ink", t.ink);
  s.setProperty("--c-body", t.body);
  s.setProperty("--c-bg", t.bg);
  s.setProperty("--c-surface", t.surface);
  s.setProperty("--c-header", t.headerStyle === "tinted" ? `color-mix(in srgb, ${t.bg} 55%, ${t.surface})` : t.surface);
  root.dataset.headerStyle = t.headerStyle;
  s.setProperty("--sky-image", `url("${t.backgroundImage}")`);
  // Design System: شکل کنترل‌ها، حرکت و لودینگ
  root.dataset.controlShape = t.controlShape;
  root.dataset.motion = t.motionLevel;
  root.dataset.pageTransitions = t.pageTransitions ? "1" : "0";
  root.dataset.scrollReveal = t.scrollReveal ? "1" : "0";
  root.dataset.hoverLift = t.hoverLift ? "1" : "0";
  root.dataset.loader = t.loaderStyle;
  s.setProperty("--ds-motion-scale", String(Math.round((1 / t.motionSpeed) * 100) / 100));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t.bg);
}

export function isPreviewSearch(search = window.location.search): boolean {
  return new URLSearchParams(search).get("preview") === "1";
}

/** ساختار ذخیره‌شده: { published, draft } */
export interface StoredTokens {
  published?: unknown;
  draft?: unknown;
}

interface TokensValue {
  tokens: DesignTokens;
  source: "default" | "db";
  preview: boolean;
  /** پیش‌نمایش زنده در همین مرورگر (بدون ذخیره)؛ null = بازگشت به مقدار منتشرشده */
  setLivePreview: (t: DesignTokens | null) => void;
  reload: () => Promise<void>;
}

const TokensContext = createContext<TokensValue | null>(null);

export function DesignTokensProvider({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const preview = useMemo(() => isPreviewSearch(), []);
  const [stored, setStored] = useState<DesignTokens>(defaultTokens);
  const [live, setLive] = useState<DesignTokens | null>(null);
  const [source, setSource] = useState<"default" | "db">("default");
  const tokens = live ?? stored;

  useEffect(() => {
    applyTokens(tokens);
  }, [tokens]);

  const canReadSettings = can("settings", "read");

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("site_settings").select("value").eq("key", TOKENS_KEY).maybeSingle();
    if (error || !data?.value) return;
    const value = data.value as unknown as StoredTokens;
    const hasDraft = value.draft && typeof value.draft === "object";
    const useDraft = preview && canReadSettings && hasDraft;
    setStored(sanitizeTokens(useDraft ? value.draft : value.published ?? data.value));
    setSource("db");
  }, [preview, canReadSettings]);

  useEffect(() => {
    void load();
  }, [load]);

  const setLivePreview = useCallback((t: DesignTokens | null) => setLive(t ? sanitizeTokens(t) : null), []);
  const value = useMemo(() => ({ tokens, source, preview, setLivePreview, reload: load }), [tokens, source, preview, setLivePreview, load]);
  return <TokensContext.Provider value={value}>{children}</TokensContext.Provider>;
}

export function useDesignTokens(): TokensValue {
  const ctx = useContext(TokensContext);
  if (!ctx) throw new Error("useDesignTokens must be used inside DesignTokensProvider");
  return ctx;
}

/** نسخه‌ی امن برای اجزایی که ممکن است بیرون از Provider هم رندر شوند (مثل لودینگ) */
export function useDesignTokensOptional(): TokensValue | null {
  return useContext(TokensContext);
}
