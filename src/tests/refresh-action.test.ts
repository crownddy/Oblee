import { beforeEach, describe, expect, it, vi } from "vitest";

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
});
