import {
  buildPushPayload,
  isReminderKind,
  shouldPushNotification,
} from "@/lib/notifications/delivery";
import type { NotificationKind } from "@/lib/types/database";

/**
 * One dispatch cycle for one notification. A reservation is not a provider
 * request: one reservation fans out to one request per active subscription, and
 * a process can die between reserving and sending.
 */
export interface ClaimedNotification {
  id: string;
  user_id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  event_id: string | null;
  created_at: string;
  push_attempts: number;
}

export interface DispatchPreferences {
  all_enabled: boolean;
  saved_events_enabled: boolean;
}

export interface DispatchEvent {
  status: string;
  starts_at: string;
}

export interface DispatchSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failure_count: number;
}

export interface DispatchContext {
  preferences: Map<string, DispatchPreferences>;
  subscriptionsByUser: Map<string, DispatchSubscription[]>;
  events: Map<string, DispatchEvent>;
  stillSaved: Set<string>;
}

export interface PushSendOutcome {
  subscriptionId: string;
  ok: boolean;
  expired: boolean;
  /** True when the provider may have accepted the push but did not answer. */
  uncertain?: boolean;
  statusCode?: number;
  message?: string;
}

export type PushSettleOutcome = "delivered" | "skipped" | "failed";
export type PushSettleResult = "settled" | "lease_lost" | "not_pending";

export interface PushDispatchPort {
  claim(limit: number, leaseId: string, leaseSeconds: number): Promise<ClaimedNotification[]>;
  loadContext(userIds: string[], eventIds: string[]): Promise<DispatchContext>;
  /** Returns the reservation count, or null when the lease is gone. */
  beginAttempt(id: string, leaseId: string): Promise<number | null>;
  send(subscriptions: DispatchSubscription[], payload: unknown): Promise<PushSendOutcome[]>;
  recordOutcomes(
    subscriptions: DispatchSubscription[],
    outcomes: PushSendOutcome[],
  ): Promise<{ failed: number; removed: number }>;
  settle(
    id: string,
    leaseId: string,
    outcome: PushSettleOutcome,
    error: string | null,
    requests: number,
  ): Promise<PushSettleResult>;
  release(id: string, leaseId: string, error: string, backoffSeconds: number): Promise<boolean>;
  markUncertain(id: string, leaseId: string, error: string): Promise<boolean>;
}

export interface DispatchSummary {
  claimed: number;
  pushed: number;
  failed: number;
  removed: number;
  skipped: number;
  settleErrors: number;
  leaseLost: number;
  rowErrors: number;
}

export interface DispatchOptions {
  limit: number;
  leaseId: string;
  leaseSeconds: number;
  releaseBackoffSeconds?: number;
  log?: (step: string, detail?: Record<string, unknown>) => void;
}

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message.slice(0, 500);
  return String(error).slice(0, 500);
}

function savedPair(userId: string, eventId: string): string {
  return `${userId}:${eventId}`;
}

async function releaseAll(
  port: PushDispatchPort,
  claimed: ClaimedNotification[],
  leaseId: string,
  backoffSeconds: number,
  error: string,
  log: NonNullable<DispatchOptions["log"]>,
): Promise<void> {
  await Promise.allSettled(
    claimed.map(async (notification) => {
      try {
        await port.release(notification.id, leaseId, error, backoffSeconds);
      } catch (releaseError) {
        log("release_failed", { id: notification.id, message: messageOf(releaseError) });
      }
    }),
  );
}

async function safeSettle(
  port: PushDispatchPort,
  id: string,
  leaseId: string,
  outcome: PushSettleOutcome,
  error: string | null,
  requests: number,
  summary: DispatchSummary,
  log: NonNullable<DispatchOptions["log"]>,
): Promise<"ok" | "error"> {
  try {
    const result = await port.settle(id, leaseId, outcome, error, requests);
    if (result === "lease_lost") {
      summary.leaseLost += 1;
      log("lease_lost", { id, stage: "settle" });
    }
    return "ok";
  } catch (settleError) {
    summary.settleErrors += 1;
    log("settle_failed", { id, message: messageOf(settleError) });
    return "error";
  }
}

async function settleSkip(
  port: PushDispatchPort,
  notification: ClaimedNotification,
  leaseId: string,
  code: string,
  summary: DispatchSummary,
  log: NonNullable<DispatchOptions["log"]>,
): Promise<void> {
  summary.skipped += 1;
  await safeSettle(port, notification.id, leaseId, "skipped", code, 0, summary, log);
}

