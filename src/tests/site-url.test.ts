import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_SITE_URL,
  PRODUCTION_SITE_URL,
  canonicalOrigin,
  isLocalOrigin,
  originFromHeaders,
  resolveSiteUrl,
} from "@/lib/site-url";
import { buildSitemapEntries } from "@/lib/seo";

const requestState = vi.hoisted(() => ({ headers: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => requestState.headers.get(name.toLowerCase()) ?? null,
  }),
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const PRODUCTION = "https://www.oblee.online";
const PRODUCTION_HOST = "www.oblee.online";
const LEGACY = "https://oblee-liart.vercel.app";
const LEGACY_HOST = "oblee-liart.vercel.app";

function headers(values: Record<string, string>) {
  return { get: (name: string) => values[name.toLowerCase()] ?? null };
}

beforeEach(() => {
  requestState.headers.clear();
  requestState.headers.set("host", "localhost:3000");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("resolveSiteUrl", () => {
  it("uses the configured public URL when it is set", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://oblee.com" })).toBe("https://oblee.com");
  });

  it("strips a trailing slash and adds a missing scheme", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://oblee.com/" })).toBe("https://oblee.com");
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "oblee.com" })).toBe("https://oblee.com");
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "  https://oblee.com//  " })).toBe("https://oblee.com");
  });

  it("falls back to the Vercel production domain when no public URL is set", () => {
    expect(resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: PRODUCTION_HOST })).toBe(PRODUCTION);
  });

  it("refuses to publish a localhost public URL while a Vercel host exists", () => {
    expect(
      resolveSiteUrl({
        NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
        VERCEL_PROJECT_PRODUCTION_URL: PRODUCTION_HOST,
      }),
    ).toBe(PRODUCTION);
    expect(
      resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3000/", VERCEL_URL: "oblee-abc123.vercel.app" }),
    ).toBe("https://oblee-abc123.vercel.app");
  });

  it("uses the request origin when neither Vercel variable exists", () => {
    // The production deployment must not need VERCEL_PROJECT_PRODUCTION_URL:
    // system environment variables can be disabled in Vercel project settings.
    expect(resolveSiteUrl({}, PRODUCTION)).toBe(PRODUCTION);
  });

  it("ignores a localhost public URL and uses the request origin", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }, PRODUCTION)).toBe(PRODUCTION);
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3000/" }, PRODUCTION)).toBe(PRODUCTION);
  });

  it("prefers the Vercel production domain over a preview request", () => {
    expect(
      resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: PRODUCTION_HOST }, "https://oblee-git-x.vercel.app"),
    ).toBe(PRODUCTION);
  });

  it("keeps a preview deployment on its own host instead of localhost", () => {
    expect(resolveSiteUrl({ VERCEL_URL: "oblee-git-fix-abc.vercel.app" })).toBe(
      "https://oblee-git-fix-abc.vercel.app",
    );
    expect(resolveSiteUrl({}, "https://oblee-git-fix-abc.vercel.app")).toBe(
      "https://oblee-git-fix-abc.vercel.app",
    );
  });

  it("still uses localhost for local development", () => {
    expect(resolveSiteUrl({})).toBe(LOCAL_SITE_URL);
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).toBe(LOCAL_SITE_URL);
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "" })).toBe(LOCAL_SITE_URL);
    expect(resolveSiteUrl({}, LOCAL_SITE_URL)).toBe(LOCAL_SITE_URL);
  });

  it("recognises every loopback form", () => {
    for (const origin of ["http://localhost:3000", "https://localhost", "http://127.0.0.1:8080", "http://[::1]:3000"]) {
      expect(isLocalOrigin(origin)).toBe(true);
    }
    for (const origin of [PRODUCTION, "https://oblee.com", "https://localhost.example.com"]) {
      expect(isLocalOrigin(origin)).toBe(false);
    }
  });
});

