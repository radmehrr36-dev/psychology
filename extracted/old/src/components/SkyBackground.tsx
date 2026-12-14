type SkyVariant = "hero" | "subtle" | "dashboard";

/** Static, art-directed clouds. No cursor tracking, scroll motion, or parallax. */
export function SkyBackground({ variant = "hero", className = "" }: { variant?: SkyVariant; className?: string }) {
  return <div aria-hidden="true" className={`sky-scene sky-scene--${variant} ${className}`} />;
}
