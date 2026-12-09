"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const SKIP_PREFIXES = ["/admin", "/api", "/_next"];

function optedOut(): boolean {
  if (typeof navigator === "undefined") return true;
  const dnt = navigator.doNotTrack ?? (window as unknown as { doNotTrack?: string }).doNotTrack;
  return dnt === "1" || dnt === "yes";
}

/**
 * Sends one beacon per route change to the first-party collector. The route
 * drops query strings, and the server stores no IP, user agent or user id.
 */
export function PageViewTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    if (SKIP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return;
    if (optedOut()) return;

    const payload = JSON.stringify({ path: pathname, referrer: document.referrer || "" });

    try {
      void fetch("/api/analytics/collect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
        keepalive: true,
        cache: "no-store",
      }).catch(() => undefined);
    } catch {
      // Tracking must never break navigation.
    }
  }, [pathname]);

  return null;
}
