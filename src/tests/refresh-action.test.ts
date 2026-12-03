import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_REFRESH_MESSAGE,
  REFRESH_TIMEOUT_MS,
  SERVER_REFRESH_MESSAGE,
  TIMEOUT_REFRESH_MESSAGE,
} from "@/lib/utils/refresh";

const mocks = vi.hoisted(() => ({
  listPublishedEvents: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/services/events", () => ({
  listPublishedEvents: mocks.listPublishedEvents,
}));

vi.mock("next/cache", () => ({
  refresh: mocks.refresh,
}));

import { refreshDiscoveryAction } from "@/lib/actions/discovery";

const EMPTY_PAGE = { events: [], total: 0, page: 1, pageCount: 0 };

beforeEach(() => {
  mocks.listPublishedEvents.mockReset();
  mocks.refresh.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("refreshDiscoveryAction", () => {
  it("probes the catalogue and asks Next to re-render the current route", async () => {
    mocks.listPublishedEvents.mockResolvedValue(EMPTY_PAGE);

    await expect(refreshDiscoveryAction()).resolves.toEqual({ ok: true });

    expect(mocks.listPublishedEvents).toHaveBeenCalledTimes(1);
    expect(mocks.listPublishedEvents).toHaveBeenCalledWith({ page: 1, pageSize: 1 });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("reports a backend failure without re-rendering or leaking the cause", async () => {
    mocks.listPublishedEvents.mockRejectedValue(new Error("relation events does not exist"));

    const result = await refreshDiscoveryAction();

    expect(result).toEqual({
      ok: false,
      error: "Could not refresh events. Check your connection and try again.",
    });
    if (!result.ok) expect(result.error).not.toContain("relation");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it.each([
    [500, SERVER_REFRESH_MESSAGE],
    [502, SERVER_REFRESH_MESSAGE],
    [503, SERVER_REFRESH_MESSAGE],
    [401, AUTH_REFRESH_MESSAGE],
    [504, TIMEOUT_REFRESH_MESSAGE],
  ])("maps HTTP %i to a safe action error", async (status, message) => {
    mocks.listPublishedEvents.mockRejectedValue(
      Object.assign(new Error("upstream failure"), { status }),
    );

    await expect(refreshDiscoveryAction()).resolves.toEqual({ ok: false, error: message });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("does not leak a re-render failure", async () => {
    mocks.listPublishedEvents.mockResolvedValue(EMPTY_PAGE);
    mocks.refresh.mockImplementation(() => {
      throw new Error("RSC render exploded");
    });

    await expect(refreshDiscoveryAction()).resolves.toEqual({
      ok: false,
      error: "Could not refresh events. Check your connection and try again.",
    });
  });

  it("stops waiting after 15 seconds without claiming server cancellation", async () => {
    vi.useFakeTimers();
    mocks.listPublishedEvents.mockReturnValue(new Promise(() => {}));

    const result = refreshDiscoveryAction();
    await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);

    await expect(result).resolves.toEqual({
      ok: false,
      error: TIMEOUT_REFRESH_MESSAGE,
    });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
