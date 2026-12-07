import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }));

const resolveImages = vi.hoisted(() =>
  vi.fn(async (values: Array<string | null | undefined>) => {
    const map = new Map<string, string | null>();
    for (const value of values) if (value) map.set(value, `signed:${value}`);
    return map;
  }),
);
vi.mock("@/lib/services/storage", () => ({ resolveEventImages: resolveImages }));

const client = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => client),
}));

const viewer = { id: "u1", email: "ade@oblee.test", profile: null };

beforeEach(() => {
  client.from.mockReset();
  resolveImages.mockClear();
});

describe("notification service", () => {
  it("maps notifications and only links events the viewer can read", async () => {
    const rows = [
      {
        id: "n1",
        kind: "reminder_day_before",
        title: "Tomorrow: Rooftop Party",
        body: "Reminder: Rooftop Party at 7:30 PM",
        event_id: "e1",
        event_title: "Rooftop Party",
        created_at: "2027-06-19T18:00:00.000Z",
        read_at: null,
        events: {
          id: "e1",
          status: "published",
          visibility: "public",
          hero_image_url: "u1/party.jpg",
          category: "party",
          color_from: "#6a47f5",
          color_to: "#ff4fa3",
        },
      },
      {
        id: "n2",
        kind: "event_cancelled",
        title: "Event cancelled",
        body: "Rooftop Party has been cancelled.",
        event_id: "e2",
        event_title: "Rooftop Party",
        created_at: "2027-06-19T19:00:00.000Z",
        read_at: "2027-06-19T19:05:00.000Z",
        events: null,
      },
    ];
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: rows, error: null })),
    };
    client.from.mockReturnValue(builder);

    const { listNotifications } = await import("@/lib/services/notifications");
    const result = await listNotifications(viewer);

    expect(client.from).toHaveBeenCalledWith("notifications");
    expect(builder.eq).toHaveBeenCalledWith("user_id", "u1");
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: "n1",
      eventHref: "/events/e1",
      readAt: null,
      eventTitle: "Rooftop Party",
    });
    expect(result[1]).toMatchObject({ id: "n2", eventHref: null, readAt: "2027-06-19T19:05:00.000Z" });
    // Reminders do not render a cover, so their image is never signed.
    expect(resolveImages).toHaveBeenCalledWith([null, null]);
  });

  it("resolves the cover and category for a category alert", async () => {
    const rows = [
      {
        id: "n3",
        kind: "category_match",
        title: "New event: Afrobeats Night",
        body: "Afrobeats Night in Abuja matches your notification interests (Music and concerts).",
        event_id: "e9",
        event_title: "Afrobeats Night",
        created_at: "2027-07-01T10:00:00.000Z",
        read_at: null,
        events: {
          id: "e9",
          status: "published",
          visibility: "public",
          hero_image_url: "u1/afrobeats.jpg",
          category: "music",
          color_from: "#8b5cf6",
          color_to: "#ec4899",
        },
      },
    ];
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => ({ data: rows, error: null })),
    };
    client.from.mockReturnValue(builder);

    const { listNotifications } = await import("@/lib/services/notifications");
    const [notification] = await listNotifications(viewer);

    expect(resolveImages).toHaveBeenCalledWith(["u1/afrobeats.jpg"]);
    expect(notification).toMatchObject({
      kind: "category_match",
      eventHref: "/events/e9",
      eventCategory: "music",
      eventImageUrl: "signed:u1/afrobeats.jpg",
      eventColorFrom: "#8b5cf6",
      eventColorTo: "#ec4899",
    });
  });

  it("counts unread notifications", async () => {
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn(async () => ({ count: 4, error: null })),
    };
    client.from.mockReturnValue(builder);

    const { countUnreadNotifications } = await import("@/lib/services/notifications");
    expect(await countUnreadNotifications(viewer)).toBe(4);
    expect(builder.is).toHaveBeenCalledWith("read_at", null);
  });

  it("maps preferences and ignores unknown categories", async () => {
    const prefsBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({
        data: {
          all_enabled: false,
          saved_events_enabled: true,
          reminder_day_before_time: "06:15:00",
          reminder_event_day_time: "21:45:00",
          timezone: "Africa/Lagos",
        },
        error: null,
      })),
    };
    const categoriesBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn(async () => ({
        data: [{ category: "party" }, { category: "nonsense" }],
        error: null,
      })),
    };
    client.from.mockImplementation((table: string) =>
      table === "notification_preferences" ? prefsBuilder : categoriesBuilder,
    );

    const { getNotificationPreferences } = await import("@/lib/services/notifications");
    expect(await getNotificationPreferences(viewer)).toEqual({
      allEnabled: false,
      savedEventsEnabled: true,
      reminderDayBeforeTime: "06:15",
      reminderEventDayTime: "21:45",
      timezone: "Africa/Lagos",
      categories: ["party"],
    });
  });

  it("falls back to the defaults when no preference row exists", async () => {
    const prefsBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    };
    const categoriesBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn(async () => ({ data: [], error: null })),
    };
    client.from.mockImplementation((table: string) =>
      table === "notification_preferences" ? prefsBuilder : categoriesBuilder,
    );

    const { getNotificationPreferences } = await import("@/lib/services/notifications");
    expect(await getNotificationPreferences(viewer)).toEqual({
      allEnabled: true,
      savedEventsEnabled: true,
      reminderDayBeforeTime: "19:00",
      reminderEventDayTime: "08:00",
      timezone: "Africa/Lagos",
      categories: [],
    });
  });
});
