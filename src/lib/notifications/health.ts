/**
 * Pure notification-health logic. No Supabase client, no environment access, so
 * the verdicts can be unit tested and reused by the diagnostics endpoint.
 */

export interface SchemaCheck {
  name: string;
  /** null means the check could not be performed safely. */
  ok: boolean | null;
  detail?: string;
}

export interface SchedulerReport {
  /** null when the pg_cron extension state could not be read. */
  pgCronInstalled: boolean | null;
  /** true when a row named oblee-dispatch-notifications exists in cron.job. */
  jobScheduled: boolean | null;
  /** true when that row is enabled. Null when the flag could not be read. */
  jobActive: boolean | null;
  /** true when cron.job_run_details exists and was readable. */
  historyAvailable: boolean;
  /** ISO 8601 start time of the most recent run, when history is readable. */
  lastRunAt: string | null;
  /** true/false for the most recent finished run; null while running or unknown. */
  lastRunSucceeded: boolean | null;
}

export interface SchemaReport {
  tables: Record<string, boolean>;
  columns: Record<string, boolean>;
  /** null means the object could not be verified without a side effect. */
  functions: Record<string, boolean | null>;
  scheduler: SchedulerReport;
}

export interface DeliveryCounts {
  dueReminders: number | null;
  staleDueReminders: number | null;
  pendingReminders: number | null;
  sentReminders24h: number | null;
  pendingPush: number | null;
  pushExhausted: number | null;
  pushNeedsReview: number | null;
  pushErrors24h: number | null;
  pushSubscriptions: number | null;
  notifications24h: number | null;
  pushed24h: number | null;
}

export type DeliveryState = "ready" | "migrations_missing" | "unconfigured" | "unknown";

export type SchedulerState =
  | "running"
  | "stalled"
  | "disabled"
  | "never_run"
  | "failing"
  | "not_scheduled"
  | "unknown";

/** A one-minute job that has not run for this long is no longer healthy. */
export const SCHEDULER_STALE_MS = 15 * 60 * 1000;

function combine(values: Array<boolean | null | undefined>): DeliveryState {
  if (values.some((value) => value === false)) return "migrations_missing";
  if (values.some((value) => value === null || value === undefined)) return "unknown";
  return "ready";
}

export function inAppState(report: SchemaReport | null): DeliveryState {
  if (!report) return "unconfigured";
  return combine([
    report.tables.notifications,
    report.tables.event_reminders,
    report.tables.saved_events,
    report.functions.dispatch_due_notifications,
  ]);
}

export function pushState(report: SchemaReport | null, pushConfigured: boolean): DeliveryState {
  if (!pushConfigured) return "unconfigured";
  if (!report) return "migrations_missing";
  return combine([
    report.tables.push_subscriptions,
    report.columns["notifications.push_sent_at"],
    report.functions.claim_pending_notifications,
  ]);
}

/**
 * A row in cron.job only proves the job is registered. Health needs the enabled
 * flag and the latest run: a disabled job, a job that never ran and a job whose
 * last run failed all look the same to a registration-only check.
 */
export function schedulerState(
  report: SchemaReport | null,
  counts: DeliveryCounts | null,
  nowMs: number = Date.now(),
): SchedulerState {
  if (!report) return "unknown";
  const { scheduler } = report;

  if (scheduler.jobScheduled === null) return "unknown";
  if (!scheduler.jobScheduled) {
    return (counts?.staleDueReminders ?? 0) > 0 ? "stalled" : "not_scheduled";
  }

  if (scheduler.jobActive === null) return "unknown";
  if (!scheduler.jobActive) return "disabled";

  if (!scheduler.historyAvailable) return "unknown";
  if (!scheduler.lastRunAt) return "never_run";
  if (scheduler.lastRunSucceeded === false) return "failing";

  const lastRun = Date.parse(scheduler.lastRunAt);
  if (!Number.isFinite(lastRun)) return "unknown";
  if (nowMs - lastRun > SCHEDULER_STALE_MS) return "stalled";
  return "running";
}

export function schedulerNotes(
  report: SchemaReport | null,
  counts: DeliveryCounts | null,
  nowMs: number = Date.now(),
): string[] {
  const state = schedulerState(report, counts, nowMs);
  const job = "oblee-dispatch-notifications";
  switch (state) {
    case "not_scheduled":
      return [`No pg_cron job named ${job}; reminders rely on the GitHub workflow.`];
    case "disabled":
      return [`The pg_cron job ${job} is registered but disabled.`];
    case "never_run":
      return [`The pg_cron job ${job} is enabled but has not executed yet.`];
    case "failing":
      return [`The most recent pg_cron run of ${job} failed; check cron.job_run_details.`];
    case "stalled":
      return [`The pg_cron job ${job} has not completed a run in the last 15 minutes.`];
    case "unknown":
      return report
        ? ["Scheduler run history is unavailable; enable pg_cron history access to verify it."]
        : [];
    default:
      return [];
  }
}
