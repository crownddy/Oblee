import { VAPID_PUBLIC_KEY, isPushPublicConfigured } from "@/lib/push/config";

const ALERTS_KEY = "oblee:browser-alerts";
const ICON = "/brand/icons/icon-192.png";

export type BrowserPermissionState = "unsupported" | "insecure" | "default" | "granted" | "denied";
export type PushCapability = "supported" | "unsupported" | "ios-install-required" | "not-configured";

export interface BrowserEnvironment {
  isSecureContext: boolean;
  hasNotification: boolean;
  permission: NotificationPermission;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  isIos: boolean;
  isStandalone: boolean;
  hasVapidKey: boolean;
}

export function browserEnvironment(): BrowserEnvironment {
  if (typeof window === "undefined") {
    return {
      isSecureContext: false,
      hasNotification: false,
      permission: "default",
      hasServiceWorker: false,
      hasPushManager: false,
      isIos: false,
      isStandalone: false,
      hasVapidKey: isPushPublicConfigured,
    };
  }

  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isIos = /iPad|iPhone|iPod/.test(nav.userAgent) ||
    (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);

  return {
    isSecureContext: window.isSecureContext,
    hasNotification: "Notification" in window,
    permission: "Notification" in window ? window.Notification.permission : "default",
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    isIos,
    isStandalone:
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(display-mode: standalone)").matches) ||
      nav.standalone === true,
    hasVapidKey: isPushPublicConfigured,
  };
}

export function permissionState(env: BrowserEnvironment): BrowserPermissionState {
  if (!env.isSecureContext) return "insecure";
  if (!env.hasNotification) return "unsupported";
  return env.permission;
}

export function pushCapability(env: BrowserEnvironment): PushCapability {
  if (!env.hasServiceWorker || !env.hasPushManager) return "unsupported";
  if (env.isIos && !env.isStandalone) return "ios-install-required";
  if (!env.hasVapidKey) return "not-configured";
  return "supported";
}

/** Browser alerts are for the background tab; the visible tab uses the in-app popup. */
export function shouldUseBrowserAlert(
  env: BrowserEnvironment,
  alertsEnabled: boolean,
  visibility: DocumentVisibilityState,
): boolean {
  return alertsEnabled && permissionState(env) === "granted" && visibility !== "visible";
}

export function browserAlertsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ALERTS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setBrowserAlertsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) window.localStorage.removeItem(ALERTS_KEY);
    else window.localStorage.setItem(ALERTS_KEY, "off");
  } catch {
    // Storage can be disabled; the subscription still controls server pushes.
  }
}

/** VAPID keys are base64url; PushManager wants the raw bytes. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    return (await registration?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

function sameApplicationServerKey(subscription: PushSubscription): boolean {
  const existing = subscription.options?.applicationServerKey;
  if (!existing) return false;
  const expected = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  const actual = new Uint8Array(existing);
  return (
    actual.length === expected.length &&
    actual.every((byte, index) => byte === expected[index])
  );
}

export async function ensurePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushPublicConfigured) return null;
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return null;
  }
  if (!("Notification" in window) || window.Notification.permission !== "granted") return null;

  const registration = await registerNotificationServiceWorker();
  if (!registration) return null;

  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    if (sameApplicationServerKey(existing)) return existing;
    // A rotated VAPID key makes the old subscription undeliverable. Replace it
    // instead of retrying pushes that the push service will reject forever.
    await existing.unsubscribe().catch(() => {});
  }

  try {
    return await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    });
  } catch {
    return null;
  }
}

export async function removeCurrentPushSubscription(): Promise<string | null> {
  const subscription = await currentPushSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  try {
    await subscription.unsubscribe();
  } catch {
    // The endpoint is still removed server-side by the caller.
  }
  return endpoint;
}

export async function showBrowserNotification(
  title: string,
  body: string,
  options: { tag?: string; force?: boolean } = {},
): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (window.Notification.permission !== "granted") return false;
  if (!options.force) {
    if (!browserAlertsEnabled()) return false;
    if (document.visibilityState === "visible") return false;
  }

  const payload: NotificationOptions = {
    body,
    icon: ICON,
    badge: ICON,
    tag: options.tag ?? "oblee",
    data: { url: "/notifications" },
  };

  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      try {
        await registration.showNotification(title, payload);
        return true;
      } catch {
        // A registration without an active worker cannot show the notification;
        // fall through to the page-level Notification constructor.
      }
    }
    if (typeof window.Notification === "function") {
      new window.Notification(title, payload);
      return true;
    }
  } catch {
    // The browser may reject notification construction in this context.
  }
  return false;
}
