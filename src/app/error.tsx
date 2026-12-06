"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  hardReload,
  recordRecoveryAttempt,
  recoveryTarget,
  resetRecoveryAttempts,
} from "@/lib/navigation/recovery";

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

const getOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);
const getOnlineOnServer = () => true;

export default function ErrorScreen({ error }: { error: Error & { digest?: string } }) {
  const [target] = useState(() =>
    typeof window === "undefined"
      ? "/"
      : recoveryTarget(window.location.pathname, window.location.search, window.location.hash),
  );
  const [exhausted, setExhausted] = useState(false);
  const online = useSyncExternalStore(subscribeOnline, getOnline, getOnlineOnServer);

  useEffect(() => {
    console.error(error);
  }, [error]);

  const retry = () => {
    if (!online) return;
    const state = recordRecoveryAttempt(sessionStore(), target, Date.now());
    if (state.exhausted) {
      setExhausted(true);
      return;
    }
    hardReload(target);
  };

  const retryOnceMore = () => {
    if (!online) return;
    resetRecoveryAttempts(sessionStore());
    hardReload(target);
  };

  return (
    <div className="page">
      <div className="body">
        <div className="pad" style={{ paddingTop: 64 }}>
          <div className="emp">
            <b>{exhausted ? "Still no luck" : "Something went wrong"}</b>
            <br />
            {exhausted
              ? "Oblee still can't load this screen. Check your connection, then try once more. If it keeps failing, head back to discovery."
              : "Oblee could not load that screen. Try again to reload it."}
            <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                onClick={exhausted ? retryOnceMore : retry}
                disabled={!online}
                aria-describedby={!online ? "recovery-offline" : undefined}
              >
                {exhausted ? "Try once more" : "Try again"}
              </button>
              <Link className="btn o" href="/">
                Back to discovery
              </Link>
            </div>
            {!online ? (
              <p id="recovery-offline" role="status" className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                You’re offline. Reconnect and the button will work again.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
