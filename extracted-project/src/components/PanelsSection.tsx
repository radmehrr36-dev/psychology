import { ArrowLeft, Brain, Building2, CheckCircle2, GraduationCap, Headset, Lock, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";
import { cn } from "../utils/cn";
import { safeHref, type PanelsSectionCfg, type PanelItem } from "../lib/landing";
import { Cover, SectionHead, SmartLink } from "./ui";

const TONES: Record<PanelItem["tone"], { icon: LucideIcon; accent: string; bg: string; btn: string }> = {
  blue: { icon: Building2, accent: "text-[var(--c-primary-deep)]", bg: "bg-[#eaf4fd]", btn: "bg-[#eaf4fd] text-[var(--c-primary-deep)] border-[#cde4f8] hover:bg-[#dcecfc]" },
  peach: { icon: GraduationCap, accent: "text-[#c0712c]", bg: "bg-[#fff2e3]", btn: "bg-[#ffe8cc] text-[#9a5415] border-[#f9d6aa] hover:bg-[#ffddb3]" },
  mint: { icon: Brain, accent: "text-[#257a67]", bg: "bg-[#e7f7f1]", btn: "" },
};
const TRUST_ICONS: LucideIcon[] = [ShieldCheck, Headset, Sparkles, Lock];

export function PanelCard({ item }: { item: PanelItem }) {
  const tone = TONES[item.tone] ?? TONES.blue;
  const Icon = tone.icon;
  const href = item.implemented ? safeHref(item.button.href) ?? "/pro" : safeHref(item.button.href) ?? `/panels/${item.slug}`;
  return (
    <article className="lcard lcard-hover flex flex-col overflow-hidden">
      {/* تصویر یکپارچه در بالای کارت بدون قاب سفیدِ تو-در-تو */}
      <div className={cn("relative overflow-hidden", tone.bg)}>
        <Cover src={item.image} alt={item.title} className="aspect-[4/3] w-full object-cover" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-b from-transparent to-white" />
      </div>

      <div className="flex flex-1 flex-col p-6 pt-3">
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex items-center gap-2 text-[20px] font-extrabold text-ink">
            <Icon className={cn("h-6 w-6", tone.accent)} />
            {item.title}
          </h3>
          {!item.implemented && <span className="shrink-0 rounded-full bg-[#fdf1df] px-3 py-1 text-[12px] font-bold text-warn">به‌زودی</span>}
        </div>
        <p className="mt-1.5 text-[13px] font-semibold text-fog">{item.audience}</p>
        <p className="mt-3 text-[14px] leading-7 text-body">{item.description}</p>
        <ul className="mt-4 space-y-2">
          {item.features.map((f) => (
            <li key={f} className="flex items-start gap-2 text-[14px] leading-6 text-ink">
              <CheckCircle2 className={cn("mt-1 h-4 w-4 shrink-0", item.implemented ? "text-mint" : "text-fog")} />
              {f}
            </li>
          ))}
        </ul>
        {!item.implemented && <p className="mt-3 text-[12px] leading-5 text-fog">این پنل در حال توسعه است؛ فهرست بالا قابلیت‌های برنامه‌ریزی‌شده است.</p>}
        <div className="mt-auto pt-6">
          {item.button.enabled && (
            <SmartLink href={href} className={cn("btn w-full", item.implemented ? "btn-primary" : tone.btn)}>
              {item.button.label}
              <ArrowLeft className="h-4 w-4" />
            </SmartLink>
          )}
        </div>
      </div>
    </article>
  );
}

export function PanelsSection({ cfg }: { cfg: PanelsSectionCfg }) {
  return (
    <section id="panels" className="section scroll-mt-20">
      <div className="container-x">
        {/* عنوان و چیپ مستقیم روی آسمان ثابت — بدون نوار مستطیلی cloud-band */}
        <SectionHead align="center" eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {cfg.items.map((item) => (
            <PanelCard key={item.slug} item={item} />
          ))}
        </div>

        {cfg.trust.length > 0 && (
          <div className="lcard mx-auto mt-10 flex max-w-4xl flex-wrap items-center justify-center gap-x-10 gap-y-3 px-6 py-4">
            {cfg.trust.map((t, i) => {
              const Icon = TRUST_ICONS[i % TRUST_ICONS.length];
              return (
                <span key={t.label} className="inline-flex items-center gap-2 text-[14px] font-bold text-body">
                  <Icon className="h-5 w-5 text-[var(--c-primary)]" />
                  {t.label}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
