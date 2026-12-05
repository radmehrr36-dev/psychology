import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";
import { isPreviewSearch } from "./tokens";

/* ═══════════════════════════════════════════════════════════════════
   پیکربندی سکشن‌های لندینگ — ذخیره در جدول موجود site_sections
   (کلید هر سکشن + config منتشرشده + draft_config + sort_order)
   ═══════════════════════════════════════════════════════════════════ */

export type LandingKey =
  | "hero"
  | "header"
  | "tests"
  | "ai"
  | "panels"
  | "magazines"
  | "library"
  | "testimonials"
  | "footer"
  | "about"
  | "services";

/** کلید ردیف در site_sections (کلید hero قدیمی حفظ و گسترش یافته) */
export const SECTION_KEY: Record<LandingKey, string> = {
  hero: "hero",
  header: "landing-header",
  tests: "landing-tests",
  ai: "landing-ai",
  panels: "landing-panels",
  magazines: "landing-magazines",
  library: "landing-library",
  testimonials: "landing-testimonials",
  footer: "landing-footer",
  about: "landing-about",
  services: "landing-services",
};

export const SECTION_LABEL: Record<LandingKey, string> = {
  hero: "هدر و Hero",
  header: "هدر و منو",
  tests: "آزمون‌های روان‌شناختی",
  ai: "معرفی هوش مصنوعی",
  panels: "معرفی پنل‌های تخصصی",
  magazines: "مجلات روان‌شناسی",
  library: "کتابخانه روان‌شناسی",
  testimonials: "نظرات کاربران",
  footer: "فوتر",
  about: "صفحه‌ی درباره ما",
  services: "صفحه‌ی خدمات",
};

/** سکشن‌هایی که در صفحه‌ی اصلی ترتیب/نمایش آن‌ها قابل تنظیم است */
export const ORDERABLE: LandingKey[] = ["hero", "tests", "ai", "panels", "magazines", "library", "testimonials"];

export interface LinkCfg {
  label: string;
  href: string;
  enabled: boolean;
}
export interface HeadingCfg {
  eyebrow: string;
  title: string;
  description: string;
}
export interface ImageCfg {
  src: string;
  alt: string;
}

export interface HeroSection extends HeadingCfg {
  titleHighlight: string;
  image: { desktop: string; mobile: string; alt: string };
  background: { image: string; wash: number };
  primary: LinkCfg;
  secondary: LinkCfg;
  /** ترتیب نمایش اجزا؛ orderMode (رشته) بر order (آرایه) اولویت دارد */
  orderMode?: string;
  order: ("title" | "description" | "buttons")[];
}
export interface HeaderSection {
  services: { label: string; href: string }[];
  cta: LinkCfg;
  loginLabel: string;
}
export interface TestsSectionCfg extends HeadingCfg {
  image: ImageCfg;
  perCategory: number;
  button: LinkCfg;
  showSearch: boolean;
  featuredTestIds: string[];
}
export interface AiSectionCfg extends HeadingCfg {
  image: ImageCfg;
  button: LinkCfg;
  features: { title: string; description: string }[];
  video: { url: string; poster: string };
  cta: LinkCfg;
  disclaimer: string;
  steps: string[];
}
export interface PanelItem {
  slug: string;
  title: string;
  audience: string;
  description: string;
  features: string[];
  image: string;
  button: LinkCfg;
  implemented: boolean;
  tone: "blue" | "peach" | "mint";
}
export interface PanelsSectionCfg extends HeadingCfg {
  items: PanelItem[];
  trust: { label: string }[];
}
export interface MagazinesSectionCfg extends HeadingCfg {
  image: ImageCfg;
  limit: number;
  button: LinkCfg;
  showSearch: boolean;
}
export interface LibrarySectionCfg extends HeadingCfg {
  image: ImageCfg;
  limit: number;
  button: LinkCfg;
  showSearch: boolean;
}
export interface TestimonialsSectionCfg extends HeadingCfg {
  perView: number;
  button: LinkCfg;
  submitNote: string;
  submitButton: LinkCfg;
}
export interface FooterSectionCfg {
  tagline: string;
  panelsTitle: string;
  supportLinks: { label: string; href: string }[];
  contact: { phone: string; address: string; hours: string };
  legal: { privacy: string; terms: string };
}
export interface AboutSectionCfg extends HeadingCfg {
  image: ImageCfg;
  paragraphs: string[];
  values: { title: string; description: string }[];
}
export interface ServicesSectionCfg extends HeadingCfg {
  items: { title: string; description: string; href: string }[];
}

