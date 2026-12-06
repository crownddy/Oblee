import { headers } from "next/headers";
import { originFromHeaders, resolveSiteUrl } from "@/lib/site-url";
import { sameSitePath } from "@/lib/utils/same-site";

/** Public origin of the current request, used for auth email redirects. */
export async function getOrigin(): Promise<string> {
  const headerList = await headers();
  const origin = headerList.get("origin");
  if (origin) return origin.replace(/\/$/, "");
  return originFromHeaders(headerList) ?? resolveSiteUrl(process.env);
}

/** Keeps `next` on this site; see `sameSitePath` for the hostile cases. */
export function safeNextPath(
  value: FormDataEntryValue | string | null | undefined,
  fallback = "/profile",
): string {
  return sameSitePath(typeof value === "string" ? value : null, fallback);
}
