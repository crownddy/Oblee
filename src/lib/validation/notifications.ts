import { z } from "zod";
import { isNotificationCategory } from "@/lib/constants";
import { normaliseTimezone } from "@/lib/utils/format";

const reminderTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid reminder time.");

const timezone = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => normaliseTimezone(value) === value, "Choose a valid time zone.");

export const notificationSettingsSchema = z.object({
  allEnabled: z.boolean(),
  savedEventsEnabled: z.boolean(),
  reminderDayBeforeTime: reminderTime,
  reminderEventDayTime: reminderTime,
  timezone,
  categories: z.array(z.string().refine(isNotificationCategory)).max(8),
});

export type NotificationSettingsInput = z.infer<typeof notificationSettingsSchema>;
