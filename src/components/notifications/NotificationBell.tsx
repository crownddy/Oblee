"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { getUnreadNotificationCountAction } from "@/lib/actions/notifications";

export const MAX_BADGE = 99;

/** "99+" past the cap; an empty string means "no badge". */
export function badgeText(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > MAX_BADGE ? `${MAX_BADGE}+` : String(Math.trunc(count));
}

export function NotificationBell() {
  const [count, setCount] = useState(0);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const sequence = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    // Coalesce bursts: one request at a time, plus one more if anything arrived
    // while it was in flight.
    if (inFlight.current) {
      pending.current = true;
      return;
    }

    inFlight.current = true;
    try {
      do {
        pending.current = false;
        const request = ++sequence.current;

        let snapshot: Awaited<ReturnType<typeof getUnreadNotificationCountAction>>;
        try {
          snapshot = await getUnreadNotificationCountAction();
        } catch {
          // A failed read keeps the last known count; the next event retries.
          return;
        }

        // Ignore a response overtaken by a newer request or by unmounting.
        if (!mounted.current || request !== sequence.current) return;

        // The count is always the server's, for the viewer it resolved. A new
        // or absent viewer replaces the value instead of inheriting it.
        setCount(snapshot.userId === null ? 0 : snapshot.count);
      } while (pending.current && mounted.current);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();

    const onChange = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("oblee:notification", onChange);
    window.addEventListener("oblee:notification-read", onChange);
    window.addEventListener("focus", onChange);
    window.addEventListener("online", onChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("oblee:notification", onChange);
      window.removeEventListener("oblee:notification-read", onChange);
      window.removeEventListener("focus", onChange);
      window.removeEventListener("online", onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const text = badgeText(count);
  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";

  return (
    <Link className="bell" href="/notifications" aria-label={label}>
      <Icon name="bell" size={20} />
      {text ? (
        <span className="bell-badge" aria-hidden="true">
          {text}
        </span>
      ) : null}
    </Link>
  );
}
