import "server-only";

import { sendNotification, setVapidDetails, type PushSubscription as WebPushSubscription } from "web-push";
import { isAllowedPushEndpoint } from "@/lib/push/endpoint";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import {
  buildPushPayload,
  classifyPushFailure,
  shouldPushNotification,
  type PushPayload,
} from "@/lib/notifications/delivery";
import type { NotificationKind } from "@/lib/types/database";

const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
const subject = (process.env.VAPID_SUBJECT ?? "mailto:notifications@oblee.app").trim();

export const isPushConfigured = Boolean(publicKey && privateKey);

let configured = false;

function configurePush(): void {
  if (!isPushConfigured) throw new Error("Web Push is not configured.");
  if (configured) return;
  setVapidDetails(subject, publicKey, privateKey);
  configured = true;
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
  return {
    delivered: outcomes.filter((outcome) => outcome.ok).length,
    failed,
    removed,
  };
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

export async function dispatchAndSendPush(limit = 200): Promise<PushDispatchSummary> {
  const admin = createSupabaseAdminClient();

  const { data: dispatched, error: dispatchError } = await admin.rpc("dispatch_due_notifications", {
    p_limit: limit,
  });
  if (dispatchError) throw new Error(`dispatch_due_notifications: ${dispatchError.message}`);

  if (!isPushConfigured) {
    return {
      configured: false,
      dispatched: typeof dispatched === "number" ? dispatched : 0,
      claimed: 0,
      pushed: 0,
      failed: 0,
      removed: 0,
    };
  }

  const { data: claimedData, error: claimError } = await admin.rpc("claim_pending_notifications", {
    p_limit: limit,
  });
  if (claimError) throw new Error(`claim_pending_notifications: ${claimError.message}`);

  const claimed = (claimedData ?? []) as ClaimedNotification[];
  if (claimed.length === 0) {
    return {
      configured: true,
      dispatched: typeof dispatched === "number" ? dispatched : 0,
      claimed: 0,
      pushed: 0,
      failed: 0,
      removed: 0,
    };
  }

  const userIds = [...new Set(claimed.map((notification) => notification.user_id))];
  const eventIds = [
    ...new Set(
      claimed
        .filter((notification) => notification.kind.startsWith("reminder_") && notification.event_id)
        .map((notification) => notification.event_id as string),
    ),
  ];

  const [preferencesResult, subscriptionsResult, eventsResult] = await Promise.all([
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
  ]);

  if (preferencesResult.error) throw new Error(`notification_preferences: ${preferencesResult.error.message}`);
  if (subscriptionsResult.error) throw new Error(`push_subscriptions: ${subscriptionsResult.error.message}`);
  if (eventsResult.error) throw new Error(`events: ${eventsResult.error.message}`);

  const preferences = new Map(
    ((preferencesResult.data ?? []) as PreferenceRow[]).map((row) => [row.user_id, row]),
  );
  const events = new Map(((eventsResult.data ?? []) as EventRow[]).map((row) => [row.id, row]));
  const subscriptions = (subscriptionsResult.data ?? []) as StoredPushSubscription[];
  const subscriptionsByUser = new Map<string, StoredPushSubscription[]>();
  for (const subscription of subscriptions) {
    const current = subscriptionsByUser.get(subscription.user_id) ?? [];
    current.push(subscription);
    subscriptionsByUser.set(subscription.user_id, current);
  }

  let pushed = 0;
  let failed = 0;
  let removed = 0;

  for (const notification of claimed) {
    const preference = preferences.get(notification.user_id);
    const event = notification.event_id ? events.get(notification.event_id) : null;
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
      await admin
        .from("notifications")
        .update({ push_sent_at: new Date().toISOString(), push_error: "preferences_off" })
        .eq("id", notification.id);
      continue;
    }

    const userSubscriptions = subscriptionsByUser.get(notification.user_id) ?? [];
    if (userSubscriptions.length === 0) {
      await admin
        .from("notifications")
        .update({ push_sent_at: new Date().toISOString(), push_error: "no_subscriptions" })
        .eq("id", notification.id);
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
      await admin
        .from("notifications")
        .update({ push_sent_at: new Date().toISOString(), push_error: null })
        .eq("id", notification.id);
    } else if (notification.push_attempts >= 5) {
      await admin
        .from("notifications")
        .update({
          push_sent_at: new Date().toISOString(),
          push_error: (outcomes[0]?.message ?? "Push failed.").slice(0, 500),
        })
        .eq("id", notification.id);
    } else {
      await admin
        .from("notifications")
        .update({
          push_claimed_at: null,
          push_error: (outcomes[0]?.message ?? "Push failed.").slice(0, 500),
        })
        .eq("id", notification.id);
    }
  }

  return {
    configured: true,
    dispatched: typeof dispatched === "number" ? dispatched : 0,
    claimed: claimed.length,
    pushed,
    failed,
    removed,
  };
}
