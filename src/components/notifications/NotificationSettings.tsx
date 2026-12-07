"use client";

import { useEffect, useMemo, useState, useTransition, useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/Alert";
import { Icon } from "@/components/ui/Icon";
import { useStatusAlert } from "@/components/ui/useStatusAlert";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "@/lib/constants";
import { saveNotificationPreferencesAction } from "@/lib/actions/notifications";
import { deletePushSubscriptionAction } from "@/lib/actions/push";
import {
  browserAlertsEnabled,
  currentPushSubscription,
  removeCurrentPushSubscription,
  setBrowserAlertsEnabled,
} from "@/lib/push/browser";
import {
  notificationSoundEnabled,
  previewNotificationSound,
  setNotificationSoundEnabled,
  subscribeNotificationSound,
} from "@/lib/notifications/sound";
import type { NotificationPreferences } from "@/lib/types/domain";

function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`sw${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span />
    </button>
  );
}

const subscribeNoop = () => () => {};

function clock(value: string): string {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  const date = new Date(2020, 0, 1, hours, minutes);
  return new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit" }).format(date);
}

export function NotificationSettings({ initial }: { initial: NotificationPreferences }) {
  const [allEnabled, setAllEnabled] = useState(initial.allEnabled);
  const [savedEnabled, setSavedEnabled] = useState(initial.savedEventsEnabled);
  const [dayBefore, setDayBefore] = useState(initial.reminderDayBeforeTime);
  const [eventDay, setEventDay] = useState(initial.reminderEventDayTime);
  const [timezone, setTimezone] = useState(initial.timezone);
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const timezones = useMemo(() => {
    if (!mounted) return [initial.timezone];
    const supported =
      (Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.(
        "timeZone",
      ) ?? [];
    return supported.includes(initial.timezone) ? supported : [initial.timezone, ...supported];
  }, [mounted, initial.timezone]);
  const detectedTimezone = useMemo(
    () => (mounted ? Intl.DateTimeFormat().resolvedOptions().timeZone : initial.timezone),
    [mounted, initial.timezone],
  );
  const [categories, setCategories] = useState<NotificationCategory[]>(initial.categories);
  const [state, setState] = useState<{ status: string; message?: string | null }>({ status: "idle" });
  const [pending, startTransition] = useTransition();
  const [deviceAlerts, setDeviceAlerts] = useState(false);
  const [alertsBusy, setAlertsBusy] = useState(false);
  const { alert, dismiss } = useStatusAlert(state, { noticeTone: "success" });
  const soundOn = useSyncExternalStore(subscribeNotificationSound, notificationSoundEnabled, () => true);

  const disabled = !allEnabled;

  // A browser subscription outlives this UI: keep an explicit way to remove it.
  useEffect(() => {
    let cancelled = false;
    void currentPushSubscription()
      .then((subscription) => {
        if (!cancelled) setDeviceAlerts(Boolean(subscription) && browserAlertsEnabled());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const turnOffDeviceAlerts = () => {
    setAlertsBusy(true);
    void (async () => {
      try {
        const subscription = await currentPushSubscription();
        const endpoint = subscription?.endpoint ?? null;
        if (endpoint) {
          const result = await deletePushSubscriptionAction(endpoint);
          if (!result.ok) {
            setState({ status: "error", message: result.error });
            return;
          }
        }
        await removeCurrentPushSubscription();
        setBrowserAlertsEnabled(false);

        // removeCurrentPushSubscription swallows browser errors, so verify the
        // subscription is really gone before claiming success.
        const remaining = await currentPushSubscription();
        if (remaining) {
          setDeviceAlerts(true);
          setState({
            status: "error",
            message:
              "Oblee stopped sending browser alerts, but this browser kept its subscription. Try turning it off again.",
          });
          return;
        }

        setDeviceAlerts(false);
        setState({
          status: "notice",
          message: "Browser alerts are off for this device. In-app notifications are unchanged.",
        });
      } catch {
        setState({ status: "error", message: "Browser alerts could not be turned off on this device." });
      } finally {
        setAlertsBusy(false);
      }
    })();
  };

  // Runs inside the tap itself so the browser counts it as the user's gesture.
  const changeSound = (next: boolean) => {
    setNotificationSoundEnabled(next);
    if (!next) {
      setState({ status: "notice", message: "Notification sound is off on this device." });
      return;
    }
    void previewNotificationSound().then((result) => {
      if (result === "played") {
        setState({
          status: "notice",
          message:
            "Played a test sound. If you did not hear it, raise your volume and check that silent mode is off.",
        });
        return;
      }
      if (result === "unsupported") setNotificationSoundEnabled(false);
      setState({
        status: "error",
        message:
          result === "unsupported"
            ? "This browser cannot play notification sounds, so the setting stays off."
            : "Your browser blocked the test sound. Tap the switch again, check that silent mode is off and your volume is up. Sound is still on and will play when the browser allows it.",
      });
    });
  };

  const toggleCategory = (value: NotificationCategory) => {
    setCategories((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
  };

  const save = () => {
    startTransition(async () => {
      const result = await saveNotificationPreferencesAction({
        allEnabled,
        savedEventsEnabled: savedEnabled,
        reminderDayBeforeTime: dayBefore,
        reminderEventDayTime: eventDay,
        timezone,
        categories,
      });
      setState(
        result.ok
          ? { status: "notice", message: result.message ?? "Notification settings saved." }
          : { status: "error", message: result.error },
      );
    });
  };

  return (
    <>
      <div className="card" style={{ marginTop: 0 }}>
        <div className="arow" style={{ paddingTop: 0 }}>
          <span className="meta">
            <b>All notifications</b>
            <small>When off, Oblee stops creating new notifications for you.</small>
          </span>
          <Switch checked={allEnabled} label="All notifications" onChange={setAllEnabled} />
        </div>

        <div className="arow">
          <span className="meta">
            <b>Saved events</b>
            <small>Reminders, changes, ticket updates, cancellations and archiving.</small>
          </span>
          <Switch
            checked={savedEnabled}
            disabled={disabled}
            label="Saved event notifications"
            onChange={setSavedEnabled}
          />
        </div>

        <div className="arow">
          <span className="meta">
            <b>Notification sound</b>
            <small>Play a sound when a new notification arrives.</small>
          </span>
          <Switch checked={soundOn} label="Notification sound" onChange={changeSound} />
        </div>

        <p className="muted" style={{ fontSize: 11.5, margin: "10px 0 0" }}>
          {disabled
            ? "Turn all notifications on to use the controls below."
            : "Existing notifications stay in your notification centre when you change these settings."}
        </p>

        {deviceAlerts ? (
          <div className="arow" style={{ borderTop: "1px dashed var(--line)", paddingBottom: 0 }}>
            <span className="meta">
              <b>Browser alerts</b>
              <small>On for this device. In-app notifications are unchanged.</small>
            </span>
            <button
              type="button"
              className="btn o sm"
              onClick={turnOffDeviceAlerts}
              disabled={alertsBusy}
              aria-busy={alertsBusy}
              aria-label="Turn off browser alerts on this device"
            >
              {alertsBusy ? "Turning off…" : "Turn off"}
            </button>
          </div>
        ) : null}
      </div>

      <div className="sec" style={{ marginTop: 16 }}>
        <h3 style={{ fontSize: 16 }}>Reminder times</h3>
      </div>
      <div className="card" style={{ marginTop: 0 }}>
        <label className="fl" style={{ marginTop: 0 }}>
          Your time zone
          <input
            className="in"
            list="oblee-timezones"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled || !savedEnabled}
          />
          <datalist id="oblee-timezones">
            {timezones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <small className="muted" style={{ fontSize: 11 }}>
            {detectedTimezone && detectedTimezone !== timezone ? (
              <button
                type="button"
                className="linklike"
                onClick={() => setTimezone(detectedTimezone)}
                disabled={disabled || !savedEnabled}
              >
                Use this device&apos;s time zone ({detectedTimezone})
              </button>
            ) : (
              "Reminder times use this time zone."
            )}
          </small>
        </label>
        <p className="muted" style={{ fontSize: 12, margin: "10px 0" }}>
          Reminder times use your time zone. Event dates use each event&apos;s local time.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="fl" style={{ marginTop: 0 }}>
            Day before
            <input
              className="in"
              type="time"
              value={dayBefore}
              disabled={disabled || !savedEnabled}
              onChange={(event) => setDayBefore(event.target.value)}
            />
            <small className="muted" style={{ fontSize: 11 }}>
              {clock(dayBefore)}
            </small>
          </label>
          <label className="fl" style={{ marginTop: 0 }}>
            Event day
            <input
              className="in"
              type="time"
              value={eventDay}
              disabled={disabled || !savedEnabled}
              onChange={(event) => setEventDay(event.target.value)}
            />
            <small className="muted" style={{ fontSize: 11 }}>
              {clock(eventDay)}
            </small>
          </label>
        </div>
      </div>

      <div className="sec" style={{ marginTop: 16 }}>
        <h3 style={{ fontSize: 16 }}>Category alerts</h3>
        <span className="muted" style={{ fontSize: 12 }}>
          New published events that match
        </span>
      </div>
      <div className="card" style={{ marginTop: 0 }}>
        {NOTIFICATION_CATEGORIES.map((category) => (
          <div className="arow" key={category.value}>
            <span className="meta">
              <b>{category.label}</b>
              <small>{category.description}</small>
            </span>
            <Switch
              checked={categories.includes(category.value)}
              disabled={disabled}
              label={category.label}
              onChange={() => toggleCategory(category.value)}
            />
          </div>
        ))}
        <p className="muted" style={{ fontSize: 11.5, margin: "10px 0 0" }}>
          Category alerts are independent of saved-event notifications.
        </p>
      </div>

      {alert ? (
        <div style={{ marginTop: 12 }}>
          <Alert tone={alert.tone} onDismiss={dismiss} dismissLabel="Dismiss settings message">
            {alert.message}
          </Alert>
        </div>
      ) : null}

      <button
        type="button"
        className="btn full"
        style={{ marginTop: 14 }}
        onClick={save}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? <span className="spin2" /> : <Icon name="check" size={18} />}
        {pending ? "Saving…" : "Save notification settings"}
      </button>
    </>
  );
}