describe("official domain", () => {
  it("is the canonical production origin", () => {
    expect(PRODUCTION_SITE_URL).toBe(PRODUCTION);
  });

  it("rewrites the retired Vercel alias wherever it is found", () => {
    expect(resolveSiteUrl({}, LEGACY)).toBe(PRODUCTION);
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: LEGACY })).toBe(PRODUCTION);
    expect(resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: LEGACY_HOST })).toBe(PRODUCTION);
    expect(resolveSiteUrl({ VERCEL_URL: LEGACY_HOST })).toBe(PRODUCTION);
    expect(canonicalOrigin(`${LEGACY}/`)).toBe(PRODUCTION);
  });

  it("rewrites the bare apex to www, because www is the canonical host", () => {
    expect(canonicalOrigin("https://oblee.online")).toBe(PRODUCTION);
    expect(canonicalOrigin("http://oblee.online")).toBe(PRODUCTION);
    expect(resolveSiteUrl({}, "https://oblee.online")).toBe(PRODUCTION);
  });

  it("leaves previews, unrelated domains and localhost alone", () => {
    for (const origin of [
      "https://oblee-git-domain-migration-crownddy.vercel.app",
      "https://oblee-abc123-crownddy.vercel.app",
      "https://oblee.com",
      LOCAL_SITE_URL,
    ]) {
      expect(canonicalOrigin(origin)).toBe(origin);
    }
  });

  it("never falls back to localhost or the old alias in a production build", () => {
    expect(resolveSiteUrl({ NODE_ENV: "production" })).toBe(PRODUCTION);
    expect(resolveSiteUrl({ NODE_ENV: "production" }, LEGACY)).toBe(PRODUCTION);
  });

  it("serves the official sitemap and robots lines from the retired host", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    requestState.headers.clear();
    requestState.headers.set("host", LEGACY_HOST);
    requestState.headers.set("x-forwarded-proto", "https");
    vi.resetModules();

    const { default: sitemap } = await import("@/app/sitemap");
    const entries = await sitemap();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.url.startsWith(PRODUCTION)).toBe(true);
      expect(entry.url).not.toMatch(/localhost|127\.0\.0\.1|oblee-liart/);
    }

    const { default: robots } = await import("@/app/robots");
    const rules = await robots();
    expect(rules.sitemap).toBe(`${PRODUCTION}/sitemap.xml`);
    expect(rules.host).toBe(PRODUCTION);
  });
});

describe("auth redirect origin", () => {
  const loadGetOrigin = async (values: Record<string, string>) => {
    requestState.headers.clear();
    for (const [key, value] of Object.entries(values)) requestState.headers.set(key, value);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    vi.resetModules();
    const { getOrigin } = await import("@/lib/utils/request");
    return getOrigin();
  };

  it("sends confirmation links to the official domain, not the retired alias", async () => {
    await expect(loadGetOrigin({ origin: LEGACY })).resolves.toBe(PRODUCTION);
    await expect(loadGetOrigin({ origin: `${LEGACY}/` })).resolves.toBe(PRODUCTION);
    await expect(
      loadGetOrigin({ host: LEGACY_HOST, "x-forwarded-host": LEGACY_HOST, "x-forwarded-proto": "https" }),
    ).resolves.toBe(PRODUCTION);
  });

  it("keeps preview deployments on their own origin", async () => {
    await expect(
      loadGetOrigin({ origin: "https://oblee-git-x-crownddy.vercel.app" }),
    ).resolves.toBe("https://oblee-git-x-crownddy.vercel.app");
  });

  it("keeps local development on localhost", async () => {
    await expect(loadGetOrigin({ origin: LOCAL_SITE_URL })).resolves.toBe(LOCAL_SITE_URL);
    await expect(loadGetOrigin({ host: "localhost:3000" })).resolves.toBe(LOCAL_SITE_URL);
  });
});

describe("originFromHeaders", () => {
  it("builds the public origin from Vercel's forwarded headers", () => {
    expect(
      originFromHeaders(headers({ "x-forwarded-host": PRODUCTION_HOST, "x-forwarded-proto": "https" })),
    ).toBe(PRODUCTION);
  });

  it("uses the first value of comma-separated proxy headers", () => {
    expect(
      originFromHeaders(
        headers({
          "x-forwarded-host": `${PRODUCTION_HOST}, internal.example`,
          "x-forwarded-proto": "https,http",
        }),
      ),
    ).toBe(PRODUCTION);
  });

  it("defaults local development to http and public hosts to https", () => {
    expect(originFromHeaders(headers({ host: "localhost:3000" }))).toBe(LOCAL_SITE_URL);
    expect(originFromHeaders(headers({ host: "127.0.0.1:3000" }))).toBe("http://127.0.0.1:3000");
    expect(originFromHeaders(headers({ host: PRODUCTION_HOST }))).toBe(PRODUCTION);
  });

  it("rejects a host that is not a bare hostname", () => {
    for (const host of ["evil.example/path", "user@evil.example", "evil.example\nx", "https://evil.example", ""]) {
      expect(originFromHeaders(headers({ host }))).toBeUndefined();
    }
  });
});

