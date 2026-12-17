import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ getViewer: vi.fn(async () => null) }));
vi.mock("next/script", () => ({
  default: ({ src }: { src: string }) => <div data-testid="embed-script" data-src={src} />,
}));

const { default: AboutPage, metadata } = await import("@/app/about/page");
const { TikTokVideos, officialTikTokVideoId } = await import("@/components/about/TikTokVideos");
const { buildSitemapEntries, organisationJsonLd } = await import("@/lib/seo");
const { OFFICIAL_SITE, SNAPCHAT_PROFILE, TIKTOK_PROFILE } = await import("@/lib/social");
const { PRODUCTION_SITE_URL } = await import("@/lib/site-url");

const TITLE = "Oblee – Discover Events, Parties and Entertainment in Nigeria";
const DESCRIPTION =
  "Discover parties, events, carnivals and entertainment across Nigeria with Oblee. Follow Oblee on TikTok for event discoveries, event coverage and the latest happenings.";

afterEach(cleanup);

describe("About page metadata", () => {
  it("uses the requested title without repeating the brand template", () => {
    expect(metadata.title).toEqual({ absolute: TITLE });
  });

  it("uses the requested description", () => {
    expect(metadata.description).toBe(DESCRIPTION);
  });

  it("canonicalises to the production About URL", () => {
    expect(metadata.alternates?.canonical).toBe("/about");
    expect(new URL(String(metadata.alternates?.canonical), PRODUCTION_SITE_URL).href).toBe(
      "https://www.oblee.online/about",
    );
  });

  it("is indexable", () => {
    expect(metadata.robots).toMatchObject({ index: true, follow: true });
  });

  it("carries Open Graph and Twitter card data for the same page", () => {
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      url: "/about",
      siteName: "Oblee",
      title: TITLE,
      description: DESCRIPTION,
    });
    expect(metadata.openGraph?.images).toBeTruthy();
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: TITLE,
      description: DESCRIPTION,
    });
  });
});

describe("About page content", () => {
  it("shows the logo, brand description and the discovery links", async () => {
    const { container } = render(await AboutPage());

    const logos = container.querySelectorAll('img[src="/brand/oblee-logo.png"]');
    expect(logos.length).toBeGreaterThan(0);
    expect(logos[0]?.getAttribute("alt")).toMatch(/Oblee/);
    expect(
      screen.getByRole("heading", { level: 1, name: "Discover events, parties and entertainment in Nigeria" }),
    ).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Explore events" })[0]).toHaveProperty("pathname", "/explore");
    expect(screen.getByRole("link", { name: "All events" })).toHaveProperty("pathname", "/explore");
  });

  it("links the official website and both official social profiles", async () => {
    render(await AboutPage());

    expect(screen.getByRole("link", { name: "oblee.online" }).getAttribute("href")).toBe(OFFICIAL_SITE);

    const tiktok = screen.getByRole("link", { name: /TikTok/ });
    expect(tiktok.getAttribute("href")).toBe(TIKTOK_PROFILE);
    expect(tiktok.getAttribute("rel")).toContain("me");

    const snapchat = screen.getByRole("link", { name: /Snapchat/ });
    expect(snapchat.getAttribute("href")).toBe(SNAPCHAT_PROFILE);
    expect(snapchat.getAttribute("rel")).toContain("me");
  });

  it("states that Oblee is not the organiser, host, presenter or promoter", async () => {
    render(await AboutPage());

    expect(screen.getByText(/Oblee is not the organiser, host, presenter or promoter/)).toBeTruthy();
  });

  it("publishes no placeholder videos while the owner has not chosen any", async () => {
    const { container } = render(await AboutPage());

    expect(container.querySelector(".tiktok-embed")).toBeNull();
    expect(container.querySelector('[data-src*="tiktok"]')).toBeNull();
    expect(screen.queryByRole("heading", { name: "On TikTok" })).toBeNull();
  });
});

describe("Organization structured data", () => {
  it("lists the official profiles as sameAs", () => {
    const organisation = organisationJsonLd(PRODUCTION_SITE_URL) as { sameAs?: string[] };
    expect(organisation.sameAs).toEqual([TIKTOK_PROFILE, SNAPCHAT_PROFILE]);
  });

  it("keeps a single Organization type", () => {
    expect(organisationJsonLd(PRODUCTION_SITE_URL)).toMatchObject({ "@type": "Organization", name: "Oblee" });
  });
});

describe("sitemap", () => {
  it("includes /about on the production domain", () => {
    const urls = buildSitemapEntries(PRODUCTION_SITE_URL).map((entry) => entry.url);
    expect(urls).toContain("https://www.oblee.online/about");
  });

  it("keeps the published event entries", () => {
    const urls = buildSitemapEntries(PRODUCTION_SITE_URL, [
      { id: "5f0f0f0f-0000-4000-8000-000000000001", updatedAt: "2026-12-01T10:00:00.000Z" },
    ]).map((entry) => entry.url);
    expect(urls).toContain("https://www.oblee.online/about");
    expect(urls).toContain("https://www.oblee.online/events/5f0f0f0f-0000-4000-8000-000000000001");
  });
});

describe("TikTok embeds", () => {
  const video = "https://www.tiktok.com/@officialoblee/video/7300000000000000000";

  it("reads the id from an official video URL", () => {
    expect(officialTikTokVideoId(video)).toBe("7300000000000000000");
    expect(officialTikTokVideoId(`${video}?is_from_webapp=1`)).toBe("7300000000000000000");
  });

  it("ignores other accounts and malformed URLs", () => {
    expect(officialTikTokVideoId("https://www.tiktok.com/@someoneelse/video/7300000000000000000")).toBeNull();
    expect(officialTikTokVideoId("https://example.com/video/7300000000000000000")).toBeNull();
    expect(officialTikTokVideoId("")).toBeNull();
  });

  it("renders nothing when no videos are configured", () => {
    const { container } = render(<TikTokVideos videos={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders TikTok's supported embed markup for an official video", () => {
    const { container } = render(<TikTokVideos videos={[video]} />);

    const embed = container.querySelector("blockquote.tiktok-embed");
    expect(embed?.getAttribute("data-video-id")).toBe("7300000000000000000");
    expect(embed?.getAttribute("cite")).toBe(video);
    expect(container.querySelector('[data-src="https://www.tiktok.com/embed.js"]')).toBeTruthy();
    expect(screen.getByRole("heading", { name: "On TikTok" })).toBeTruthy();
  });

  it("drops videos that do not belong to the official account", () => {
    const { container } = render(
      <TikTokVideos videos={["https://www.tiktok.com/@someoneelse/video/7300000000000000000"]} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
