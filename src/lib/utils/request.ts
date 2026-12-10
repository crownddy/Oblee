import { headers } from "next/headers";
import { canonicalOrigin, originFromHeaders, resolveSiteUrl } from "@/lib/site-url";
import { sameSitePath } from "@/lib/utils/same-site";

/** Public origin of the current request, used for auth email redirects. */
export async function getOrigin(): Promise<string> {
  const headerList = await headers();
  const origin = headerList.get("origin");
  // A request that still arrives on the retired Vercel alias answers with the
  // official domain, so a confirmation link never sends the next person there.
  if (origin) return canonicalOrigin(origin.replace(/\/$/, ""));

  const fromHeaders = originFromHeaders(headerList);
  return fromHeaders ? canonicalOrigin(fromHeaders) : resolveSiteUrl(process.env);
}

/** Keeps `next` on this site; see `sameSitePath` for the hostile cases. */
export function safeNextPath(
  value: FormDataEntryValue | string | null | undefined,
  fallback = "/profile",
): string {
  return sameSitePath(typeof value === "string" ? value : null, fallback);
}
