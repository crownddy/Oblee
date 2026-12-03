import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { NotificationBell } from "@/components/notifications/NotificationBell";

const countAction = vi.hoisted(() => vi.fn(async () => 0));

vi.mock("@/lib/actions/notifications", () => ({
  getUnreadNotificationCountAction: countAction,
}));

beforeEach(() => {
  countAction.mockReset();
  countAction.mockResolvedValue(0);
});

afterEach(cleanup);

describe("NotificationBell", () => {
  it("shows the unread count", async () => {
    countAction.mockResolvedValue(3);
    render(<NotificationBell />);

    expect(await screen.findByText("3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notifications, 3 unread" })).toHaveAttribute(
      "href",
      "/notifications",
    );
  });

  it("caps the badge at 9+", async () => {
    countAction.mockResolvedValue(12);
    render(<NotificationBell />);

    expect(await screen.findByText("9+")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notifications, 12 unread" })).toBeInTheDocument();
  });

  it("refreshes when a realtime notification arrives", async () => {
    countAction.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    render(<NotificationBell />);

    expect(await screen.findByText("2")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("oblee:notification"));
    });

    await waitFor(() => expect(screen.queryByText("2")).toBeNull());
    expect(screen.getByRole("link", { name: "Notifications" })).toBeInTheDocument();
  });
});
