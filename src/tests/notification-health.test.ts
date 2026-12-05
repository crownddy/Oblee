import { describe, expect, it } from "vitest";
import {
  SCHEDULER_STALE_MS,
  inAppState,
  pushState,
  schedulerNotes,
  schedulerState,
  type DeliveryCounts,
  type SchemaReport,
  type SchedulerReport,
} from "@/lib/notifications/health";

const NOW = Date.parse("2026-12-03T12:00:00Z");

function counts(staleDueReminders = 0): DeliveryCounts {
  return {
    dueReminders: staleDueReminders,
    staleDueReminders,
    pendingReminders: staleDueReminders,
    sentReminders24h: 0,
    pendingPush: 0,
    pushExhausted: 0,
    pushNeedsReview: 0,
    pushErrors24h: 0,
    pushSubscriptions: 0,
    notifications24h: 0,
    pushed24h: 0,
  };
}

function report(
  scheduler: Partial<SchedulerReport> = {},
  functions: Record<string, boolean | null> = {},
): SchemaReport {
  return {
    tables: {
      notifications: true,
      notification_preferences: true,
      notification_category_subscriptions: true,
      event_reminders: true,
      push_subscriptions: true,
      saved_events: true,
    },
    columns: {
      "notification_preferences.timezone": true,
      "notifications.push_sent_at": true,
      "notifications.push_claimed_at": true,
    },
    functions: {
      dispatch_due_notifications: true,
      dispatch_my_due_notifications: true,
      claim_pending_notifications: true,
      ...functions,
    },
    scheduler: {
      pgCronInstalled: true,
      jobScheduled: true,
      jobActive: true,
      historyAvailable: true,
      lastRunAt: new Date(NOW - 60_000).toISOString(),
      lastRunSucceeded: true,
      ...scheduler,
    },
  };
}

describe("scheduler health", () => {
  it("reports not_scheduled when the job is missing", () => {
    expect(schedulerState(report({ jobScheduled: false }), counts(), NOW)).toBe("not_scheduled");
  });

  it("reports stalled when the job is missing and reminders are piling up", () => {
    expect(schedulerState(report({ jobScheduled: false }), counts(3), NOW)).toBe("stalled");
  });

  it("reports disabled when the job is registered but not active", () => {
    expect(schedulerState(report({ jobActive: false }), counts(), NOW)).toBe("disabled");
  });

  it("reports never_run when the job is enabled but has no execution", () => {
    expect(schedulerState(report({ lastRunAt: null, lastRunSucceeded: null }), counts(), NOW)).toBe(
      "never_run",
    );
  });

  it("reports running for a recent successful execution", () => {
    expect(schedulerState(report(), counts(), NOW)).toBe("running");
  });

  it("reports failing for a recent failed execution", () => {
    expect(schedulerState(report({ lastRunSucceeded: false }), counts(), NOW)).toBe("failing");
  });

  it("reports unknown when execution history is unavailable", () => {
    expect(
      schedulerState(report({ historyAvailable: false, lastRunAt: null }), counts(), NOW),
    ).toBe("unknown");
  });

  it("does not report running for a successful run that has gone stale", () => {
    const old = new Date(NOW - SCHEDULER_STALE_MS - 60_000).toISOString();
    expect(schedulerState(report({ lastRunAt: old }), counts(), NOW)).toBe("stalled");
  });

  it("accepts a run inside the staleness window", () => {
    const recent = new Date(NOW - SCHEDULER_STALE_MS + 60_000).toISOString();
    expect(schedulerState(report({ lastRunAt: recent }), counts(), NOW)).toBe("running");
  });

  it("reports unknown when the enabled flag cannot be read", () => {
    expect(schedulerState(report({ jobActive: null }), counts(), NOW)).toBe("unknown");
  });

  it("reports unknown when registration cannot be read", () => {
    expect(schedulerState(report({ jobScheduled: null }), counts(), NOW)).toBe("unknown");
  });

  it("reports unknown when the schema report is unavailable", () => {
    expect(schedulerState(null, counts(5), NOW)).toBe("unknown");
  });

  it("explains each unhealthy state without exposing details", () => {
    expect(schedulerNotes(report({ jobScheduled: false }), counts(), NOW)[0]).toContain(
      "rely on the GitHub workflow",
    );
    expect(schedulerNotes(report({ jobActive: false }), counts(), NOW)[0]).toContain("disabled");
    expect(schedulerNotes(report({ lastRunAt: null }), counts(), NOW)[0]).toContain("has not executed");
    expect(schedulerNotes(report({ lastRunSucceeded: false }), counts(), NOW)[0]).toContain("failed");
    expect(schedulerNotes(report({ historyAvailable: false }), counts(), NOW)[0]).toContain(
      "history is unavailable",
    );
    expect(schedulerNotes(report(), counts(), NOW)).toEqual([]);
  });
});

describe("delivery verdicts with unknown function checks", () => {
  it("is ready only when the required objects are present", () => {
    expect(inAppState(report())).toBe("ready");
    expect(pushState(report(), true)).toBe("ready");
  });

  it("is migrations_missing when a required object is absent", () => {
    const missing = report({}, { dispatch_due_notifications: false });
    expect(inAppState(missing)).toBe("migrations_missing");

    const noPush = report({}, { claim_pending_notifications: false });
    expect(pushState(noPush, true)).toBe("migrations_missing");
  });

  it("is unknown when a function could not be verified safely", () => {
    expect(inAppState(report({}, { dispatch_due_notifications: null }))).toBe("unknown");
    expect(pushState(report({}, { claim_pending_notifications: null }), true)).toBe("unknown");
  });

  it("is unconfigured without Supabase or VAPID", () => {
    expect(inAppState(null)).toBe("unconfigured");
    expect(pushState(report(), false)).toBe("unconfigured");
    expect(pushState(null, true)).toBe("migrations_missing");
  });
});
