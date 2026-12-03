import "server-only";

import { sendNotification, setVapidDetails, type PushSubscription as WebPushSubscription } from "web-push";
import { isAllowedPushEndpoint } from "@/lib/push/endpoint";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import {
  buildPushPayload,
  classifyPushFailure,
  isReminderKind,
  shouldPushNotification,
  type PushPayload,
} from "@/lib/notifications/delivery";
import type { NotificationKind } from "@/lib/types/database";

const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
const subject = (process.env.VAPID_SUBJECT ?? "").trim();

export const isPushConfigured = Boolean(publicKey && privateKey);

export interface PushConfiguration {
  publicKeyPresent: boolean;
  privateKeyPresent: boolean;
  subjectPresent: boolean;
  configured: boolean;
}

/** Booleans only: logs and diagnostics must never carry key material. */
export function pushConfiguration(): PushConfiguration {
  return {
    publicKeyPresent: publicKey.length > 20,
    privateKeyPresent: privateKey.length > 20,
    subjectPresent: subject.length > 0,
    configured: isPushConfigured,
  };
}

let configured = false;

function configurePush(): void {
  if (!isPushConfigured) throw new Error("Web Push is not configured.");
  if (configured) return;
  setVapidDetails(subject || "mailto:notifications@oblee.app", publicKey, privateKey);
  configured = true;
}

/** Step logging with counts only; no endpoints, keys or notification bodies. */
function logStep(step: string, detail: Record<string, unknown> = {}): void {
  console.info(`[notifications] ${step} ${JSON.stringify(detail)}`);
}

export type DispatchFailureCode = "migrations_missing" | "database_error";

export class NotificationDispatchError extends Error {
  constructor(
    readonly code: DispatchFailureCode,
    message: string,
  ) {
    super(message);
    this.name = "NotificationDispatchError";
  }
}

/** PostgREST and Postgres both report a missing object with these codes. */
function isMissingSchemaObject(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "PGRST205") return true;
  if (error.code === "42883" || error.code === "42P01") return true;
  return /could not find the (function|table)|does not exist/i.test(error.message ?? "");
}

export interface StoredPushSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failure_count: number;
}

export interface PushSendOutcome {
  subscriptionId: string;
  ok: boolean;
  expired: boolean;
  statusCode?: number;
  message?: string;
}

export interface PushDispatchSummary {
  configured: boolean;
  dispatched: number;
  claimed: number;
  pushed: number;
  failed: number;
  removed: number;
  skipped: number;
  durationMs: number;
}

export function toWebPushSubscription(row: StoredPushSubscription): WebPushSubscription {
  return {
    endpoint: row.endpoint,
    keys: { p256dh: row.p256dh, auth: row.auth },
  };
}

export async function sendPushToSubscriptions(
  subscriptions: StoredPushSubscription[],
  payload: PushPayload,
): Promise<PushSendOutcome[]> {
  configurePush();
  const body = JSON.stringify(payload);

  return Promise.all(
    subscriptions.map(async (subscription) => {
      if (!isAllowedPushEndpoint(subscription.endpoint)) {
        return {
          subscriptionId: subscription.id,
          ok: false,
          expired: true,
          message: "Push endpoint is not a supported browser push service.",
        };
      }

      try {
        const result = await sendNotification(toWebPushSubscription(subscription), body, {
          TTL: 60 * 60,
          urgency: "high",
        });
        return { subscriptionId: subscription.id, ok: true, expired: false, statusCode: result.statusCode };
      } catch (error) {
        const failure = classifyPushFailure(error);
        return {
          subscriptionId: subscription.id,
          ok: false,
          expired: failure.expired,
          statusCode: failure.statusCode,
          message: failure.message,
        };
      }
    }),
  );
}

async function recordPushOutcomes(
  subscriptions: StoredPushSubscription[],
  outcomes: PushSendOutcome[],
): Promise<{ failed: number; removed: number }> {
  const admin = createSupabaseAdminClient();
  const byId = new Map(subscriptions.map((subscription) => [subscription.id, subscription]));
  let failed = 0;
  let removed = 0;

  await Promise.all(
    outcomes.map(async (outcome) => {
      const subscription = byId.get(outcome.subscriptionId);
      if (!subscription) return;

      if (outcome.expired) {
        removed += 1;
        await admin.from("push_subscriptions").delete().eq("id", outcome.subscriptionId);
        return;
      }

      if (outcome.ok) {
        await admin
          .from("push_subscriptions")
          .update({
            last_success_at: new Date().toISOString(),
            last_error: null,
            failure_count: 0,
          })
          .eq("id", outcome.subscriptionId);
        return;
      }

      failed += 1;
      await admin
        .from("push_subscriptions")
        .update({
          last_error: (outcome.message ?? "Push failed.").slice(0, 500),
          failure_count: subscription.failure_count + 1,
        })
        .eq("id", outcome.subscriptionId);
    }),
  );

  return { failed, removed };
}

