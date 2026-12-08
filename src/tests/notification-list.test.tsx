import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationList } from "@/components/notifications/NotificationList";
import type { AppNotification } from "@/lib/types/domain";

const markOne = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
const markAll = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
const listAll = vi.hoisted(() =>
  vi.fn(async (): Promise<{ ok: true; notifications: AppNotification[] }> => ({
    ok: true,
    notifications: [],
  })),
);

vi.mock("@/lib/actions/notifications", () => ({
  markNotificationReadAction: markOne,
  markAllNotificationsReadAction: markAll,
  listNotificationsAction: listAll,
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

const categoryAlert: AppNotification = {
  id: "n3",
  kind: "category_match",
  title: "New event: Afrobeats Night",
  body: "Afrobeats Night in Abuja on Sat 03 Jul 2027 matches your notification interests (Music and concerts).",
  eventId: "e9",
  eventTitle: "Afrobeats Night",
  eventHref: "/events/e9",
  eventCategory: "music",
  eventImageUrl: "https://img.example/afrobeats.jpg",
  eventColorFrom: "#8b5cf6",
  eventColorTo: "#ec4899",
  createdAt: "2027-07-01T10:00:00.000Z",
  readAt: null,
};

beforeEach(() => {
  markOne.mockClear();
  markAll.mockClear();
  listAll.mockClear();
  listAll.mockResolvedValue({ ok: true, notifications: [] });
});

afterEach(cleanup);

describe("NotificationList", () => {
  it("shows the unread count and both notifications", () => {
    render(<NotificationList initial={items} timezone="Africa/Lagos" />);

    expect(screen.getByText("1 unread")).toBeInTheDocument();
    expect(screen.getByText("Tomorrow: Rooftop Party")).toBeInTheDocument();
    expect(screen.getByText("Event cancelled")).toBeInTheDocument();
  });

  it("links to the event only when the viewer may open it", () => {
    render(<NotificationList initial={items} timezone="Africa/Lagos" />);

    expect(screen.getByRole("link", { name: "Open event" })).toHaveAttribute("href", "/events/e1");
    expect(screen.getByText("Event unavailable")).toBeInTheDocument();
  });

  it("marks one notification as read", async () => {
    const user = userEvent.setup();
    render(<NotificationList initial={items} timezone="Africa/Lagos" />);

    await user.click(screen.getByRole("button", { name: "Mark as read" }));

    expect(markOne).toHaveBeenCalledWith("n1");
    await waitFor(() => expect(screen.getByText("All caught up")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Mark as read" })).toBeNull();
  });

  it("marks every notification as read", async () => {
    const user = userEvent.setup();
    render(<NotificationList initial={items} timezone="Africa/Lagos" />);

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));

    expect(markAll).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText("All caught up")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
  });

  it("refreshes when a new notification arrives", async () => {
    listAll.mockResolvedValueOnce({
      ok: true,
      notifications: [{ ...base, id: "n3", title: "New event reminder" }],
    });
    render(<NotificationList initial={items} timezone="Africa/Lagos" />);

    act(() => {
      window.dispatchEvent(new Event("oblee:notification"));
    });

    expect(await screen.findByText("New event reminder")).toBeInTheDocument();
  });

  it("shows a category alert with its cover, category and View event action", () => {
    const { container } = render(<NotificationList initial={[categoryAlert]} timezone="Africa/Lagos" />);

    expect(screen.getByText("New event: Afrobeats Night")).toBeInTheDocument();
    expect(screen.getByText("Music")).toBeInTheDocument();
    expect(screen.getByText(/^Published /)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View event" })).toHaveAttribute("href", "/events/e9");

    const thumb = container.querySelector(".nthumb");
    expect(thumb?.getAttribute("style")).toContain("afrobeats.jpg");
  });

  it("uses the Oblee mark when a category alert has no event image", () => {
    const { container } = render(
      <NotificationList
        initial={[{ ...categoryAlert, id: "n4", eventImageUrl: null }]}
        timezone="Africa/Lagos"
      />,
    );

    expect(container.querySelector(".nthumb img")).toHaveAttribute("src", "/brand/icons/icon-192.png");
  });

  it("keeps reminder rows free of a cover", () => {
    const { container } = render(<NotificationList initial={items} timezone="Africa/Lagos" />);

    expect(container.querySelector(".nthumb")).toBeNull();
    expect(screen.getByRole("link", { name: "Open event" })).toBeInTheDocument();
  });

  it("shows an empty state with a way to find events", () => {
    render(<NotificationList initial={[]} timezone="Africa/Lagos" />);

    expect(screen.getByText("No notifications yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Explore events" })).toHaveAttribute("href", "/explore");
  });
});
