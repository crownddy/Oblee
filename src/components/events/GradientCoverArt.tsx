import { BrandLogo } from "@/components/brand/BrandLogo";
import { cn } from "@/lib/utils/cn";

/**
 * Branded gradient cover for events with no uploaded image: the Oblee mark near
 * the top and the event name centred. Uploaded covers never render this.
 */
export function GradientCoverArt({
  title,
  heading = false,
  compact = false,
}: {
  title: string;
  heading?: boolean;
  compact?: boolean;
}) {
  const name = title.trim() || "Your event";
  const size = name.length > 48 ? "long" : name.length > 26 ? "medium" : "short";
  const Title = heading ? "h1" : "p";

  return (
    <div className={cn("gcover", compact && "gcover-sm")} data-size={size}>
      <span className="gcover-mark">
        <BrandLogo variant="cover" alt="" />
      </span>
      <Title className="gcover-title">{name}</Title>
    </div>
  );
}
