import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationSettings } from "@/components/notifications/NotificationSettings";
import type { NotificationPreferences } from "@/lib/types/domain";

const saveAction = vi.hoisted(() =>
  vi.fn(async (): Promise<{ ok: true; message?: string } | { ok: false; error: string }> => ({
    ok: true,
    message: "Notification settings saved.",
  })),
);

vi.mock("@/lib/actions/notifications", () => ({
  saveNotificationPreferencesAction: saveAction,
}));

const deletePushAction = vi.hoisted(() =>
  vi.fn(async (): Promise<{ ok: true; message: string } | { ok: false; error: string }> => ({
    ok: true,
    message: "Browser alerts are off for this device.",
  })),
);

const push = vi.hoisted(() => ({
  current: vi.fn(async (): Promise<{ endpoint: string } | null> => null),
  remove: vi.fn(async () => "https://push.example/abc"),
  setEnabled: vi.fn(),
  alertsEnabled: vi.fn(() => true),
}));

vi.mock("@/lib/actions/push", () => ({ deletePushSubscriptionAction: deletePushAction }));
vi.mock("@/lib/push/browser", () => ({
  browserAlertsEnabled: push.alertsEnabled,
  currentPushSubscription: push.current,
  removeCurrentPushSubscription: push.remove,
  setBrowserAlertsEnabled: push.setEnabled,
}));

const initial: NotificationPreferences = {
  allEnabled: true,
  savedEventsEnabled: true,
  reminderDayBeforeTime: "19:00",
  reminderEventDayTime: "08:00",
  timezone: "Africa/Lagos",
  categories: ["party"],
};

const renderSettings = (prefs: NotificationPreferences = initial) =>
  render(<NotificationSettings initial={prefs} />);

beforeEach(() => {
  saveAction.mockClear();
  saveAction.mockResolvedValue({ ok: true, message: "Notification settings saved." });
  deletePushAction.mockClear();
  deletePushAction.mockResolvedValue({ ok: true, message: "Browser alerts are off for this device." });
  push.current.mockClear();
  push.current.mockResolvedValue(null);
  push.remove.mockClear();
  push.setEnabled.mockClear();
  push.alertsEnabled.mockClear();
  push.alertsEnabled.mockReturnValue(true);
});

afterEach(cleanup);

