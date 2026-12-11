import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GradientCoverArt } from "@/components/events/GradientCoverArt";
import { coverStyle, isGradientCover } from "@/lib/utils/events";

afterEach(cleanup);

function cover(title: string, props: { heading?: boolean; compact?: boolean } = {}) {
  return render(<GradientCoverArt title={title} {...props} />);
}

describe("GradientCoverArt", () => {
  it("reuses the supplied Oblee lockup above the name", () => {
    const { container } = cover("Afro Vibes Night");
    const logo = container.querySelector(".gcover-mark img");

    expect(logo?.getAttribute("src")).toBe("/brand/oblee-logo.png");
    expect(logo?.getAttribute("alt")).toBe("");
    expect(container.querySelector(".gcover-title")?.textContent).toBe("Afro Vibes Night");
  });

  it("renders the name as the page heading when asked", () => {
    cover("Afro Vibes Night", { heading: true });

    expect(screen.getByRole("heading", { level: 1, name: "Afro Vibes Night" })).toBeInTheDocument();
  });

  it("keeps short names on the largest type step", () => {
    const { container } = cover("Afro Vibes Night");

    expect(container.querySelector(".gcover")).toHaveAttribute("data-size", "short");
  });

  it("steps the type down for medium names", () => {
    const { container } = cover("Rooftop Afrobeats and Amapiano Sunset Party");

    expect(container.querySelector(".gcover")).toHaveAttribute("data-size", "medium");
  });

  it("uses the smallest step for very long names", () => {
    const { container } = cover("The Grand Rooftop Amapiano and Afrobeats Sunset Party Experience");

    expect(container.querySelector(".gcover")).toHaveAttribute("data-size", "long");
  });

  it("shows a placeholder before the organiser types a name", () => {
    cover("   ");

    expect(screen.getByText("Your event")).toBeInTheDocument();
  });

  it("marks the compact variant used by the wizard previews", () => {
    const { container } = cover("Afro Vibes Night", { compact: true });

    expect(container.querySelector(".gcover")).toHaveClass("gcover-sm");
  });
});

describe("cover fallback selection", () => {
  it("leaves an uploaded image untouched", () => {
    const event = { heroImageUrl: "https://cdn.example/a.jpg", colorFrom: "#6a47f5", colorTo: "#ff4fa3" };

    expect(coverStyle(event).background).toBe("url(https://cdn.example/a.jpg) center/cover");
    expect(isGradientCover(event)).toBe(false);
  });

  it("keeps the existing gradient for events without an image", () => {
    const event = { heroImageUrl: null, colorFrom: "#6a47f5", colorTo: "#ff4fa3" };

    expect(coverStyle(event).background).toBe(
      "radial-gradient(circle at 78% 14%, rgba(255,255,255,.55), transparent 36%), linear-gradient(160deg, #6a47f5, #ff4fa3)",
    );
    expect(isGradientCover(event)).toBe(true);
  });
});
