import { headers } from "next/headers";
import { originFromHeaders, resolveSiteUrl } from "@/lib/site-url";

/**
 * Public origin for the request being served. Server-only; call this from
 * layouts, metadata, route handlers and structured data instead of capturing
 * the environment at module load.
 */
export async function getSiteUrl(): Promise<string> {
  const headerList = await headers();
  return resolveSiteUrl(process.env, originFromHeaders(headerList));
}
