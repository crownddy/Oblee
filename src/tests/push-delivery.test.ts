import { describe, expect, it } from "vitest";
import {
  buildPushPayload,
  classifyPushFailure,
  pickCatchUpNotification,
  shouldPushNotification,
} from "@/lib/notifications/delivery";

const now = Date.parse("2027-06-19T18:00:00.000Z");

describe("catch-up notification", () => {
  const items = [
    { id: "old", createdAt: "2027-06-18T18:00:00.000Z", readAt: null },
    { id: "new", createdAt: "2027-06-19T17:00:00.000Z", readAt: null },
    { id: "read", createdAt: "2027-06-19T17:30:00.000Z", readAt: "2027-06-19T17:31:00.000Z" },
  ];

  it("picks the newest unread notification", () => {
    expect(pickCatchUpNotification(items, new Set(), now)?.id).toBe("new");
  });

  it("ignores notifications already shown this session", () => {
    expect(pickCatchUpNotification(items, new Set(["new"]), now)?.id).toBe("old");
  });

  it("ignores old notifications so a first visit is not flooded", () => {
    expect(pickCatchUpNotification(items, new Set(["new"]), now, 60 * 60 * 1000)).toBeNull();
    expect(
      pickCatchUpNotification(items, new Set(["new", "old"]), now),
    ).toBeNull();
  });
});

describe("push eligibility", () => {
  const reminder = { kind: "reminder_day_before" as const, readAt: null };
  const event = { status: "published", startsAt: "2027-06-20T18:00:00.000Z" };

  it("pushes an unread reminder for a published future event", () => {
    expect(shouldPushNotification(reminder, { allEnabled: true, savedEventsEnabled: true }, event, now)).toBe(true);
  });

  it("does not push a read notification", () => {
    expect(
      shouldPushNotification(
        { ...reminder, readAt: "2027-06-19T18:00:00.000Z" },
        { allEnabled: true, savedEventsEnabled: true },
        event,
        now,
      ),
    ).toBe(false);
  });

  it("does not push when all notifications are off", () => {
    expect(shouldPushNotification(reminder, { allEnabled: false, savedEventsEnabled: true }, event, now)).toBe(false);
  });

  it("does not push saved-event reminders when saved-event alerts are off", () => {
    expect(shouldPushNotification(reminder, { allEnabled: true, savedEventsEnabled: false }, event, now)).toBe(false);
  });

  it("does not push a reminder for a cancelled or past event", () => {
    expect(
      shouldPushNotification(
        reminder,
        { allEnabled: true, savedEventsEnabled: true },
        { ...event, status: "archived" },
        now,
      ),
    ).toBe(false);
    expect(
      shouldPushNotification(
        reminder,
        { allEnabled: true, savedEventsEnabled: true },
        { ...event, startsAt: "2027-06-19T17:00:00.000Z" },
        now,
      ),
    ).toBe(false);
  });

  it("does not push a reminder whose event has disappeared", () => {
    expect(shouldPushNotification(reminder, { allEnabled: true, savedEventsEnabled: true }, null, now)).toBe(false);
  });
});

describe("push payload", () => {
  it("links to the in-app notification centre", () => {
    const payload = buildPushPayload({
      id: "n1",
      title: "Tomorrow: Rooftop Party",
      body: "Reminder",
      kind: "reminder_day_before",
      eventId: "e1",
    });
    expect(payload).toMatchObject({
      tag: "oblee-n1",
      url: "/notifications",
      notificationId: "n1",
      eventId: "e1",
    });
  });

  it("treats 404 and 410 as expired subscriptions", () => {
    expect(classifyPushFailure({ statusCode: 410, message: "Gone" })).toMatchObject({
      expired: true,
      statusCode: 410,
    });
    expect(classifyPushFailure({ statusCode: 500, message: "Server" })).toMatchObject({
      expired: false,
      statusCode: 500,
    });
  });
});

describe("reminder classification", () => {
  it("only treats the two reminder kinds as saved-event dependent", async () => {
    const { isReminderKind } = await import("@/lib/notifications/delivery");
    expect(isReminderKind("reminder_day_before")).toBe(true);
    expect(isReminderKind("reminder_event_day")).toBe(true);
    expect(isReminderKind("category_match")).toBe(false);
    expect(isReminderKind("event_updated")).toBe(false);
    expect(isReminderKind("event_cancelled")).toBe(false);
    expect(isReminderKind("event_archived")).toBe(false);
  });

  it("keeps category alerts independent of the saved-events switch", () => {
    expect(
      shouldPushNotification(
        { kind: "category_match", readAt: null },
        { allEnabled: true, savedEventsEnabled: false },
        null,
        now,
      ),
    ).toBe(true);
  });

  it("treats a server error as retryable, not expired", () => {
    expect(classifyPushFailure({ statusCode: 403, message: "Forbidden" })).toMatchObject({
      expired: false,
      statusCode: 403,
    });
    expect(classifyPushFailure({ statusCode: 429, message: "Slow down" })).toMatchObject({
      expired: false,
    });
  });

  it("caps the stored failure message", () => {
    const long = "x".repeat(900);
    expect(classifyPushFailure({ message: long }).message).toHaveLength(500);
  });
});

describe("push endpoint allowlist", () => {
  it("accepts the well-known browser push services", async () => {
    const { isAllowedPushEndpoint } = await import("@/lib/push/endpoint");
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=abc")).toBe(true);
  });

  it("rejects arbitrary and lookalike hosts", async () => {
    const { isAllowedPushEndpoint } = await import("@/lib/push/endpoint");
    expect(isAllowedPushEndpoint("https://evil.example.test/endpoint")).toBe(false);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com.evil.test/endpoint")).toBe(false);
    expect(isAllowedPushEndpoint("http://fcm.googleapis.com/endpoint")).toBe(false);
    expect(isAllowedPushEndpoint("not a url")).toBe(false);
  });
});
