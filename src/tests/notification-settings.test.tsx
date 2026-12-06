import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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

  it("shows no browser alerts section and leads with the in-app controls", () => {
    const { container } = renderSettings();

    expect(screen.queryByText("Browser alerts")).not.toBeInTheDocument();
    expect(screen.queryByText(/alerts outside oblee/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/does not support notifications/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/separate permission controlled/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /browser alerts/i })).not.toBeInTheDocument();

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
});
