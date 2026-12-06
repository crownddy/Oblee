const SAME_SITE_BASE = "https://oblee.invalid";

/**
 * Keeps a user-supplied path on this site. `//host`, `/\host` and names
 * containing a control character all resolve to another origin, so the value is
 * resolved against a throwaway base and only the path, query and hash come back.
 */
export function sameSitePath(value: string | null | undefined, fallback: string): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;

  let resolved: URL;
  try {
    resolved = new URL(value, SAME_SITE_BASE);
  } catch {
    return fallback;
  }
  if (resolved.origin !== SAME_SITE_BASE) return fallback;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}
