import { describe, expect, it } from "vitest";
import { notificationSettingsSchema } from "@/lib/validation/notifications";

const valid = {
  allEnabled: true,
  savedEventsEnabled: true,
  reminderDayBeforeTime: "19:00",
  reminderEventDayTime: "08:00",
  timezone: "Africa/Lagos",
  categories: ["party", "music"],
};

describe("notification settings validation", () => {
  it("accepts the defaults", () => {
    expect(notificationSettingsSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts midnight and the last minute of the day", () => {
    expect(
      notificationSettingsSchema.safeParse({
        ...valid,
        reminderDayBeforeTime: "00:00",
        reminderEventDayTime: "23:59",
      }).success,
    ).toBe(true);
  });

  it.each(["7pm", "24:00", "19:60", "19:0", ""])("rejects the time %s", (time) => {
    const result = notificationSettingsSchema.safeParse({ ...valid, reminderDayBeforeTime: time });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid time zone", () => {
    const result = notificationSettingsSchema.safeParse({ ...valid, timezone: "Not/AZone" });
    expect(result.success).toBe(false);
  });

  it("rejects an unknown category", () => {
    const result = notificationSettingsSchema.safeParse({ ...valid, categories: ["party", "brunch"] });
    expect(result.success).toBe(false);
  });

  it("rejects more categories than exist", () => {
    const result = notificationSettingsSchema.safeParse({
      ...valid,
      categories: ["party", "music", "church", "carnival", "festival", "food", "free_entry", "ladies_free", "party"],
    });
    expect(result.success).toBe(false);
  });
});
