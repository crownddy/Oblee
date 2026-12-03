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
  channel.on.mockClear();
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

  it("does nothing when the dispatcher returns no notifications", async () => {
    dispatchAction.mockResolvedValue(0);
    listAction.mockResolvedValue({ ok: true, notifications: [] });

    await renderLive();

    expect(screen.queryByText("Tomorrow: Rooftop Party")).toBeNull();
    expect(shown).toHaveLength(0);
  });
});
