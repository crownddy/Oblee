import { cn } from "@/lib/utils/cn";

const LOGO_SRC = "/brand/oblee-logo.png";
const LOGO_WIDTH = 1200;
const LOGO_HEIGHT = 600;

/**
 * The supplied lockup already contains the tagline, so callers must not render
 * one next to it. Sizes come from the `brand-logo--*` classes; the intrinsic
 * width/height keep the 2:1 ratio and prevent layout shift.
 */
export function BrandLogo({
  variant = "header",
  alt = "Oblee. Find the party you love.",
  priority = false,
  className,
}: {
  variant?: "header" | "splash" | "cover";
  alt?: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("brand-logo", `brand-logo--${variant}`, className)}>
      <img
        src={LOGO_SRC}
        alt={alt}
        width={LOGO_WIDTH}
        height={LOGO_HEIGHT}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        loading={priority ? "eager" : "lazy"}
      />
    </span>
  );
}
