import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = vi.hoisted(() => ({ id: "u1", email: "ade@oblee.test", profile: null }));
vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => viewer),
  getViewer: vi.fn(async () => viewer),
}));

vi.mock("@/lib/supabase/config", () => ({
  isSupabaseConfigured: true,
  CONFIG_REQUIRED_MESSAGE: "Connect Supabase to go live.",
}));

const client = vi.hoisted(() => ({
  rpc: vi.fn(async (): Promise<{ error: { message: string } | null }> => ({
    error: null,
  })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => client),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const unread = vi.hoisted(() => vi.fn(async () => 5));
vi.mock("@/lib/services/notifications", () => ({ countUnreadNotifications: unread }));

const session = await import("@/lib/auth/session");
const { revalidatePath } = await import("next/cache");
const {
  saveNotificationPreferencesAction,
  markNotificationReadAction,
  markAllNotificationsReadAction,
  getUnreadNotificationCountAction,
} = await import("@/lib/actions/notifications");

const input = {
  allEnabled: true,
  savedEventsEnabled: false,
  reminderDayBeforeTime: "19:30",
  reminderEventDayTime: "08:15",
  timezone: "Africa/Lagos",
  categories: ["party", "church"] as const,
};

beforeEach(() => {
  client.rpc.mockReset();
  client.rpc.mockResolvedValue({ error: null });
  vi.mocked(revalidatePath).mockClear();
  unread.mockClear();
});

describe("notification actions", () => {
  it("maps the camelCase form to the SQL payload", async () => {
    const result = await saveNotificationPreferencesAction({ ...input, categories: [...input.categories] });

    expect(result).toEqual({ ok: true, message: "Notification settings saved." });
    expect(client.rpc).toHaveBeenCalledWith("set_notification_preferences", {
      payload: {
        all_enabled: true,
        saved_events_enabled: false,
        reminder_day_before_time: "19:30",
        reminder_event_day_time: "08:15",
        timezone: "Africa/Lagos",
        categories: ["party", "church"],
      },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/settings");
    expect(revalidatePath).toHaveBeenCalledWith("/notifications");
  });

  it("rejects a bad reminder time before calling the database", async () => {
    const result = await saveNotificationPreferencesAction({
      ...input,
      categories: [...input.categories],
      reminderDayBeforeTime: "7pm",
    });

    expect(result.ok).toBe(false);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("reports a database failure without leaking it", async () => {
    client.rpc.mockResolvedValueOnce({ error: { message: "permission denied for function" } });

    const result = await saveNotificationPreferencesAction({ ...input, categories: [...input.categories] });

    expect(result).toEqual({ ok: false, error: "We could not save your notification settings." });
  });

  it("refuses a notification id that is not a uuid", async () => {
    const result = await markNotificationReadAction("not-a-uuid");

    expect(result.ok).toBe(false);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("marks one notification as read through the function", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const result = await markNotificationReadAction(id);

    expect(result).toEqual({ ok: true });
    expect(client.rpc).toHaveBeenCalledWith("mark_notification_read", { p_notification_id: id });
    expect(revalidatePath).toHaveBeenCalledWith("/notifications");
  });

  it("marks all notifications as read through the function", async () => {
    const result = await markAllNotificationsReadAction();

    expect(result).toEqual({ ok: true });
    expect(client.rpc).toHaveBeenCalledWith("mark_all_notifications_read");
  });

  it("returns the unread count and the viewer it belongs to", async () => {
    expect(await getUnreadNotificationCountAction()).toEqual({ count: 5, userId: "u1" });
  });

  it("returns a signed-out snapshot with no viewer", async () => {
    vi.mocked(session.getViewer).mockResolvedValueOnce(null);
    expect(await getUnreadNotificationCountAction()).toEqual({ count: 0, userId: null });
  });
});
