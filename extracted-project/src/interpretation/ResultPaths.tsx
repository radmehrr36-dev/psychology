import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, FileText, MessagesSquare, Route, Sparkles } from "lucide-react";

/**
 * دو مسیر روشن پس از آزمون: نتیجه‌ی استاندارد (همین صفحه، بدون وابستگی به AI) و تفسیر تخصصی با هوش مصنوعی.
 */
export function ResultPaths({ slug, attemptId }: { slug: string; attemptId: string }) {
  return (
    <section aria-label="مسیرهای مشاهده‌ی نتیجه" className="grid gap-3 sm:grid-cols-2">
      <div className="card-glass p-5">
        <p className="flex items-center gap-2 text-[14.5px] font-extrabold text-ink">
          <FileText className="h-5 w-5 text-steel" aria-hidden="true" />
          نتیجه‌ی استاندارد
        </p>
        <p className="mt-1.5 text-[13.5px] leading-7 text-body">نمره، بازه و تفسیر تعریف‌شده‌ی همین آزمون. این بخش همیشه و بدون هوش مصنوعی در دسترس است.</p>
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#e7f5f0] px-3 py-1 text-[12.5px] font-extrabold text-[#256b5e]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          در همین صفحه نمایش داده شده است
        </p>
      </div>
      <Link to={`/tests/${slug}/result/${attemptId}/ai`} className="card-glass group block p-5 transition-transform duration-300 hover:-translate-y-0.5" style={{ background: "linear-gradient(150deg, #ffffff 0%, #eaf5ff 100%)" }}>
        <p className="flex items-center gap-2 text-[14.5px] font-extrabold text-ink">
          <span className="flex h-8 w-8 items-center justify-center rounded-full text-white" style={{ background: "linear-gradient(135deg, var(--c-accent), var(--c-primary-deep))" }}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          تفسیر تخصصی با هوش مصنوعی
        </p>
        <p className="mt-1.5 text-[13.5px] leading-7 text-body">تفسیر تفصیلی ابعاد، نقاط قوت، محدودیت‌های علمی، تمرین‌های پیشنهادی و گفت‌وگوی اختصاصی درباره‌ی همین نتیجه.</p>
        <span className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-extrabold text-steel-deep">
          مشاهده‌ی تفسیر کامل
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}

/** پیوند کوتاه به «مسیر بهبود» (منبع واحد اطلاعات مسیر همان صفحه است) */
export function GrowthCta() {
  return (
    <section className="card-glass flex flex-wrap items-center justify-between gap-3 p-5" aria-label="مسیر بهبود">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[14.5px] font-extrabold text-ink">
          <Route className="h-5 w-5 text-steel" aria-hidden="true" />
          قدم بعدی: مسیر بهبود
        </p>
        <p className="mt-1 text-[13.5px] leading-7 text-body">مسیر مرحله‌به‌مرحله را ببینید یا با گفت‌وگو، مسیری متناسب با زمان و شرایط خودتان بسازید.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to="/account/growth" className="btn-secondary min-h-11 px-5 text-[14px]">مسیر بهبود من</Link>
        <Link to="/account/growth/builder" className="btn-primary min-h-11 px-5 text-[14px]">
          <MessagesSquare className="h-4 w-4" aria-hidden="true" />
          ساخت مسیر با گفت‌وگو
        </Link>
      </div>
    </section>
  );
}