describe("NotificationSettings", () => {
  it("renders the saved switches and times", () => {
    renderSettings();

    expect(screen.getByRole("switch", { name: "All notifications" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Saved event notifications" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("switch", { name: "Parties and nightlife" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("switch", { name: "Music and concerts" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByLabelText(/day before/i)).toHaveValue("19:00");
    expect(screen.getByLabelText(/event day/i)).toHaveValue("08:00");
  });

  it("does not bring back the removed browser alerts card", () => {
    const { container } = renderSettings();

    expect(screen.queryByText(/alerts outside oblee, including/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/does not support notifications/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/separate permission controlled/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /enable browser alerts/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send test/i })).not.toBeInTheDocument();

    expect(container.querySelector(".card")).toHaveTextContent("All notifications");
    expect(screen.getByRole("button", { name: /save notification settings/i })).toBeInTheDocument();
  });

  it("saves the selected categories and times", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByRole("switch", { name: "Music and concerts" }));
    await user.click(screen.getByRole("button", { name: /save notification settings/i }));

    expect(saveAction).toHaveBeenCalledWith({
      allEnabled: true,
      savedEventsEnabled: true,
      reminderDayBeforeTime: "19:00",
      reminderEventDayTime: "08:00",
      timezone: "Africa/Lagos",
      categories: ["party", "music"],
    });
    expect(await screen.findByText("Notification settings saved.")).toBeInTheDocument();
  });

  it("saves a changed time zone", async () => {
    const user = userEvent.setup();
    renderSettings();

    const input = screen.getByLabelText(/your time zone/i);
    await user.clear(input);
    await user.type(input, "Europe/London");
    await user.click(screen.getByRole("button", { name: /save notification settings/i }));

    expect(saveAction).toHaveBeenCalledWith(expect.objectContaining({ timezone: "Europe/London" }));
  });

  it("disables the dependent controls when all notifications are off", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByRole("switch", { name: "All notifications" }));

    expect(screen.getByRole("switch", { name: "Saved event notifications" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Parties and nightlife" })).toBeDisabled();
    expect(screen.getByLabelText(/day before/i)).toBeDisabled();
    expect(screen.getByLabelText(/event day/i)).toBeDisabled();
  });

  it("still saves the off state", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(screen.getByRole("switch", { name: "All notifications" }));
    await user.click(screen.getByRole("button", { name: /save notification settings/i }));

    expect(saveAction).toHaveBeenCalledWith(
      expect.objectContaining({ allEnabled: false, savedEventsEnabled: true }),
    );
  });

  it("shows an action error", async () => {
    const user = userEvent.setup();
    saveAction.mockResolvedValueOnce({ ok: false, error: "We could not save your notification settings." });
    renderSettings();

    await user.click(screen.getByRole("button", { name: /save notification settings/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not save your notification settings.",
    );
  });

  it("offers a device opt-out only when this browser has a subscription", async () => {
    renderSettings();

    await waitFor(() => expect(push.current).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: /turn off browser alerts on this device/i }),
    ).not.toBeInTheDocument();
  });

  it("hides the opt-out when browser alerts are already off", async () => {
    push.current.mockResolvedValue({ endpoint: "https://push.example/abc" });
    push.alertsEnabled.mockReturnValue(false);
    renderSettings();

    await waitFor(() => expect(push.current).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: /turn off browser alerts on this device/i }),
    ).not.toBeInTheDocument();
  });

  it("turns off browser alerts for this device without touching in-app preferences", async () => {
    push.current.mockResolvedValue({ endpoint: "https://push.example/abc" });
    push.remove.mockImplementationOnce(async () => {
      push.current.mockResolvedValue(null);
      return "https://push.example/abc";
    });
    const user = userEvent.setup();
    renderSettings();

    const button = await screen.findByRole("button", {
      name: /turn off browser alerts on this device/i,
    });
    await user.click(button);

    await waitFor(() => expect(deletePushAction).toHaveBeenCalledWith("https://push.example/abc"));
    expect(push.remove).toHaveBeenCalled();
    expect(push.setEnabled).toHaveBeenCalledWith(false);
    expect(await screen.findByText(/browser alerts are off for this device/i)).toBeInTheDocument();
    expect(saveAction).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /turn off browser alerts on this device/i }),
    ).not.toBeInTheDocument();
  });

  it("does not claim success when the browser keeps its subscription", async () => {
    push.current.mockResolvedValue({ endpoint: "https://push.example/abc" });
    const user = userEvent.setup();
    renderSettings();

    await user.click(
      await screen.findByRole("button", { name: /turn off browser alerts on this device/i }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/kept its subscription/i);
    expect(screen.queryByText(/browser alerts are off for this device/i)).not.toBeInTheDocument();
    expect(push.setEnabled).toHaveBeenCalledWith(false);
    expect(
      screen.getByRole("button", { name: /turn off browser alerts on this device/i }),
    ).toBeInTheDocument();
  });

  it("keeps the device opt-out when the subscription could not be removed", async () => {
    push.current.mockResolvedValue({ endpoint: "https://push.example/abc" });
    deletePushAction.mockResolvedValueOnce({
      ok: false,
      error: "We could not remove browser alerts for this device.",
    });
    const user = userEvent.setup();
    renderSettings();

    await user.click(
      await screen.findByRole("button", { name: /turn off browser alerts on this device/i }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not remove browser alerts for this device.",
    );
    expect(push.setEnabled).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /turn off browser alerts on this device/i }),
    ).toBeInTheDocument();
  });
});
