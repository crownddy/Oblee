import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site-url.server";

// The Host and Sitemap lines must name the host that served this file, not a
// build-time guess.
export const dynamic = "force-dynamic";

/**
 * Crawling is open for the public catalogue. Everything behind a sign-in is
 * disallowed, and the private pages also send `noindex` in their own metadata.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const siteUrl = await getSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/admin/", "/settings", "/saved", "/profile", "/auth/", "/events/*/edit"],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
