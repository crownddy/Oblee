"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/Alert";
import { Icon } from "@/components/ui/Icon";
import { deletePushSubscriptionAction, savePushSubscriptionAction, sendTestPushAction } from "@/lib/actions/push";
import {
  browserAlertsEnabled,
  browserEnvironment,
  currentPushSubscription,
  ensurePushSubscription,
  permissionState,
  pushCapability,
  removeCurrentPushSubscription,
  setBrowserAlertsEnabled,
  showBrowserNotification,
  type BrowserPermissionState,
  type PushCapability,
} from "@/lib/push/browser";

export interface BrowserAlertCopy {
  label: string;
  description: string;
}

export function browserAlertCopy(
  permission: BrowserPermissionState,
  capability: PushCapability,
  alertsOn: boolean,
  subscribed: boolean,
): BrowserAlertCopy {
  if (permission === "unsupported") {
    return {
      label: "Not supported",
      description: "This browser does not support notifications. Oblee in-app notifications still work.",
    };
  }
  if (permission === "insecure") {
    return {
      label: "Needs HTTPS",
      description: "Browser alerts only work on HTTPS or localhost. Oblee in-app notifications still work.",
    };
  }
  if (permission === "denied") {
    return {
      label: "Blocked",
      description:
        "Notifications are blocked for this site. Open your browser's site settings to allow them; Oblee cannot ask again.",
    };
  }
  if (permission === "default" || !alertsOn) {
    return {
      label: "Off",
      description: "Enable browser alerts to see reminders outside Oblee, including in a background tab.",
    };
  }
  if (capability === "ios-install-required") {
    return {
      label: "On while Oblee is open",
      description:
        "On iPhone and iPad, add Oblee to your Home Screen first. Background alerts are only available in the installed app.",
    };
  }
  if (capability === "not-configured") {
    return {
      label: "On while Oblee is open",
      description:
        "This deployment has not configured background push. Alerts still appear while Oblee is open.",
    };
  }
  if (capability === "unsupported") {
    return {
      label: "On while Oblee is open",
      description: "This browser cannot receive background push. Alerts still appear while Oblee is open.",
    };
  }
  return {
    label: subscribed ? "On, including background" : "On while Oblee is open",
    description: subscribed
      ? "Oblee can alert you even when this browser tab is closed."
      : "Oblee can alert you while the app is open. Enable again if background alerts stop.",
  };
}

type Message = { tone: "success" | "error" | "info"; text: string };

const subscribeNoop = () => () => {};

