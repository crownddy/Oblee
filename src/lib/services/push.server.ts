import "server-only";

import { randomUUID } from "node:crypto";
import { sendNotification, setVapidDetails, type PushSubscription as WebPushSubscription } from "web-push";
import { isAllowedPushEndpoint } from "@/lib/push/endpoint";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { classifyPushFailure, type PushPayload } from "@/lib/notifications/delivery";
import {
  runPushDispatch,
  type ClaimedNotification,
  type DispatchContext,
  type DispatchEvent,
  type DispatchPreferences,
  type DispatchSubscription,
  type PushDispatchPort,
  type PushSendOutcome,
  type PushSettleOutcome,
  type PushSettleResult,
} from "@/lib/notifications/push-dispatch";

const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
const subject = (process.env.VAPID_SUBJECT ?? "").trim();

/**
 * A reservation is fenced by a lease that must outlive the platform's function
 * limit by a wide margin. 600s covers the default plans; raise it if the route
 * is ever given a longer maxDuration.
 */
const PUSH_LEASE_SECONDS = 600;
const PUSH_RELEASE_BACKOFF_SECONDS = 60;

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

/**
 * web-push applies this as a socket timeout: the request is destroyed and the
 * promise rejects. It bounds inactivity, not total duration, so the lease margin
 * must still exceed the platform's function limit.
 */
function providerTimeoutMs(): number {
  const parsed = Number.parseInt(process.env.PUSH_PROVIDER_TIMEOUT_MS ?? "", 10);
  if (!Number.isFinite(parsed)) return 10_000;
  return Math.min(Math.max(parsed, 1_000), 30_000);
}

