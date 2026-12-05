"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer, requireUser } from "@/lib/auth/session";
import { CONFIG_REQUIRED_MESSAGE, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  countUnreadNotifications,
  listNotifications,
} from "@/lib/services/notifications";
import { notificationSettingsSchema, type NotificationSettingsInput } from "@/lib/validation/notifications";
import type { AppNotification } from "@/lib/types/domain";

export type NotificationActionResult = { ok: true; message?: string } | { ok: false; error: string };

export async function saveNotificationPreferencesAction(
  input: NotificationSettingsInput,
): Promise<NotificationActionResult> {
  await requireUser("/settings");
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const parsed = notificationSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your notification settings." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_notification_preferences", {
    payload: {
      all_enabled: parsed.data.allEnabled,
      saved_events_enabled: parsed.data.savedEventsEnabled,
      reminder_day_before_time: parsed.data.reminderDayBeforeTime,
      reminder_event_day_time: parsed.data.reminderEventDayTime,
      timezone: parsed.data.timezone,
      categories: parsed.data.categories,
    },
  });

  if (error) {
    console.error("set_notification_preferences", error.message);
    return { ok: false, error: "We could not save your notification settings." };
  }

  revalidatePath("/settings");
  revalidatePath("/notifications");
  return { ok: true, message: "Notification settings saved." };
}

export interface UnreadCountSnapshot {
  count: number;
  userId: string | null;
}

/**
 * The badge's only source of truth. The count is read for the viewer the server
 * resolved from the session, so a client can neither supply nor keep another
 * member's count.
 */
export async function getUnreadNotificationCountAction(): Promise<UnreadCountSnapshot> {
  const viewer = await getViewer();
  if (!viewer || !isSupabaseConfigured) return { count: 0, userId: null };
  return { count: await countUnreadNotifications(viewer), userId: viewer.id };
}

export type ListNotificationsResult =
  | { ok: true; notifications: AppNotification[] }
  | { ok: false; error: string };

export async function listNotificationsAction(): Promise<ListNotificationsResult> {
  const viewer = await getViewer();
  if (!viewer || !isSupabaseConfigured) {
    return { ok: false, error: "Sign in to load notifications." };
  }
  try {
    return { ok: true, notifications: await listNotifications(viewer) };
  } catch {
    return { ok: false, error: "Could not load your notifications." };
  }
}

/**
 * Materialises this member's due reminders without a service role. It is the
 * fallback that keeps reminders working when pg_cron and the external scheduler
 * are unavailable.
 */
export async function dispatchMyNotificationsAction(): Promise<number> {
  const viewer = await getViewer();
  if (!viewer || !isSupabaseConfigured) return 0;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("dispatch_my_due_notifications");
  if (error) {
    console.error("dispatch_my_due_notifications", error.message);
    return 0;
  }

  const dispatched = typeof data === "number" ? data : 0;
  if (dispatched > 0) {
    revalidatePath("/notifications");
  }
  return dispatched;
}

export async function markNotificationReadAction(notificationId: string): Promise<NotificationActionResult> {
  await requireUser("/notifications");
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const parsed = z.string().uuid().safeParse(notificationId);
  if (!parsed.success) return { ok: false, error: "That notification could not be found." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("mark_notification_read", { p_notification_id: parsed.data });
  if (error) {
    console.error("mark_notification_read", error.message);
    return { ok: false, error: "We could not update this notification." };
  }

  revalidatePath("/notifications");
  return { ok: true };
}

export async function markAllNotificationsReadAction(): Promise<NotificationActionResult> {
  await requireUser("/notifications");
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("mark_all_notifications_read");
  if (error) {
    console.error("mark_all_notifications_read", error.message);
    return { ok: false, error: "We could not update your notifications." };
  }

  revalidatePath("/notifications");
  return { ok: true };
}
