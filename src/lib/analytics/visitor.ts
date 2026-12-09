/**
 * Pure helpers for the first-party page-view collector. Kept out of the route
 * module so they can be tested without a request or a database.
 */

export type DeviceClass = "mobile" | "tablet" | "desktop" | "unknown";

const SKIP_PREFIXES = ["/admin", "/api", "/_next"];

export function deviceFromUserAgent(userAgent: string | null | undefined): DeviceClass {
  if (!userAgent) return "unknown";
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(userAgent)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(userAgent)) return "mobile";
  return "desktop";
}

/** True for paths the collector should never count. */
export function isCollectablePath(path: string): boolean {
  return !SKIP_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Only same-site, absolute paths are accepted. Query strings and fragments are
 * dropped so a token or email in a URL never reaches the database.
 */
export function normalisePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/[?#].*$/, "").trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.length === 0 || trimmed.length > 200) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (!isCollectablePath(trimmed)) return null;
  return trimmed;
}

/** The referrer is reduced to its host; the full URL is never stored. */
export function referrerHost(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    return host ? host.slice(0, 120) : null;
  } catch {
    return null;
  }
}

/**
 * Vercel overwrites `x-forwarded-for` and mirrors it in `x-vercel-forwarded-for`,
 * which survives a CDN in front of the deployment. Both put the client first.
 * The address only ever feeds the daily hash; it is never stored.
 */
export function clientIpFrom(headers: Headers): string {
  const forwarded = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim();
  return first || headers.get("x-real-ip") || "";
}
