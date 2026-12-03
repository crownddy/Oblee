"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { getUnreadNotificationCountAction } from "@/lib/actions/notifications";

export function NotificationBell() {
  const [count, setCount] = useState(0);

  const refresh = useCallback(() => {
    getUnreadNotificationCountAction()
      .then((next) => setCount(next))
      .catch(() => {
        // A signed-out visitor or a transient read failure just hides the badge.
      });
  }, []);

  useEffect(() => {
    refresh();

    const onChange = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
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

  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";

  return (
    <Link className="bell" href="/notifications" aria-label={label}>
      <Icon name="bell" size={20} />
      {count > 0 ? (
        <span className="bell-badge" aria-hidden="true">
          {count > 9 ? "9+" : count}
        </span>
      ) : null}
    </Link>
  );
}
