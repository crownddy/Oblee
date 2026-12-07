import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  browserAlertsEnabled,
  browserEnvironment,
  permissionState,
  pushCapability,
  setBrowserAlertsEnabled,
  shouldUseBrowserAlert,
  showBrowserNotification,
  urlBase64ToUint8Array,
  type BrowserEnvironment,
} from "@/lib/push/browser";

const baseEnvironment: BrowserEnvironment = {
  isSecureContext: true,
  hasNotification: true,
  permission: "granted",
  hasServiceWorker: true,
  hasPushManager: true,
  isIos: false,
  isStandalone: false,
  hasVapidKey: true,
};

let visibility: DocumentVisibilityState = "hidden";
function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
}

const shown: Array<{ title: string; options?: NotificationOptions }> = [];

class FakeNotification {
  static permission: NotificationPermission = "granted";
  constructor(title: string, options?: NotificationOptions) {
    shown.push({ title, options });
  }
}

beforeEach(() => {
  shown.length = 0;
  setVisibility("hidden");
  window.localStorage.clear();
  FakeNotification.permission = "granted";
  vi.stubGlobal("Notification", FakeNotification);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("browser notification capability", () => {
  it("reports unsupported, insecure and permission states", () => {
    expect(permissionState({ ...baseEnvironment, isSecureContext: false })).toBe("insecure");
    expect(permissionState({ ...baseEnvironment, hasNotification: false })).toBe("unsupported");
    expect(permissionState({ ...baseEnvironment, permission: "default" })).toBe("default");
    expect(permissionState({ ...baseEnvironment, permission: "denied" })).toBe("denied");
    expect(permissionState(baseEnvironment)).toBe("granted");
  });

  it("distinguishes unsupported, iOS-install, unconfigured and supported push", () => {
    expect(pushCapability({ ...baseEnvironment, hasPushManager: false })).toBe("unsupported");
    expect(pushCapability({ ...baseEnvironment, isIos: true, isStandalone: false })).toBe("ios-install-required");
    expect(pushCapability({ ...baseEnvironment, hasVapidKey: false })).toBe("not-configured");
    expect(pushCapability(baseEnvironment)).toBe("supported");
  });

  it("only uses a browser alert for a granted, enabled background tab", () => {
    expect(shouldUseBrowserAlert(baseEnvironment, true, "hidden")).toBe(true);
    expect(shouldUseBrowserAlert(baseEnvironment, true, "visible")).toBe(false);
    expect(shouldUseBrowserAlert({ ...baseEnvironment, permission: "denied" }, true, "hidden")).toBe(false);
    expect(shouldUseBrowserAlert(baseEnvironment, false, "hidden")).toBe(false);
  });

  it("reads the local alert preference", () => {
    expect(browserAlertsEnabled()).toBe(true);
    setBrowserAlertsEnabled(false);
    expect(browserAlertsEnabled()).toBe(false);
    setBrowserAlertsEnabled(true);
    expect(browserAlertsEnabled()).toBe(true);
  });

  it("detects an insecure browser context", () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
    expect(browserEnvironment().isSecureContext).toBe(false);
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  });
});

describe("browser notification display", () => {
  it("does not show a normal alert in a visible tab", async () => {
    setVisibility("visible");
    expect(await showBrowserNotification("Title", "Body")).toBe(false);
    expect(shown).toHaveLength(0);
  });

  it("shows a normal alert in a hidden tab when permission is granted", async () => {
    expect(await showBrowserNotification("Title", "Body", { tag: "n1" })).toBe(true);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.title).toBe("Title");
    expect(shown[0]?.options?.tag).toBe("n1");
  });

  it("can force a test alert in a visible tab", async () => {
    setVisibility("visible");
    expect(await showBrowserNotification("Test", "Body", { force: true })).toBe(true);
    expect(shown).toHaveLength(1);
  });

  it("stays silent after the member turns browser alerts off", async () => {
    setBrowserAlertsEnabled(false);

    expect(browserAlertsEnabled()).toBe(false);
    expect(await showBrowserNotification("Title", "Body")).toBe(false);
    expect(shown).toHaveLength(0);
  });

  it("does not show anything when permission is denied", async () => {
    FakeNotification.permission = "denied";
    expect(await showBrowserNotification("Title", "Body")).toBe(false);
    expect(shown).toHaveLength(0);
  });

  it("uses an active service worker registration when available", async () => {
    const showNotification = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: vi.fn(async () => ({ showNotification })) },
    });

    expect(await showBrowserNotification("Title", "Body", { force: true })).toBe(true);
    expect(showNotification).toHaveBeenCalledWith(
      "Title",
      expect.objectContaining({ body: "Body", data: { url: "/notifications" } }),
    );
  });

  it("decodes a base64url VAPID key", () => {
    expect([...urlBase64ToUint8Array("AQID")]).toEqual([1, 2, 3]);
    expect([...urlBase64ToUint8Array("_-4")]).toEqual([255, 238]);
  });
});
