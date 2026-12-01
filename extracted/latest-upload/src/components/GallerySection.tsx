import { motion } from "framer-motion";
import { ArrowLeft, Play } from "lucide-react";
import type { GalleryItem } from "../lib/siteData";

export function GallerySection({ items, title, description }: { items: GalleryItem[]; title?: string; description?: string }) {
  if (!items || items.length === 0) return null;

  return (
    <section id="gallery-section" className="relative pb-20 pt-20 md:pb-28 md:pt-28 scroll-mt-20">
      <div className="mx-auto max-w-[80rem] px-4 sm:px-6 lg:px-8">
        {(title || description) && (
          <div className="mb-10 max-w-2xl">
            {title && <h2 className="section-title mb-3">{title}</h2>}
            {description && <p className="section-lead">{description}</p>}
          </div>
        )}

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item, i) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.55, delay: Math.min(i * 0.06, 0.3), ease: "easeOut" }}
              className="card-glass group relative min-h-[300px] overflow-hidden p-0 shadow-card transition-all duration-500 hover:-translate-y-1 hover:border-sky-300"
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.imageAlt ?? item.headline}
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-sky-100 via-white to-sky-200" aria-hidden="true" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-sky-950/85 via-sky-900/30 to-transparent" aria-hidden="true" />

              <span className="absolute right-4 top-4 rounded-full border border-white/80 bg-white/85 px-3 py-1 text-[12px] font-bold text-[#0284c7] shadow-xs backdrop-blur-md">
                {i + 1 < 10 ? `0${i + 1}` : i + 1}
              </span>

              <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                <h3 className="text-xl font-bold leading-relaxed">{item.headline}</h3>
                <p className="mt-1 text-[13.5px] leading-6 text-sky-100">{item.subline}</p>
                {item.actionLabel && (
                  <div className="mt-4 flex items-center justify-between border-t border-white/20 pt-4">
                    <a
                      href={item.actionHref || "#"}
                      className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-white transition-colors hover:text-sky-200"
                    >
                      {item.actionLabel}
                      <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
                    </a>
                    {item.showPlay && (
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/25 text-white backdrop-blur-md transition-transform group-hover:scale-110">
                        <Play className="h-4.5 w-4.5 -translate-x-px" fill="currentColor" />
                      </span>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