async function dispatchOne(
  port: PushDispatchPort,
  notification: ClaimedNotification,
  context: DispatchContext,
  options: DispatchOptions,
  summary: DispatchSummary,
  log: NonNullable<DispatchOptions["log"]>,
): Promise<void> {
  const preference = context.preferences.get(notification.user_id);
  const event = notification.event_id ? context.events.get(notification.event_id) : undefined;

  // A reminder can outlive its save; the delete trigger normally wins, but a
  // claim can still race an unsave.
  if (
    isReminderKind(notification.kind) &&
    notification.event_id &&
    !context.stillSaved.has(savedPair(notification.user_id, notification.event_id))
  ) {
    await settleSkip(port, notification, options.leaseId, "event_unsaved", summary, log);
    return;
  }

  const allowed = shouldPushNotification(
    { kind: notification.kind, readAt: null },
    preference
      ? { allEnabled: preference.all_enabled, savedEventsEnabled: preference.saved_events_enabled }
      : null,
    event ? { status: event.status, startsAt: event.starts_at } : null,
  );

  if (!allowed) {
    await settleSkip(port, notification, options.leaseId, "preferences_off", summary, log);
    return;
  }

  const subscriptions = context.subscriptionsByUser.get(notification.user_id) ?? [];
  if (subscriptions.length === 0) {
    await settleSkip(port, notification, options.leaseId, "no_subscriptions", summary, log);
    return;
  }

  const attempts = await port.beginAttempt(notification.id, options.leaseId);
  if (attempts === null) {
    // The lease expired or another worker owns the row. Sending now would race
    // that worker, so the reservation is not taken and nothing is sent.
    summary.leaseLost += 1;
    log("lease_lost", { id: notification.id, stage: "begin" });
    return;
  }

  const outcomes = await port.send(
    subscriptions,
    buildPushPayload({
      id: notification.id,
      title: notification.title,
      body: notification.body,
      kind: notification.kind,
      eventId: notification.event_id,
    }),
  );
  const recorded = await port.recordOutcomes(subscriptions, outcomes);
  summary.failed += recorded.failed;
  summary.removed += recorded.removed;

  const successes = outcomes.filter((outcome) => outcome.ok).length;
  if (successes > 0) {
    summary.pushed += successes;
    const settled = await safeSettle(
      port,
      notification.id,
      options.leaseId,
      "delivered",
      null,
      subscriptions.length,
      summary,
      log,
    );
    if (settled === "error") {
      // The provider accepted the push but the settlement write failed. Mark the
      // row uncertain so the next worker does not resend a likely-delivered
      // notification. If this write fails too the lease expires and the row is
      // retried, which can duplicate delivery.
      try {
        const marked = await port.markUncertain(
          notification.id,
          options.leaseId,
          "provider accepted the push but settlement failed",
        );
        log("settlement_uncertain", { id: notification.id, marked });
      } catch (uncertainError) {
        log("settlement_uncertain_failed", {
          id: notification.id,
          message: messageOf(uncertainError),
        });
      }
    }
    return;
  }

  const failure = outcomes.find((outcome) => !outcome.ok);
  const uncertain = outcomes.some((outcome) => !outcome.ok && outcome.uncertain);
  const error = uncertain
    ? `uncertain: ${failure?.message ?? "provider did not respond"}`
    : (failure?.message ?? "Push failed.");
  await safeSettle(
    port,
    notification.id,
    options.leaseId,
    "failed",
    error,
    subscriptions.length,
    summary,
    log,
  );
}

/**
 * Claim, process each notification in isolation, settle or release. A row
 * failure never stops the batch; a batch failure releases every lease it took.
 */
export async function runPushDispatch(
  port: PushDispatchPort,
  options: DispatchOptions,
): Promise<DispatchSummary> {
  const log = options.log ?? (() => {});
  const backoff = options.releaseBackoffSeconds ?? 60;
  const summary: DispatchSummary = {
    claimed: 0,
    pushed: 0,
    failed: 0,
    removed: 0,
    skipped: 0,
    settleErrors: 0,
    leaseLost: 0,
    rowErrors: 0,
  };

  const claimed = await port.claim(options.limit, options.leaseId, options.leaseSeconds);
  summary.claimed = claimed.length;
  if (claimed.length === 0) return summary;

  const userIds = [...new Set(claimed.map((notification) => notification.user_id))];
  const reminders = claimed.filter(
    (notification) => isReminderKind(notification.kind) && notification.event_id,
  );
  const eventIds = [...new Set(reminders.map((notification) => notification.event_id as string))];

  let context: DispatchContext;
  try {
    context = await port.loadContext(userIds, eventIds);
  } catch (error) {
    // No attempt was reserved, so releasing is free. Leaving the leases in place
    // would stall the batch for the full lease duration.
    await releaseAll(port, claimed, options.leaseId, backoff, messageOf(error), log);
    throw error;
  }

  for (const notification of claimed) {
    try {
      await dispatchOne(port, notification, context, options, summary, log);
    } catch (error) {
      summary.rowErrors += 1;
      const message = messageOf(error);
      log("row_failed", { id: notification.id, message });
      try {
        const released = await port.release(notification.id, options.leaseId, message, backoff);
        if (!released) summary.leaseLost += 1;
      } catch (releaseError) {
        summary.settleErrors += 1;
        log("release_failed", { id: notification.id, message: messageOf(releaseError) });
      }
    }
  }

  return summary;
}
