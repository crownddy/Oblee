import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BarList, HealthList, MetricCard, StatusPill, formatBytes, formatNumber } from "@/components/admin/Primitives";
import { TrendChart } from "@/components/admin/TrendChart";

afterEach(() => cleanup());

describe("MetricCard", () => {
  it("shows a value and its hint", () => {
    render(<MetricCard label="Published events" value="1,204" hint="12 featured" />);
    expect(screen.getByText("Published events")).toBeInTheDocument();
    expect(screen.getByText("1,204")).toBeInTheDocument();
    expect(screen.getByText("12 featured")).toBeInTheDocument();
  });

  it("renders a dash instead of a fake zero when the metric is unavailable", () => {
    render(<MetricCard label="Failed pushes" value="0" unavailable />);
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("BarList", () => {
  it("lists the items with their counts", () => {
    render(
      <BarList
        items={[
          { label: "Music", value: 4 },
          { label: "Tech", value: 2 },
        ]}
      />,
    );
    expect(screen.getByText("Music")).toBeInTheDocument();
    expect(screen.getByText("Tech")).toBeInTheDocument();
  });

  it("hides zero rows and shows the empty note when nothing is left", () => {
    render(<BarList items={[{ label: "Music", value: 0 }]} empty="No events have been created yet." />);
    expect(screen.queryByText("Music")).toBeNull();
    expect(screen.getByText("No events have been created yet.")).toBeInTheDocument();
  });
});

describe("TrendChart", () => {
  it("labels an all-zero series as empty instead of drawing a flat line", () => {
    render(
      <TrendChart
        labels={["2026-03-01", "2026-03-02"]}
        series={[{ label: "Views", color: "#12b5a6", values: [0, 0] }]}
        emptyNote="No page views recorded yet."
      />,
    );
    expect(screen.getByText("No page views recorded yet.")).toBeInTheDocument();
    expect(screen.getByRole("img")).toBeInTheDocument();
  });

  it("describes every series for assistive technology", () => {
    render(
      <TrendChart
        labels={["2026-03-01", "2026-03-02"]}
        series={[
          { label: "Sign-ups", color: "#6a47f5", values: [3, 5] },
          { label: "Events", color: "#ff4fa3", values: [1, 0] },
        ]}
      />,
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Sign-ups: 3, 5");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Events: 1, 0");
  });
});

describe("HealthList", () => {
  it("never presents an unreadable check as healthy", () => {
    render(
      <HealthList
        checks={[
          { id: "database", label: "Database", status: "verified", detail: "12 event rows are readable." },
          { id: "storage", label: "Image storage", status: "unverified", detail: "Storage metrics could not be read." },
        ]}
      />,
    );
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Unverified")).toBeInTheDocument();
  });
});

describe("StatusPill", () => {
  it("uses a danger tone for a removed event and a muted tone for a dismissed report", () => {
    const { container } = render(
      <>
        <StatusPill status="removed" />
        <StatusPill status="dismissed" />
      </>,
    );
    const pills = container.querySelectorAll(".pill");
    expect(pills[0]?.className).toContain("danger");
    expect(pills[1]?.className).toContain("muted");
  });
});

describe("formatters", () => {
  it("formats counts without inventing a value for null", () => {
    expect(formatNumber(1204)).toBe("1,204");
    expect(formatNumber(null)).toBe("—");
  });

  it("formats byte sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(null)).toBe("—");
  });
});
