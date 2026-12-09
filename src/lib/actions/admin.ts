"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CONFIG_REQUIRED_MESSAGE, isSupabaseConfigured } from "@/lib/supabase/config";
import type { UserRole } from "@/lib/types/domain";
import type { SimpleActionResult } from "@/lib/actions/events";

export async function setFeaturedAction(
  eventId: string,
  featured: boolean,
  rank = 0,
): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_event_featured", {
    p_event_id: eventId,
    p_featured: featured,
    p_rank: rank,
  });

  if (error) {
    console.error("set_event_featured", error.message);
    return { ok: false, error: "Could not update featured placement." };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeEventAction(eventId: string): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("remove_event", { p_event_id: eventId });

  if (error) {
    console.error("remove_event", error.message);
    return { ok: false, error: "Could not remove this event." };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setReportStatusAction(
  reportId: string,
  status: "reviewing" | "resolved" | "dismissed",
): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("resolve_event_report", {
    p_report_id: reportId,
    p_status: status,
  });

  if (error) {
    console.error("resolve_event_report", error.message);
    return { ok: false, error: "Could not update this report." };
  }

  revalidatePath("/admin/reports");
  return { ok: true };
}

export async function setUserRoleAction(userId: string, role: UserRole): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_user_role", { p_user_id: userId, p_role: role });

  if (error) {
    console.error("set_user_role", error.message);
    return { ok: false, error: /own role/i.test(error.message) ? "You cannot change your own role." : "Could not change this role." };
  }

  revalidatePath("/admin/users");
  return { ok: true };
}

export async function setUserSuspendedAction(
  userId: string,
  suspended: boolean,
  reason = "",
): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_user_suspended", {
    p_user_id: userId,
    p_suspended: suspended,
    p_reason: reason.trim() || null,
  });

  if (error) {
    console.error("set_user_suspended", error.message);
    if (/own account/i.test(error.message)) return { ok: false, error: "You cannot suspend your own account." };
    if (/master administrator/i.test(error.message)) {
      return { ok: false, error: "The master administrator cannot be suspended." };
    }
    return { ok: false, error: suspended ? "Could not suspend this account." : "Could not restore this account." };
  }

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
  return { ok: true };
}

export async function restoreEventAction(eventId: string): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("restore_event", { p_event_id: eventId });

  if (error) {
    console.error("restore_event", error.message);
    return { ok: false, error: "Could not restore this event." };
  }

  revalidatePath("/", "layout");
  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true };
}

export async function archiveEventAction(eventId: string): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("archive_event", { p_event_id: eventId });

  if (error) {
    console.error("archive_event", error.message);
    return { ok: false, error: "Could not archive this event." };
  }

  revalidatePath("/", "layout");
  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true };
}

export async function cancelEventAction(eventId: string): Promise<SimpleActionResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_event", { p_event_id: eventId });

  if (error) {
    console.error("cancel_event", error.message);
    return { ok: false, error: "Could not cancel this event." };
  }

  revalidatePath("/", "layout");
  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true };
}

export type BroadcastResult = { ok: true; recipients: number } | { ok: false; error: string };

export async function broadcastNotificationAction(
  title: string,
  body: string,
): Promise<BroadcastResult> {
  await requireAdmin();
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (cleanTitle.length < 3) return { ok: false, error: "Give the announcement a title of at least 3 characters." };
  if (cleanTitle.length > 120) return { ok: false, error: "Keep the title to 120 characters or fewer." };
  if (cleanBody.length < 3) return { ok: false, error: "Give the announcement a body of at least 3 characters." };
  if (cleanBody.length > 600) return { ok: false, error: "Keep the body to 600 characters or fewer." };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_broadcast_notification", {
    p_title: cleanTitle,
    p_body: cleanBody,
  });

  if (error) {
    console.error("admin_broadcast_notification", error.message);
    return { ok: false, error: "Could not send this announcement." };
  }

  revalidatePath("/admin/notifications");
  revalidatePath("/notifications");
  return { ok: true, recipients: Number(data ?? 0) };
}

/** Drops page views past the retention window. Keeps at least a week. */
export async function pruneAnalyticsAction(): Promise<void> {
  await requireAdmin();
  if (!isSupabaseConfigured) return;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("prune_page_views", { p_keep_days: 120 });
  if (error) {
    console.error("prune_page_views", error.message);
    return;
  }
  revalidatePath("/admin/analytics");
}
