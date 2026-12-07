import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NotificationPreferences } from "@/lib/types/domain";

// Real sound module + SIMULATED AudioContext: proves the toggle wiring and the
// gesture/confirmation behaviour, not that a real speaker made noise.

const saveAction = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, message: "saved" })));
vi.mock("@/lib/actions/notifications", () => ({ saveNotificationPreferencesAction: saveAction }));
vi.mock("@/lib/actions/push", () => ({ deletePushSubscriptionAction: vi.fn() }));
vi.mock("@/lib/push/browser", () => ({
  browserAlertsEnabled: () => true,
  currentPushSubscription: async () => null,
  removeCurrentPushSubscription: async () => null,
  setBrowserAlertsEnabled: vi.fn(),
}));

let contexts: FakeContext[] = [];
let startState = "suspended";
let blockResume = false;

class FakeContext {
  state = startState;
  currentTime = 0;
  destination = {};
  oscillatorCount = 0;
  resume = vi.fn(() => {
    if (!blockResume) this.state = "running";
    return Promise.resolve();
  });
  createOscillator = () => {
    this.oscillatorCount++;
    return {
      type: "",
      frequency: { setValueAtTime() {} },
      connect() {},
      start() {},
      stop() {},
    };
  };
  createGain = () => ({
    gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {},
  });
  createDynamicsCompressor = () => ({
    threshold: { setValueAtTime() {} },
    ratio: { setValueAtTime() {} },
    connect() {},
  });
  createBuffer = () => ({});
  createBufferSource = () => ({ connect() {}, start() {} });
  constructor() {
    contexts.push(this);
  }
}

/** Notes in one chime: 3 notes x (sine + triangle). */
const ONE_CHIME = 6;
const chimes = () => contexts.reduce((sum, ctx) => sum + ctx.oscillatorCount, 0) / ONE_CHIME;

const initial: NotificationPreferences = {
  allEnabled: true,
  savedEventsEnabled: true,
  reminderDayBeforeTime: "19:00",
  reminderEventDayTime: "08:00",
  timezone: "Africa/Lagos",
  categories: ["party"],
};

// The sound module keeps one AudioContext per page load, so each test loads a
// fresh copy of the module and the component that uses it.
async function load() {
  const [{ NotificationSettings }, { playNotificationSound }] = await Promise.all([
    import("@/components/notifications/NotificationSettings"),
    import("@/lib/notifications/sound"),
  ]);
  return { NotificationSettings, playNotificationSound };
}

const soundSwitch = () => screen.getByRole("switch", { name: "Notification sound" });

