import type { EventStatus } from "@/lib/constants";
import type { UserRole } from "@/lib/types/domain";

/** A metric the dashboard could not read is null, never zero. */
export type Metric = number | null;

export interface AdminOverviewData {
  generatedAt: string;
  range: { from: string; to: string };
  users: {
    total: number;
    today: number;
    week: number;
    month: number;
    inRange: number;
    admins: number;
    suspended: number;
    unverified: number;
  };
  events: {
    total: number;
    published: number;
    archived: number;
    cancelled: number;
    removed: number;
    featured: number;
    inRange: number;
    free: number;
    paid: number;
  };
  saves: { total: number; inRange: number };
  reports: { total: number; open: number; reviewing: number; resolved: number; dismissed: number; inRange: number };
  notifications: {
    total: number;
    unread: number;
    pushSent: number;
    pushPending: number;
    pushFailed: number;
    subscriptions: number;
  };
  visits: { views: number; visitors: number };
  activity: { dau: number; wau: number; mau: number };
}

export interface AdminSeriesRow {
  day: string;
  users: number;
  events: number;
  saves: number;
  reports: number;
  views: number;
  visitors: number;
}

export interface AdminBreakdowns {
  categories: Array<{ category: string; count: number }>;
  cities: Array<{ city: string; count: number }>;
  roles: Array<{ role: UserRole; count: number }>;
  pricing: { free: number; paid: number };
}

export interface AdminAnalytics {
  from: string;
  to: string;
  views: number;
  visitors: number;
  pages: Array<{ path: string; views: number; visitors: number }>;
  devices: Array<{ device: string; views: number }>;
  referrers: Array<{ host: string; views: number }>;
}

export interface AdminUserRow {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  createdAt: string;
  ageVerified: boolean;
  suspendedAt: string | null;
  suspendedReason: string | null;
  lastSignInAt: string | null;
  isMaster: boolean;
  eventCount: number;
  reportsAgainst: number;
}

export interface AdminUserList {
  rows: AdminUserRow[];
  total: number;
}

export interface AdminUserEvent {
  id: string;
  title: string;
  status: EventStatus;
  startsAt: string;
  createdAt: string;
}

export interface AdminAuditEntry {
  id: number;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  detail: Record<string, unknown>;
  result: "ok" | "refused" | "failed";
  createdAt: string;
}

export interface AdminUserDetail extends AdminUserRow {
  emailConfirmedAt: string | null;
  savedCount: number;
  reportCount: number;
  notifications: number;
  unread: number;
  events: AdminUserEvent[];
  recentAudit: AdminAuditEntry[];
}

export interface AdminEventRow {
  id: string;
  title: string;
  status: EventStatus;
  category: string;
  city: string | null;
  venue: string;
  startsAt: string;
  createdAt: string;
  isFree: boolean;
  visibility: "public" | "private";
  organiserId: string;
  organiserName: string;
  saveCount: number;
  openReports: number;
  isFeatured: boolean;
}

export interface AdminEventList {
  rows: AdminEventRow[];
  total: number;
}

export interface AdminEventReportRow {
  id: string;
  reason: string;
  details: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  createdAt: string;
}

export interface AdminEventDetail extends AdminEventRow {
  description: string;
  timezone: string;
  publishedAt: string | null;
  archivedAt: string | null;
  cancelledAt: string | null;
  heroImageUrl: string | null;
  tags: string[];
  organiserEmail: string;
  notificationCount: number;
  tiers: Array<{ name: string; price: number }>;
  reports: AdminEventReportRow[];
}

export interface AdminStorageReport {
  checkedAt: string;
  database: { sizeBytes: number; tables: Array<{ table: string; bytes: number }> };
  storage: { objects: number; bytes: number } | null;
  storageError: string | null;
}

export interface AdminNotificationStats {
  checkedAt: string;
  byKind: Array<{ kind: string; count: number }>;
  totals: {
    total: number;
    unread: number;
    pushSent: number;
    pushPending: number;
    pushFailed: number;
    subscriptions: number;
    subscriptionsWithError: number;
  };
  reminders: { pending: number; sent: number; overdue: number };
  lastDeliveryAt: string | null;
  lastCreatedAt: string | null;
}

export interface AdminFailedNotification {
  id: string;
  kind: string;
  attempts: number;
  error: string | null;
  createdAt: string;
  userId: string;
}

export interface AdminAuditList {
  rows: AdminAuditEntry[];
  total: number;
}

export type HealthStatus = "verified" | "degraded" | "unavailable" | "unverified";

export interface HealthCheck {
  id: string;
  label: string;
  status: HealthStatus;
  detail: string;
}

export interface AdminHealthReport {
  checkedAt: string;
  checks: HealthCheck[];
}