describe("production sitemap", () => {
  const events = [
    { id: "6ce672c8-eb70-4994-ad5c-820d00000001", updatedAt: "2026-11-20T10:00:00.000Z" },
    { id: "6ce672c8-eb70-4994-ad5c-820d00000002", updatedAt: null },
  ];

  it("builds every URL on the production origin", () => {
    const entries = buildSitemapEntries(resolveSiteUrl({}, PRODUCTION), events);

    expect(entries.length).toBeGreaterThan(events.length);
    for (const entry of entries) {
      expect(entry.url.startsWith(PRODUCTION)).toBe(true);
      expect(entry.url).not.toMatch(/localhost|127\.0\.0\.1/);
    }
    expect(entries.map((entry) => entry.url)).toContain(`${PRODUCTION}/events/${events[0]?.id}`);
  });

  it("serialises to XML without a single localhost URL when Vercel variables are absent", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    requestState.headers.clear();
    requestState.headers.set("host", PRODUCTION_HOST);
    requestState.headers.set("x-forwarded-proto", "https");
    vi.resetModules();

    const { default: sitemap } = await import("@/app/sitemap");
    const entries = await sitemap();
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries.map((entry) => `<url><loc>${entry.url}</loc></url>`),
      "</urlset>",
    ].join("");

    expect(xml).toContain(`<loc>${PRODUCTION}/</loc>`);
    expect(xml).toContain(`<loc>${PRODUCTION}/explore</loc>`);
    expect(xml).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it("declares the production host in robots.txt when Vercel variables are absent", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    requestState.headers.clear();
    requestState.headers.set("host", PRODUCTION_HOST);
    requestState.headers.set("x-forwarded-proto", "https");
    vi.resetModules();

    const { default: robots } = await import("@/app/robots");
    const rules = await robots();

    expect(rules.host).toBe(PRODUCTION);
    expect(rules.sitemap).toBe(`${PRODUCTION}/sitemap.xml`);
    expect(JSON.stringify(rules)).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it("declares the production host when Vercel exposes the production URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", PRODUCTION_HOST);
    requestState.headers.clear();
    requestState.headers.set("host", "localhost:3000");
    vi.resetModules();

    const { default: robots } = await import("@/app/robots");
    const rules = await robots();

    expect(rules.host).toBe(PRODUCTION);
    expect(rules.sitemap).toBe(`${PRODUCTION}/sitemap.xml`);
    expect(JSON.stringify(rules)).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it("keeps localhost for a developer running the app locally", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    requestState.headers.clear();
    requestState.headers.set("host", "localhost:3000");
    vi.resetModules();

    const { default: robots } = await import("@/app/robots");
    expect((await robots()).host).toBe(LOCAL_SITE_URL);
  });
});

describe("request-aware server helper", () => {
  it("reads the serving host when no URL variable is configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    requestState.headers.clear();
    requestState.headers.set("host", PRODUCTION_HOST);
    requestState.headers.set("x-forwarded-proto", "https");
    vi.resetModules();

    const { getSiteUrl } = await import("@/lib/site-url.server");
    await expect(getSiteUrl()).resolves.toBe(PRODUCTION);
  });

  it("reads localhost when the request itself is local", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    requestState.headers.clear();
    requestState.headers.set("host", "localhost:3000");
    vi.resetModules();

    const { getSiteUrl } = await import("@/lib/site-url.server");
    await expect(getSiteUrl()).resolves.toBe(LOCAL_SITE_URL);
  });
});

describe("site origin wiring", () => {
  it("keeps the origin out of the client bundle", () => {
    // VERCEL_* variables and request headers are server-only; importing the
    // server helper from a client component would break the build.
    const config = read("src/lib/supabase/config.ts");
    expect(config).not.toMatch(/export const siteUrl/);
    expect(config).not.toMatch(/VERCEL_/);
  });

  it("routes every origin consumer through the resolver", () => {
    const consumers: Array<[string, string]> = [
      ["src/app/layout.tsx", "@/lib/site-url.server"],
      ["src/app/robots.ts", "@/lib/site-url.server"],
      ["src/app/sitemap.ts", "@/lib/site-url.server"],
      ["src/app/events/[id]/page.tsx", "@/lib/site-url.server"],
      ["src/lib/utils/request.ts", "@/lib/site-url"],
    ];
    for (const [file, module] of consumers) {
      const source = read(file);
      expect(source).toContain(`from "${module}"`);
      expect(source).not.toContain("supabase/config");
    }
  });

  it("never captures the environment at module load", () => {
    expect(read("src/lib/site-url.ts")).not.toMatch(/export const siteUrl =/);
    expect(read("src/app/layout.tsx")).toContain("generateMetadata");
    expect(read("src/app/sitemap.ts")).toContain('export const dynamic = "force-dynamic"');
    expect(read("src/app/robots.ts")).toContain('export const dynamic = "force-dynamic"');
  });

  it("never hardcodes a localhost fallback outside the resolver", () => {
    for (const file of ["src/app/sitemap.ts", "src/app/robots.ts", "src/lib/seo.ts"]) {
      expect(read(file)).not.toMatch(/localhost/);
    }
  });
});
