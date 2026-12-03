import {
  DEFAULT_REMINDER_DAY_BEFORE,
  DEFAULT_REMINDER_EVENT_DAY,
  DEFAULT_TIMEZONE,
  isNotificationCategory,
  type NotificationCategory,
} from "@/lib/constants";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { normaliseTimezone } from "@/lib/utils/format";
import type { AppNotification, NotificationPreferences, Viewer } from "@/lib/types/domain";
import type { NotificationKind } from "@/lib/types/database";

const NOTIFICATION_LIMIT = 100;

interface EventJoin {
  id: string;
  status: string;
  visibility: string;
}

interface NotificationRow {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  event_id: string | null;
  event_title: string | null;
  created_at: string;
  read_at: string | null;
  events: EventJoin | EventJoin[] | null;
}

function eventJoin(row: NotificationRow): EventJoin | null {
  if (!row.events) return null;
  return Array.isArray(row.events) ? (row.events[0] ?? null) : row.events;
}

/** The link is only offered while RLS still lets the viewer read the event. */
function eventHref(row: NotificationRow): string | null {
  return row.event_id && eventJoin(row) ? `/events/${row.event_id}` : null;
}

function toNotification(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    eventId: row.event_id,
    eventTitle: row.event_title,
    eventHref: eventHref(row),
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

export async function listNotifications(viewer: Viewer): Promise<AppNotification[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, title, body, event_id, event_title, created_at, read_at, events(id, status, visibility)")
    .eq("user_id", viewer.id)
    .order("created_at", { ascending: false })
    .limit(NOTIFICATION_LIMIT);

  if (error) {
    console.error("listNotifications", error.message);
    throw new Error("Could not load your notifications.");
  }

  return ((data ?? []) as unknown as NotificationRow[]).map(toNotification);
}

export async function countUnreadNotifications(viewer: Viewer): Promise<number> {
  if (!isSupabaseConfigured) return 0;
  const supabase = await createSupabaseServerClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", viewer.id)
    .is("read_at", null);

  if (error) {
    console.error("countUnreadNotifications", error.message);
    return 0;
  }
  return count ?? 0;
}

function normaliseTime(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  return value.slice(0, 5);
}

export async function getNotificationPreferences(viewer: Viewer): Promise<NotificationPreferences> {
  const defaults: NotificationPreferences = {
    allEnabled: true,
    savedEventsEnabled: true,
    reminderDayBeforeTime: DEFAULT_REMINDER_DAY_BEFORE,
    reminderEventDayTime: DEFAULT_REMINDER_EVENT_DAY,
    timezone: DEFAULT_TIMEZONE,
    categories: [],
  };
  if (!isSupabaseConfigured) return defaults;

  const supabase = await createSupabaseServerClient();
  const [prefsResult, categoriesResult] = await Promise.all([
    supabase
      .from("notification_preferences")
      .select("all_enabled, saved_events_enabled, reminder_day_before_time, reminder_event_day_time, timezone")
      .eq("user_id", viewer.id)
      .maybeSingle(),
    supabase
      .from("notification_category_subscriptions")
      .select("category")
      .eq("user_id", viewer.id),
  ]);

  if (prefsResult.error) {
    console.error("getNotificationPreferences", prefsResult.error.message);
  }
  if (categoriesResult.error) {
    console.error("getNotificationCategories", categoriesResult.error.message);
  }

  const categories = (categoriesResult.data ?? [])
    .map((row) => row.category)
    .filter((value): value is NotificationCategory => isNotificationCategory(value));

  const prefs = prefsResult.data;
  if (!prefs) return { ...defaults, categories };

  return {
    allEnabled: prefs.all_enabled,
    savedEventsEnabled: prefs.saved_events_enabled,
    reminderDayBeforeTime: normaliseTime(prefs.reminder_day_before_time, defaults.reminderDayBeforeTime),
    reminderEventDayTime: normaliseTime(prefs.reminder_event_day_time, defaults.reminderEventDayTime),
    timezone: normaliseTimezone(prefs.timezone),
    categories,
  };
}
