import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin.server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { pushConfiguration, type PushConfiguration } from "@/lib/services/push.server";

export interface SchemaCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface SchemaReport {
  tables: Record<string, boolean>;
  columns: Record<string, boolean>;
  functions: Record<string, boolean>;
  scheduler: { pgCronInstalled: boolean; jobScheduled: boolean };
}

export interface DeliveryCounts {
  dueReminders: number | null;
  staleDueReminders: number | null;
  pendingReminders: number | null;
  sentReminders24h: number | null;
  pendingPush: number | null;
  pushErrors24h: number | null;
  pushSubscriptions: number | null;
  notifications24h: number | null;
  pushed24h: number | null;
}

export type DeliveryState = "ready" | "migrations_missing" | "unconfigured";
export type SchedulerState = "running" | "stalled" | "unknown";

export interface NotificationDiagnostics {
  checkedAt: string;
  config: {
    supabase: boolean;
    serviceRole: boolean;
    dispatchSecret: boolean;
    siteUrl: boolean;
    push: PushConfiguration;
  };
  schema: SchemaReport | null;
  schemaChecks: SchemaCheck[];
  counts: DeliveryCounts | null;
  verdict: { inApp: DeliveryState; push: DeliveryState; scheduler: SchedulerState };
  notes: string[];
}

const TABLE_PROBES = [
  "notifications",
  "notification_preferences",
  "notification_category_subscriptions",
  "event_reminders",
  "push_subscriptions",
  "saved_events",
] as const;

const COLUMN_PROBES = [
  ["notification_preferences", "timezone"],
  ["notifications", "push_claimed_at"],
  ["notifications", "push_sent_at"],
  ["notifications", "push_attempts"],
  ["notifications", "push_error"],
] as const;

interface PostgrestError {
  code?: string;
  message?: string;
}

function missing(error: PostgrestError | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "PGRST205" ||
    error.code === "42703" ||
    error.code === "42P01" ||
    error.code === "42883" ||
    /could not find|does not exist/i.test(error.message ?? "")
  );
}

async function probeTable(admin: SupabaseClient, table: string): Promise<boolean> {
  const { error } = await admin.from(table).select("*", { head: true, count: "exact" }).limit(0);
  return !error;
}

async function probeColumn(admin: SupabaseClient, table: string, column: string): Promise<boolean> {
  const { error } = await admin.from(table).select(column, { head: true }).limit(0);
  return !error;
}

/** 0020 exposes the whole schema check as one read-only call. */
async function readSchemaReport(admin: SupabaseClient): Promise<SchemaReport | null> {
  const { data, error } = await admin.rpc("notification_delivery_report" as never, {} as never);
  if (error || !data || typeof data !== "object") return null;
  const raw = data as {
    tables?: Record<string, boolean>;
    columns?: Record<string, boolean>;
    functions?: Record<string, boolean>;
    scheduler?: { pgCronInstalled?: boolean; jobScheduled?: boolean };
  };
  return {
    tables: raw.tables ?? {},
    columns: raw.columns ?? {},
    functions: raw.functions ?? {},
    scheduler: {
      pgCronInstalled: Boolean(raw.scheduler?.pgCronInstalled),
      jobScheduled: Boolean(raw.scheduler?.jobScheduled),
    },
  };
}

/** Works before 0020 is applied, which is when the report matters most. */
async function probeSchema(admin: SupabaseClient): Promise<SchemaReport> {
  const tables: Record<string, boolean> = {};
  for (const table of TABLE_PROBES) {
    tables[table] = await probeTable(admin, table);
  }

  const columns: Record<string, boolean> = {};
  for (const [table, column] of COLUMN_PROBES) {
    columns[`${table}.${column}`] = tables[table] ? await probeColumn(admin, table, column) : false;
  }

  const functions: Record<string, boolean> = {};
  // 0016 created the dispatcher together with these tables; 0020's report is
  // the authoritative check once it is applied.
  functions.dispatch_due_notifications = Boolean(tables.notifications && tables.event_reminders);
  const claim = await admin.rpc("claim_pending_notifications" as never, { p_limit: 0 } as never);
  functions.claim_pending_notifications = !missing(claim.error as PostgrestError | null);
  const mine = await admin.rpc("dispatch_my_due_notifications" as never, {} as never);
  functions.dispatch_my_due_notifications = !missing(mine.error as PostgrestError | null);
  const save = await admin.rpc("save_push_subscription" as never, {
    p_endpoint: "https://fcm.googleapis.com/fcm/send/probe",
    p_p256dh: "short",
    p_auth: "short",
  } as never);
  functions.save_push_subscription = !missing(save.error as PostgrestError | null);

  return {
    tables,
    columns,
    functions,
    scheduler: { pgCronInstalled: false, jobScheduled: false },
  };
}

