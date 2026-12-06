import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RECOVERY_ATTEMPTS,
  RECOVERY_ATTEMPT_WINDOW_MS,
  RECOVERY_STORAGE_KEY,
  hardReload,
  readRecoveryAttempt,
  recordRecoveryAttempt,
  recoveryTarget,
  resetRecoveryAttempts,
} from "@/lib/navigation/recovery";

beforeEach(() => sessionStorage.clear());

describe("recoveryTarget", () => {
  it("keeps the path, query and hash", () => {
    expect(recoveryTarget("/events/abc", "?tab=1", "#rsvp")).toBe("/events/abc?tab=1#rsvp");
  });

  it("keeps discovery when discovery was the destination", () => {
    expect(recoveryTarget("/", "", "")).toBe("/");
  });

  it("falls back to discovery only when the path is unusable", () => {
    expect(recoveryTarget("")).toBe("/");
    expect(recoveryTarget("//evil.example")).toBe("/");
    expect(recoveryTarget("/\\evil.example")).toBe("/");
  });
});

describe("recordRecoveryAttempt", () => {
  it("counts reloads and stops after the allowed attempts", () => {
    for (let attempt = 1; attempt <= MAX_RECOVERY_ATTEMPTS; attempt += 1) {
      expect(recordRecoveryAttempt(sessionStorage, "/events/abc", 1000)).toEqual({
        attempts: attempt,
        exhausted: false,
      });
    }
    expect(recordRecoveryAttempt(sessionStorage, "/events/abc", 1000)).toEqual({
      attempts: MAX_RECOVERY_ATTEMPTS + 1,
      exhausted: true,
    });
  });

  it("starts a fresh count for a different target", () => {
    recordRecoveryAttempt(sessionStorage, "/events/abc", 1000);
    expect(recordRecoveryAttempt(sessionStorage, "/events/xyz", 1000)).toEqual({ attempts: 1, exhausted: false });
  });

  it("ignores attempts from an earlier failure", () => {
    sessionStorage.setItem(
      RECOVERY_STORAGE_KEY,
      JSON.stringify({ target: "/events/abc", attempts: 9, at: 1000 }),
    );
    expect(recordRecoveryAttempt(sessionStorage, "/events/abc", 1000 + RECOVERY_ATTEMPT_WINDOW_MS + 1)).toEqual({
      attempts: 1,
      exhausted: false,
    });
  });

  it("resets the counter", () => {
    recordRecoveryAttempt(sessionStorage, "/events/abc", 1000);
    resetRecoveryAttempts(sessionStorage);
    expect(readRecoveryAttempt(sessionStorage, "/events/abc", 1000)).toBeNull();
  });
});

describe("hardReload", () => {
  it("assigns the target so the document reloads", () => {
    const assign = vi.fn();
    hardReload("/events/abc?tab=1", { assign });
    expect(assign).toHaveBeenCalledWith("/events/abc?tab=1");
  });
});
