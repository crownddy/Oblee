import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { SUPABASE_URL } from "@/lib/supabase/config";

const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

export const isSupabaseAdminConfigured = Boolean(SUPABASE_URL && serviceRoleKey);

/**
 * Service-role client for server-only jobs. Never import this module from a
 * client component: the key bypasses RLS and must stay on the server.
 */
export function createSupabaseAdminClient(): SupabaseClient<Database> {
  if (!isSupabaseAdminConfigured) {
    throw new Error("Supabase service role is not configured.");
  }
  return createClient<Database>(SUPABASE_URL, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
