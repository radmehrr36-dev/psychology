import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ExternalLink, Eye, Plus, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { cn } from "../../utils/cn";
import { Button, Card, Field, inputClass, PageHeader } from "../ui";
import { uploadImage } from "../upload";
import { buildSection, ORDERABLE, SECTION_KEY, SECTION_LABEL, type LandingKey } from "../../lib/landing";
import { defaultTokens, sanitizeTokens, TOKENS_KEY, type DesignTokens } from "../../lib/tokens";
import { isSafeHref, type NavItem, type SocialIcon } from "../../lib/navigation";

/* ═══════════════════════════════════════════════════════════════════
   مدیریت صفحه‌ی اصلی · تنظیمات ظاهری · هدر و فوتر
   ذخیره: site_sections (draft_config/config) · site_settings (design.tokens,
   footer.general, contact.general) · site_navigation
   ═══════════════════════════════════════════════════════════════════ */

type Json = Record<string, unknown>;
const FIXED: LandingKey[] = ["header", "footer", "about", "services"];
const ALL_KEYS: LandingKey[] = [...ORDERABLE, ...FIXED];

function getPath(o: Json, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), o);
}
function setPath(o: Json, path: string, v: unknown): Json {
  const keys = path.split(".");
  const root: Json = { ...o };
  let cur: Record<string, unknown> = root;
  for (let i = 0; i < keys.length - 1; i++) {
    const next = cur[keys[i]];
    const copy = (Array.isArray(next) ? [...next] : next && typeof next === "object" ? { ...(next as Json) } : {}) as Record<string, unknown>;
    cur[keys[i]] = copy;
    cur = copy;
  }
  cur[keys[keys.length - 1]] = v;
  return root;
}
const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

/* ───── تعریف فیلدها ───── */
type FieldDef =
  | { kind: "text" | "area" | "image" | "toggle" | "strings"; path: string; label: string; hint?: string }
  | { kind: "num"; path: string; label: string; min: number; max: number }
  | { kind: "select"; path: string; label: string; options: { value: string; label: string }[] }
  | { kind: "link"; path: string; label: string }
  | { kind: "objs"; path: string; label: string; itemTitle: string; fields: FieldDef[] };

const t = (path: string, label: string, hint?: string): FieldDef => ({ kind: "text", path, label, hint });
const a = (path: string, label: string, hint?: string): FieldDef => ({ kind: "area", path, label, hint });
const img = (path: string, label: string, hint?: string): FieldDef => ({ kind: "image", path, label, hint });
const tg = (path: string, label: string): FieldDef => ({ kind: "toggle", path, label });
const num = (path: string, label: string, min: number, max: number): FieldDef => ({ kind: "num", path, label, min, max });
const sel = (path: string, label: string, options: { value: string; label: string }[]): FieldDef => ({ kind: "select", path, label, options });
const link = (path: string, label: string): FieldDef => ({ kind: "link", path, label });
const strs = (path: string, label: string): FieldDef => ({ kind: "strings", path, label });
const objs = (path: string, label: string, itemTitle: string, fields: FieldDef[]): FieldDef => ({ kind: "objs", path, label, itemTitle, fields });

const heading: FieldDef[] = [t("eyebrow", "برچسب بالای عنوان"), t("title", "عنوان سکشن"), a("description", "توضیح")];
const common = (extra: FieldDef[]) => [...heading, tg("enabled", "نمایش در صفحه‌ی اصلی"), ...extra];