export interface LandingSections {
  hero: HeroSection;
  header: HeaderSection;
  tests: TestsSectionCfg;
  ai: AiSectionCfg;
  panels: PanelsSectionCfg;
  magazines: MagazinesSectionCfg;
  library: LibrarySectionCfg;
  testimonials: TestimonialsSectionCfg;
  footer: FooterSectionCfg;
  about: AboutSectionCfg;
  services: ServicesSectionCfg;
}

const IMG = "/images/landing";

export const landingDefaults: LandingSections = {
  hero: {
    eyebrow: "پلتفرم هوشمند روان‌شناسی",
    title: "آرامش ذهن، آینده‌ای روشن‌تر",
    titleHighlight: "روشن‌تر",
    description: "با شناخت بهتر خود، مسیر رشد و تحول را با اطمینان طی کن.",
    image: { desktop: `${IMG}/hero-woman.webp`, mobile: `${IMG}/hero-woman-mobile.webp`, alt: "زن جوان در فضایی آرام و روشن" },
    background: { image: `${IMG}/sky-clouds.webp`, wash: 0.08 },
    primary: { label: "شروع مسیر", href: "/tests", enabled: true },
    secondary: { label: "بیشتر بدانید", href: "/about", enabled: true },
    orderMode: "title,description,buttons",
    order: ["title", "description", "buttons"],
  },
  header: {
    services: [
      { label: "آزمون‌های روان‌شناختی", href: "/tests" },
      { label: "دستیار هوشمند", href: "/ai" },
      { label: "مشاوره و همراهی", href: "/account/counselor" },
      { label: "پنل‌های تخصصی", href: "/services" },
      { label: "کتابخانه و مجلات", href: "/library" },
    ],
    cta: { label: "شروع مسیر", href: "/tests", enabled: true },
    loginLabel: "ورود / ثبت‌نام",
  },
  tests: {
    eyebrow: "شناخت بهتر، زندگی سالم‌تر",
    title: "آزمون‌های روان‌شناختی",
    description: "با آزمون‌های استاندارد و علمی، جنبه‌های مختلف شخصیت و سلامت روان خود را ارزیابی کنید.",
    image: { src: `${IMG}/tests-concept.png`, alt: "تصویر مفهومی ارزیابی و شناخت ذهن" },
    perCategory: 6,
    button: { label: "مشاهده همه آزمون‌ها", href: "/tests", enabled: true },
    showSearch: true,
    featuredTestIds: [],
  },
  ai: {
    eyebrow: "دستیار هوشمند روان‌شناسی",
    title: "همراه هوشمند شما در مسیر آرامش",
    description: "دستیار هوشمند آریاسازه با گفت‌وگوی طبیعی، به سؤال‌های شما درباره‌ی سلامت روان پاسخ می‌دهد و منابع مناسب را معرفی می‌کند؛ در هر ساعت از شبانه‌روز.",
    image: { src: `${IMG}/ai-assistant.webp`, alt: "دستیار هوشمند روان‌شناسی" },
    button: { label: "آشنایی بیشتر", href: "/ai", enabled: true },
    features: [
      { title: "گفت‌وگوی طبیعی", description: "پرسش‌های خود را به زبان خودتان بپرسید." },
      { title: "پیشنهاد منبع مناسب", description: "معرفی آزمون، مقاله یا تمرین مرتبط." },
      { title: "حریم خصوصی", description: "گفت‌وگوها فقط در حساب شما نگهداری می‌شود." },
    ],
    video: { url: "", poster: "" },
    cta: { label: "ورود به تجربه‌ی دستیار", href: "/support", enabled: true },
    disclaimer: "دستیار هوشمند ابزار کمکی برای خودشناسی و اطلاع‌رسانی است و جایگزین تشخیص یا درمان تخصصی نیست.",
    steps: ["وارد حساب کاربری خود شوید", "بخش «پشتیبانی» را باز کنید", "پرسش خود را بنویسید یا از پیشنهادها انتخاب کنید"],
  },
  panels: {
    eyebrow: "پنل‌های تخصصی",
    title: "راهکارهای هوشمند برای هر نقش",
    description: "سه پنل تخصصی برای سازمان‌ها، آموزش و روان‌شناسی؛ هر کدام با ابزارهای متناسب با مخاطب خود.",
    items: [
      {
        slug: "sazmanyar",
        title: "سازمانیار",
        audience: "سازمان‌ها، مدیران و منابع انسانی",
        description: "ارزیابی و شناخت سرمایه‌ی انسانی با ابزارهای علمی و گزارش‌های مدیریتی.",
        features: ["ارزیابی و شناخت سرمایه‌ی انسانی", "تحلیل وضعیت نیروی انسانی", "گزارش‌های مدیریتی", "ابزارهای ارزیابی سازمانی"],
        image: `${IMG}/panel-sazmanyar.webp`,
        button: { label: "آشنایی بیشتر", href: "/panels/sazmanyar", enabled: true },
        implemented: false,
        tone: "blue",
      },
      {
        slug: "amoozeshyar",
        title: "آموزشیار",
        audience: "آموزگاران و مشاوران تحصیلی",
        description: "شناخت استعدادها و توانایی‌های دانش‌آموزان برای برنامه‌ریزی تحصیلی بهتر.",
        features: ["شناخت استعدادها و توانایی‌ها", "ارزیابی دانش‌آموزان", "تحلیل و گزارش‌های آموزشی", "کمک به برنامه‌ریزی و رشد تحصیلی"],
        image: `${IMG}/panel-amoozeshyar.webp`,
        button: { label: "آشنایی بیشتر", href: "/panels/amoozeshyar", enabled: true },
        implemented: false,
        tone: "peach",
      },
      {
        slug: "ravanyar",
        title: "روانیار",
        audience: "روان‌شناسان و متخصصان",
        description: "ابزارهای ارزیابی تخصصی و مدیریت مراجعان در یک پنل یکپارچه.",
        features: ["ابزارهای ارزیابی تخصصی", "مدیریت مراجعان", "گزارش‌های روان‌شناختی", "پیگیری روند ارزیابی و پیشرفت مراجعان"],
        image: `${IMG}/panel-ravanyar.webp`,
        button: { label: "ورود به پنل", href: "/pro", enabled: true },
        implemented: true,
        tone: "mint",
      },
    ],
    trust: [{ label: "حریم خصوصی و امنیت" }, { label: "پشتیبانی حرفه‌ای" }, { label: "سرویس و محصول" }, { label: "امن و مطمئن" }],
  },
  magazines: {
    eyebrow: "مجلات تخصصی",
    title: "مجله‌های روان‌شناسی",
    description: "جدیدترین مطالب علمی و کاربردی در حوزه‌ی روان‌شناسی و سلامت روان",
    image: { src: `${IMG}/magazines-concept.png`, alt: "مجلات روان‌شناسی" },
    limit: 6,
    button: { label: "مشاهده همه مجلات", href: "/magazines", enabled: true },
    showSearch: true,
  },
  library: {
    eyebrow: "کتابخانه",
    title: "کتابخانه‌ی روان‌شناسی",
    description: "منابع معتبر و کاربردی برای یادگیری و رشد فردی",
    image: { src: `${IMG}/library-concept.png`, alt: "کتاب‌های روان‌شناسی شناور" },
    limit: 3,
    button: { label: "مشاهده همه کتاب‌ها", href: "/library", enabled: true },
    showSearch: true,
  },
  testimonials: {
    eyebrow: "نظرات کاربران",
    title: "آنچه کاربران درباره ما می‌گویند",
    description: "تجربه‌های واقعی کاربران آریاسازه؛ نظرات پس از بررسی تیم منتشر می‌شوند.",
    perView: 3,
    button: { label: "مشاهده همه نظرات", href: "/testimonials", enabled: true },
    submitNote: "شما هم تجربه‌ی خود را با ما در میان بگذارید",
    submitButton: { label: "ثبت نظر", href: "/testimonials#submit", enabled: true },
  },
  footer: {
    tagline: "پلتفرم هوشمند روان‌شناسی",
    panelsTitle: "پنل‌های تخصصی",
    supportLinks: [
      { label: "مرکز پشتیبانی", href: "/support" },
      { label: "آزمون‌های روان‌شناختی", href: "/tests" },
      { label: "دستیار هوشمند", href: "/ai" },
    ],
    contact: { phone: "", address: "", hours: "" },
    legal: {
      privacy:
        "آریاسازه حریم خصوصی کاربران را از اولویت‌های اصلی می‌داند. داده‌های آزمون، مسیرها و گفت‌وگوها فقط در حساب کاربری خود شما نگهداری می‌شود و دسترسی مدیران به پاسخ‌های آزمون‌ها ممکن نیست. اطلاعات حساب برای ارائه‌ی خدمات و ارتباط پشتیبانی استفاده می‌شود و در اختیار اشخاص ثالث قرار نمی‌گیرد.",
      terms:
        "محتوای آریاسازه شامل آزمون‌ها، گزارش‌ها و تمرین‌ها جهت خودشناسی و رشد فردی تهیه شده و جایگزین تشخیص یا درمان تخصصی نیست. استفاده‌ی مسئولانه از خدمات، رعایت حریم سایر کاربران و پرهیز از تلاش برای دسترسی غیرمجاز به سامانه، بر عهده‌ی کاربر است.",
    },
  },
  about: {
    eyebrow: "درباره آریاسازه",
    title: "آرامش ذهن، آینده‌ای روشن‌تر",
    description: "آریاسازه پلتفرمی برای خودشناسی علمی، ارزیابی هوشمند و همراهی متخصصان سلامت روان است.",
    image: { src: `${IMG}/tests-concept.png`, alt: "شناخت ذهن" },
    paragraphs: [
      "آریاسازه با تکیه بر دانش روان‌شناسی و ابزارهای هوشمند، مسیر شناخت خود را ساده‌تر و قابل‌پیگیری می‌کند. آزمون‌های استاندارد، گزارش‌های خوانا و محتوای تخصصی در کنار هم قرار گرفته‌اند تا تصمیم‌های بهتری برای سلامت روان خود بگیرید.",
      "ما باور داریم فناوری مکمل نگاه متخصصان است، نه جایگزین آن. به همین دلیل همه‌ی ابزارهای ارزیابی با بازبینی علمی منتشر می‌شوند و دستیار هوشمند ما تنها نقش راهنما و اطلاع‌رسان را دارد.",
    ],
    values: [
      { title: "علمی و معتبر", description: "همه‌ی آزمون‌ها پیش از انتشار بازبینی علمی می‌شوند." },
      { title: "حریم خصوصی", description: "پاسخ‌های شما فقط برای خودتان قابل مشاهده است." },
      { title: "همراهی متخصص", description: "در صورت نیاز، مسیر ارتباط با روان‌شناس هموار است." },
    ],
  },
  services: {
    eyebrow: "خدمات",
    title: "خدمات آریاسازه",
    description: "از ارزیابی علمی تا همراهی تخصصی؛ هرサービス برای بخشی از مسیر شناخت و رشد شما طراحی شده است.",
    items: [
      { title: "آزمون‌های روان‌شناختی", description: "سنجش علمی شخصیت، اضطراب، خلق و سبک‌های رفتاری با گزارش خوانا.", href: "/tests" },
      { title: "دستیار هوشمند", description: "پاسخ به پرسش‌های سلامت روان و معرفی منبع مناسب، در هر ساعت.", href: "/ai" },
      { title: "مشاوره و همراهی", description: "اتصال به روان‌شناس متخصص، مسیر اختصاصی و پیگیری منظم.", href: "/account/counselor" },
      { title: "مجلات و مقالات", description: "مطالب علمی و کاربردی برای یادگیری عمیق‌تر.", href: "/magazines" },
      { title: "کتابخانه‌ی روان‌شناسی", description: "منابع معتبر و کتاب‌های تخصصی.", href: "/library" },
      { title: "پنل روانیار", description: "پنل تخصصی روان‌شناسان برای مدیریت مراجعان و ارزیابی.", href: "/panels/ravanyar" },
    ],
  },
};

