import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

interface FakeClient {
  focused: boolean;
  visibilityState: string;
  focus: () => Promise<void>;
  navigate: (url: string) => Promise<void>;
  postMessage: (message: unknown) => void;
}

interface ShownNotification {
  title: string;
  options: Record<string, unknown> & { data?: { url?: string } };
}

interface Harness {
  listeners: Map<string, (event: unknown) => void>;
  shown: ShownNotification[];
  opened: string[];
  navigated: string[];
  clients: FakeClient[];
}

function makeClient(focused: boolean): FakeClient {
  const client: FakeClient = {
    focused,
    visibilityState: focused ? "visible" : "hidden",
    focus: vi.fn(async () => {}),
    navigate: vi.fn(async () => {}),
    postMessage: vi.fn(),
  };
  return client;
}

/** Loads the real service worker in a sandbox so the shipped file is tested. */
function loadServiceWorker(focused: boolean | null = false): Harness {
  const listeners = new Map<string, (event: unknown) => void>();
  const shown: ShownNotification[] = [];
  const opened: string[] = [];
  const clients = focused === null ? [] : [makeClient(focused)];
  const navigated: string[] = [];

  for (const client of clients) {
    (client.navigate as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
      navigated.push(url);
    });
  }

  const self = {
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      listeners.set(type, handler);
    },
    skipWaiting: vi.fn(),
    clients: {
      claim: vi.fn(),
      matchAll: async () => clients,
      openWindow: async (url: string) => {
        opened.push(url);
        return null;
      },
    },
    registration: {
      showNotification: async (title: string, options: ShownNotification["options"]) => {
        shown.push({ title, options });
      },
    },
  };

  const code = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
  runInNewContext(code, { self, console, URL });

  return {
    listeners,
    shown,
    opened,
    navigated,
    clients,
  };
}

function pushEvent(payload: unknown, malformed = false) {
  let done: Promise<unknown> = Promise.resolve();
  const event = {
    data: {
      json: () => {
        if (malformed) throw new Error("not json");
        return payload;
      },
    },
    waitUntil: (promise: Promise<unknown>) => {
      done = promise;
    },
  };
  return { event, settle: () => done };
}

describe("notification service worker", () => {
  it("shows a reminder with its title, body and click target", async () => {
    const harness = loadServiceWorker(false);
    const handler = harness.listeners.get("push");
    expect(handler).toBeTypeOf("function");

    const { event, settle } = pushEvent({
      title: "Tomorrow: Rooftop Party",
      body: "Reminder: Rooftop Party at 7:30 PM",
      tag: "oblee-n1",
      url: "/notifications",
      notificationId: "n1",
    });
    handler?.(event);
    await settle();

    expect(harness.shown).toHaveLength(1);
    expect(harness.shown[0]?.title).toBe("Tomorrow: Rooftop Party");
    expect(harness.shown[0]?.options).toMatchObject({
      body: "Reminder: Rooftop Party at 7:30 PM",
      icon: "/brand/icons/icon-192.png",
      badge: "/brand/icons/icon-192.png",
      tag: "oblee-n1",
      data: { url: "/notifications" },
    });
    expect(harness.clients[0]?.postMessage).toHaveBeenCalledWith({
      type: "oblee:pushshown",
      id: "n1",
    });
  });

  it("keeps the in-app popup as the only alert while the app is focused", async () => {
    const harness = loadServiceWorker(true);
    const { event, settle } = pushEvent({ title: "Today: Party", body: "Happening today" });
    harness.listeners.get("push")?.(event);
    await settle();
    expect(harness.shown).toHaveLength(0);
    expect(harness.clients[0]?.postMessage).not.toHaveBeenCalled();
  });

  it("always shows a test push so the settings button can prove the path", async () => {
    const harness = loadServiceWorker(true);
    const { event, settle } = pushEvent({ title: "Oblee test notification", test: true });
    harness.listeners.get("push")?.(event);
    await settle();
    expect(harness.shown).toHaveLength(1);
  });

  it("rejects protocol-relative and control-character click targets", async () => {
    for (const url of ["//evil.example/path", "/\\evil.example", "/events/\u0000bad", "https://evil.example"]) {
      const harness = loadServiceWorker(false);
      const { event, settle } = pushEvent({ title: "Reminder", url });
      harness.listeners.get("push")?.(event);
      await settle();
      expect(harness.shown[0]?.options.data).toEqual({ url: "/notifications" });
    }
  });

  it("falls back to defaults when the payload is not JSON", async () => {
    const harness = loadServiceWorker(false);
    const { event, settle } = pushEvent(null, true);
    harness.listeners.get("push")?.(event);
    await settle();
    expect(harness.shown[0]).toMatchObject({
      title: "Oblee",
      options: { body: "", tag: "oblee", data: { url: "/notifications" } },
    });
  });

  it("opens the notification centre on click", async () => {
    const harness = loadServiceWorker(false);
    let done: Promise<unknown> = Promise.resolve();
    const event = {
      notification: { close: vi.fn(), data: { url: "/notifications" } },
      waitUntil: (promise: Promise<unknown>) => {
        done = promise;
      },
    };
    harness.listeners.get("notificationclick")?.(event);
    await done;
    expect(harness.clients[0]?.focus).toHaveBeenCalled();
    expect(harness.navigated).toEqual(["/notifications"]);
  });

  it("opens a new window when no tab is available", async () => {
    const harness = loadServiceWorker(null);
    let done: Promise<unknown> = Promise.resolve();
    const event = {
      notification: { close: vi.fn(), data: { url: "/notifications" } },
      waitUntil: (promise: Promise<unknown>) => {
        done = promise;
      },
    };
    harness.listeners.get("notificationclick")?.(event);
    await done;
    expect(harness.opened).toEqual(["/notifications"]);
  });

  it("never navigates to a protocol-relative click target", async () => {
    const harness = loadServiceWorker(false);
    let done: Promise<unknown> = Promise.resolve();
    const event = {
      notification: { close: vi.fn(), data: { url: "//evil.example" } },
      waitUntil: (promise: Promise<unknown>) => {
        done = promise;
      },
    };
    harness.listeners.get("notificationclick")?.(event);
    await done;
    expect(harness.navigated).toEqual(["/notifications"]);
  });
});