beforeEach(() => {
  vi.resetModules();
  contexts = [];
  startState = "suspended";
  blockResume = false;
  saveAction.mockClear();
  window.localStorage.clear();
  vi.stubGlobal("AudioContext", FakeContext);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("notification sound setting", () => {
  it("shows the label, description and defaults to on", async () => {
    const { NotificationSettings } = await load();
    render(<NotificationSettings initial={initial} />);

    expect(screen.getByText("Play a sound when a new notification arrives.")).toBeInTheDocument();
    expect(soundSwitch()).toHaveAttribute("aria-checked", "true");
  });

  it("turning it off persists, stays off after a reload, and silences later alerts", async () => {
    const { NotificationSettings, playNotificationSound } = await load();
    const user = userEvent.setup();
    const { unmount } = render(<NotificationSettings initial={initial} />);

    await user.click(soundSwitch());
    expect(soundSwitch()).toHaveAttribute("aria-checked", "false");
    expect(window.localStorage.getItem("oblee:notification-sound")).toBe("off");
    expect(await playNotificationSound("after-off")).toBe(false);
    expect(chimes()).toBe(0);

    unmount();
    render(<NotificationSettings initial={initial} />); // "reopen the app"
    expect(soundSwitch()).toHaveAttribute("aria-checked", "false");
  });

  it("turning it back on plays exactly one confirmation sound from the tap", async () => {
    const { NotificationSettings } = await load();
    window.localStorage.setItem("oblee:notification-sound", "off");
    const user = userEvent.setup();
    render(<NotificationSettings initial={initial} />);
    expect(soundSwitch()).toHaveAttribute("aria-checked", "false");

    await user.click(soundSwitch());

    await waitFor(() => expect(chimes()).toBe(1));
    expect(contexts[0]!.resume).toHaveBeenCalled(); // resumed inside the click
    expect(soundSwitch()).toHaveAttribute("aria-checked", "true");
    expect(window.localStorage.getItem("oblee:notification-sound")).toBeNull();
    expect(await screen.findByText(/played a test sound/i)).toBeInTheDocument();
  });

  it("does not replay the confirmation on re-render, save or settings refresh", async () => {
    const { NotificationSettings } = await load();
    window.localStorage.setItem("oblee:notification-sound", "off");
    const user = userEvent.setup();
    const { rerender } = render(<NotificationSettings initial={initial} />);
    await user.click(soundSwitch());
    await waitFor(() => expect(chimes()).toBe(1));

    rerender(<NotificationSettings initial={{ ...initial, categories: ["party", "music"] }} />);
    await user.click(screen.getByRole("button", { name: /save notification settings/i }));
    await waitFor(() => expect(saveAction).toHaveBeenCalled());
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("storage"));

    expect(chimes()).toBe(1);
  });

  it("a real alert after turning on plays once more, and not twice for a duplicate", async () => {
    const { NotificationSettings, playNotificationSound } = await load();
    window.localStorage.setItem("oblee:notification-sound", "off");
    const user = userEvent.setup();
    render(<NotificationSettings initial={initial} />);
    await user.click(soundSwitch());
    await waitFor(() => expect(chimes()).toBe(1));

    expect(await playNotificationSound("live-1")).toBe(true);
    expect(await playNotificationSound("live-1")).toBe(false);
    expect(chimes()).toBe(2);
  });

  it("explains a blocked test sound instead of claiming success", async () => {
    const { NotificationSettings } = await load();
    window.localStorage.setItem("oblee:notification-sound", "off");
    blockResume = true;
    const user = userEvent.setup();
    render(<NotificationSettings initial={initial} />);

    await user.click(soundSwitch());

    expect(await screen.findByText(/browser blocked the test sound/i)).toBeInTheDocument();
    expect(screen.queryByText(/played a test sound/i)).toBeNull();
    expect(chimes()).toBe(0);
  });

  it("keeps the setting off and says why when the browser has no audio", async () => {
    const { NotificationSettings } = await load();
    vi.unstubAllGlobals();
    window.localStorage.setItem("oblee:notification-sound", "off");
    const user = userEvent.setup();
    render(<NotificationSettings initial={initial} />);

    await user.click(soundSwitch());

    expect(await screen.findByText(/cannot play notification sounds/i)).toBeInTheDocument();
    expect(soundSwitch()).toHaveAttribute("aria-checked", "false");
    expect(window.localStorage.getItem("oblee:notification-sound")).toBe("off");
  });

  it("is independent of the notification settings: no server save, other switches untouched", async () => {
    const { NotificationSettings } = await load();
    const user = userEvent.setup();
    render(<NotificationSettings initial={initial} />);

    await user.click(soundSwitch());

    expect(saveAction).not.toHaveBeenCalled();
    expect(screen.getByRole("switch", { name: "All notifications" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Parties and nightlife" })).toHaveAttribute("aria-checked", "true");
  });

  it("stays usable when the master notifications switch is off", async () => {
    const { NotificationSettings } = await load();
    const user = userEvent.setup();
    render(<NotificationSettings initial={{ ...initial, allEnabled: false }} />);

    expect(soundSwitch()).not.toBeDisabled();
    await user.click(soundSwitch());
    expect(soundSwitch()).toHaveAttribute("aria-checked", "false");
  });
});
