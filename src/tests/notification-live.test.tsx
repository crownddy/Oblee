import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { NotificationLive } from "@/components/notifications/NotificationLive";

const dispatchAction = vi.hoisted(() => vi.fn(async () => 1));
const listAction = vi.hoisted(() =>
  vi.fn(async () => ({
    ok: true as const,
    notifications: [
      {
        id: "n1",
        kind: "reminder_day_before" as const,
        title: "Tomorrow: Rooftop Party",
        body: "Reminder: Rooftop Party at 7:30 PM",
        eventId: "e1",
        eventTitle: "Rooftop Party",
        eventHref: "/events/e1",
        createdAt: new Date().toISOString(),
        readAt: null,
      },
    ],
  })),
);
const savePushAction = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, message: "saved" })));

vi.mock("@/lib/actions/notifications", () => ({
  dispatchMyNotificationsAction: dispatchAction,
  listNotificationsAction: listAction,
}));
vi.mock("@/lib/actions/push", () => ({ savePushSubscriptionAction: savePushAction }));

const sound = vi.hoisted(() => ({
  play: vi.fn<(id?: string) => Promise<boolean>>(async () => true),
  install: vi.fn(),
  uninstall: vi.fn(),
}));
vi.mock("@/lib/notifications/sound", () => ({
  playNotificationSound: sound.play,
  installNotificationSoundUnlock: (...args: unknown[]) => {
    sound.install(...args);
    return sound.uninstall;
  },
}));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }));

const channel = vi.hoisted(() => {
  const value = {
    on: vi.fn(),
    subscribe: vi.fn(),
  };
  value.on.mockReturnValue(value);
  value.subscribe.mockImplementation((callback: (status: string) => void) => {
    callback("SUBSCRIBED");
    return value;
  });
  return value;
});

const supabase = vi.hoisted(() => ({
  auth: { getSession: vi.fn(async () => ({ data: { session: { user: { id: "u1" } } } })) },
  channel: vi.fn(() => channel),
  removeChannel: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: () => supabase,
}));

const handlers: Array<(payload: { new: Record<string, unknown> }) => void> = [];

let visibility: DocumentVisibilityState = "visible";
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
  dispatchAction.mockClear();
  dispatchAction.mockResolvedValue(1);
  listAction.mockClear();
  listAction.mockResolvedValue({
    ok: true,
    notifications: [
      {
        id: "n1",
        kind: "reminder_day_before",
        title: "Tomorrow: Rooftop Party",
        body: "Reminder: Rooftop Party at 7:30 PM",
        eventId: "e1",
        eventTitle: "Rooftop Party",
        eventHref: "/events/e1",
        createdAt: new Date().toISOString(),
        readAt: null,
      },
    ],
  });
  savePushAction.mockClear();
  supabase.auth.getSession.mockClear();
  sound.play.mockClear();
  sound.install.mockClear();
  sound.uninstall.mockClear();
  handlers.length = 0;
  channel.on.mockClear();
  channel.on.mockImplementation(
    (_event: unknown, _filter: unknown, handler: (payload: { new: Record<string, unknown> }) => void) => {
      handlers.push(handler);
      return channel;
    },
  );
  channel.subscribe.mockClear();
  channel.subscribe.mockImplementation((callback: (status: string) => void) => {
    callback("SUBSCRIBED");
    return channel;
  });
  shown.length = 0;
  setVisibility("visible");
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.stubGlobal("Notification", FakeNotification);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderLive(strict = false) {
  const tree = <NotificationLive />;
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  await waitFor(() => expect(dispatchAction).toHaveBeenCalled());
}

