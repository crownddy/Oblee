import { z } from "zod";
import { isNotificationCategory } from "@/lib/constants";

const reminderTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid reminder time.");

export const notificationSettingsSchema = z.object({
  allEnabled: z.boolean(),
  savedEventsEnabled: z.boolean(),
  reminderDayBeforeTime: reminderTime,
  reminderEventDayTime: reminderTime,
  categories: z.array(z.string().refine(isNotificationCategory)).max(8),
});

export type NotificationSettingsInput = z.infer<typeof notificationSettingsSchema>;