const SCHEMA: Record<LandingKey, FieldDef[]> = {
  hero: [
    tg("enabled", "نمایش در صفحه‌ی اصلی"),
    t("eyebrow", "برچسب بالای عنوان"),
    t("title", "عنوان اصلی"),
    t("titleHighlight", "بخش رنگی عنوان", "بخشی از عنوان که با رنگ برند نمایش داده می‌شود"),
    a("description", "توضیح کوتاه"),
    img("image.desktop", "تصویر اصلی Hero (دسکتاپ)"),
    img("image.mobile", "تصویر جایگزین موبایل", "اختیاری؛ خالی = همان تصویر دسکتاپ"),
    t("image.alt", "متن جایگزین تصویر"),
    img("background.image", "تصویر پس‌زمینه‌ی آسمان", "اختیاری؛ خالی = تصویر پیش‌فرض تنظیمات ظاهری"),
    num("background.wash", "سفیدی ملایم روی پس‌زمینه (۰ تا ۶۰٪)", 0, 60),
    link("primary", "دکمه‌ی اصلی"),
    link("secondary", "دکمه‌ی دوم"),
    sel("orderMode", "ترتیب نمایش اجزا", [
      { value: "title,description,buttons", label: "عنوان → توضیح → دکمه‌ها" },
      { value: "title,buttons,description", label: "عنوان → دکمه‌ها → توضیح" },
      { value: "description,title,buttons", label: "توضیح → عنوان → دکمه‌ها" },
    ]),
  ],
  header: [
    objs("services", "زیرمنوی «خدمات»", "label", [t("label", "عنوان"), t("href", "مقصد (مسیر داخلی مثل /tests)")]),
    link("cta", "دکمه‌ی «شروع مسیر»"),
    t("loginLabel", "متن دکمه‌ی ورود"),
  ],
  tests: common([img("image.src", "تصویر مفهومی"), t("image.alt", "متن جایگزین تصویر"), num("perCategory", "تعداد آزمون در هر دسته", 1, 12), link("button", "دکمه‌ی مشاهده همه"), tg("showSearch", "نمایش جست‌وجو"), strs("featuredTestIds", "شناسه‌ی آزمون‌های برگزیده (هر خط یک id)", )]),
  ai: common([
    img("image.src", "تصویر بنر"),
    t("image.alt", "متن جایگزین تصویر"),
    link("button", "دکمه‌ی آشنایی بیشتر"),
    objs("features", "قابلیت‌ها", "title", [t("title", "عنوان"), a("description", "توضیح")]),
    t("video.url", "نشانی ویدئوی معرفی (صفحه‌ی /ai)", "YouTube، Vimeo یا فایل mp4؛ خالی = «به‌زودی»"),
    img("video.poster", "تصویر پوستر ویدئو"),
    link("cta", "دکمه‌ی ورود به تجربه‌ی دستیار"),
    a("disclaimer", "یادداشت عدم جایگزینی با تشخیص/درمان"),
    strs("steps", "مراحل تعامل با دستیار"),
  ]),
  panels: common([objs("items", "پنل‌ها", "title", [t("slug", "شناسه (لاتین)"), t("title", "عنوان"), t("audience", "مخاطب"), a("description", "توضیح"), img("image", "تصویر"), strs("features", "قابلیت‌های کلیدی"), link("button", "دکمه"), tg("implemented", "پنل فعال است (قابلیت‌ها وجود دارند)"), sel("tone", "تُن رنگی", [{ value: "blue", label: "آبی" }, { value: "peach", label: "هلویی" }, { value: "mint", label: "سبز" }])]), strs("trust", "نوار اعتماد (هر خط یک عبارت)")]),
  magazines: common([img("image.src", "تصویر مفهومی"), t("image.alt", "متن جایگزین تصویر"), num("limit", "تعداد مطلب", 1, 12), link("button", "دکمه‌ی مشاهده همه"), tg("showSearch", "نمایش جست‌وجو")]),
  library: common([img("image.src", "تصویر مفهومی"), t("image.alt", "متن جایگزین تصویر"), num("limit", "تعداد کتاب", 1, 12), link("button", "دکمه‌ی مشاهده همه"), tg("showSearch", "نمایش جست‌وجو")]),
  testimonials: common([num("perView", "تعداد نظر در هر نمای دسکتاپ", 1, 6), link("button", "دکمه‌ی مشاهده همه"), t("submitNote", "متن دعوت به ثبت نظر"), link("submitButton", "دکمه‌ی ثبت نظر")]),
  footer: [t("tagline", "شعار برند"), t("panelsTitle", "عنوان ستون پنل‌ها"), objs("supportLinks", "لینک‌های پشتیبانی و راهنما", "label", [t("label", "عنوان"), t("href", "مقصد")]), t("contact.phone", "تلفن تماس"), t("contact.address", "نشانی"), t("contact.hours", "ساعات پاسخگویی"), a("legal.privacy", "متن حریم خصوصی"), a("legal.terms", "متن قوانین و مقررات")],
  about: [t("eyebrow", "برچسب"), t("title", "عنوان"), a("description", "توضیح کوتاه"), img("image.src", "تصویر"), t("image.alt", "متن جایگزین تصویر"), strs("paragraphs", "پاراگراف‌های معرفی"), objs("values", "ارزش‌ها", "title", [t("title", "عنوان"), a("description", "توضیح")])],
  services: [t("eyebrow", "برچسب"), t("title", "عنوان"), a("description", "توضیح"), objs("items", "خدمات", "title", [t("title", "عنوان"), a("description", "توضیح"), t("href", "مقصد (مسیر داخلی)")])],
};

/* ═══════ ویرایشگر فیلد ═══════ */
function ImageField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const doUpload = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    const r = await uploadImage(file, "landing");
    setBusy(false);
    if (r.error) setErr(r.error);
    else {
      onChange(r.url);
      setFile(null);
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" className="h-14 w-20 shrink-0 rounded-lg border border-[var(--c-line)] object-cover" /> : <span className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg bg-[var(--c-soft)] text-[11px] text-fog">بدون تصویر</span>}
        <input className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} placeholder="/images/landing/… یا https://…" dir="ltr" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--c-line-strong)] bg-white px-3 text-[12px] font-bold text-ink">
          <Upload className="h-4 w-4" />
          انتخاب فایل
          <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {file && (
          <Button size="sm" variant="secondary" onClick={() => void doUpload()} loading={busy}>
            آپلود و جایگزینی
          </Button>
        )}
        {value && (
          <Button size="sm" variant="ghost" onClick={() => onChange("")}>
            حذف تصویر
          </Button>
        )}
      </div>
      {file && <p className="text-[11.5px] text-fog">فایل: {file.name}</p>}
      {err && <p className="text-[11.5px] font-semibold text-danger">{err}</p>}
    </div>
  );
}