/** A timeout means the provider may already have accepted the push. */
export function isProviderTimeout(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /socket timeout|timed? ?out|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(message);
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

export type { PushSendOutcome } from "@/lib/notifications/push-dispatch";

export interface PushDispatchSummary {
  configured: boolean;
  dispatched: number;
  claimed: number;
  pushed: number;
  failed: number;
  removed: number;
  skipped: number;
  settleErrors: number;
  leaseLost: number;
  rowErrors: number;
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
  const timeout = providerTimeoutMs();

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
          timeout,
        });
        return { subscriptionId: subscription.id, ok: true, expired: false, statusCode: result.statusCode };
      } catch (error) {
        const failure = classifyPushFailure(error);
        return {
          subscriptionId: subscription.id,
          ok: false,
          expired: failure.expired,
          uncertain: isProviderTimeout(error),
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

      // Scope every write to the owning member as well as the row id.
      if (outcome.expired) {
        const { error } = await admin
          .from("push_subscriptions")
          .delete()
          .eq("id", subscription.id)
          .eq("user_id", subscription.user_id);
        if (error) {
          logStep("subscription_delete_failed", { id: subscription.id, message: error.message });
          return;
        }
        removed += 1;
        return;
      }

      if (outcome.ok) {
        const { error } = await admin
          .from("push_subscriptions")
          .update({
            last_success_at: new Date().toISOString(),
            last_error: null,
            failure_count: 0,
          })
          .eq("id", subscription.id)
          .eq("user_id", subscription.user_id);
        if (error) logStep("subscription_update_failed", { id: subscription.id, message: error.message });
        return;
      }

      failed += 1;
      const { error } = await admin
        .from("push_subscriptions")
        .update({
          last_error: (outcome.message ?? "Push failed.").slice(0, 500),
          failure_count: subscription.failure_count + 1,
        })
        .eq("id", subscription.id)
        .eq("user_id", subscription.user_id);
      if (error) logStep("subscription_update_failed", { id: subscription.id, message: error.message });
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

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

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

function createSupabasePushPort(admin: AdminClient): PushDispatchPort {
  return {
    async claim(limit, leaseId, leaseSeconds) {
      const { data, error } = await admin.rpc("claim_pending_notifications_v2", {
        p_limit: limit,
        p_lease_id: leaseId,
        p_lease_seconds: leaseSeconds,
      });
      if (error) {
        if (isMissingSchemaObject(error)) {
          throw new NotificationDispatchError(
            "migrations_missing",
            "public.claim_pending_notifications_v2 is missing; apply migration 0021.",
          );
        }
        throw new NotificationDispatchError(
          "database_error",
          `claim_pending_notifications_v2: ${error.message}`,
        );
      }
      return (data ?? []) as ClaimedNotification[];
    },

    async loadContext(userIds, eventIds) {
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
        eventIds.length > 0
          ? admin
              .from("saved_events")
              .select("user_id, event_id")
              .in("user_id", userIds)
              .in("event_id", eventIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (preferencesResult.error) {
        throw new NotificationDispatchError(
          "database_error",
          `notification_preferences: ${preferencesResult.error.message}`,
        );
      }
      if (subscriptionsResult.error) {
        if (isMissingSchemaObject(subscriptionsResult.error)) {
          throw new NotificationDispatchError(
            "migrations_missing",
            "public.push_subscriptions is missing; apply migration 0018.",
          );
        }
        throw new NotificationDispatchError(
          "database_error",
          `push_subscriptions: ${subscriptionsResult.error.message}`,
        );
      }
      if (eventsResult.error) {
        throw new NotificationDispatchError("database_error", `events: ${eventsResult.error.message}`);
      }
      if (savedResult.error) {
        throw new NotificationDispatchError("database_error", `saved_events: ${savedResult.error.message}`);
      }

      const preferences = new Map<string, DispatchPreferences>(
        ((preferencesResult.data ?? []) as PreferenceRow[]).map((row) => [
          row.user_id,
          { all_enabled: row.all_enabled, saved_events_enabled: row.saved_events_enabled },
        ]),
      );
      const events = new Map<string, DispatchEvent>(
        ((eventsResult.data ?? []) as EventRow[]).map((row) => [
          row.id,
          { status: row.status, starts_at: row.starts_at },
        ]),
      );
      const stillSaved = new Set(
        ((savedResult.data ?? []) as SavedEventRow[]).map((row) => savedPair(row.user_id, row.event_id)),
      );
      const subscriptionsByUser = new Map<string, DispatchSubscription[]>();
      for (const subscription of (subscriptionsResult.data ?? []) as StoredPushSubscription[]) {
        const current = subscriptionsByUser.get(subscription.user_id) ?? [];
        current.push(subscription);
        subscriptionsByUser.set(subscription.user_id, current);
      }

      return { preferences, subscriptionsByUser, events, stillSaved } satisfies DispatchContext;
    },

    async beginAttempt(id, leaseId) {
      const { data, error } = await admin.rpc("begin_push_attempt", {
        p_id: id,
        p_lease_id: leaseId,
      });
      if (error) {
        throw new NotificationDispatchError("database_error", `begin_push_attempt: ${error.message}`);
      }
      return typeof data === "number" ? data : null;
    },

    async send(subscriptions, payload) {
      return sendPushToSubscriptions(subscriptions, payload as PushPayload);
    },

    async recordOutcomes(subscriptions, outcomes) {
      return recordPushOutcomes(subscriptions, outcomes);
    },

    async settle(id, leaseId, outcome: PushSettleOutcome, error, requests) {
      const { data, error: rpcError } = await admin.rpc("settle_push_notification", {
        p_id: id,
        p_lease_id: leaseId,
        p_outcome: outcome,
        p_error: error,
        p_requests: requests,
      });
      if (rpcError) {
        throw new NotificationDispatchError(
          "database_error",
          `settle_push_notification: ${rpcError.message}`,
        );
      }
      return (data as PushSettleResult | null) ?? "lease_lost";
    },

    async release(id, leaseId, error, backoffSeconds) {
      const { data, error: rpcError } = await admin.rpc("release_push_lease", {
        p_id: id,
        p_lease_id: leaseId,
        p_error: error,
        p_backoff_seconds: backoffSeconds,
      });
      if (rpcError) {
        throw new NotificationDispatchError("database_error", `release_push_lease: ${rpcError.message}`);
      }
      return data === true;
    },

    async markUncertain(id, leaseId, error) {
      const { data, error: rpcError } = await admin.rpc("mark_push_uncertain", {
        p_id: id,
        p_lease_id: leaseId,
        p_error: error,
      });
      if (rpcError) {
        throw new NotificationDispatchError("database_error", `mark_push_uncertain: ${rpcError.message}`);
      }
      return data === true;
    },
  };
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
    settleErrors: 0,
    leaseLost: 0,
    rowErrors: 0,
    durationMs: 0,
  };

  let admin: AdminClient;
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
        "public.dispatch_due_notifications is missing; apply migrations 0016 to 0021.",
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

  const summary = await runPushDispatch(createSupabasePushPort(admin), {
    limit,
    leaseId: randomUUID(),
    leaseSeconds: PUSH_LEASE_SECONDS,
    releaseBackoffSeconds: PUSH_RELEASE_BACKOFF_SECONDS,
    log: logStep,
  });

  const result: PushDispatchSummary = {
    configured: true,
    dispatched: dispatchedCount,
    claimed: summary.claimed,
    pushed: summary.pushed,
    failed: summary.failed,
    removed: summary.removed,
    skipped: summary.skipped,
    settleErrors: summary.settleErrors,
    leaseLost: summary.leaseLost,
    rowErrors: summary.rowErrors,
    durationMs: Date.now() - startedAt,
  };
  logStep("push_done", { ...result });
  return result;
}
