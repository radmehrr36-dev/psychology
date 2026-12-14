import { useParams } from "react-router-dom";
import { useState } from "react";
import { ArrowLeft, Bot, Brain, Building2, CheckCircle2, ClipboardList, GraduationCap, HeartHandshake, Library as LibraryIcon, Lock, Newspaper, Sparkles, type LucideIcon } from "lucide-react";
import { useLanding } from "../lib/landing";
import { useSeo } from "../lib/seo";
import { Cover, EmptyState, PageHero, SmartLink, toneClass } from "../components/ui";
import { PanelCard } from "../components/PanelsSection";
import { SupportForm } from "../components/SupportForm";

const SERVICE_ICONS: LucideIcon[] = [ClipboardList, Bot, HeartHandshake, Newspaper, LibraryIcon, Brain];

export function ServicesPage() {
  const cfg = useLanding().sections.services;
  const panels = useLanding().sections.panels;
  useSeo("خدمات آریاسازه", cfg.description);
  return (
    <>
      <PageHero eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {cfg.items.map((s, i) => {
          const Icon = SERVICE_ICONS[i % SERVICE_ICONS.length];
          const href = s.href.startsWith("/") ? s.href : `/panels/${s.href}`;
          return (
            <SmartLink key={s.title} href={href} className="lcard lcard-hover group flex flex-col p-6">
              <span className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--c-soft)] text-[var(--c-primary)]">
                <Icon className="h-6 w-6" />
              </span>
              <h2 className="mt-4 text-[17px] font-extrabold text-ink">{s.title}</h2>
              <p className="mt-2 flex-1 text-[14px] leading-7 text-body">{s.description}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-[13.5px] font-bold text-[var(--c-primary-deep)]">
                مشاهده
                <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              </span>
            </SmartLink>
          );
        })}
      </div>

      <section id="panels" className="mt-16 scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="eyebrow">
              <Building2 className="h-4 w-4" />
              پنل‌های تخصصی
            </span>
            <h2 className="section-title mt-4">{panels.title}</h2>
          </div>
        </div>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {panels.items.map((p) => (
            <PanelCard key={p.slug} item={p} />
          ))}
        </div>
      </section>
    </>
  );
}

const PANEL_ICONS: Record<string, LucideIcon> = { sazmanyar: Building2, amoozeshyar: GraduationCap, ravanyar: Brain };

export function PanelPage() {
  const { slug = "" } = useParams();
  const { sections } = useLanding();
  const item = sections.panels.items.find((p) => p.slug === slug);
  const [infoOpen, setInfoOpen] = useState(false);
  useSeo(item ? `${item.title} | پنل‌های تخصصی آریاسازه` : "پنل تخصصی", item?.description);

  if (!item) {
    return <EmptyState title="این پنل شناسایی نشد" description="فهرست پنل‌های تخصصی را از صفحه‌ی خدمات ببینید." action={<SmartLink href="/services" className="btn btn-primary">صفحه‌ی خدمات</SmartLink>} />;
  }
  const Icon = PANEL_ICONS[item.slug] ?? Sparkles;
  const others = sections.panels.items.filter((p) => p.slug !== item.slug);

  return (
    <>
      <PageHero eyebrow={item.audience} title={item.title} description={item.description}>
        {item.implemented ? (
          item.button.enabled && <SmartLink href={item.button.href} className="btn btn-primary"><Lock className="h-4 w-4" />{item.button.label}</SmartLink>
        ) : (
          <button type="button" onClick={() => setInfoOpen(true)} className="btn btn-primary">
            <Sparkles className="h-4 w-4" />
            درخواست اطلاعات و اطلاع‌رسانی
          </button>
        )}
      </PageHero>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        <div className={toneClass(item.tone === "blue" ? "sky" : item.tone) + " overflow-hidden rounded-[var(--radius-3xl)] border border-white p-4 lg:col-span-6"}>
          <Cover src={item.image} alt={item.title} className="aspect-[4/3] w-full rounded-[var(--radius-2xl)]" eager />
        </div>
        <div className="lg:col-span-6">
          <div className="flex items-center gap-2">
            <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--c-primary)] text-white">
              <Icon className="h-6 w-6" />
            </span>
            <span className={item.implemented ? "rounded-full bg-[#e5f4ef] px-3 py-1 text-[12.5px] font-bold text-success" : "rounded-full bg-[#fdf1df] px-3 py-1 text-[12.5px] font-bold text-warn"}>
              {item.implemented ? "فعال و در دسترس" : "در حال توسعه — به‌زودی"}
            </span>
          </div>
          <h2 className="mt-5 text-[20px] font-extrabold text-ink">امکانات {item.title}</h2>
          <ul className="mt-4 space-y-3">
            {item.features.map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-[15px] leading-7 text-ink">
                <CheckCircle2 className={item.implemented ? "mt-1.5 h-5 w-5 shrink-0 text-mint" : "mt-1.5 h-5 w-5 shrink-0 text-fog"} />
                {f}
              </li>
            ))}
          </ul>
          {!item.implemented && (
            <p className="lcard mt-5 px-4 py-3 text-[13.5px] leading-7 text-body">
              این پنل هنوز راه‌اندازی نشده است. امکانات فوق برنامه‌ریزی‌شده‌اند و پس از فعال‌سازی از همین صفحه اطلاع‌رسانی می‌شود. اگر سازمان یا مدرسه‌ای هستید، می‌توانید درخواست اطلاعات ثبت کنید.
            </p>
          )}
          <p className="mt-4 text-[12.5px] leading-6 text-fog">مخاطب: {item.audience}</p>
        </div>
      </div>

      <section className="mt-14">
        <h2 className="section-title">سایر پنل‌ها</h2>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {others.map((p) => (
            <PanelCard key={p.slug} item={p} />
          ))}
        </div>
      </section>

      <SupportForm open={infoOpen} onClose={() => setInfoOpen(false)} />
    </>
  );
}
