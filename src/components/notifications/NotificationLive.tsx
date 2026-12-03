"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const SEEN_KEY = "oblee:notification-popups";
const MAX_SEEN = 50;
const AUTO_DISMISS_MS = 10_000;

export interface IncomingNotification {
  id: string;
  title: string;
  body: string;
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

export function NotificationLive() {
  const [popup, setPopup] = useState<IncomingNotification | null>(null);
  const seen = useRef<Set<string>>(new Set());

  useEffect(() => {
    seen.current = readSeen();
  }, []);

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
          if (cancelled || !data.session) return;

          const userId = data.session.user.id;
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
                const row = payload.new as Partial<IncomingNotification>;
                if (!row.id || !row.title || !row.body) return;
                if (!shouldShowPopup(seen.current, row.id)) return;

                seen.current.add(row.id);
                writeSeen(seen.current);
                window.dispatchEvent(new CustomEvent("oblee:notification", { detail: row }));
                setPopup({ id: row.id, title: row.title, body: row.body });
              },
            )
            .subscribe();

          unsubscribe = () => {
            void supabase.removeChannel(channel);
          };
        })
        .catch(() => {
          // Realtime is optional; the notification centre still works.
        });
    } catch {
      // Missing config or a blocked websocket: no popup, no crash.
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!popup) return;
    const timer = window.setTimeout(() => setPopup(null), AUTO_DISMISS_MS);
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