function schemaChecks(report: SchemaReport): SchemaCheck[] {
  const checks: SchemaCheck[] = [];
  for (const [name, ok] of Object.entries(report.tables)) {
    checks.push({ name: `table:${name}`, ok });
  }
  for (const [name, ok] of Object.entries(report.columns)) {
    checks.push({ name: `column:${name}`, ok });
  }
  for (const [name, ok] of Object.entries(report.functions)) {
    checks.push({ name: `function:${name}`, ok });
  }
  checks.push({ name: "scheduler:pg_cron", ok: report.scheduler.pgCronInstalled });
  checks.push({ name: "scheduler:job", ok: report.scheduler.jobScheduled });
  return checks;
}

type CountQuery = ReturnType<ReturnType<SupabaseClient["from"]>["select"]>;

async function countRows(
  admin: SupabaseClient,
  table: string,
  apply: (query: CountQuery) => CountQuery,
): Promise<number | null> {
  try {
    const query = admin.from(table).select("*", { head: true, count: "exact" });
    const { count, error } = await apply(query);
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

async function readCounts(admin: SupabaseClient): Promise<DeliveryCounts> {
  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const stale = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  return {
    dueReminders: await countRows(admin, "event_reminders", (q) =>
      q.is("sent_at", null).lte("due_at", nowIso),
    ),
    staleDueReminders: await countRows(admin, "event_reminders", (q) =>
      q.is("sent_at", null).lte("due_at", stale),
    ),
    pendingReminders: await countRows(admin, "event_reminders", (q) => q.is("sent_at", null)),
    sentReminders24h: await countRows(admin, "event_reminders", (q) =>
      q.not("sent_at", "is", null).gte("sent_at", since),
    ),
    pendingPush: await countRows(admin, "notifications", (q) =>
      q.is("push_sent_at", null).lt("push_attempts", 5),
    ),
    pushErrors24h: await countRows(admin, "notifications", (q) =>
      q.not("push_error", "is", null).gte("created_at", since),
    ),
    pushSubscriptions: await countRows(admin, "push_subscriptions", (q) => q),
    notifications24h: await countRows(admin, "notifications", (q) => q.gte("created_at", since)),
    pushed24h: await countRows(admin, "notifications", (q) =>
      q.not("push_sent_at", "is", null).gte("push_sent_at", since),
    ),
  };
}

function inAppState(report: SchemaReport | null): DeliveryState {
  if (!report) return "unconfigured";
  const ready =
    report.tables.notifications &&
    report.tables.event_reminders &&
    report.tables.saved_events &&
    report.functions.dispatch_due_notifications;
  return ready ? "ready" : "migrations_missing";
}

function pushState(report: SchemaReport | null, push: PushConfiguration): DeliveryState {
  if (!push.configured) return "unconfigured";
  if (!report) return "migrations_missing";
  const ready =
    report.tables.push_subscriptions &&
    report.columns["notifications.push_sent_at"] &&
    report.functions.claim_pending_notifications;
  return ready ? "ready" : "migrations_missing";
}

export function schedulerState(
  report: SchemaReport | null,
  counts: DeliveryCounts | null,
): SchedulerState {
  if (report?.scheduler.jobScheduled) return "running";
  if (counts && (counts.staleDueReminders ?? 0) > 0) return "stalled";
  return "unknown";
}

/** Aggregate checks only: never a user id, endpoint, key or notification body. */
export async function runNotificationDiagnostics(): Promise<NotificationDiagnostics> {
  const push = pushConfiguration();
  const config = {
    supabase: isSupabaseConfigured,
    serviceRole: isSupabaseAdminConfigured,
    dispatchSecret: Boolean((process.env.PUSH_DISPATCH_SECRET ?? "").trim()),
    siteUrl: Boolean(
      (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim() ||
        (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "").trim(),
    ),
    push,
  };

  const notes: string[] = [];
  let report: SchemaReport | null = null;
  let counts: DeliveryCounts | null = null;

  if (!isSupabaseAdminConfigured) {
    notes.push("SUPABASE_SERVICE_ROLE_KEY is not set; schema and delivery counts cannot be read.");
  } else {
    try {
      const admin = createSupabaseAdminClient();
      report = (await readSchemaReport(admin)) ?? (await probeSchema(admin));
      counts = await readCounts(admin);
    } catch (error) {
      notes.push(`Diagnostics could not reach Supabase: ${(error as Error).message.slice(0, 120)}`);
    }
  }

  if (!push.publicKeyPresent) {
    notes.push("NEXT_PUBLIC_VAPID_PUBLIC_KEY is missing from the build; browsers cannot subscribe.");
  }
  if (!push.privateKeyPresent) {
    notes.push("VAPID_PRIVATE_KEY is missing; the server cannot sign push messages.");
  }
  if (!config.dispatchSecret) {
    notes.push("PUSH_DISPATCH_SECRET is missing; POST /api/notifications/dispatch answers 503.");
  }
  if (report && !report.scheduler.jobScheduled) {
    notes.push("No pg_cron job named oblee-dispatch-notifications; reminders rely on the GitHub workflow.");
  }

  return {
    checkedAt: new Date().toISOString(),
    config,
    schema: report,
    schemaChecks: report ? schemaChecks(report) : [],
    counts,
    verdict: {
      inApp: inAppState(report),
      push: pushState(report, push),
      scheduler: schedulerState(report, counts),
    },
    notes,
  };
}
