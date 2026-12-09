import { describe, expect, it } from "vitest";
import { clientIpFrom, deviceFromUserAgent, isCollectablePath, normalisePath, referrerHost } from "@/lib/analytics/visitor";

describe("normalisePath", () => {
  it("accepts a same-site path", () => {
    expect(normalisePath("/explore")).toBe("/explore");
  });

  it("drops the query string and fragment", () => {
    expect(normalisePath("/events/abc?email=a@b.test#top")).toBe("/events/abc");
  });

  it("rejects protocol-relative and absolute URLs", () => {
    expect(normalisePath("//evil.test/x")).toBeNull();
    expect(normalisePath("https://evil.test/x")).toBeNull();
    expect(normalisePath("explore")).toBeNull();
  });

  it("rejects control characters", () => {
    expect(normalisePath("/explore\n/x")).toBeNull();
    expect(normalisePath("/a\u0000b")).toBeNull();
  });

  it("rejects empty and oversized paths", () => {
    expect(normalisePath("")).toBeNull();
    expect(normalisePath("/" + "a".repeat(201))).toBeNull();
    expect(normalisePath(42)).toBeNull();
    expect(normalisePath(null)).toBeNull();
  });

  it("never counts administration, API or build paths", () => {
    expect(normalisePath("/admin")).toBeNull();
    expect(normalisePath("/admin/users")).toBeNull();
    expect(normalisePath("/api/analytics/collect")).toBeNull();
    expect(normalisePath("/_next/static/chunk.js")).toBeNull();
    expect(isCollectablePath("/administrator")).toBe(true);
  });
});

describe("deviceFromUserAgent", () => {
  it("recognises a phone", () => {
    expect(deviceFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148")).toBe("mobile");
    expect(deviceFromUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36")).toBe("mobile");
  });

  it("recognises a tablet", () => {
    expect(deviceFromUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(deviceFromUserAgent("Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36")).toBe("tablet");
  });

  it("defaults to desktop", () => {
    expect(deviceFromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("desktop");
  });

  it("reports unknown without a user agent", () => {
    expect(deviceFromUserAgent("")).toBe("unknown");
    expect(deviceFromUserAgent(null)).toBe("unknown");
  });
});

describe("referrerHost", () => {
  it("reduces a referrer to its host", () => {
    expect(referrerHost("https://www.google.com/search?q=oblee")).toBe("google.com");
    expect(referrerHost("https://Instagram.com/p/abc")).toBe("instagram.com");
  });

  it("ignores empty, malformed and non-http referrers", () => {
    expect(referrerHost("")).toBeNull();
    expect(referrerHost("not a url")).toBeNull();
    expect(referrerHost("javascript:alert(1)")).toBeNull();
    expect(referrerHost(undefined)).toBeNull();
  });
});

describe("clientIpFrom", () => {
  it("uses the first forwarded address", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.5, 70.41.3.18" });
    expect(clientIpFrom(headers)).toBe("203.0.113.5");
  });

  it("prefers the platform header that survives a CDN in front", () => {
    const headers = new Headers({
      "x-forwarded-for": "198.51.100.9",
      "x-vercel-forwarded-for": "203.0.113.42",
    });
    expect(clientIpFrom(headers)).toBe("203.0.113.42");
  });

  it("falls back to the real ip header", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
  });

  it("returns an empty string when no address is present", () => {
    expect(clientIpFrom(new Headers())).toBe("");
  });
});
