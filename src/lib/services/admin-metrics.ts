import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AdminRange } from "@/lib/admin/range";
import type {
  AdminAnalytics,
  AdminBreakdowns,
  AdminOverviewData,
  AdminSeriesRow,
} from "@/lib/types/admin";

function log(scope: string, message: string) {
  console.error(`${scope}: ${message}`);
}

export async function getAdminOverview(range: AdminRange): Promise<AdminOverviewData | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_overview", {
    p_from: range.from.toISOString(),
    p_to: range.to.toISOString(),
  });
  if (error) {
    log("admin_overview", error.message);
    return null;
  }
  return (data as unknown as AdminOverviewData) ?? null;
}

export async function getAdminSeries(range: AdminRange): Promise<AdminSeriesRow[] | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_series", {
    p_from: range.fromDate,
    p_to: range.toDate,
  });
  if (error) {
    log("admin_series", error.message);
    return null;
  }
  return (data ?? []).map((row) => ({
    day: row.day,
    users: Number(row.users),
    events: Number(row.events),
    saves: Number(row.saves),
    reports: Number(row.reports),
    views: Number(row.views),
    visitors: Number(row.visitors),
  }));
}

export async function getAdminBreakdowns(): Promise<AdminBreakdowns | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_breakdowns");
  if (error) {
    log("admin_breakdowns", error.message);
    return null;
  }
  return (data as unknown as AdminBreakdowns) ?? null;
}

export async function getAdminAnalytics(range: AdminRange): Promise<AdminAnalytics | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_analytics", {
    p_from: range.fromDate,
    p_to: range.toDate,
  });
  if (error) {
    log("admin_analytics", error.message);
    return null;
  }
  return (data as unknown as AdminAnalytics) ?? null;
}
