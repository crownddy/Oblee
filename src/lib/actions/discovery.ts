"use server";

import { refresh } from "next/cache";
import { listPublishedEvents } from "@/lib/services/events";
import type { SimpleActionResult } from "@/lib/actions/events";

/**
 * Server half of pull-to-refresh. A failed re-render cannot be reported back to
 * the gesture, so the catalogue is read first: when the backend is unreachable
 * the screen gets an inline error instead of the error boundary replacing it.
 * `refresh()` then re-renders this route and ships the new RSC payload in the
 * same round trip, which is what makes newly published events and featured
 * placements appear without a full page reload.
 */
export async function refreshDiscoveryAction(): Promise<SimpleActionResult> {
  try {
    // Same read path the screen uses, trimmed to a single row: a cheap liveness
    // check that also proves RLS and the session still work.
    await listPublishedEvents({ page: 1, pageSize: 1 });
  } catch {
    return { ok: false, error: "Could not refresh events. Check your connection and try again." };
  }

  refresh();
  return { ok: true };
}