describe("NotificationLive", () => {
  it("shows a foreground popup and updates the centre event", async () => {
    const listener = vi.fn();
    window.addEventListener("oblee:notification", listener);

    await renderLive();

    expect(await screen.findByText("Tomorrow: Rooftop Party")).toBeInTheDocument();
    expect(listener).toHaveBeenCalled();
    window.removeEventListener("oblee:notification", listener);
  });

  it("still works when React StrictMode mounts effects twice", async () => {
    await renderLive(true);

    expect(await screen.findByText("Tomorrow: Rooftop Party")).toBeInTheDocument();
  });

  it("uses the browser Notification API while the tab is hidden", async () => {
    setVisibility("hidden");
    await renderLive();

    await waitFor(() => expect(shown).toHaveLength(1));
    expect(shown[0].title).toBe("Tomorrow: Rooftop Party");
    expect(screen.queryByText("Tomorrow: Rooftop Party")).toBeNull();
  });

  it("does not show a browser alert when permission is denied, then shows the in-app popup on return", async () => {
    setVisibility("hidden");
    FakeNotification.permission = "denied";
    await renderLive();

    await waitFor(() => expect(listAction).toHaveBeenCalled());
    expect(shown).toHaveLength(0);

    setVisibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(await screen.findByText("Tomorrow: Rooftop Party")).toBeInTheDocument();
  });

  it("does not repeat a popup after reconnecting", async () => {
    await renderLive();
    expect(await screen.findByText("Tomorrow: Rooftop Party")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => expect(dispatchAction.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getAllByText("Tomorrow: Rooftop Party")).toHaveLength(1);
  });

  it("chimes once for a category alert that arrives live", async () => {
    await renderLive();
    await waitFor(() => expect(handlers.length).toBeGreaterThan(0));

    const payload = {
      new: {
        id: "n9",
        title: "New event: Afrobeats Night",
        body: "Afrobeats Night in Abuja matches your notification interests (Music and concerts).",
        kind: "category_match",
        created_at: new Date().toISOString(),
      },
    };

    act(() => {
      handlers[0](payload);
    });

    expect(await screen.findByText("New event: Afrobeats Night")).toBeInTheDocument();
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(sound.play).toHaveBeenCalledWith("n9");

    // A duplicate delivery of the same row must stay silent.
    act(() => {
      handlers[0](payload);
    });
    await Promise.resolve();
    expect(sound.play).toHaveBeenCalledTimes(1);
  });

  it("does not chime for a reminder that arrives live", async () => {
    await renderLive();
    await waitFor(() => expect(handlers.length).toBeGreaterThan(0));

    act(() => {
      handlers[0]({
        new: {
          id: "n10",
          title: "Tomorrow: Rooftop Party",
          body: "Reminder: Rooftop Party at 7:30 PM",
          kind: "reminder_day_before",
          created_at: new Date().toISOString(),
        },
      });
    });

    expect(await screen.findByText("Tomorrow: Rooftop Party")).toBeInTheDocument();
    expect(sound.play).not.toHaveBeenCalled();
  });

  it("stays silent for a category alert that was waiting while Oblee was closed", async () => {
    listAction.mockResolvedValue({
      ok: true,
      notifications: [
        {
          id: "n11",
          kind: "category_match",
          title: "New event: Afrobeats Night",
          body: "Afrobeats Night in Abuja matches your notification interests (Music and concerts).",
          eventId: "e9",
          eventTitle: "Afrobeats Night",
          eventHref: "/events/e9",
          createdAt: new Date(Date.now() - 60_000).toISOString(),
          readAt: null,
        },
      ],
    });

    await renderLive();

    expect(await screen.findByText("New event: Afrobeats Night")).toBeInTheDocument();
    expect(sound.play).not.toHaveBeenCalled();
  });

  it("installs the gesture unlock once and removes it on unmount", async () => {
    await renderLive();

    expect(sound.install).toHaveBeenCalledTimes(1);
    cleanup();
    expect(sound.uninstall).toHaveBeenCalledTimes(1);
  });

  it("still chimes for a category alert while the tab is hidden", async () => {
    FakeNotification.permission = "granted";
    setVisibility("hidden");
    await renderLive();
    await waitFor(() => expect(handlers.length).toBeGreaterThan(0));

    act(() => {
      handlers[0]({
        new: {
          id: "n12",
          title: "New event: Afrobeats Night",
          body: "Afrobeats Night in Abuja matches your notification interests (Music and concerts).",
          kind: "category_match",
          created_at: new Date().toISOString(),
        },
      });
    });

    await waitFor(() => expect(shown.some((item) => item.title.includes("Afrobeats"))).toBe(true));
    expect(sound.play).toHaveBeenCalledWith("n12");
  });

  it("still updates the bell and shows the popup when the sound is blocked", async () => {
    sound.play.mockResolvedValueOnce(false);
    const listener = vi.fn();
    window.addEventListener("oblee:notification", listener);
    await renderLive();
    await waitFor(() => expect(handlers.length).toBeGreaterThan(0));

    act(() => {
      handlers[0]({
        new: {
          id: "n13",
          title: "New event: Blocked Night",
          body: "Matches your notification interests.",
          kind: "category_match",
          created_at: new Date().toISOString(),
        },
      });
    });

    expect(await screen.findByText("New event: Blocked Night")).toBeInTheDocument();
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ id: "n13" }) }),
    );
    window.removeEventListener("oblee:notification", listener);
  });

  it("does nothing when the dispatcher returns no notifications", async () => {
    dispatchAction.mockResolvedValue(0);
    listAction.mockResolvedValue({ ok: true, notifications: [] });

    await renderLive();

    expect(screen.queryByText("Tomorrow: Rooftop Party")).toBeNull();
    expect(shown).toHaveLength(0);
  });
});