/* ───── ادغام امن مقادیر ذخیره‌شده با پیش‌فرض‌ها ───── */
type Json = Record<string, unknown>;

function isPlainObject(v: unknown): v is Json {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function mergeConfig<T>(def: T, saved: unknown): T {
  if (isPlainObject(def)) {
    const out: Json = { ...(def as Json) };
    if (isPlainObject(saved)) {
      for (const [k, v] of Object.entries(saved)) {
        const d = (def as Json)[k];
        if (d === undefined) continue; // کلید ناشناخته نادیده گرفته می‌شود
        if (isPlainObject(d)) out[k] = mergeConfig(d, v);
        else if (Array.isArray(d)) out[k] = Array.isArray(v) ? v : d;
        else if (typeof d === typeof v && v !== null) out[k] = v;
      }
    }
    return out as T;
  }
  return def;
}

/**
 * ردیف قدیمی hero (titleLine1/titleLine2/mediaType/imageUrl) معنای متفاوتی داشت
 * (از جمله تصویر «مغز» که در طراحی جدید نمی‌آید). چنین پیکربندی فقط زمانی معتبر است
 * که با فرم جدید ذخیره شده باشد؛ در غیر این صورت مقادیر پیش‌فرض جدید اعمال می‌شود.
 */
function normalizeHero(saved: unknown): unknown {
  if (!isPlainObject(saved)) return saved;
  if (typeof saved.title !== "string") return {};
  const o: Json = { ...saved };
  delete o.titleLine1;
  delete o.titleLine2;
  delete o.mediaType;
  delete o.imageUrl;
  delete o.videoUrl;
  return o;
}

const REPLACED_IMAGES: Record<string, string> = {
  "/images/landing/tests-concept.webp": "/images/landing/tests-concept.png",
  "/images/landing/magazines-concept.webp": "/images/landing/magazines-concept.png",
  "/images/landing/library-concept.webp": "/images/landing/library-concept.png",
};
function patchImageUrls(o: unknown): unknown {
  if (!isPlainObject(o)) return o;
  const copy: Json = { ...o };
  if (isPlainObject(copy.image) && typeof copy.image.src === "string" && REPLACED_IMAGES[copy.image.src]) {
    copy.image = { ...copy.image, src: REPLACED_IMAGES[copy.image.src] };
  }
  return copy;
}

export function buildSection<K extends LandingKey>(key: LandingKey, saved: unknown): LandingSections[K] {
  const def = landingDefaults[key];
  const src = patchImageUrls(key === "hero" ? normalizeHero(saved) : saved);
  return mergeConfig(def, src) as LandingSections[K];
}

interface LandingValue {
  sections: LandingSections;
  /** ترتیب سکشن‌های صفحه‌ی اصلی (فقط فعال‌ها) */
  ordered: LandingKey[];
  /** نقشه‌ی «نمایش در لندینگ» برای همه‌ی سکشن‌های قابل ترتیب */
  enabled: Record<LandingKey, boolean>;
  loading: boolean;
  error: string | null;
  preview: boolean;
}

const LandingContext = createContext<LandingValue | null>(null);

interface Row {
  key: string;
  config: unknown;
  draft_config: unknown;
  status: string;
  sort_order: number;
}

export function LandingProvider({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const preview = useMemo(() => isPreviewSearch(), []);
  const canRead = can("content", "read");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase
        .from("site_sections")
        .select("key,config,draft_config,status,sort_order")
        .in("key", Object.values(SECTION_KEY));
      if (cancelled) return;
      if (err) {
        setError("دریافت پیکربندی صفحه‌ی اصلی ناموفق بود؛ مقادیر پیش‌فرض نمایش داده می‌شود.");
        setRows([]);
      } else {
        setRows((data ?? []) as Row[]);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<LandingValue>(() => {
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const useDraft = preview && canRead;
    const pick = (k: LandingKey): unknown => {
      const row = byKey.get(SECTION_KEY[k]);
      if (!row) return undefined;
      if (useDraft && isPlainObject(row.draft_config) && Object.keys(row.draft_config).length) return row.draft_config;
      return row.status === "published" ? row.config : undefined;
    };
    const sections = {} as LandingSections;
    for (const k of Object.keys(SECTION_KEY) as LandingKey[]) {
      const merged = buildSection(k, pick(k)) as unknown;
      (sections as Record<LandingKey, unknown>)[k] = merged;
    }
    const enabled = {} as Record<LandingKey, boolean>;
    for (const k of ORDERABLE) enabled[k] = (sections[k] as unknown as { enabled?: boolean }).enabled !== false;

    const withOrder = ORDERABLE.map((k, i) => ({ k, s: byKey.get(SECTION_KEY[k])?.sort_order ?? i }));
    withOrder.sort((a, b) => a.s - b.s);
    const ordered = withOrder.map((x) => x.k).filter((k) => enabled[k]);
    return { sections, ordered, enabled, loading, error, preview };
  }, [rows, preview, canRead, loading, error]);

  return <LandingContext.Provider value={value}>{children}</LandingContext.Provider>;
}

export function useLanding(): LandingValue {
  const ctx = useContext(LandingContext);
  if (!ctx) throw new Error("useLanding must be used inside LandingProvider");
  return ctx;
}

/** آدرس‌های امن (داخلی یا http(s)) */
export function safeHref(href: string | undefined | null): string | null {
  if (!href) return null;
  const h = href.trim();
  return /^(\/(?!\/)|https?:\/\/|mailto:|tel:)/i.test(h) && !/^javascript:/i.test(h) ? h : null;
}