function FieldEditor({ def, draft, onChange, base = "" }: { def: FieldDef; draft: Json; onChange: (next: Json) => void; base?: string }) {
  const path = base ? `${base}.${def.path}` : def.path;
  const v = getPath(draft, path);
  const set = (val: unknown) => onChange(setPath(draft, path, val));

  const wrap = (child: ReactNode) => (
    <div key={path}>
      <p className="mb-1.5 text-[12.5px] font-bold text-ink">
        {def.label}
        {"hint" in def && def.hint && <span className="mr-1 text-[11px] font-normal text-fog">— {def.hint}</span>}
      </p>
      {child}
    </div>
  );

  switch (def.kind) {
    case "text":
      return wrap(<input className={inputClass} value={str(v)} onChange={(e) => set(e.target.value)} />);
    case "area":
      return wrap(<textarea className={cn(inputClass, "min-h-[6rem] leading-6")} value={str(v)} onChange={(e) => set(e.target.value)} />);
    case "image":
      return wrap(<ImageField value={str(v)} onChange={(x) => set(x)} />);
    case "toggle":
      return (
        <label key={path} className="flex min-h-10 cursor-pointer items-center gap-2 text-[13px] font-bold text-ink">
          <input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={v === true} onChange={(e) => set(e.target.checked)} />
          {def.label}
        </label>
      );
    case "num": {
      const n = typeof v === "number" ? v : Number(def.min);
      return wrap(
        <div className="flex items-center gap-3">
          <input type="range" min={def.min} max={def.max} value={n} onChange={(e) => set(Number(e.target.value))} className="flex-1 accent-[var(--c-primary)]" />
          <span className="w-10 text-center text-[13px] font-bold text-ink">{n.toLocaleString("fa-IR")}</span>
        </div>
      );
    }
    case "select":
      return wrap(
        <select className={cn(inputClass, "sm:w-80")} value={str(v)} onChange={(e) => set(e.target.value)}>
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "link": {
      const o = (v && typeof v === "object" ? v : {}) as Json;
      const patch = (k: string, val: unknown) => set({ ...o, [k]: val });
      return wrap(
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className={inputClass} placeholder="متن دکمه" value={str(o.label)} onChange={(e) => patch("label", e.target.value)} />
          <input className={inputClass} placeholder="مقصد (/tests)" value={str(o.href)} onChange={(e) => patch("href", e.target.value)} dir="ltr" />
          <label className="flex min-h-10 items-center gap-2 whitespace-nowrap text-[12.5px] font-bold text-ink">
            <input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={o.enabled !== false} onChange={(e) => patch("enabled", e.target.checked)} />
            فعال
          </label>
        </div>
      );
    }
    case "strings": {
      const arr = Array.isArray(v) ? (v as unknown[]).map(str) : [];
      const update = (i: number, val: string) => set(arr.map((x, j) => (j === i ? val : x)));
      return wrap(
        <div className="space-y-2">
          {arr.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <input className={inputClass} value={s} onChange={(e) => update(i, e.target.value)} dir="auto" />
              <button type="button" aria-label="حذف" onClick={() => set(arr.filter((_, j) => j !== i))} className="text-danger hover:bg-[#fbeceb] rounded-lg p-1.5">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => set([...arr, ""])}>
            <Plus className="h-4 w-4" /> افزودن
          </Button>
        </div>
      );
    }
    case "objs": {
      const arr = Array.isArray(v) ? (v as unknown[]).filter((x) => x && typeof x === "object").map((x) => ({ ...(x as Json) })) : [];
      const replace = (i: number, item: Json) => set(arr.map((x, j) => (j === i ? item : x)));
      const move = (i: number, d: -1 | 1) => {
        const j = i + d;
        if (j < 0 || j >= arr.length) return;
        const next = [...arr];
        [next[i], next[j]] = [next[j], next[i]];
        set(next);
      };
      return wrap(
        <div className="space-y-3">
          {arr.map((item, i) => (
            <div key={i} className="rounded-xl border border-[var(--c-line)] bg-[#f8fbff] p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="truncate text-[12.5px] font-extrabold text-ink">
                  {i + 1}. {str(item[def.itemTitle]) || "—"}
                </p>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="بالا" onClick={() => move(i, -1)} className="rounded-lg p-1.5 text-body hover:bg-white">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="پایین" onClick={() => move(i, 1)} className="rounded-lg p-1.5 text-body hover:bg-white">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="حذف" onClick={() => set(arr.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-danger hover:bg-[#fbeceb]">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {def.fields.map((f) => (
                  <div key={f.path} className={f.kind === "area" || f.kind === "image" || f.kind === "strings" || f.kind === "link" ? "sm:col-span-2" : ""}>
                    <FieldEditor def={f} draft={item} onChange={(next) => replace(i, next)} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => set([...arr, Object.fromEntries(def.fields.map((f) => [f.path, f.kind === "toggle" ? false : f.kind === "objs" || f.kind === "strings" ? [] : f.kind === "link" ? { label: "", href: "", enabled: true } : ""]))])}>
            <Plus className="h-4 w-4" /> افزودن
          </Button>
        </div>
      );
    }
  }
}

/* ═══════ صفحه ═══════ */
interface SectionRow {
  key: string;
  config: Json | null;
  draft_config: Json | null;
  status: string;
  sort_order: number;
}
interface StoredTokens {
  published?: unknown;
  draft?: unknown;
}
type Tab = "sections" | "appearance" | "header";

export function LandingAdminPage() {
  const { can, loading: authLoading } = useAuth();
  const canContent = can("content", "write");
  const canSettings = can("settings", "write");
  const [tab, setTab] = useState<Tab>("sections");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [order, setOrder] = useState<LandingKey[]>(ORDERABLE);
  const [drafts, setDrafts] = useState<Record<LandingKey, Json>>({} as Record<LandingKey, Json>);
  const [selected, setSelected] = useState<LandingKey>("hero");
  const [status, setStatus] = useState<Record<string, string>>({});

  const [tokensDraft, setTokensDraft] = useState<DesignTokens>(defaultTokens);
  const [tokensPublished, setTokensPublished] = useState<unknown>(defaultTokens);

  const [headerItems, setHeaderItems] = useState<NavItem[]>([]);
  const [socialItems, setSocialItems] = useState<NavItem[]>([]);
  const [footerGeneral, setFooterGeneral] = useState<Json>({});
  const [contact, setContact] = useState<Json>({});

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setLoadError(null);
    const [sections, tokens, footerS, contactS, nav] = await Promise.all([
      supabase.from("site_sections").select("key,config,draft_config,status,sort_order").in("key", ALL_KEYS.map((k) => SECTION_KEY[k])),
      supabase.from("site_settings").select("value").eq("key", TOKENS_KEY).maybeSingle(),
      supabase.from("site_settings").select("value").eq("key", "footer.general").maybeSingle(),
      supabase.from("site_settings").select("value").eq("key", "contact.general").maybeSingle(),
      supabase.from("site_navigation").select("id,location,label,href,icon,sort_order,is_active,open_in_new_tab").in("location", ["header", "social"]).order("sort_order"),
    ]);
    if (sections.error) {
      setLoadError("دریافت پیکربندی صفحه‌ی اصلی ناموفق بود." + (canContent ? "" : " (مجوز «content.read» لازم است)"));
      setLoading(false);
      return;
    }
    const rows = (sections.data ?? []) as unknown as SectionRow[];
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const nextDrafts = {} as Record<LandingKey, Json>;
    const nextStatus: Record<string, string> = {};
    for (const k of ALL_KEYS) {
      const row = byKey.get(SECTION_KEY[k]);
      const hasDraft = row?.draft_config && Object.keys(row.draft_config).length > 0;
      const merged = buildSection(k, hasDraft ? row!.draft_config : row?.config);
      nextDrafts[k] = { ...(merged as unknown as Json), enabled: (merged as unknown as Json).enabled !== false };
      nextStatus[SECTION_KEY[k]] = row?.status ?? "—";
    }
    // ترتیب سکشن‌ها از sort_order
    const withOrder = ORDERABLE.map((k, i) => ({ k, s: byKey.get(SECTION_KEY[k])?.sort_order ?? i }));
    withOrder.sort((a, b) => a.s - b.s);
    setDrafts(nextDrafts);
    setStatus(nextStatus);
    setOrder(withOrder.map((x) => x.k));

    const tv = (tokens.data?.value ?? {}) as StoredTokens;
    setTokensPublished(tv.published ?? sanitizeTokens(tokens.data?.value ?? defaultTokens));
    setTokensDraft(sanitizeTokens(tv.draft ?? tv.published ?? tokens.data?.value ?? defaultTokens));
    setFooterGeneral((footerS.data?.value as Json) ?? {});
    setContact((contactS.data?.value as Json) ?? {});
    const navRows = ((nav.data ?? []) as NavItem[]).filter((n) => isSafeHref(n.href));
    setHeaderItems(navRows.filter((n) => n.location === "header"));
    setSocialItems(navRows.filter((n) => n.location === "social"));
    setLoading(false);
  }, [canContent]);

  useEffect(() => {
    void load();
  }, [load, authLoading]);

  const selectedDraft = drafts[selected];
  const setDraft = (k: LandingKey, next: Json) => setDrafts((d) => ({ ...d, [k]: next }));

  const move = (k: LandingKey, dir: -1 | 1) => {
    setOrder((o) => {
      const i = o.indexOf(k);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= o.length) return o;
      const n = [...o];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  };

  const saveSections = async (publish: boolean) => {
    if (!supabase) return;
    setBusy(true);
    setMsg(null);
    const now = new Date().toISOString();
    const rows = [
      ...order.map((k, i) => ({
        key: SECTION_KEY[k],
        name: SECTION_LABEL[k],
        draft_config: drafts[k],
        ...(publish ? { config: drafts[k], status: "published", published_at: now } : {}),
        sort_order: i,
      })),
      ...FIXED.map((k, i) => ({
        key: SECTION_KEY[k],
        name: SECTION_LABEL[k],
        draft_config: drafts[k],
        ...(publish ? { config: drafts[k], status: "published", published_at: now } : {}),
        sort_order: 100 + i,
      })),
    ];
    const { error } = await supabase.from("site_sections").upsert(rows, { onConflict: "key" });
    setBusy(false);
    if (error) {
      const denied = /row-level|42501|permission/i.test(error.message);
      setMsg({ ok: false, text: denied ? "مجوز «content.write» ندارید." : "ذخیره ناموفق بود: " + error.message });
      return;
    }
    setMsg({ ok: true, text: publish ? "تغییرات منتشر شد و در سایت دیده می‌شود." : "پیش‌نویس ذخیره شد؛ سایت همچنان نسخه‌ی منتشرشده را نشان می‌دهد." });
    void load();
  };

  const saveTokens = async (publish: boolean) => {
    if (!supabase) return;
    setBusy(true);
    setMsg(null);
    const value: StoredTokens = { published: publish ? tokensDraft : tokensPublished ?? defaultTokens, draft: tokensDraft };
    const { error } = await supabase.from("site_settings").upsert({ key: TOKENS_KEY, value, is_public: true }, { onConflict: "key" });
    setBusy(false);
    if (error) {
      const denied = /row-level|42501|permission/i.test(error.message);
      setMsg({ ok: false, text: denied ? "مجوز «settings.write» ندارید." : "ذخیره ناموفق بود: " + error.message });
      return;
    }
    if (publish) setTokensPublished(tokensDraft);
    setMsg({ ok: true, text: publish ? "تنظیمات ظاهری منتشر شد." : "پیش‌نویس ظاهری ذخیره شد (پیش‌نمایش با ?preview=1)." });
  };

  const saveHeaderFooter = async () => {
    if (!supabase) return;
    setBusy(true);
    setMsg(null);
    const navRows = [...headerItems, ...socialItems].map((n, i) => {
      const { id, ...rest } = n;
      const isNew = id.startsWith("new-"); // ردیف جدید: id توسط پایگاه داده ساخته می‌شود
      return { ...(isNew ? {} : { id }), ...rest, sort_order: i, icon: n.icon && n.icon.length ? n.icon : null };
    });
    const { error: navErr } = await supabase.from("site_navigation").upsert(navRows, { onConflict: "id" });
    if (navErr) {
      setBusy(false);
      setMsg({ ok: false, text: (/row-level|42501|permission/i.test(navErr.message) ? "مجوز «content.write» ندارید." : "ذخیره‌ی منو ناموفق بود: " + navErr.message) });
      return;
    }
    const { error: fErr } = await supabase.from("site_settings").upsert({ key: "footer.general", value: footerGeneral, is_public: true }, { onConflict: "key" });
    const { error: cErr } = await supabase.from("site_settings").upsert({ key: "contact.general", value: { ...contact }, is_public: true }, { onConflict: "key" });
    setBusy(false);
    if (fErr || cErr) {
      setMsg({ ok: false, text: /row-level|42501|permission/i.test((fErr ?? cErr)!.message) ? "مجوز «settings.write» ندارید." : "ذخیره‌ی تنظیمات ناموفق بود." });
      return;
    }
    setMsg({ ok: true, text: "هدر و فوتر ذخیره و بلافاصله اعمال شد." });
    void load();
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "sections", label: "سکشن‌های صفحه‌ی اصلی" },
    { id: "appearance", label: "تنظیمات ظاهری سایت" },
    { id: "header", label: "هدر و فوتر" },
  ];

  const tokenColors: { key: keyof DesignTokens; label: string }[] = [
    { key: "primary", label: "رنگ اصلی" },
    { key: "primaryDeep", label: "رنگ اصلی تیره" },
    { key: "accent", label: "رنگ مکمل" },
    { key: "ink", label: "رنگ متن اصلی" },
    { key: "body", label: "رنگ متن ثانویه" },
    { key: "bg", label: "پس‌زمینه‌ی صفحه" },
    { key: "surface", label: "پس‌زمینه‌ی سطوح (کارت/هدر)" },
  ];

  return (
    <div>
      <PageHeader
        title="مدیریت صفحه‌ی اصلی"
        description="هر سکشن لندینگ به‌صورت مستقل: نمایش/غیرفعال، متن‌ها، تصاویر (آپلود یا نشانی)، دکمه‌ها، لینک‌ها و ترتیب. ذخیره به‌صورت پیش‌نویس؛ انتشار جداگانه."
        breadcrumb={["پنل مدیریت", "صفحه‌ی اصلی"]}
        actions={
          <>
            <a href="/?preview=1" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--c-line-strong)] bg-white px-4 text-[13px] font-bold text-ink">
              <Eye className="h-4 w-4" /> پیش‌نمایش پیش‌نویس
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <Button variant="secondary" onClick={() => void (tab === "header" ? saveHeaderFooter() : tab === "appearance" ? saveTokens(false) : saveSections(false))} loading={busy} disabled={tab !== "header" && !(tab === "appearance" ? canSettings : canContent)}>
              <Save className="h-4 w-4" /> ذخیره‌ی پیش‌نویس
            </Button>
            {tab !== "header" && (
              <Button onClick={() => void (tab === "appearance" ? saveTokens(true) : saveSections(true))} loading={busy} disabled={!(tab === "appearance" ? canSettings : canContent)}>
                <Check className="h-4 w-4" /> انتشار
              </Button>
            )}
          </>
        }
      />

      {msg && (
        <div role="status" className={cn("mb-4 rounded-xl px-4 py-3 text-[13px] font-bold", msg.ok ? "bg-[#e5f4ef] text-success" : "bg-[#fbeceb] text-danger")}>
          {msg.text}
        </div>
      )}
      {!(tab === "appearance" ? canSettings : tab === "header" ? canContent && canSettings : canContent) && !authLoading && (
        <div className="mb-4 rounded-xl bg-[#fdf1df] px-4 py-3 text-[12.5px] font-bold text-warn">
          {tab === "appearance" ? "برای ذخیره‌ی تنظیمات ظاهری به مجوز «settings.write» نیاز دارید." : tab === "header" ? "برای منوها «content.write» و برای تنظیمات فوتر «settings.write» لازم است." : "برای ذخیره‌ی سکشن‌ها به مجوز «content.write» نیاز دارید."}
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { setTab(t.id); setMsg(null); }} className={cn("min-h-10 rounded-xl border px-4 text-[13px] font-bold transition-colors", tab === t.id ? "border-[var(--c-primary)] bg-[var(--c-primary)] text-white" : "border-[var(--c-line)] bg-white text-body hover:bg-[var(--c-soft)]")}>
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="adm-skeleton h-64 rounded-3xl" />
      ) : loadError ? (
        <Card className="p-6 text-center text-[13px] text-danger">{loadError}</Card>
      ) : tab === "sections" ? (
        <div className="grid gap-5 lg:grid-cols-[20rem_1fr]">
          <Card className="h-fit p-3">
            <p className="px-2 pb-2 pt-1 text-[12px] font-extrabold text-fog">ترتیب و نمایش سکشن‌ها</p>
            <ul className="space-y-1">
              {order.map((k, i) => {
                const enabled = drafts[k]?.enabled !== false;
                return (
                  <li key={k} className={cn("flex items-center gap-1 rounded-xl px-2 py-1.5", selected === k ? "bg-[var(--c-soft)]" : "hover:bg-[#f6fafe]")}>
                    <input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={enabled} onChange={(e) => setDraft(k, { ...drafts[k], enabled: e.target.checked })} aria-label={`نمایش ${SECTION_LABEL[k]}`} />
                    <button type="button" onClick={() => setSelected(k)} className={cn("flex-1 truncate text-right text-[13px] font-bold", enabled ? "text-ink" : "text-fog line-through")}>
                      {i + 1}. {SECTION_LABEL[k]}
                    </button>
                    <button type="button" aria-label="بالا" onClick={() => move(k, -1)} className="rounded-lg p-1 text-body hover:bg-white">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" aria-label="پایین" onClick={() => move(k, 1)} className="rounded-lg p-1 text-body hover:bg-white">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="px-2 pb-2 pt-4 text-[12px] font-extrabold text-fog">اجزای ثابت و صفحات</p>
            <ul className="space-y-1">
              {FIXED.map((k) => (
                <li key={k}>
                  <button type="button" onClick={() => setSelected(k)} className={cn("w-full rounded-xl px-3 py-2 text-right text-[13px] font-bold", selected === k ? "bg-[var(--c-soft)] text-ink" : "text-body hover:bg-[#f6fafe]")}>
                    {SECTION_LABEL[k]}
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-extrabold text-ink">{SECTION_LABEL[selected]}</h2>
                <p className="text-[11.5px] text-fog">
                  کلید: <span dir="ltr">{SECTION_KEY[selected]}</span> · وضعیت انتشار: {status[SECTION_KEY[selected]] ?? "—"}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setDraft(selected, { ...(buildSection(selected, undefined) as unknown as Json), enabled: true })}>
                <RotateCcw className="h-4 w-4" /> بازنشانی به پیش‌فرض
              </Button>
            </div>
            <div className="grid gap-4">
              {SCHEMA[selected].map((f) => (
                <FieldEditor key={f.path} def={f} draft={selectedDraft} onChange={(next) => setDraft(selected, next)} />
              ))}
            </div>
          </Card>
        </div>
      ) : tab === "appearance" ? (
        <Card className="p-5">
          <span className="sr-only">تنظیمات ظاهری</span>
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-[13px] font-extrabold text-ink">گردی گوشه‌ها (سراسری)</p>
              <p className="mb-3 text-[11.5px] leading-5 text-fog">همه‌ی rounded-* سایت (هدر، دکمه، کارت، ورودی، مودال، تصاویر، داشبوردها) از همین مقدار مشتق می‌شوند. فرم‌های نامتقارن (قاب Hero) دست‌نخورده می‌مانند.</p>
              <div className="flex items-center gap-3">
                <input type="range" min={0} max={24} value={tokensDraft.radius} onChange={(e) => setTokensDraft({ ...tokensDraft, radius: Number(e.target.value) })} className="flex-1 accent-[var(--c-primary)]" />
                <span className="w-16 text-center text-[13px] font-bold">{tokensDraft.radius.toLocaleString("fa-IR")} px</span>
              </div>
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-[var(--c-line)] bg-white p-3" style={{ borderRadius: tokensDraft.radius * 1.67 }}>
                <span className="inline-flex h-9 items-center px-4 text-[13px] font-bold text-white" style={{ background: tokensDraft.primary, borderRadius: tokensDraft.radius }}>دکمه</span>
                <span className="inline-flex h-9 items-center border px-4 text-[13px] font-bold" style={{ borderColor: tokensDraft.primaryDeep, color: tokensDraft.primaryDeep, borderRadius: tokensDraft.radius }}>دکمه‌ی دوم</span>
                <span className="rounded-full border px-3 py-1 text-[12px]" style={{ borderColor: tokensDraft.primaryDeep, color: tokensDraft.primaryDeep, borderRadius: tokensDraft.radius * 0.75 }}>چیپ</span>
              </div>
              <div className="mt-5">
                <p className="mb-2 text-[13px] font-extrabold text-ink">هدر در حالت اسکرول</p>
                <select className={cn(inputClass, "sm:w-72")} value={tokensDraft.headerStyle} onChange={(e) => setTokensDraft({ ...tokensDraft, headerStyle: e.target.value as DesignTokens["headerStyle"] })}>
                  <option value="glass">شیشه‌ای و گرد — کپسول شناور (مرجع)</option>
                  <option value="solid">مات و سفید</option>
                  <option value="tinted">مات با ته‌رنگ پس‌زمینه</option>
                </select>
                <p className="mt-2 text-[11.5px] text-fog">به‌طور پیش‌فرض هنگام اسکرول کپسول شیشه‌ای شناور نمایش داده می‌شود؛ کارت‌های محتوا برای خوانایی بالا مات هستند.</p>
              </div>
              <div className="mt-5">
                <p className="mb-2 text-[13px] font-extrabold text-ink">تصویر پس‌زمینه‌ی آسمان</p>
                <ImageField value={tokensDraft.backgroundImage} onChange={(v) => setTokensDraft({ ...tokensDraft, backgroundImage: v })} />
              </div>
            </div>
            <div>
              <p className="mb-2 text-[13px] font-extrabold text-ink">رنگ‌ها</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {tokenColors.map((c) => (
                  <Field key={c.key} label={c.label}>
                    <div className="flex items-center gap-2">
                      <input type="color" value={String(tokensDraft[c.key])} onChange={(e) => setTokensDraft({ ...tokensDraft, [c.key]: e.target.value } as DesignTokens)} className="h-10 w-12 cursor-pointer rounded-lg border border-[var(--c-line)] bg-white p-1" aria-label={c.label} />
                      <input className={cn(inputClass, "font-mono")} value={String(tokensDraft[c.key])} dir="ltr" onChange={(e) => setTokensDraft({ ...tokensDraft, [c.key]: e.target.value } as DesignTokens)} />
                    </div>
                  </Field>
                ))}
              </div>
              <div className="mt-4 lcard p-4" style={{ background: tokensDraft.bg, color: tokensDraft.ink, borderRadius: tokensDraft.radius * 1.67 }}>
                <div className="p-4" style={{ background: tokensDraft.surface, borderRadius: tokensDraft.radius * 1.33, border: `1px solid ${tokensDraft.primary}22` }}>
                  <p className="text-[16px] font-extrabold">پیش‌نمایش سطوح مات</p>
                  <p className="text-[13px]" style={{ color: tokensDraft.body }}>متن ثانویه روی سطح سفید</p>
                  <span className="mt-3 inline-flex h-9 items-center px-4 text-[13px] font-bold text-white" style={{ background: tokensDraft.primary, borderRadius: tokensDraft.radius }}>اقدام اصلی</span>
                </div>
              </div>
            </div>
          </div>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[13px] font-extrabold text-ink">آیتم‌های منوی اصلی (site_navigation · header)</p>
              <Button size="sm" variant="secondary" onClick={() => setHeaderItems([...headerItems, { id: `new-${Date.now()}`, location: "header", label: "", href: "/", icon: null, sort_order: headerItems.length, is_active: true, open_in_new_tab: false }])}>
                <Plus className="h-4 w-4" /> افزودن
              </Button>
            </div>
            <p className="mb-3 text-[11.5px] text-fog">آیتمی با عنوان «خدمات» به‌صورت خودکار زیرمنوی خدمات را نشان می‌دهد. برای «ورود / ثبت‌نام» و «شروع مسیر» از بخش سکشن‌ها ← هدر استفاده کنید.</p>
            <ul className="space-y-2">
              {headerItems.map((n, i) => (
                <li key={n.id} className="grid grid-cols-[1fr_1fr_auto_auto] items-center gap-2">
                  <input className={inputClass} value={n.label} onChange={(e) => setHeaderItems(headerItems.map((x) => (x.id === n.id ? { ...x, label: e.target.value } : x)))} placeholder="عنوان" />
                  <input className={inputClass} value={n.href} dir="ltr" onChange={(e) => setHeaderItems(headerItems.map((x) => (x.id === n.id ? { ...x, href: e.target.value } : x)))} placeholder="/tests" />
                  <label className="flex items-center gap-1 text-[11.5px] font-bold text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={n.is_active} onChange={(e) => setHeaderItems(headerItems.map((x) => (x.id === n.id ? { ...x, is_active: e.target.checked } : x)))} />
                    فعال
                  </label>
                  <div className="flex items-center">
                    <button type="button" aria-label="بالا" onClick={() => { const j = i - 1; if (j < 0) return; const arr = [...headerItems]; [arr[i], arr[j]] = [arr[j], arr[i]]; setHeaderItems(arr); }} className="p-1 text-body"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" aria-label="حذف" onClick={() => setHeaderItems(headerItems.filter((x) => x.id !== n.id))} className="p-1 text-danger"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <div className="space-y-5">
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[13px] font-extrabold text-ink">شبکه‌های اجتماعی (site_navigation · social)</p>
                <Button size="sm" variant="secondary" onClick={() => setSocialItems([...socialItems, { id: `new-${Date.now()}`, location: "social", label: "", href: "https://", icon: "globe", sort_order: socialItems.length, is_active: true, open_in_new_tab: true }])}>
                  <Plus className="h-4 w-4" /> افزودن
                </Button>
              </div>
              <ul className="space-y-2">
                {socialItems.map((n) => (
                  <li key={n.id} className="grid grid-cols-[1fr_1fr_7rem_auto] items-center gap-2">
                    <input className={inputClass} value={n.label} onChange={(e) => setSocialItems(socialItems.map((x) => (x.id === n.id ? { ...x, label: e.target.value } : x)))} placeholder="عنوان" />
                    <input className={inputClass} value={n.href} dir="ltr" onChange={(e) => setSocialItems(socialItems.map((x) => (x.id === n.id ? { ...x, href: e.target.value } : x)))} placeholder="https://" />
                    <select className={inputClass} value={n.icon ?? "globe"} onChange={(e) => setSocialItems(socialItems.map((x) => (x.id === n.id ? { ...x, icon: e.target.value as SocialIcon } : x)))} aria-label="آیکون">
                      {["instagram", "telegram", "linkedin", "x", "youtube", "whatsapp", "mail", "globe"].map((ic) => (
                        <option key={ic} value={ic}>{ic}</option>
                      ))}
                    </select>
                    <button type="button" aria-label="حذف" onClick={() => setSocialItems(socialItems.filter((x) => x.id !== n.id))} className="p-1 text-danger"><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-5">
              <p className="mb-3 text-[13px] font-extrabold text-ink">متن فوتر و اطلاعات تماس (site_settings)</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="معرفی برند (فوتر)"><textarea className={cn(inputClass, "min-h-[5rem]")} value={str(footerGeneral.about)} onChange={(e) => setFooterGeneral({ ...footerGeneral, about: e.target.value })} /></Field>
                <Field label="ایمیل تماس"><input className={inputClass} dir="ltr" value={str(footerGeneral.email)} onChange={(e) => setFooterGeneral({ ...footerGeneral, email: e.target.value })} /></Field>
                <Field label="متن کپی‌رایت"><input className={inputClass} value={str(footerGeneral.copyright)} onChange={(e) => setFooterGeneral({ ...footerGeneral, copyright: e.target.value })} /></Field>
                <Field label="سلب مسئولیت"><input className={inputClass} value={str(footerGeneral.disclaimer)} onChange={(e) => setFooterGeneral({ ...footerGeneral, disclaimer: e.target.value })} /></Field>
                <Field label="تلفن"><input className={inputClass} dir="ltr" value={str(contact.phone)} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></Field>
                <Field label="ساعات پاسخگویی"><input className={inputClass} value={str(contact.hours)} onChange={(e) => setContact({ ...contact, hours: e.target.value })} /></Field>
                <div className="sm:col-span-2"><Field label="نشانی"><input className={inputClass} value={str(contact.address)} onChange={(e) => setContact({ ...contact, address: e.target.value })} /></Field></div>
                <label className="flex items-center gap-2 text-[12.5px] font-bold text-ink"><input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={footerGeneral.showSupportButton !== false} onChange={(e) => setFooterGeneral({ ...footerGeneral, showSupportButton: e.target.checked })} /> دکمه‌ی «ارسال پیام به پشتیبانی»</label>
                <label className="flex items-center gap-2 text-[12.5px] font-bold text-ink"><input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={footerGeneral.showAdminLink !== false} onChange={(e) => setFooterGeneral({ ...footerGeneral, showAdminLink: e.target.checked })} /> لینک «ورود مدیران»</label>
              </div>
              <p className="mt-3 text-[11.5px] text-fog">ستون‌های «پنل‌های تخصصی»، «پشتیبانی و راهنما» و متون حقوقی در سکشن‌ها ← فوتر ویرایش می‌شوند. لینک‌های ستون‌های «دسترسی سریع» و «صفحات و خدمات» در «هدر و فوتر» (صفحه‌ی قبلی).</p>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
