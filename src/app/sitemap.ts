import type { MetadataRoute } from "next";
import { buildSitemapEntries } from "@/lib/seo";
import { listSitemapEvents } from "@/lib/services/events";
import { getSiteUrl } from "@/lib/site-url.server";

// The origin must be the host that is actually serving the file. A request-time
// origin keeps production, previews and custom domains correct even when no URL
// environment variable is configured.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = await getSiteUrl();
  let events: Array<{ id: string; updatedAt: string | null }> = [];
  try {
    events = await listSitemapEvents();
  } catch (error) {
    // A database hiccup must not serve a broken sitemap; the static pages still do.
    console.error("sitemap", error instanceof Error ? error.message : error);
  }
  return buildSitemapEntries(siteUrl, events);
}