export function BrowserNotificationSettings() {
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const [permission, setPermission] = useState<BrowserPermissionState>(() =>
    permissionState(browserEnvironment()),
  );
  const [capability, setCapability] = useState<PushCapability>(() => pushCapability(browserEnvironment()));
  const [alertsOn, setAlertsOn] = useState(() => {
    const env = browserEnvironment();
    return permissionState(env) === "granted" && browserAlertsEnabled();
  });
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const env = browserEnvironment();
      if (cancelled) return;
      setPermission(permissionState(env));
      setCapability(pushCapability(env));
      setAlertsOn(permissionState(env) === "granted" && browserAlertsEnabled());
      const subscription = await currentPushSubscription();
      if (!cancelled) setSubscribed(Boolean(subscription));
    };

    void refresh();

    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "oblee:pushsubscriptionchange") void refresh();
    };

    window.addEventListener("focus", onVisible);
    window.addEventListener("oblee:push-subscription", refresh);
    document.addEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.addEventListener("message", onMessage);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("oblee:push-subscription", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);

  const enable = async () => {
    setBusy(true);
    setMessage(null);

    try {
      const env = browserEnvironment();
      let nextPermission = env.permission;
      if (nextPermission === "default") {
        nextPermission = await window.Notification.requestPermission();
      }

      const nextEnv = { ...env, permission: nextPermission };
      const nextPermissionState = permissionState(nextEnv);
      const nextCapability = pushCapability(nextEnv);
      setPermission(nextPermissionState);
      setCapability(nextCapability);

      if (nextPermission !== "granted") {
        setAlertsOn(false);
        setMessage({
          tone: "error",
          text:
            nextPermission === "denied"
              ? "Notifications are blocked. Open your browser's site settings to allow Oblee notifications."
              : "Browser alerts were not enabled.",
        });
        return;
      }

      setBrowserAlertsEnabled(true);
      setAlertsOn(true);

      if (nextCapability === "supported") {
        const subscription = await ensurePushSubscription();
        if (subscription) {
          const saved = await savePushSubscriptionAction(subscription.toJSON());
          if (saved.ok) {
            setSubscribed(true);
            window.dispatchEvent(new Event("oblee:push-subscription"));
            setMessage({ tone: "success", text: saved.message });
          } else {
            setMessage({ tone: "error", text: saved.error });
          }
        } else {
          setMessage({
            tone: "error",
            text: "Browser alerts are on, but this device could not register for background push.",
          });
        }
      } else if (nextCapability === "ios-install-required") {
        setMessage({
          tone: "info",
          text: "Alerts are on while Oblee is open. Add Oblee to your Home Screen for background alerts.",
        });
      } else if (nextCapability === "not-configured") {
        setMessage({
          tone: "info",
          text: "Alerts are on while Oblee is open. Background push is not configured on this deployment.",
        });
      } else {
        setMessage({
          tone: "info",
          text: "Alerts are on while Oblee is open. This browser cannot receive background push.",
        });
      }

      await showBrowserNotification(
        "Oblee alerts are on",
        "You will see saved-event reminders here.",
        { force: true, tag: "oblee-alerts-on" },
      );
    } catch {
      setMessage({ tone: "error", text: "Browser alerts could not be enabled on this device." });
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      let deleteError: string | null = null;
      const endpoint = await removeCurrentPushSubscription();
      if (endpoint) {
        const result = await deletePushSubscriptionAction(endpoint);
        if (!result.ok) deleteError = result.error;
      }
      setBrowserAlertsEnabled(false);
      setAlertsOn(false);
      setSubscribed(false);
      window.dispatchEvent(new Event("oblee:push-subscription"));
      setMessage(
        deleteError
          ? { tone: "error", text: deleteError }
          : { tone: "info", text: "Browser alerts are off for this device. In-app notifications are unchanged." },
      );
    } catch {
      setMessage({ tone: "error", text: "Browser alerts could not be turned off on this device." });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (subscribed) {
        const result = await sendTestPushAction();
        setMessage({ tone: result.ok ? "success" : "error", text: result.ok ? result.message : result.error });
        return;
      }
      const shown = await showBrowserNotification(
        "Oblee test notification",
        "Browser alerts are working. This is how a reminder will look.",
        { force: true, tag: "oblee-test" },
      );
      setMessage({
        tone: shown ? "success" : "error",
        text: shown
          ? "Test notification shown."
          : "The browser did not show the test. Check your notification settings.",
      });
    } catch {
      setMessage({ tone: "error", text: "The test notification could not be sent." });
    } finally {
      setBusy(false);
    }
  };

  const copy = browserAlertCopy(permission, capability, alertsOn, subscribed);
  const canEnable =
    permission === "default" ||
    (permission === "granted" &&
      (!alertsOn || (capability === "supported" && !subscribed)));

  return (
    <>
      <div className="card" style={{ marginTop: 0 }}>
        <div className="arow" style={{ paddingTop: 0 }}>
          <span className="meta">
            <b>Browser alerts</b>
            <small>Alerts outside Oblee, including when this tab is in the background.</small>
          </span>
          <span className="badge" role="status">
            {mounted ? copy.label : "Checking…"}
          </span>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: "0 0 10px" }}>
          {copy.description}
        </p>
        <p className="muted" style={{ fontSize: 11.5, margin: "0 0 10px" }}>
          In-app notifications always appear in your notification centre. Browser alerts are a separate permission
          controlled by this browser.
        </p>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canEnable ? (
            <button type="button" className="btn o sm" onClick={enable} disabled={busy} aria-busy={busy}>
              <Icon name="bell" size={16} />
              {busy
                ? "Enabling…"
                : permission === "granted" && alertsOn && capability === "supported" && !subscribed
                  ? "Enable background alerts"
                  : "Enable browser alerts"}
            </button>
          ) : null}
          {permission === "granted" && alertsOn ? (
            <button type="button" className="btn o sm" onClick={disable} disabled={busy}>
              Turn off
            </button>
          ) : null}
          {permission === "granted" && alertsOn ? (
            <button type="button" className="btn o sm" onClick={test} disabled={busy}>
              Send test
            </button>
          ) : null}
        </div>

        {message ? (
          <div style={{ marginTop: 10 }}>
            <Alert
              tone={message.tone}
              onDismiss={() => setMessage(null)}
              dismissLabel="Dismiss browser alert message"
            >
              {message.text}
            </Alert>
          </div>
        ) : null}
      </div>
    </>
  );
}