export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ delivered: number; failed: number; removed: number; error?: string }> {
  if (!isPushConfigured) {
    return { delivered: 0, failed: 0, removed: 0, error: "Browser push is not configured on this deployment." };
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth, failure_count")
    .eq("user_id", userId);

  if (error) {
    console.error("sendPushToUser", error.message);
    return { delivered: 0, failed: 0, removed: 0, error: "Could not load this browser's subscription." };
  }

  const subscriptions = (data ?? []) as StoredPushSubscription[];
  if (subscriptions.length === 0) {
    return {
      delivered: 0,
      failed: 0,
      removed: 0,
      error: "Enable browser alerts on this device first.",
    };
  }

  const outcomes = await sendPushToSubscriptions(subscriptions, payload);
  const { failed, removed } = await recordPushOutcomes(subscriptions, outcomes);
  const delivered = outcomes.filter((outcome) => outcome.ok).length;
  logStep("test_push", { subscriptions: subscriptions.length, delivered, failed, removed });
  return { delivered, failed, removed };
}

interface ClaimedNotification {
  id: string;
  user_id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  event_id: string | null;
  created_at: string;
  push_attempts: number;
}

interface PreferenceRow {
  user_id: string;
  all_enabled: boolean;
  saved_events_enabled: boolean;
}

interface EventRow {
  id: string;
  status: string;
  starts_at: string;
}

interface SavedEventRow {
  user_id: string;
  event_id: string;
}

function savedPair(userId: string, eventId: string): string {
  return `${userId}:${eventId}`;
}

export async function dispatchAndSendPush(limit = 200): Promise<PushDispatchSummary> {
  const startedAt = Date.now();
  const empty: PushDispatchSummary = {
    configured: isPushConfigured,
    dispatched: 0,
    claimed: 0,
    pushed: 0,
    failed: 0,
    removed: 0,
    skipped: 0,
    durationMs: 0,
  };

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    throw new NotificationDispatchError(
      "database_error",
      "SUPABASE_SERVICE_ROLE_KEY is not configured on this deployment.",
    );
  }

  const { data: dispatched, error: dispatchError } = await admin.rpc("dispatch_due_notifications", {
    p_limit: limit,
  });
  if (dispatchError) {
    if (isMissingSchemaObject(dispatchError)) {
      throw new NotificationDispatchError(
        "migrations_missing",
        "public.dispatch_due_notifications is missing; apply migrations 0016 to 0020.",
      );
    }
    throw new NotificationDispatchError("database_error", `dispatch_due_notifications: ${dispatchError.message}`);
  }

  const dispatchedCount = typeof dispatched === "number" ? dispatched : 0;
  logStep("dispatch_due", { dispatched: dispatchedCount, limit });

  if (!isPushConfigured) {
    logStep("push_skipped", { reason: "vapid_not_configured" });
    return { ...empty, dispatched: dispatchedCount, durationMs: Date.now() - startedAt };
  }

  const { data: claimedData, error: claimError } = await admin.rpc("claim_pending_notifications", {
    p_limit: limit,
  });
  if (claimError) {
    if (isMissingSchemaObject(claimError)) {
      throw new NotificationDispatchError(
        "migrations_missing",
        "public.claim_pending_notifications is missing; apply migration 0018.",
      );
    }
    throw new NotificationDispatchError("database_error", `claim_pending_notifications: ${claimError.message}`);
  }

  const claimed = (claimedData ?? []) as ClaimedNotification[];
  if (claimed.length === 0) {
    logStep("claim_empty", { dispatched: dispatchedCount });
    return { ...empty, dispatched: dispatchedCount, durationMs: Date.now() - startedAt };
  }

  const userIds = [...new Set(claimed.map((notification) => notification.user_id))];
  const reminderNotifications = claimed.filter(
    (notification) => isReminderKind(notification.kind) && notification.event_id,
  );
  const eventIds = [...new Set(reminderNotifications.map((notification) => notification.event_id as string))];

  const [preferencesResult, subscriptionsResult, eventsResult, savedResult] = await Promise.all([
    admin
      .from("notification_preferences")
      .select("user_id, all_enabled, saved_events_enabled")
      .in("user_id", userIds),
    admin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth, failure_count")
      .in("user_id", userIds),
    eventIds.length > 0
      ? admin.from("events").select("id, status, starts_at").in("id", eventIds)
      : Promise.resolve({ data: [], error: null }),
    reminderNotifications.length > 0
      ? admin.from("saved_events").select("user_id, event_id").in("user_id", userIds).in("event_id", eventIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (preferencesResult.error) {
    throw new NotificationDispatchError("database_error", `notification_preferences: ${preferencesResult.error.message}`);
  }
  if (subscriptionsResult.error) {
    if (isMissingSchemaObject(subscriptionsResult.error)) {
      throw new NotificationDispatchError(
        "migrations_missing",
        "public.push_subscriptions is missing; apply migration 0018.",
      );
    }
    throw new NotificationDispatchError("database_error", `push_subscriptions: ${subscriptionsResult.error.message}`);
  }
  if (eventsResult.error) {
    throw new NotificationDispatchError("database_error", `events: ${eventsResult.error.message}`);
  }
  if (savedResult.error) {
    throw new NotificationDispatchError("database_error", `saved_events: ${savedResult.error.message}`);
  }

  const preferences = new Map(
    ((preferencesResult.data ?? []) as PreferenceRow[]).map((row) => [row.user_id, row]),
  );
  const events = new Map(((eventsResult.data ?? []) as EventRow[]).map((row) => [row.id, row]));
  const subscriptions = (subscriptionsResult.data ?? []) as StoredPushSubscription[];
  const stillSaved = new Set(
    ((savedResult.data ?? []) as SavedEventRow[]).map((row) => savedPair(row.user_id, row.event_id)),
  );
  const subscriptionsByUser = new Map<string, StoredPushSubscription[]>();
  for (const subscription of subscriptions) {
    const current = subscriptionsByUser.get(subscription.user_id) ?? [];
    current.push(subscription);
    subscriptionsByUser.set(subscription.user_id, current);
  }

  let pushed = 0;
  let failed = 0;
  let removed = 0;
  let skipped = 0;

  const settle = async (id: string, patch: { push_error: string | null; push_sent_at?: string }) => {
    await admin.from("notifications").update(patch).eq("id", id);
  };

  for (const notification of claimed) {
    const preference = preferences.get(notification.user_id);
    const event = notification.event_id ? events.get(notification.event_id) : null;

    // The reminder may have outlived its save. The delete trigger runs first in
    // the normal path, but a claim can still race an unsave.
    if (
      isReminderKind(notification.kind) &&
      notification.event_id &&
      !stillSaved.has(savedPair(notification.user_id, notification.event_id))
    ) {
      skipped += 1;
      await settle(notification.id, { push_sent_at: new Date().toISOString(), push_error: "event_unsaved" });
      continue;
    }

    const allowed = shouldPushNotification(
      {
        kind: notification.kind,
        readAt: null,
      },
      preference
        ? { allEnabled: preference.all_enabled, savedEventsEnabled: preference.saved_events_enabled }
        : null,
      event ? { status: event.status, startsAt: event.starts_at } : null,
    );

    if (!allowed) {
      skipped += 1;
      await settle(notification.id, { push_sent_at: new Date().toISOString(), push_error: "preferences_off" });
      continue;
    }

    const userSubscriptions = subscriptionsByUser.get(notification.user_id) ?? [];
    if (userSubscriptions.length === 0) {
      skipped += 1;
      await settle(notification.id, { push_sent_at: new Date().toISOString(), push_error: "no_subscriptions" });
      continue;
    }

    const outcomes = await sendPushToSubscriptions(
      userSubscriptions,
      buildPushPayload({
        id: notification.id,
        title: notification.title,
        body: notification.body,
        kind: notification.kind,
        eventId: notification.event_id,
      }),
    );
    const recorded = await recordPushOutcomes(userSubscriptions, outcomes);
    failed += recorded.failed;
    removed += recorded.removed;

    const successes = outcomes.filter((outcome) => outcome.ok).length;
    if (successes > 0) {
      pushed += successes;
      await settle(notification.id, { push_sent_at: new Date().toISOString(), push_error: null });
    } else if (notification.push_attempts >= 5) {
      // The claim function caps attempts; stop retrying a dead device.
      await settle(notification.id, {
        push_sent_at: new Date().toISOString(),
        push_error: (outcomes[0]?.message ?? "Push failed.").slice(0, 500),
      });
    } else {
      // Release the lease so the next scheduler run retries a transient error.
      await admin
        .from("notifications")
        .update({
          push_claimed_at: null,
          push_error: (outcomes[0]?.message ?? "Push failed.").slice(0, 500),
        })
        .eq("id", notification.id);
    }
  }

  const summary: PushDispatchSummary = {
    configured: true,
    dispatched: dispatchedCount,
    claimed: claimed.length,
    pushed,
    failed,
    removed,
    skipped,
    durationMs: Date.now() - startedAt,
  };
  logStep("push_done", { ...summary });
  return summary;
}
