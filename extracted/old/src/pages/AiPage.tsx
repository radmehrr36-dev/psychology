import { ArrowLeft, CheckCircle2, MessageSquare, PlayCircle, Sparkles, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { safeHref, useLanding } from "../lib/landing";
import { useSeo } from "../lib/seo";
import { useAuth } from "../lib/auth";
import { Cover, PageHero, SmartLink } from "../components/ui";

function embedKind(url: string): { kind: "file" | "youtube" | "vimeo"; src: string } | null {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{6,})/);
  if (yt) return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${yt[1]}` };
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) return { kind: "vimeo", src: `https://player.vimeo.com/video/${vm[1]}` };
  if (/\.(mp4|webm|ogg)(\?|$)/i.test(url)) return { kind: "file", src: url };
  return null;
}

export function AiPage() {
  const cfg = useLanding().sections.ai;
  const { session } = useAuth();
  useSeo("دستیار هوشمند روان‌شناسی | آریاسازه", cfg.description);
  const video = safeHref(cfg.video.url);
  const embed = video ? embedKind(video) : null;
  const poster = safeHref(cfg.video.poster) ?? safeHref(cfg.image.src) ?? "";
  const ctaHref = safeHref(cfg.cta.href);

  return (
    <>
      <PageHero eyebrow={cfg.eyebrow} title={cfg.title} description={cfg.description}>
        {cfg.cta.enabled && ctaHref && (
          <SmartLink href={session ? ctaHref : `/login?next=${encodeURIComponent(ctaHref)}`} className="btn btn-primary">
            <Sparkles className="h-5 w-5" />
            {cfg.cta.label}
          </SmartLink>
        )}
      </PageHero>

      {/* ویدئوی معرفی */}
      <section id="video" className="scroll-mt-24">
        <div className="lcard overflow-hidden rounded-[var(--radius-3xl)] p-2">
          {embed ? (
            embed.kind === "file" ? (
              <video controls preload="metadata" poster={poster || undefined} className="aspect-video w-full rounded-[var(--radius-2xl)] bg-black">
                <source src={embed.src} />
              </video>
            ) : (
              <div className="aspect-video w-full overflow-hidden rounded-[var(--radius-2xl)] bg-[#0f2a4a]">
                <iframe src={embed.src} title="ویدئوی معرفی دستیار هوشمند" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen className="h-full w-full" />
              </div>
            )
          ) : (
            <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius-2xl)] bg-[#dcecfa]">
              <Cover src={poster} alt="دستیار هوشمند آریاسازه" className="h-full w-full" eager />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0f2a4a]/35 text-white">
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-[var(--c-primary)] shadow-[var(--shadow-pop)]">
                  <PlayCircle className="h-9 w-9" />
                </span>
                <p className="rounded-full bg-white/95 px-4 py-1.5 text-[14px] font-bold text-ink">ویدئوی معرفی به‌زودی در دسترس قرار می‌گیرد</p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* قابلیت‌ها */}
      <section className="mt-14">
        <h2 className="section-title">دستیار هوشمند چه کارهایی انجام می‌دهد؟</h2>
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {cfg.features.map((f, i) => (
            <div key={f.title} className="lcard p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--c-soft)] text-[var(--c-primary)]">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-[16px] font-extrabold text-ink">
                {f.title}
              </h3>
              <p className="mt-2 text-[14px] leading-7 text-body">{f.description}</p>
              <span className="sr-only">{i + 1}</span>
            </div>
          ))}
        </div>
      </section>

      {/* نحوه‌ی تعامل + نمونه‌ی تجربه */}
      <section className="mt-14 grid gap-8 lg:grid-cols-2">
        <div>
          <h2 className="section-title">چگونه با دستیار کار می‌کنید؟</h2>
          <ol className="mt-6 space-y-4">
            {cfg.steps.map((s, i) => (
              <li key={s} className="lcard flex items-center gap-4 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--c-primary)] font-extrabold text-white">{(i + 1).toLocaleString("fa-IR")}</span>
                <span className="text-[14.5px] font-semibold leading-7 text-ink">{s}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-[13px] leading-6 text-fog">
            دستیار در بخش «پشتیبانی» حساب کاربری شما در دسترس است. {session ? "همین حالا می‌توانید آن را امتحان کنید." : "برای شروع، وارد حساب کاربری خود شوید."}
          </p>
        </div>
        <div>
          <h2 className="section-title">نمونه‌ای از تجربه‌ی استفاده</h2>
          <p className="mt-2 text-[13px] font-semibold text-fog">نمایشی — گفت‌وگوی نمونه، نه یک توصیه‌ی بالینی</p>
          <div className="lcard mt-5 space-y-4 p-5">
            <div className="flex items-start justify-start gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--c-soft)] text-[var(--c-primary)]">
                <UserRound className="h-5 w-5" />
              </span>
              <p className="max-w-[80%] rounded-[var(--radius-2xl)] rounded-tr-md bg-[var(--c-soft)] px-4 py-3 text-[14px] leading-7 text-ink">این روزها حس می‌کنم استرس بیشتری دارم. از کجا شروع کنم؟</p>
            </div>
            <div className="flex items-start justify-end gap-2">
              <p className="max-w-[80%] rounded-[var(--radius-2xl)] rounded-tl-md border border-[var(--c-line)] bg-white px-4 py-3 text-[14px] leading-7 text-ink">
                متشکرم که این را مطرح کردید. اگر مایل باشید، می‌توانم چند آزمون کوتاه درباره‌ی استرس و چند مطلب آموزشی را معرفی کنم. لطفاً به خاطر داشته باشید که من جایگزین مشاوره‌ی تخصصی نیستم.
              </p>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--c-primary)] text-white">
                <MessageSquare className="h-5 w-5" />
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {["آزمون مدیریت استرس", "تمرین تنفس", "مقاله‌های مربوط"].map((c) => (
                <span key={c} className="chip cursor-default">
                  {c}
                </span>
              ))}
            </div>
          </div>
          {cfg.cta.enabled && ctaHref && (
            <Link to={session ? ctaHref : `/login?next=${encodeURIComponent(ctaHref)}`} className="btn btn-primary mt-6">
              {cfg.cta.label}
              <ArrowLeft className="h-5 w-5" />
            </Link>
          )}
        </div>
      </section>

      <p className="lcard mt-12 px-5 py-4 text-[13px] leading-7 text-body">{cfg.disclaimer}</p>
    </>
  );
}
