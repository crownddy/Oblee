import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DiscoverFilters } from "@/components/events/DiscoverFilters";
import { DEFAULT_TIMEZONE } from "@/lib/constants";
import { todayKey } from "@/lib/utils/format";

const replace = vi.fn();
let params = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => params,
}));

beforeEach(() => {
  replace.mockClear();
  params = new URLSearchParams();
});

afterEach(cleanup);

function renderFilters(date = "") {
  render(<DiscoverFilters path="/explore" initialQuery="" category="" date={date} />);
  return screen.getByLabelText("Search by date");
}

describe("discovery date picker", () => {
  it("only offers today or later", () => {
    const input = renderFilters();
    expect(input).toHaveAttribute("min", todayKey(DEFAULT_TIMEZONE));
  });

  it("turns a typed past date into today instead of filtering the past", async () => {
    const input = renderFilters();
    fireEvent.change(input, { target: { value: "2020-01-01" } });

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls.at(-1)?.[0]).toContain(`date=${todayKey(DEFAULT_TIMEZONE)}`);
  });

  it("keeps a future date as chosen", async () => {
    const input = renderFilters();
    fireEvent.change(input, { target: { value: "2030-05-01" } });

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls.at(-1)?.[0]).toContain("date=2030-05-01");
  });

  it("still clears the filter", async () => {
    const input = renderFilters("2030-05-01");
    fireEvent.change(input, { target: { value: "" } });

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls.at(-1)?.[0]).not.toContain("date=");
  });
});
