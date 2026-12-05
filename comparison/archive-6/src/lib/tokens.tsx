import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

/** کلید ردیف در site_settings (is_public = true) */
export const TOKENS_KEY = "design.tokens";

export interface DesignTokens {
  /** گردی پایه به پیکسل؛ کل مقیاس rounded-* از آن مشتق می‌شود */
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
}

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
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const IMG = /^(\/images\/.+|https?:\/\/.+)$/i;

export function isHex(v: unknown): v is string {
  return typeof v === "string" && HEX.test(v.trim());
}

export function sanitizeTokens(raw: unknown): DesignTokens {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const color = (v: unknown, d: string) => (isHex(v) ? (v as string).trim() : d);
  const num = (v: unknown, d: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d;
  return {
    radius: num(o.radius, defaultTokens.radius, 0, 28),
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
  };
}

/** اعمال توکن‌ها روی <html>؛ همه‌ی کامپوننت‌ها بلافاصله مقدار جدید را می‌گیرند */
export function applyTokens(t: DesignTokens) {
  const s = document.documentElement.style;
  s.setProperty("--radius-base", `${t.radius}px`);
  s.setProperty("--c-primary", t.primary);
  s.setProperty("--c-primary-deep", t.primaryDeep);
  s.setProperty("--c-accent", t.accent);
  s.setProperty("--c-ink", t.ink);
  s.setProperty("--c-body", t.body);
  s.setProperty("--c-bg", t.bg);
  s.setProperty("--c-surface", t.surface);
  s.setProperty("--c-header", t.headerStyle === "tinted" ? `color-mix(in srgb, ${t.bg} 55%, ${t.surface})` : t.surface);
  document.documentElement.dataset.headerStyle = t.headerStyle;
  s.setProperty("--sky-image", `url("${t.backgroundImage}")`);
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
}

const TokensContext = createContext<TokensValue | null>(null);

export function DesignTokensProvider({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const preview = useMemo(() => isPreviewSearch(), []);
  const [tokens, setTokens] = useState<DesignTokens>(defaultTokens);
  const [source, setSource] = useState<"default" | "db">("default");

  useEffect(() => {
    applyTokens(tokens);
  }, [tokens]);

  const canReadSettings = can("settings", "read");

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("site_settings").select("value").eq("key", TOKENS_KEY).maybeSingle();
    if (error || !data?.value) return;
    const stored = data.value as unknown as StoredTokens;
    const hasDraft = stored.draft && typeof stored.draft === "object";
    const useDraft = preview && canReadSettings && hasDraft;
    const next = sanitizeTokens(useDraft ? stored.draft : stored.published ?? data.value);
    setTokens(next);
    setSource("db");
  }, [preview, canReadSettings]);

  useEffect(() => {
    void load();
  }, [load]);

  const value = useMemo(() => ({ tokens, source, preview }), [tokens, source, preview]);
  return <TokensContext.Provider value={value}>{children}</TokensContext.Provider>;
}

export function useDesignTokens(): TokensValue {
  const ctx = useContext(TokensContext);
  if (!ctx) throw new Error("useDesignTokens must be used inside DesignTokensProvider");
  return ctx;
}
