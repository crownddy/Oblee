import Link from "next/link";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Icon } from "@/components/ui/Icon";
import { initials } from "@/lib/utils/format";

export function SiteHeader({
  signedIn,
  displayName,
}: {
  signedIn: boolean;
  displayName?: string | null;
}) {
  return (
    <div className="hdr fx">
      <div className="logo">
        <i className="hat" aria-hidden="true" />
        <BrandLogo priority />
      </div>
      <div className="hdr-actions">
        {signedIn ? <NotificationBell /> : null}
        <Link
          className="av"
          id="av"
          href={signedIn ? "/profile" : "/login"}
          aria-label={signedIn ? `Your profile, signed in as ${displayName ?? "you"}` : "Log in or register"}
        >
          {signedIn && displayName ? initials(displayName) : <Icon name="user" size={18} />}
        </Link>
      </div>
    </div>
  );
}
