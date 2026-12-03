import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationList } from "@/components/notifications/NotificationList";
import type { AppNotification } from "@/lib/types/domain";

const markOne = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
const markAll = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));

vi.mock("@/lib/actions/notifications", () => ({
  markNotificationReadAction: markOne,
  markAllNotificationsReadAction: markAll,
}));

const base: AppNotification = {
  id: "n1",
  kind: "reminder_day_before",
  title: "Tomorrow: Rooftop Party",
  body: "Reminder: Rooftop Party at 7:30 PM · Eko Hotel, Lagos",
  eventId: "e1",
  eventTitle: "Rooftop Party",
  eventHref: "/events/e1",
  createdAt: "2027-06-19T18:00:00.000Z",
  readAt: null,
};

const items: AppNotification[] = [
  base,
  {
    ...base,
    id: "n2",
    kind: "event_cancelled",
    title: "Event cancelled",
    body: "Rooftop Party on Sun 20 Jun 2027 has been cancelled by the organiser.",
    eventHref: null,
    readAt: "2027-06-19T19:00:00.000Z",
  },
];

beforeEach(() => {
  markOne.mockClear();
  markAll.mockClear();
});

afterEach(cleanup);

describe("NotificationList", () => {
  it("shows the unread count and both notifications", () => {
    render(<NotificationList initial={items} />);

    expect(screen.getByText("1 unread")).toBeInTheDocument();
    expect(screen.getByText("Tomorrow: Rooftop Party")).toBeInTheDocument();
    expect(screen.getByText("Event cancelled")).toBeInTheDocument();
  });

  it("links to the event only when the viewer may open it", () => {
    render(<NotificationList initial={items} />);

    expect(screen.getByRole("link", { name: "Open event" })).toHaveAttribute("href", "/events/e1");
    expect(screen.getByText("Event unavailable")).toBeInTheDocument();
  });

  it("marks one notification as read", async () => {
    const user = userEvent.setup();
    render(<NotificationList initial={items} />);

    await user.click(screen.getByRole("button", { name: "Mark as read" }));

    expect(markOne).toHaveBeenCalledWith("n1");
    await waitFor(() => expect(screen.getByText("All caught up")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Mark as read" })).toBeNull();
  });

  it("marks every notification as read", async () => {
    const user = userEvent.setup();
    render(<NotificationList initial={items} />);

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));

    expect(markAll).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText("All caught up")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
  });

  it("shows an empty state with a way to find events", () => {
    render(<NotificationList initial={[]} />);

    expect(screen.getByText("No notifications yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Explore events" })).toHaveAttribute("href", "/explore");
  });
});
