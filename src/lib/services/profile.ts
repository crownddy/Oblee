import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const NAME_CHANGE_WINDOW_DAYS = 30;

export interface NameStatus {
  /** True when the 30-day window has passed (or the name was never changed). */
  canChange: boolean;
  lastChangedAt: string | null;
  nextChangeAt: string | null;
}

const UNAVAILABLE: NameStatus = { canChange: false, lastChangedAt: null, nextChangeAt: null };

/**
 * Name eligibility for the signed-in member. The timestamp lives in the database
 * and `can_change` is computed there with the server clock, so nothing here is
 * trusted for enforcement - update_my_name() re-checks before it writes.
 */
export async function getMyNameStatus(): Promise<NameStatus> {
  if (!isSupabaseConfigured) return UNAVAILABLE;
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return UNAVAILABLE;

    const { data, error } = await supabase.rpc("my_name_status");
    if (error || !data) return UNAVAILABLE;

    const raw = data as {
      can_change?: boolean;
      last_changed_at?: string | null;
      next_change_at?: string | null;
    };

    return {
      canChange: Boolean(raw.can_change),
      lastChangedAt: raw.last_changed_at ?? null,
      nextChangeAt: raw.next_change_at ?? null,
    };
  } catch {
    return UNAVAILABLE;
  }
}
