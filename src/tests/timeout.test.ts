import { describe, expect, it } from "vitest";
import { TimeoutError, withTimeout } from "@/lib/utils/timeout";

describe("withTimeout", () => {
  it("passes the result through when the task finishes first", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1000)).resolves.toBe("ok");
  });

  it("releases a caller whose request never settles", async () => {
    await expect(withTimeout(new Promise(() => {}), 20)).rejects.toBeInstanceOf(TimeoutError);
  });

  it("keeps the original failure", async () => {
    await expect(withTimeout(Promise.reject(new Error("network")), 1000)).rejects.toThrow("network");
  });
});
