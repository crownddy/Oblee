import "server-only";

import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runNotificationDiagnostics, type NotificationDiagnostics } from "@/lib/notifications/diagnostics";
import type {
  AdminAuditList,
  AdminFailedNotification,
  AdminHealthReport,
  AdminNotificationStats,
  AdminStorageReport,
  HealthCheck,
  HealthStatus,
} from "@/lib/types/admin";

function log(scope: string, message: string) {
  console.error(`${scope}: ${message}`);
}

export async function getAdminStorage(): Promise<AdminStorageReport | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_storage_report");
  if (error) {
    log("admin_storage_report", error.message);
    return null;
  }
  return (data as unknown as AdminStorageReport) ?? null;
}

export async function getAdminNotificationStats(): Promise<AdminNotificationStats | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_notification_stats");
  if (error) {
    log("admin_notification_stats", error.message);
    return null;
  }
  return (data as unknown as AdminNotificationStats) ?? null;
}

export async function getAdminFailedNotifications(limit = 10): Promise<AdminFailedNotification[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_failed_notifications", { p_limit: limit });
  if (error) {
    log("admin_failed_notifications", error.message);
    return [];
  }
  return (data as unknown as AdminFailedNotification[]) ?? [];
}

export async function getAdminAudit(params: {
  limit?: number;
  offset?: number;
  action?: string;
} = {}): Promise<AdminAuditList | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_list_audit", {
    p_limit: Math.min(Math.max(params.limit ?? 50, 1), 200),
    p_offset: Math.max(params.offset ?? 0, 0),
    p_action: params.action?.trim() || null,
  });
  if (error) {
    log("admin_list_audit", error.message);
    return null;
  }
  const payload = (data ?? {}) as {
    rows?: Array<{
      id: number;
      actor_id: string | null;
      actor_email: string | null;
      action: string;
      target_type: string;
      target_id: string | null;
      detail: Record<string, unknown> | null;
      result: "ok" | "refused" | "failed";
      created_at: string;
    }>;
    total?: number;
  };
  return {
    total: Number(payload.total ?? 0),
    rows: (payload.rows ?? []).map((row) => ({
      id: Number(row.id),
      actorId: row.actor_id,
      actorEmail: row.actor_email,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      detail: row.detail ?? {},
      result: row.result,
      createdAt: row.created_at,
    })),
  };
}

export async function getNotificationHealth(): Promise<NotificationDiagnostics> {
  return runNotificationDiagnostics();
}

function pushStatus(state: NotificationDiagnostics["verdict"]["push"]): { status: HealthStatus; detail: string } {
  switch (state) {
    case "ready":
      return { status: "verified", detail: "Push tables, columns and functions are present." };
    case "migrations_missing":
      return { status: "degraded", detail: "One or more push migrations have not been applied." };
    case "unconfigured":
      return { status: "unavailable", detail: "Supabase or the service role key is not configured." };
    default:
      return { status: "unverified", detail: "The delivery tables could not be probed." };
  }
}

function schedulerStatus(
  state: NotificationDiagnostics["verdict"]["scheduler"],
): { status: HealthStatus; detail: string } {
  switch (state) {
    case "running":
      return { status: "verified", detail: "The dispatch job ran successfully in the last 15 minutes." };
    case "stalled":
      return { status: "degraded", detail: "The dispatch job exists but has not run recently." };
    case "failing":
      return { status: "degraded", detail: "The latest dispatch run failed." };
    case "never_run":
      return { status: "degraded", detail: "The dispatch job is scheduled but has never run." };
    case "disabled":
      return { status: "degraded", detail: "The dispatch job is disabled." };
    case "not_scheduled":
      return { status: "unavailable", detail: "No dispatch job is scheduled." };
    default:
      return { status: "unverified", detail: "The scheduler state could not be read." };
  }
}

/**
 * Every check is independent: one failure never hides the rest, and a check that
 * cannot be read is reported as unverified rather than as healthy.
 */
