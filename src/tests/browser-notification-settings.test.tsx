import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserNotificationSettings } from "@/components/notifications/BrowserNotificationSettings";

const env = vi.hoisted(() => ({
  isSecureContext: true,
  hasNotification: true,
  permission: "granted" as NotificationPermission,
  hasServiceWorker: true,
  hasPushManager: true,
  isIos: false,
  isStandalone: false,
  hasVapidKey: true,
}));
const capability = vi.hoisted(() => ({ value: "supported" as string }));
const saveAction = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true as const, message: "Browser alerts are on for this device." })),
);
const deleteAction = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, message: "Removed." })));
const testAction = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, message: "Test sent." })));
const ensurePush = vi.hoisted(() =>
  vi.fn(async () => ({
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      keys: { p256dh: "p256dh-key", auth: "auth-key" },
    }),
  })),
);
const showNotification = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/lib/actions/push", () => ({
  savePushSubscriptionAction: saveAction,
  deletePushSubscriptionAction: deleteAction,
  sendTestPushAction: testAction,
}));

vi.mock("@/lib/push/browser", () => ({
  browserEnvironment: () => env,
  permissionState: () => env.permission,
  pushCapability: () => capability.value,
  browserAlertsEnabled: () => true,
  setBrowserAlertsEnabled: vi.fn(),
  currentPushSubscription: async () => null,
  ensurePushSubscription: ensurePush,
  removeCurrentPushSubscription: async () => null,
  showBrowserNotification: showNotification,
}));

beforeEach(() => {
  env.permission = "granted";
  capability.value = "supported";
  saveAction.mockClear();
  saveAction.mockResolvedValue({ ok: true, message: "Browser alerts are on for this device." });
  ensurePush.mockClear();
  ensurePush.mockResolvedValue({
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      keys: { p256dh: "p256dh-key", auth: "auth-key" },
    }),
  });
  showNotification.mockClear();
  showNotification.mockResolvedValue(true);
});

afterEach(cleanup);

describe("BrowserNotificationSettings", () => {
  it("explains a denied permission without asking again", () => {
    env.permission = "denied";
    render(<BrowserNotificationSettings />);

    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /enable browser alerts/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /enable background alerts/i })).toBeNull();
  });

  it("subscribes a granted browser for background push", async () => {
    const user = userEvent.setup();
    render(<BrowserNotificationSettings />);

    await user.click(screen.getByRole("button", { name: "Enable background alerts" }));

    expect(ensurePush).toHaveBeenCalled();
    expect(saveAction).toHaveBeenCalledWith({
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      keys: { p256dh: "p256dh-key", auth: "auth-key" },
    });
    expect(await screen.findByText("Browser alerts are on for this device.")).toBeInTheDocument();
  });

  it("requests permission only after the enable button is clicked", async () => {
    env.permission = "default";
    const requestPermission = vi.fn(async () => "granted" as NotificationPermission);
    vi.stubGlobal("Notification", { requestPermission });
    const user = userEvent.setup();
    render(<BrowserNotificationSettings />);

    expect(requestPermission).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Enable browser alerts" }));

    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(ensurePush).toHaveBeenCalled();
  });

  it("reports a deployment without VAPID push as in-app only", () => {
    capability.value = "not-configured";
    render(<BrowserNotificationSettings />);

    expect(screen.getByText("On while Oblee is open")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /enable background alerts/i })).toBeNull();
  });
});
