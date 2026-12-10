/**
 * Public origin used by canonical links, Open Graph, robots.txt, the sitemap and
 * structured data. Server-only: it reads deployment environment variables and
 * request headers that must not reach the browser, so do not import it from a
 * client component.
 */

export const LOCAL_SITE_URL = "http://localhost:3000";

/**
 * The official production origin. Canonicals, Open Graph, robots.txt, the
 * sitemap, structured data and auth email links are built on it, so a moved
 * deployment cannot leave the retired host in an index or an email.
 */
export const PRODUCTION_SITE_URL = "https://www.oblee.online";

/**
 * Hosts rewritten to the official origin: the bare apex (the canonical host is
 * `www`) and the Vercel alias production used before the move. A request that
 * still arrives on one of them is served normally, but every URL it generates
 * names the official domain.
 */
const CANONICAL_HOSTS = new Set(["www.oblee.online", "oblee.online", "oblee-liart.vercel.app"]);

/** Maps a retired or non-canonical production host onto the official origin. */
export function canonicalOrigin(origin: string): string {
  try {
    const { hostname } = new URL(withScheme(origin));
    return CANONICAL_HOSTS.has(hostname.toLowerCase()) ? PRODUCTION_SITE_URL : origin;
  } catch {
    return origin;
  }
}

type Env = Record<string, string | undefined>;

/** Structural shape of Next's `headers()` result, so tests need no request. */
export interface RequestHeaders {
  get(name: string): string | null;
}

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim().replace(/\/+$/, "");
  return trimmed ? trimmed : undefined;
}

function withScheme(host: string): string {
  return /^https?:\/\//i.test(host) ? host : `https://${host}`;
}

/** Loopback origins are only ever right on a developer machine. */
export function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i.test(origin);
}

function firstHeader(value: string | null): string | undefined {
  const first = value?.split(",")[0]?.trim();
  return first ? first : undefined;
}

const HOST_PATTERN = /^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(?::\d+)?$/i;

/**
 * Origin of the request being served. Vercel forwards the public host in
 * `x-forwarded-host`; local development only has `host`. This is the fallback
 * that keeps canonicals correct when no `NEXT_PUBLIC_SITE_URL` or Vercel system
 * variable exists.
 */
export function originFromHeaders(headers: RequestHeaders): string | undefined {
  const host = firstHeader(headers.get("x-forwarded-host")) ?? firstHeader(headers.get("host"));
  if (!host || !HOST_PATTERN.test(host)) return undefined;

  const hostname = host.replace(/:\d+$/, "");
  const proto = firstHeader(headers.get("x-forwarded-proto"))?.toLowerCase();
  const scheme =
    proto === "http" || proto === "https"
      ? proto
      : /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/i.test(hostname)
        ? "http"
        : "https";

  return `${scheme}://${host.toLowerCase()}`;
}

/**
 * Resolution order:
 *   1. `NEXT_PUBLIC_SITE_URL` — the operator's explicit choice.
 *   2. `VERCEL_PROJECT_PRODUCTION_URL` — the project's production domain, when
 *      Vercel system environment variables are enabled.
 *   3. The request's own origin — the host that is actually serving the page.
 *      This is the only source that works when the Vercel variables above are
 *      unavailable, and it keeps previews and custom domains correct.
 *   4. `VERCEL_URL` — the deployment's own host, for build-time output with no
 *      request context.
 *   5. `https://www.oblee.online` in a production build with no host to read,
 *      otherwise `http://localhost:3000` — local development.
 *
 * Every answer passes through `canonicalOrigin()`, so the retired
 * `oblee-liart.vercel.app` alias and the bare apex resolve to the official
 * domain instead of pinning themselves into canonicals or auth emails.
 *
 * A localhost value is ignored while a real host is available: a deployment
 * whose `NEXT_PUBLIC_SITE_URL` was copied from `.env.local` must not publish
 * canonicals, a sitemap or a robots host pointing at the developer's machine.
 */
export function resolveSiteUrl(env: Env = process.env, requestOrigin?: string): string {
  const explicit = clean(env.NEXT_PUBLIC_SITE_URL);
  const explicitOrigin = explicit ? withScheme(explicit) : undefined;
  if (explicitOrigin && !isLocalOrigin(explicitOrigin)) return canonicalOrigin(explicitOrigin);

  const productionHost = clean(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (productionHost) return canonicalOrigin(withScheme(productionHost));

  const request = clean(requestOrigin);
  if (request) return canonicalOrigin(withScheme(request));

  const deploymentHost = clean(env.VERCEL_URL);
  if (deploymentHost) return canonicalOrigin(withScheme(deploymentHost));

  return env.NODE_ENV === "production" ? PRODUCTION_SITE_URL : LOCAL_SITE_URL;
}
