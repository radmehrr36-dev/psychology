import type { ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { Header } from "../components/Header";
import { Hero } from "../components/Hero";
import { TestsSection } from "../components/TestsSection";
import { AiSection } from "../components/AiSection";
import { PanelsSection } from "../components/PanelsSection";
import { MagazinesSection } from "../components/MagazinesSection";
import { LibrarySection } from "../components/LibrarySection";
import { TestimonialsSection } from "../components/TestimonialsSection";
import { Footer } from "../components/Footer";
import { safeHref, useLanding, type LandingKey } from "../lib/landing";

/**
 * صفحه‌ی اصلی:
 * • پس‌زمینه‌ی آسمانی ثابت در کل صفحه (با اسکرول جابجا نمی‌شود)
 * • تمام سکشن‌ها و کارت‌ها روی این آسمان ثابت حرکت می‌کنند
 */
export function HomePage() {
  const { sections, ordered } = useLanding();
  const heroBg = safeHref(sections.hero.background.image);
  const wash = Math.min(0.6, Math.max(0, sections.hero.background.wash ?? 0.08));

  const map = new Map<LandingKey, ReactNode>([
    ["hero", <Hero key="hero" cfg={sections.hero} />],
    ["tests", <TestsSection key="tests" cfg={sections.tests} />],
    ["ai", <AiSection key="ai" cfg={sections.ai} />],
    ["panels", <PanelsSection key="panels" cfg={sections.panels} />],
    ["magazines", <MagazinesSection key="magazines" cfg={sections.magazines} />],
    ["library", <LibrarySection key="library" cfg={sections.library} />],
    ["testimonials", <TestimonialsSection key="testimonials" cfg={sections.testimonials} />],
  ]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="sky-app relative min-h-screen overflow-x-clip font-sans text-ink"
        style={heroBg ? ({ ["--sky-image" as string]: `url("${heroBg}")` } as React.CSSProperties) : undefined}
      >
        {/* لایه‌ی آسمان و ابرهای ثابتِ کل صفحه */}
        <div aria-hidden="true" className="sky-fixed-bg" />
        <div aria-hidden="true" className="sky-fixed-wash" />
        {wash > 0 && <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 bg-white" style={{ opacity: wash * 0.55 }} />}

        <Header />
        <main className="relative z-[1]">{ordered.map((k) => map.get(k) ?? null)}</main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