export async function getAdminHealth(): Promise<AdminHealthReport> {
  const checks: HealthCheck[] = [];

  if (!isSupabaseConfigured) {
    return {
      checkedAt: new Date().toISOString(),
      checks: [
        {
          id: "database",
          label: "Database",
          status: "unavailable",
          detail: "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are not set.",
        },
        {
          id: "auth",
          label: "Authentication",
          status: "unavailable",
          detail: "Supabase is not configured.",
        },
        {
          id: "publishing",
          label: "Event publishing",
          status: "unavailable",
          detail: "Supabase is not configured.",
        },
        {
          id: "storage",
          label: "Image storage",
          status: "unavailable",
          detail: "Supabase is not configured.",
        },
        {
          id: "analytics",
          label: "Visitor analytics",
          status: "unavailable",
          detail: "Supabase is not configured.",
        },
        {
          id: "notifications",
          label: "Notification delivery",
          status: "unavailable",
          detail: "Supabase is not configured.",
        },
        {
          id: "scheduler",
          label: "Scheduled processing",
          status: "unverified",
          detail: "No scheduler can be inspected without Supabase.",
        },
        {
          id: "uptime",
          label: "Uptime",
          status: "unverified",
          detail: "No uptime history is stored by Oblee; the hosting dashboard reports it.",
        },
      ],
    };
  }

  const supabase = await createSupabaseServerClient();

  const { count: eventCount, error: eventError } = await supabase
    .from("events")
    .select("id", { count: "exact", head: true });
  checks.push({
    id: "database",
    label: "Database",
    status: eventError ? "unavailable" : "verified",
    detail: eventError
      ? `The events table could not be read: ${eventError.message}`
      : `${eventCount ?? 0} event rows are readable through the API.`,
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  checks.push({
    id: "auth",
    label: "Authentication",
    status: authError ? "degraded" : "verified",
    detail: authError
      ? `The auth service answered with an error: ${authError.message}`
      : user
        ? "The auth service answered and the administrator session is valid."
        : "The auth service answered.",
  });

  const { data: newest, error: publishError } = await supabase
    .from("events")
    .select("created_at")
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  checks.push({
    id: "publishing",
    label: "Event publishing",
    status: publishError ? "degraded" : newest ? "verified" : "degraded",
    detail: publishError
      ? `Publishing could not be checked: ${publishError.message}`
      : newest
        ? `The newest published event was created ${newest.created_at}.`
        : "No event is published yet.",
  });

  const storage = await getAdminStorage();
  checks.push({
    id: "storage",
    label: "Image storage",
    status: storage?.storage ? "verified" : storage?.storageError ? "unavailable" : "unverified",
    detail: storage?.storage
      ? `${storage.storage.objects} objects, ${storage.storage.bytes} bytes.`
      : storage?.storageError ?? "Storage metrics could not be read.",
  });

  const saltSet = Boolean((process.env.ANALYTICS_SALT ?? "").trim());
  const today = new Date().toISOString().slice(0, 10);
  const { count: views, error: viewError } = await supabase
    .from("page_views")
    .select("id", { count: "exact", head: true })
    .eq("day", today);
  checks.push({
    id: "analytics",
    label: "Visitor analytics",
    status: viewError ? "unavailable" : !saltSet ? "unverified" : (views ?? 0) > 0 ? "verified" : "unverified",
    detail: viewError
      ? `Page views are not readable: ${viewError.message}`
      : !saltSet
        ? "ANALYTICS_SALT is not set, so the collector stores nothing."
        : (views ?? 0) > 0
          ? `${views} views recorded today.`
          : "Collection is wired but has not recorded a view today.",
  });

  let diagnostics: NotificationDiagnostics | null = null;
  try {
    diagnostics = await runNotificationDiagnostics();
  } catch (error) {
    log("getAdminHealth", (error as Error).message);
  }

  if (diagnostics) {
    const push = pushStatus(diagnostics.verdict.push);
    checks.push({ id: "notifications", label: "Notification delivery", ...push });
    const scheduler = schedulerStatus(diagnostics.verdict.scheduler);
    checks.push({ id: "scheduler", label: "Scheduled processing", ...scheduler });
  } else {
    checks.push({
      id: "notifications",
      label: "Notification delivery",
      status: "unverified",
      detail: "The delivery diagnostics could not run.",
    });
    checks.push({
      id: "scheduler",
      label: "Scheduled processing",
      status: "unverified",
      detail: "The scheduler state could not be read.",
    });
  }

  checks.push({
    id: "uptime",
    label: "Uptime",
    status: "unverified",
    detail: "No uptime history is stored by Oblee; the hosting dashboard reports it.",
  });

  return { checkedAt: new Date().toISOString(), checks };
}

/** True when the signed-in session is the master administrator. */
export async function isMasterAdmin(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("is_master_admin");
  if (error) {
    log("is_master_admin", error.message);
    return false;
  }
  return Boolean(data);
}
