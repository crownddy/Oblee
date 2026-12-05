import { describe, expect, it } from "vitest";
import { buildId } from "@/lib/build-id";
import { classifyAppOrigin, isSafeSchedulerOrigin } from "@/lib/notifications/app-origin";

describe("buildId", () => {
  it("returns the short commit sha", () => {
    expect(buildId("abcdef1234567890abcdef")).toBe("abcdef123456");
  });

  it("returns unknown when the platform does not expose a sha", () => {
    expect(buildId(null)).toBe("unknown");
    expect(buildId("")).toBe("unknown");
    expect(buildId("   ")).toBe("unknown");
  });
});

describe("classifyAppOrigin", () => {
  it("accepts a stable Vercel alias", () => {
    expect(classifyAppOrigin("https://oblee-liart.vercel.app")).toBe("stable_alias");
    expect(classifyAppOrigin("https://oblee.vercel.app")).toBe("stable_alias");
  });

  it("rejects a deployment-specific Vercel URL", () => {
    expect(classifyAppOrigin("https://oblee-abc123xyz-crownddy.vercel.app")).toBe(
      "deployment_specific",
    );
    expect(classifyAppOrigin("https://a.b.vercel.app")).toBe("deployment_specific");
  });

  it("accepts a custom domain", () => {
    expect(classifyAppOrigin("https://oblee.app")).toBe("custom_domain");
  });

  it("rejects anything that is not a plain https origin", () => {
    expect(classifyAppOrigin("http://oblee.vercel.app")).toBe("invalid");
    expect(classifyAppOrigin("https://vercel.app")).toBe("invalid");
    expect(classifyAppOrigin("not a url")).toBe("invalid");
  });

  it("fails closed for the scheduler", () => {
    expect(isSafeSchedulerOrigin("https://oblee-liart.vercel.app")).toBe(true);
    expect(isSafeSchedulerOrigin("https://oblee-abc123xyz-crownddy.vercel.app")).toBe(false);
    expect(isSafeSchedulerOrigin("http://oblee.vercel.app")).toBe(false);
  });
});
