import type { NotificationKind } from "@/lib/types/database";

export interface CatchUpItem {
  id: string;
  createdAt: string;
  readAt: string | null;
}

export interface PushPreferences {
  allEnabled: boolean;
  savedEventsEnabled: boolean;
}

export interface PushEventState {
  status: string;
  startsAt: string;
}

export interface PushNotificationInput {
  id: string;
  title: string;
  body: string;
  kind: NotificationKind;
  eventId: string | null;
  readAt?: string | null;
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  notificationId: string;
  eventId: string | null;
  test?: boolean;
}

export const CATCH_UP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Reminders depend on a saved event; the other kinds do not. */
export function isReminderKind(kind: NotificationKind): boolean {
  return kind === "reminder_day_before" || kind === "reminder_event_day";
}

/** Newest unread notification that has not already been shown as a popup. */
export function pickCatchUpNotification<T extends CatchUpItem>(
  items: T[],
  seen: Set<string>,
  now: number = Date.now(),
  maxAgeMs: number = CATCH_UP_MAX_AGE_MS,
): T | null {
  const candidates = items
    .filter((item) => {
      if (item.readAt || seen.has(item.id)) return false;
      const created = new Date(item.createdAt).getTime();
      return Number.isFinite(created) && created >= now - maxAgeMs;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return candidates[0] ?? null;
}

/** The dispatcher already respects preferences; this guards queued push rows. */
export function shouldPushNotification(
  notification: Pick<PushNotificationInput, "kind" | "readAt">,
  preferences: PushPreferences | null | undefined,
  event: PushEventState | null | undefined,
  now: number = Date.now(),
): boolean {
  if (notification.readAt) return false;
  if (preferences && !preferences.allEnabled) return false;
  if (
    notification.kind !== "category_match" &&
    preferences &&
    !preferences.savedEventsEnabled
  ) {
    return false;
  }
  if (isReminderKind(notification.kind)) {
    if (!event) return false;
    if (event.status !== "published") return false;
    if (new Date(event.startsAt).getTime() <= now) return false;
  }
  return true;
}

export function buildPushPayload(notification: PushNotificationInput): PushPayload {
  return {
    title: notification.title,
    body: notification.body,
    tag: `oblee-${notification.id}`,
    url: "/notifications",
    notificationId: notification.id,
    eventId: notification.eventId,
  };
}

export interface PushFailure {
  expired: boolean;
  statusCode?: number;
  message: string;
}

export function classifyPushFailure(error: unknown): PushFailure {
  const candidate = error as { statusCode?: unknown; message?: unknown } | null;
  const statusCode =
    typeof candidate?.statusCode === "number" ? candidate.statusCode : undefined;
  const message =
    typeof candidate?.message === "string" && candidate.message
      ? candidate.message
      : String(error);
  return {
    expired: statusCode === 404 || statusCode === 410,
    statusCode,
    message: message.slice(0, 500),
  };
}
