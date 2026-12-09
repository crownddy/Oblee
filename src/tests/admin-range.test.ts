import { describe, expect, it } from "vitest";
import { rangeQuery, resolveAdminRange } from "@/lib/admin/range";

const NOW = new Date("2026-03-15T10:30:00.000Z");

describe("resolveAdminRange", () => {
  it("defaults to the last 30 days", () => {
    const range = resolveAdminRange({}, NOW);
    expect(range.key).toBe("30d");
    expect(range.fromDate).toBe("2026-02-14");
    expect(range.toDate).toBe("2026-03-15");
  });

  it("covers today only", () => {
    const range = resolveAdminRange({ range: "today" }, NOW);
    expect(range.fromDate).toBe("2026-03-15");
    expect(range.toDate).toBe("2026-03-15");
    expect(range.from.toISOString()).toBe("2026-03-15T00:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-03-16T00:00:00.000Z");
  });

  it("counts seven days including today", () => {
    const range = resolveAdminRange({ range: "7d" }, NOW);
    expect(range.fromDate).toBe("2026-03-09");
    expect(range.toDate).toBe("2026-03-15");
  });

  it("counts ninety days including today", () => {
    const range = resolveAdminRange({ range: "90d" }, NOW);
    expect(range.fromDate).toBe("2025-12-16");
  });

  it("accepts a custom range", () => {
    const range = resolveAdminRange({ range: "custom", from: "2026-01-01", to: "2026-01-31" }, NOW);
    expect(range.key).toBe("custom");
    expect(range.fromDate).toBe("2026-01-01");
    expect(range.toDate).toBe("2026-01-31");
    expect(range.adjusted).toBe(false);
  });

  it("swaps a reversed custom range", () => {
    const range = resolveAdminRange({ range: "custom", from: "2026-02-10", to: "2026-02-01" }, NOW);
    expect(range.fromDate).toBe("2026-02-01");
    expect(range.toDate).toBe("2026-02-10");
    expect(range.adjusted).toBe(true);
  });

  it("clamps a custom range that ends in the future", () => {
    const range = resolveAdminRange({ range: "custom", from: "2026-03-01", to: "2026-04-01" }, NOW);
    expect(range.toDate).toBe("2026-03-15");
    expect(range.adjusted).toBe(true);
  });

  it("caps a custom range at 366 days", () => {
    const range = resolveAdminRange({ range: "custom", from: "2020-01-01", to: "2026-03-15" }, NOW);
    const days =
      (new Date(`${range.toDate}T00:00:00Z`).getTime() - new Date(`${range.fromDate}T00:00:00Z`).getTime()) / 86_400_000 + 1;
    expect(days).toBe(366);
    expect(range.adjusted).toBe(true);
  });

  it("falls back to 30 days for an invalid custom range", () => {
    const range = resolveAdminRange({ range: "custom", from: "not-a-date", to: "2026-01-01" }, NOW);
    expect(range.key).toBe("30d");
    expect(range.adjusted).toBe(true);
  });

  it("ignores an unknown range key", () => {
    const range = resolveAdminRange({ range: "since-ever" }, NOW);
    expect(range.key).toBe("30d");
  });

  it("drops the time of day from the boundaries", () => {
    const range = resolveAdminRange({ range: "7d" }, new Date("2026-03-15T23:59:59.999Z"));
    expect(range.from.toISOString()).toBe("2026-03-09T00:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-03-16T00:00:00.000Z");
  });
});

describe("rangeQuery", () => {
  it("keeps a preset range compact", () => {
    expect(rangeQuery(resolveAdminRange({ range: "7d" }, NOW))).toBe("range=7d");
  });

  it("keeps the dates of a custom range", () => {
    const range = resolveAdminRange({ range: "custom", from: "2026-01-01", to: "2026-01-31" }, NOW);
    expect(rangeQuery(range)).toBe("range=custom&from=2026-01-01&to=2026-01-31");
  });
});
