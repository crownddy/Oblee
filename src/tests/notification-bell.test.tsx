import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { NotificationBell, badgeText } from "@/components/notifications/NotificationBell";

const countAction = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/notifications", () => ({
  getUnreadNotificationCountAction: countAction,
}));

interface Snapshot {
  count: number;
  userId: string | null;
}

function snapshot(count: number, userId: string | null = "u1"): Snapshot {
  return { count, userId };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

beforeEach(() => {
  countAction.mockReset();
  countAction.mockResolvedValue(snapshot(0));
});

afterEach(cleanup);

describe("badgeText", () => {
  it("hides the badge at zero and below", () => {
    expect(badgeText(0)).toBe("");
    expect(badgeText(-3)).toBe("");
    expect(badgeText(Number.NaN)).toBe("");
  });

  it("shows the count up to the cap and 99+ past it", () => {
    expect(badgeText(1)).toBe("1");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
    expect(badgeText(1234)).toBe("99+");
  });
});

describe("NotificationBell", () => {
  it("shows no badge with zero unread", async () => {
    countAction.mockResolvedValue(snapshot(0));
    render(<NotificationBell />);

    await waitFor(() => expect(countAction).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/notifications",
    );
    expect(document.querySelector(".bell-badge")).toBeNull();
  });

  it("shows a badge with one unread", async () => {
    countAction.mockResolvedValue(snapshot(1));
    render(<NotificationBell />);

    expect(await screen.findByText("1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notifications, 1 unread" })).toBeInTheDocument();
  });

  it("shows a badge with multiple unread", async () => {
    countAction.mockResolvedValue(snapshot(7));
    render(<NotificationBell />);

    expect(await screen.findByText("7")).toBeInTheDocument();
  });

  it("shows 99 without capping", async () => {
    countAction.mockResolvedValue(snapshot(99));
    render(<NotificationBell />);

    expect(await screen.findByText("99")).toBeInTheDocument();
  });

  it("caps the badge at 99+ but keeps the real count in the label", async () => {
    countAction.mockResolvedValue(snapshot(1234));
    render(<NotificationBell />);

    expect(await screen.findByText("99+")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notifications, 1234 unread" })).toBeInTheDocument();
  });

  it("refreshes when a realtime notification arrives", async () => {
    countAction.mockResolvedValueOnce(snapshot(2)).mockResolvedValue(snapshot(3));
    render(<NotificationBell />);

    expect(await screen.findByText("2")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("oblee:notification"));
    });

    expect(await screen.findByText("3")).toBeInTheDocument();
  });

  it("decreases when one notification is marked read", async () => {
    countAction.mockResolvedValueOnce(snapshot(3)).mockResolvedValue(snapshot(2));
    render(<NotificationBell />);

    expect(await screen.findByText("3")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("oblee:notification-read"));
    });

    expect(await screen.findByText("2")).toBeInTheDocument();
  });

  it("clears when notifications are marked read in bulk", async () => {
    countAction.mockResolvedValueOnce(snapshot(5)).mockResolvedValue(snapshot(0));
    render(<NotificationBell />);

    expect(await screen.findByText("5")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("oblee:notification-read"));
    });

    await waitFor(() => expect(screen.queryByText("5")).toBeNull());
    expect(document.querySelector(".bell-badge")).toBeNull();
  });

  it("clears the badge when the viewer signs out", async () => {
    countAction.mockResolvedValueOnce(snapshot(3, "u1")).mockResolvedValue(snapshot(0, null));
    render(<NotificationBell />);

    expect(await screen.findByText("3")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(screen.queryByText("3")).toBeNull());
    expect(screen.getByRole("link", { name: "Notifications" })).toBeInTheDocument();
  });

  it("replaces the count instead of inheriting it when the viewer changes", async () => {
    countAction.mockResolvedValueOnce(snapshot(3, "u1")).mockResolvedValue(snapshot(5, "u2"));
    render(<NotificationBell />);

    expect(await screen.findByText("3")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(await screen.findByText("5")).toBeInTheDocument();
    expect(screen.queryByText("3")).toBeNull();
    expect(screen.queryByText("8")).toBeNull();
  });

  it("does not increment on duplicate realtime events", async () => {
    countAction.mockResolvedValue(snapshot(2));
    render(<NotificationBell />);

    expect(await screen.findByText("2")).toBeInTheDocument();

    await act(async () => {
      for (let index = 0; index < 5; index += 1) {
        window.dispatchEvent(new Event("oblee:notification"));
      }
    });

    await waitFor(() => expect(countAction.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.queryByText("7")).toBeNull();
  });

  it("coalesces a burst into one extra refetch", async () => {
    const first = deferred<Snapshot>();
    countAction.mockReturnValueOnce(first.promise).mockResolvedValue(snapshot(2));

    render(<NotificationBell />);
    await waitFor(() => expect(countAction).toHaveBeenCalledTimes(1));

    act(() => {
      window.dispatchEvent(new Event("oblee:notification"));
      window.dispatchEvent(new Event("oblee:notification"));
      window.dispatchEvent(new Event("oblee:notification"));
    });

    expect(countAction).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve(snapshot(2));
    });

    await waitFor(() => expect(countAction).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("2")).toBeInTheDocument();
  });

  it("refetches after a realtime reconnection", async () => {
    countAction.mockResolvedValueOnce(snapshot(4)).mockResolvedValue(snapshot(1));
    render(<NotificationBell />);

    expect(await screen.findByText("4")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    expect(await screen.findByText("1")).toBeInTheDocument();
  });

  it("keeps the last known count when a fetch fails, then recovers", async () => {
    countAction.mockResolvedValueOnce(snapshot(4)).mockRejectedValueOnce(new Error("offline"));
    render(<NotificationBell />);

    expect(await screen.findByText("4")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("oblee:notification"));
    });

    await waitFor(() => expect(countAction).toHaveBeenCalledTimes(2));
    expect(screen.getByText("4")).toBeInTheDocument();

    countAction.mockResolvedValue(snapshot(0));
    act(() => {
      window.dispatchEvent(new Event("oblee:notification-read"));
    });

    await waitFor(() => expect(screen.queryByText("4")).toBeNull());
    expect(document.querySelector(".bell-badge")).toBeNull();
  });
});
