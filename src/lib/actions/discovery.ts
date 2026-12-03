"use server";

import { refresh } from "next/cache";
import { listPublishedEvents } from "@/lib/services/events";
import type { SimpleActionResult } from "@/lib/actions/events";
import { refreshFailureMessage, withRefreshTimeout } from "@/lib/utils/refresh";

/**
 * Server half of pull-to-refresh. A failed re-render cannot be reported back to
 * the gesture, so the catalogue is read first: when the backend is unreachable
 * the screen gets an inline error instead of the error boundary replacing it.
 * `refresh()` then re-renders this route and ships the new RSC payload in the
 * same round trip, which is what makes newly published events and featured
 * placements appear without a full page reload.
 *
 * The timeout releases the caller after 15 seconds. It cannot cancel a query
 * already running in Postgres, so this action never reports server-side
 * cancellation; it only stops waiting.
 */
export async function refreshDiscoveryAction(): Promise<SimpleActionResult> {
  try {
    // Same read path the screen uses, trimmed to a single row: a cheap liveness
    // check that also proves RLS and the session still work.
    await withRefreshTimeout(listPublishedEvents({ page: 1, pageSize: 1 }));
    refresh();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: refreshFailureMessage(error) };
  }
}
