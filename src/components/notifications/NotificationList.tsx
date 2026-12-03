"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/Alert";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/lib/actions/notifications";
import { formatNotificationTime } from "@/lib/utils/format";
import type { AppNotification } from "@/lib/types/domain";

export function NotificationList({ initial }: { initial: AppNotification[] }) {
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const unread = items.filter((item) => !item.readAt).length;

  const markOne = (id: string) => {
    startTransition(async () => {
      const result = await markNotificationReadAction(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      const readAt = new Date().toISOString();
      setItems((current) => current.map((item) => (item.id === id ? { ...item, readAt } : item)));
      window.dispatchEvent(new Event("oblee:notification"));
    });
  };

  const markAll = () => {
    startTransition(async () => {
      const result = await markAllNotificationsReadAction();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      const readAt = new Date().toISOString();
      setItems((current) => current.map((item) => (item.readAt ? item : { ...item, readAt })));
      window.dispatchEvent(new Event("oblee:notification"));
    });
  };

  if (items.length === 0) {
    return (
      <div className="ok">
        <h3>No notifications yet</h3>
        <p className="muted" style={{ marginTop: 6 }}>
          Save an event and Oblee will remind you before it starts, and tell you if it changes.
        </p>
        <Link className="btn full" href="/explore" style={{ marginTop: 16 }}>
          Explore events
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="sec" style={{ marginTop: 0 }}>
        <h3 style={{ fontSize: 16 }}>{unread > 0 ? `${unread} unread` : "All caught up"}</h3>
        <button
          type="button"
          className="btn o sm"
          onClick={markAll}
          disabled={pending || unread === 0}
        >
          Mark all as read
        </button>
      </div>

      {error ? (
        <div style={{ marginTop: 10 }}>
          <Alert tone="error" onDismiss={() => setError(null)} dismissLabel="Dismiss notification error">
            {error}
          </Alert>
        </div>
      ) : null}

      <div className="nlist" style={{ marginTop: 10 }}>
        {items.map((item) => (
          <article key={item.id} className={`nrow${item.readAt ? "" : " unread"}`}>
            <span className="ndot" aria-hidden="true" />
            <div className="nmeta">
              <b>{item.title}</b>
              <p>{item.body}</p>
              <time dateTime={item.createdAt}>{formatNotificationTime(item.createdAt)}</time>
              <div className="nact">
                {item.eventHref ? (
                  <Link href={item.eventHref}>Open event</Link>
                ) : (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Event unavailable
                  </span>
                )}
                {item.readAt ? (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Read
                  </span>
                ) : (
                  <button type="button" onClick={() => markOne(item.id)} disabled={pending}>
                    Mark as read
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
