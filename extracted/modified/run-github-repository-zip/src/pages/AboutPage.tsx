import { Building2, ClipboardList, HeartHandshake, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";
import { useLanding } from "../lib/landing";
import { useRealStats } from "../lib/content";
import { useSeo } from "../lib/seo";
import { PageHero, SmartLink } from "../components/ui";
import { faNum } from "../lib/content";

export function AboutPage() {
  const cfg = useLanding().sections.about;
  const stats = useRealStats();
  useSeo("درباره آریاسازه", cfg.description);
  return (
    <>
      <PageHero eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description} />
      <div className="grid items-center gap-10 lg:grid-cols-12">
        <div className="lg:col-span-5 flex justify-center">
          <img src={cfg.image.src} alt={cfg.image.alt} className="max-h-[21rem] w-auto object-contain drop-shadow-[0_20px_28px_rgba(13,90,163,0.18)]" />
        </div>
        <div className="space-y-5 lg:col-span-7">
          {cfg.paragraphs.map((p) => (
            <p key={p.slice(0, 24)} className="text-[15.5px] leading-9 text-body">
              {p}
            </p>
          ))}
        </div>
      </div>

      <section className="mt-14">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.loading
            ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="adm-skeleton h-28 rounded-[var(--radius-2xl)]" />)
            : stats.rows.map((s) => (
                <div key={s.key} className="lcard p-5 text-center">
                  <p className="text-[30px] font-extrabold leading-none text-[var(--c-primary)]">{faNum(s.value)}</p>
                  <p className="mt-2 text-[13px] font-semibold text-body">{s.label}</p>
                </div>
              ))}
        </div>
        <p className="mt-3 text-center text-[12px] text-fog">آمار از پایگاه داده‌ی آریاسازه و فقط شامل موارد منتشرشده و تأییدشده</p>
      </section>

      <section className="mt-14">
        <h2 className="section-title">ارزش‌های ما</h2>
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {cfg.values.map((v, i) => {
            const icons: LucideIcon[] = [ShieldCheck, Sparkles, HeartHandshake];
            const Icon = icons[i % icons.length];
            return (
              <div key={v.title} className="lcard p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--c-soft)] text-[var(--c-primary)]">
                  <Icon className="h-6 w-6" />
                </span>
                <h3 className="mt-4 text-[16px] font-extrabold text-ink">{v.title}</h3>
                <p className="mt-2 text-[14px] leading-7 text-body">{v.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-14">
        <div className="lcard flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex items-center gap-3">
            <Building2 className="h-8 w-8 text-[var(--c-primary)]" />
            <p className="text-[15px] font-bold text-ink">برای سازمان‌ها، مدارس و مطب‌ها؛ پنل‌های تخصصی آریاسازه</p>
          </div>
          <SmartLink href="/services" className="btn btn-secondary">
            <ClipboardList className="h-4 w-4" />
            آشنایی با خدمات و پنل‌ها
          </SmartLink>
        </div>
      </section>
    </>
  );
}
