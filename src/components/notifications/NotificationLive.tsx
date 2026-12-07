"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  dispatchMyNotificationsAction,
  listNotificationsAction,
} from "@/lib/actions/notifications";
import { savePushSubscriptionAction } from "@/lib/actions/push";
import { pickCatchUpNotification } from "@/lib/notifications/delivery";
import { playNotificationSound, unlockNotificationSound } from "@/lib/notifications/sound";
import {
  browserAlertsEnabled,
  browserEnvironment,
  ensurePushSubscription,
  permissionState,
  registerNotificationServiceWorker,
  showBrowserNotification,
} from "@/lib/push/browser";
import { isPushPublicConfigured } from "@/lib/push/config";
import type { NotificationKind } from "@/lib/types/database";

const SEEN_KEY = "oblee:notification-popups";
const MAX_SEEN = 50;
const AUTO_DISMISS_MS = 12_000;
const TICK_MS = 60_000;

export interface IncomingNotification {
  id: string;
  title: string;
  body: string;
  kind?: NotificationKind;
  createdAt?: string;
}

/** Pure so the "never show the same popup twice" rule is testable. */
export function shouldShowPopup(seen: Set<string>, id: string): boolean {
  return Boolean(id) && !seen.has(id);
}

function readSeen(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.sessionStorage.getItem(SEEN_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function writeSeen(seen: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-MAX_SEEN)));
  } catch {
    // Storage can be disabled; the in-memory set still prevents a repeat.
  }
}

function remember(seen: Set<string>, id: string) {
  seen.add(id);
  while (seen.size > MAX_SEEN) {
    const oldest = seen.values().next().value;
    if (!oldest) break;
    seen.delete(oldest);
  }
  writeSeen(seen);
}

function forget(seen: Set<string>, id: string) {
  seen.delete(id);
  writeSeen(seen);
}

