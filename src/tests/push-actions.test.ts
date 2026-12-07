import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = vi.hoisted(() => ({ id: "u1", email: "ade@oblee.test", profile: null }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn(async () => viewer) }));
vi.mock("@/lib/supabase/config", () => ({
  isSupabaseConfigured: true,
  CONFIG_REQUIRED_MESSAGE: "Connect Supabase to go live.",
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "user-agent": "Vitest Browser" })),
}));

const client = vi.hoisted(() => ({
  rpc: vi.fn(async (): Promise<{ error: { message: string } | null }> => ({ error: null })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => client),
}));

const push = vi.hoisted(() => ({
  isPushConfigured: true,
  sendPushToUser: vi.fn(
    async (): Promise<{ delivered: number; failed: number; removed: number; error?: string }> => ({
      delivered: 1,
      failed: 0,
      removed: 0,
    }),
  ),
}));
vi.mock("@/lib/services/push.server", () => ({
  get isPushConfigured() {
    return push.isPushConfigured;
  },
  sendPushToUser: push.sendPushToUser,
}));

const { savePushSubscriptionAction, deletePushSubscriptionAction, sendTestPushAction } = await import(
  "@/lib/actions/push"
);

const valid = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "p256dh-key-value", auth: "auth-key-value" },
};

beforeEach(() => {
  client.rpc.mockReset();
  client.rpc.mockResolvedValue({ error: null });
  push.isPushConfigured = true;
  push.sendPushToUser.mockReset();
  push.sendPushToUser.mockResolvedValue({ delivered: 1, failed: 0, removed: 0 });
});

describe("push actions", () => {
  it("refuses to save a subscription when server push keys are absent", async () => {
    push.isPushConfigured = false;

    const result = await savePushSubscriptionAction(valid);

    expect(result.ok).toBe(false);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects a non-browser push endpoint", async () => {
    const result = await savePushSubscriptionAction({
      ...valid,
      endpoint: "https://evil.example.test/endpoint",
    });

    expect(result.ok).toBe(false);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("saves a valid browser subscription with the request user agent", async () => {
    const result = await savePushSubscriptionAction(valid);

    expect(result).toEqual({ ok: true, message: "Browser alerts are on for this device." });
    expect(client.rpc).toHaveBeenCalledWith("save_push_subscription", {
      p_endpoint: valid.endpoint,
      p_p256dh: valid.keys.p256dh,
      p_auth: valid.keys.auth,
      p_user_agent: "Vitest Browser",
    });
  });

  it("does not leak a database error", async () => {
    client.rpc.mockResolvedValueOnce({ error: { message: "permission denied" } });

    const result = await savePushSubscriptionAction(valid);

    expect(result).toEqual({ ok: false, error: "We could not save browser alerts for this device." });
  });

  it("rejects an invalid endpoint when deleting", async () => {
    const result = await deletePushSubscriptionAction("not a url");

    expect(result.ok).toBe(false);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("removes only the endpoint for this device", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";

    const result = await deletePushSubscriptionAction(endpoint);

    expect(result.ok).toBe(true);
    expect(client.rpc).toHaveBeenCalledWith("delete_push_subscription", { p_endpoint: endpoint });
  });

  it("reports when a test push cannot be delivered", async () => {
    push.sendPushToUser.mockResolvedValueOnce({
      delivered: 0,
      failed: 0,
      removed: 0,
      error: "Enable browser alerts on this device first.",
    });

    const result = await sendTestPushAction();

    expect(result).toEqual({ ok: false, error: "Enable browser alerts on this device first." });
  });
});
