import { describe, expect, it } from "vitest";
import { shouldShowPopup } from "@/components/notifications/NotificationLive";

describe("notification popup dedupe", () => {
  it("shows a notification the first time it arrives", () => {
    expect(shouldShowPopup(new Set(), "n1")).toBe(true);
  });

  it("never shows the same notification twice in a session", () => {
    const seen = new Set(["n1"]);
    expect(shouldShowPopup(seen, "n1")).toBe(false);
    expect(shouldShowPopup(seen, "n2")).toBe(true);
  });

  it("ignores a payload without an id", () => {
    expect(shouldShowPopup(new Set(), "")).toBe(false);
  });
});