export function NotificationLive() {
  const [popup, setPopup] = useState<IncomingNotification | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const active = useRef(true);
  const signedIn = useRef(false);

  useEffect(() => {
    active.current = true;
    seen.current = readSeen();

    // A push shown by the service worker is already visible to the user. Mark
    // it before the next catch-up tick so returning to the tab does not show a
    // second popup for the same notification.
    const onWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === "oblee:pushshown" && typeof event.data.id === "string") {
        remember(seen.current, event.data.id);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onWorkerMessage);

    return () => {
      active.current = false;
      navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
    };
  }, []);

  // Audio stays blocked until a gesture; the first tap or key press unlocks it.
  // Coming back to the tab also resumes a context Safari interrupted.
  useEffect(() => {
    const unlock = () => {
      void unlockNotificationSound();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") unlock();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    window.addEventListener("touchstart", unlock, { once: true, passive: true });
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const present = useCallback(async (row: IncomingNotification, live = false) => {
    if (!active.current || !shouldShowPopup(seen.current, row.id)) return;

    // Reserve synchronously so two overlapping ticks cannot show the same
    // notification twice while the browser notification call is in flight.
    remember(seen.current, row.id);

    // Update the bell and the notification centre even when the popup is
    // suppressed because the tab is hidden.
    window.dispatchEvent(new CustomEvent("oblee:notification", { detail: row }));

    // A chime is only for a matching event that arrives while Oblee is open.
    // Catch-up on reopen passes live=false, so old alerts stay silent.
    if (live && row.kind === "category_match") void playNotificationSound();

    if (document.visibilityState === "visible") {
      if (active.current) setPopup(row);
      return;
    }

    const shown = await showBrowserNotification(row.title, row.body, {
      tag: `oblee-${row.id}`,
    });
    if (!shown) forget(seen.current, row.id);
  }, []);

  const catchUp = useCallback(async () => {
    let result: Awaited<ReturnType<typeof listNotificationsAction>>;
    try {
      result = await listNotificationsAction();
    } catch {
      return;
    }
    if (!result.ok) return;
    const next = pickCatchUpNotification(result.notifications, seen.current);
    if (next) {
      await present(
        { id: next.id, title: next.title, body: next.body, kind: next.kind, createdAt: next.createdAt },
        false,
      );
    }
  }, [present]);

  const tick = useCallback(async () => {
    if (!signedIn.current) return;
    try {
      await dispatchMyNotificationsAction();
      await catchUp();
    } catch {
      // A transient network failure is retried on the next tick.
    }
  }, [catchUp]);

  useEffect(() => {
    void registerNotificationServiceWorker();
    void tick();

    // Keep the user-scoped dispatcher running even while the tab is hidden.
    // Browsers throttle background timers, so this is a fallback; the scheduled
    // dispatcher and Web Push are still the reliable path for a closed tab.
    const interval = window.setInterval(() => {
      void tick();
    }, TICK_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    const onOnline = () => {
      void tick();
    };

    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [tick]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (typeof window === "undefined") return;

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    try {
      const supabase = createSupabaseBrowserClient();
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (cancelled) return;
          if (!data.session) {
            signedIn.current = false;
            return;
          }

          signedIn.current = true;
          const userId = data.session.user.id;
          void tick();

          // Re-save an existing browser subscription so a shared browser is
          // always assigned to the member who is signed in now.
          const syncPush = () => {
            if (!browserAlertsEnabled()) return;
            if (permissionState(browserEnvironment()) !== "granted" || !isPushPublicConfigured) return;
            void ensurePushSubscription()
              .then((subscription) => {
                if (!subscription) return;
                void savePushSubscriptionAction(subscription.toJSON())
                  .then(() => window.dispatchEvent(new Event("oblee:push-subscription")))
                  .catch(() => {});
              })
              .catch(() => {});
          };
          syncPush();

          const onWorkerMessage = (event: MessageEvent) => {
            if (event.data?.type === "oblee:pushsubscriptionchange") syncPush();
          };
          const onSync = () => {
            if (document.visibilityState === "visible") syncPush();
          };
          navigator.serviceWorker?.addEventListener("message", onWorkerMessage);
          window.addEventListener("online", syncPush);
          window.addEventListener("focus", onSync);
          document.addEventListener("visibilitychange", onSync);

          const channel = supabase
            .channel("oblee-notifications")
            .on(
              "postgres_changes",
              {
                event: "INSERT",
                schema: "public",
                table: "notifications",
                filter: `user_id=eq.${userId}`,
              },
              (payload) => {
                const row = payload.new as Partial<IncomingNotification> & { created_at?: string };
                if (!row.id || !row.title || !row.body) return;
                void present(
                  {
                    id: row.id,
                    title: row.title,
                    body: row.body,
                    kind: row.kind,
                    createdAt: row.created_at,
                  },
                  true,
                );
              },
            )
            .subscribe((status) => {
              if (status === "SUBSCRIBED") void tick();
            });

          unsubscribe = () => {
            navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
            window.removeEventListener("online", syncPush);
            window.removeEventListener("focus", onSync);
            document.removeEventListener("visibilitychange", onSync);
            void supabase.removeChannel(channel);
          };
        })
        .catch(() => {
          // Realtime is optional; polling and catch-up still run.
        });
    } catch {
      // Missing config or a blocked websocket: no popup, no crash.
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [present, tick]);

  useEffect(() => {
    if (!popup) return;
    const timer = window.setTimeout(() => {
      if (active.current) setPopup(null);
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [popup]);

  if (!popup) return null;

  return (
    <div className="notifpop" role="status" aria-live="polite">
      <span className="notifpop-ic" aria-hidden="true">
        <Icon name="bell" size={18} />
      </span>
      <div className="notifpop-body">
        <b>{popup.title}</b>
        <p>{popup.body}</p>
        <div className="notifpop-act">
          <Link href="/notifications" onClick={() => setPopup(null)}>
            Open notifications
          </Link>
          <button type="button" onClick={() => setPopup(null)}>
            Dismiss
          </button>
        </div>
      </div>
      <button
        type="button"
        className="notifpop-x"
        onClick={() => setPopup(null)}
        aria-label="Dismiss notification"
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}
