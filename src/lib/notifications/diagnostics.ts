import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin.server";
import { isSupabaseConfigured, SUPABASE_URL } from "@/lib/supabase/config";
import { pushConfiguration, type PushConfiguration } from "@/lib/services/push.server";
import {
  inAppState,
  pushState,
  schedulerNotes,
  schedulerState,
  type DeliveryCounts,
  type DeliveryState,
  type SchemaCheck,
  type SchemaReport,
  type SchedulerState,
} from "@/lib/notifications/health";

export type { DeliveryCounts, DeliveryState, SchemaCheck, SchemaReport, SchedulerState };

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
  ["notifications", "push_requests"],
  ["notifications", "push_lease_until"],
  ["notifications", "push_abandoned_at"],
  ["notifications", "push_needs_review"],
] as const;

const FUNCTION_NAMES = [
  "dispatch_due_notifications",
  "dispatch_my_due_notifications",
  "claim_pending_notifications",
  "claim_pending_notifications_v2",
  "begin_push_attempt",
  "settle_push_notification",
  "release_push_lease",
  "save_push_subscription",
  "delete_push_subscription",
] as const;

/** HEAD requests with limit 0: PostgREST reads, no row is returned or written. */
async function probeTable(admin: SupabaseClient, table: string): Promise<boolean> {
  const { error } = await admin.from(table).select("*", { head: true, count: "exact" }).limit(0);
  return !error;
}

async function probeColumn(admin: SupabaseClient, table: string, column: string): Promise<boolean> {
  const { error } = await admin.from(table).select(column, { head: true }).limit(0);
  return !error;
}

/**
 * The OpenAPI document is PostgREST's read-only view of the schema cache, so it
 * can confirm a function exists without calling it. Returns null when the
 * document cannot be read; callers then report the function as unknown.
 */
async function probeFunctionCatalog(): Promise<Record<string, boolean> | null> {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!SUPABASE_URL || !key) return null;

  try {
    const response = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: "application/openapi+json",
      },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) return null;

    const spec = (await response.json()) as { paths?: Record<string, unknown> };
    if (!spec.paths || typeof spec.paths !== "object") return null;

    const catalog: Record<string, boolean> = {};
    for (const name of FUNCTION_NAMES) {
      catalog[name] = Object.prototype.hasOwnProperty.call(spec.paths, `/rpc/${name}`);
    }
    return catalog;
  } catch {
    return null;
  }
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 0020 exposes the whole schema check as one read-only call. */
async function readSchemaReport(admin: SupabaseClient): Promise<SchemaReport | null> {
  const { data, error } = await admin.rpc("notification_delivery_report" as never, {} as never);
  if (error || !data || typeof data !== "object") return null;

  const raw = data as {
    tables?: Record<string, boolean>;
    columns?: Record<string, boolean>;
    functions?: Record<string, boolean>;
    scheduler?: {
      pgCronInstalled?: unknown;
      jobScheduled?: unknown;
      jobActive?: unknown;
      historyAvailable?: unknown;
      lastRunAt?: unknown;
      lastRunSucceeded?: unknown;
    };
  };

  return {
    tables: raw.tables ?? {},
    columns: raw.columns ?? {},
    functions: raw.functions ?? {},
    scheduler: {
      pgCronInstalled: asBoolean(raw.scheduler?.pgCronInstalled),
      jobScheduled: asBoolean(raw.scheduler?.jobScheduled),
      jobActive: asBoolean(raw.scheduler?.jobActive),
      historyAvailable: raw.scheduler?.historyAvailable === true,
      lastRunAt: asText(raw.scheduler?.lastRunAt),
      lastRunSucceeded: asBoolean(raw.scheduler?.lastRunSucceeded),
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

  const catalog = await probeFunctionCatalog();
  const functions: Record<string, boolean | null> = {};
  for (const name of FUNCTION_NAMES) {
    functions[name] = catalog ? catalog[name] === true : null;
  }

  return {
    tables,
    columns,
    functions,
    scheduler: {
      pgCronInstalled: null,
      jobScheduled: null,
      jobActive: null,
      historyAvailable: false,
      lastRunAt: null,
      lastRunSucceeded: null,
    },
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
  checks.push({ name: "scheduler:active", ok: report.scheduler.jobActive });

  // Without pg_cron there is no history to expect, so the check is not
  // applicable rather than failed.
  let historyOk: boolean | null = null;
  if (report.scheduler.historyAvailable) historyOk = true;
  else if (report.scheduler.pgCronInstalled === true) historyOk = false;
  checks.push({ name: "scheduler:history", ok: historyOk });
  checks.push({
    name: "scheduler:last_run",
    ok: report.scheduler.lastRunSucceeded,
    detail: report.scheduler.lastRunAt ?? "no run recorded",
  });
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
      q.is("push_sent_at", null).is("push_abandoned_at", null).lt("push_attempts", 5),
    ),
    pushExhausted: await countRows(admin, "notifications", (q) =>
      q.is("push_sent_at", null).is("push_abandoned_at", null).gte("push_attempts", 5),
    ),
    pushNeedsReview: await countRows(admin, "notifications", (q) =>
      q.eq("push_needs_review", true).is("push_sent_at", null),
    ),
    pushErrors24h: await countRows(admin, "notifications", (q) =>
      q
        .not("push_error", "is", null)
        .not("push_error", "in", "(event_unsaved,preferences_off,no_subscriptions)")
        .gte("created_at", since),
    ),
    pushSubscriptions: await countRows(admin, "push_subscriptions", (q) => q),
    notifications24h: await countRows(admin, "notifications", (q) => q.gte("created_at", since)),
    pushed24h: await countRows(admin, "notifications", (q) =>
      q.not("push_sent_at", "is", null).is("push_error", null).gte("push_sent_at", since),
    ),
  };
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
  notes.push(...schedulerNotes(report, counts));

  return {
    checkedAt: new Date().toISOString(),
    config,
    schema: report,
    schemaChecks: report ? schemaChecks(report) : [],
    counts,
    verdict: {
      inApp: inAppState(report),
      push: pushState(report, push.configured),
      scheduler: schedulerState(report, counts),
    },
    notes,
  };
}
