import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { EventStatus } from "@/lib/constants";
import type { EventReport, FeaturedEvent, UserRole } from "@/lib/types/domain";
import type {
  AdminEventDetail,
  AdminEventList,
  AdminEventRow,
  AdminUserDetail,
  AdminUserList,
  AdminUserRow,
} from "@/lib/types/admin";

/** Administrator queries rely on RLS and on the admin-only RPCs, never on a UI check. */

function log(scope: string, message: string) {
  console.error(`${scope}: ${message}`);
}

export interface AdminUserQuery {
  search?: string;
  role?: UserRole | null;
  status?: string;
  page?: number;
  pageSize?: number;
}

const USER_PAGE_SIZE = 25;

export async function adminListUsers(query: AdminUserQuery = {}): Promise<AdminUserList | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const pageSize = Math.min(Math.max(query.pageSize ?? USER_PAGE_SIZE, 1), 100);
  const page = Math.max(query.page ?? 1, 1);

  const { data, error } = await supabase.rpc("admin_list_users", {
    p_search: query.search?.trim() || null,
    p_role: query.role ?? null,
    p_status: query.status && query.status !== "all" ? query.status : "all",
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });

  if (error) {
    log("admin_list_users", error.message);
    return null;
  }

  const rows = data ?? [];
  return {
    total: Number(rows[0]?.total_count ?? 0),
    rows: rows.map(
      (row): AdminUserRow => ({
        id: row.id,
        fullName: row.full_name ?? "",
        email: row.email,
        role: row.role,
        createdAt: row.created_at,
        ageVerified: Boolean(row.age_verified),
        suspendedAt: row.suspended_at,
        suspendedReason: row.suspended_reason,
        lastSignInAt: row.last_sign_in_at,
        isMaster: row.is_master,
        eventCount: Number(row.event_count),
        reportsAgainst: Number(row.reports_against),
      }),
    ),
  };
}

export async function adminUserDetail(userId: string): Promise<AdminUserDetail | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_user_detail", { p_user_id: userId });
  if (error) {
    log("admin_user_detail", error.message);
    return null;
  }
  if (!data) return null;

  const raw = data as Record<string, unknown>;
  return {
    id: String(raw.id),
    fullName: (raw.fullName as string | null) ?? "",
    email: (raw.email as string) ?? "",
    role: raw.role as UserRole,
    createdAt: String(raw.createdAt),
    lastSignInAt: (raw.lastSignInAt as string | null) ?? null,
    emailConfirmedAt: (raw.emailConfirmedAt as string | null) ?? null,
    suspendedAt: (raw.suspendedAt as string | null) ?? null,
    suspendedReason: (raw.suspendedReason as string | null) ?? null,
    ageVerified: Boolean(raw.ageVerified),
    isMaster: Boolean(raw.isMaster),
    eventCount: Number(raw.eventCount ?? 0),
    savedCount: Number(raw.savedCount ?? 0),
    reportCount: Number(raw.reportCount ?? 0),
    notifications: Number(raw.notifications ?? 0),
    unread: Number(raw.unread ?? 0),
    reportsAgainst: Number(raw.reportCount ?? 0),
    events: (raw.events as AdminUserDetail["events"]) ?? [],
    recentAudit: (raw.recentAudit as AdminUserDetail["recentAudit"]) ?? [],
  };
}

export interface AdminEventQuery {
  status?: EventStatus | null;
  search?: string;
  category?: string | null;
  city?: string;
  free?: boolean | null;
  from?: string | null;
  to?: string | null;
  page?: number;
  pageSize?: number;
}

const EVENT_PAGE_SIZE = 25;

export async function adminListEvents(query: AdminEventQuery = {}): Promise<AdminEventList | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const pageSize = Math.min(Math.max(query.pageSize ?? EVENT_PAGE_SIZE, 1), 100);
  const page = Math.max(query.page ?? 1, 1);

  const { data, error } = await supabase.rpc("admin_list_events", {
    p_status: query.status ?? null,
    p_search: query.search?.trim() || null,
    p_category: query.category ?? null,
    p_city: query.city?.trim() || null,
    p_free: typeof query.free === "boolean" ? query.free : null,
    p_from: query.from ?? null,
    p_to: query.to ?? null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });

  if (error) {
    log("admin_list_events", error.message);
    return null;
  }

  const payload = (data ?? {}) as { rows?: AdminEventRow[]; total?: number };
  return { rows: payload.rows ?? [], total: Number(payload.total ?? 0) };
}

export async function adminEventDetail(eventId: string): Promise<AdminEventDetail | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_event_detail", { p_event_id: eventId });
  if (error) {
    log("admin_event_detail", error.message);
    return null;
  }
  return (data as unknown as AdminEventDetail) ?? null;
}

interface ReportRow {
  id: string;
  event_id: string;
  reason: string;
  details: string;
  status: EventReport["status"];
  created_at: string;
  events: { title: string } | { title: string }[] | null;
  reporter: { full_name: string | null } | { full_name: string | null }[] | null;
}

export async function adminListReports(): Promise<EventReport[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("event_reports")
    .select(
      "id, event_id, reason, details, status, created_at, events(title), reporter:profiles!event_reports_reporter_id_fkey(full_name)",
    )
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    log("adminListReports", error.message);
    return [];
  }

  return ((data ?? []) as unknown as ReportRow[]).map((row) => {
    const event = Array.isArray(row.events) ? row.events[0] : row.events;
    const reporter = Array.isArray(row.reporter) ? row.reporter[0] : row.reporter;
    return {
      id: row.id,
      eventId: row.event_id,
      eventTitle: event?.title ?? "Deleted event",
      reporterName: reporter?.full_name ?? "Oblee member",
      reason: row.reason,
      details: row.details,
      status: row.status,
      createdAt: row.created_at,
    };
  });
}

interface FeaturedRow {
  event_id: string;
  rank: number;
  events:
    | { title: string; starts_at: string; status: EventStatus }
    | Array<{ title: string; starts_at: string; status: EventStatus }>
    | null;
}

export async function adminListFeatured(): Promise<FeaturedEvent[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("featured_events")
    .select("event_id, rank, events!inner(title, starts_at, status)")
    .order("rank", { ascending: true })
    .limit(50);

  if (error) {
    log("adminListFeatured", error.message);
    return [];
  }

  return ((data ?? []) as unknown as FeaturedRow[]).map((row) => {
    const event = Array.isArray(row.events) ? row.events[0] : row.events;
    return {
      eventId: row.event_id,
      title: event?.title ?? "Event",
      rank: row.rank,
      startsAt: event?.starts_at ?? "",
      status: event?.status ?? "published",
    };
  });
}

export interface FeaturedCandidate {
  id: string;
  title: string;
  category: string;
  city: string | null;
  startsAt: string;
}

export async function adminListPublishedForFeature(): Promise<FeaturedCandidate[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("events")
    .select("id, title, category, city, starts_at")
    .eq("status", "published")
    .eq("visibility", "public")
    .order("starts_at", { ascending: true })
    .limit(100);

  if (error) {
    log("adminListPublishedForFeature", error.message);
    return [];
  }
  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    category: row.category,
    city: row.city,
    startsAt: row.starts_at,
  }));
}
