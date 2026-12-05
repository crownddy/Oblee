import { describe, expect, it, vi } from "vitest";
import {
  runPushDispatch,
  type ClaimedNotification,
  type DispatchContext,
  type DispatchSubscription,
  type PushDispatchPort,
  type PushSendOutcome,
} from "@/lib/notifications/push-dispatch";

const LEASE = "lease-1";
const OPTIONS = { limit: 10, leaseId: LEASE, leaseSeconds: 600 };

function notification(overrides: Partial<ClaimedNotification> = {}): ClaimedNotification {
  return {
    id: "n1",
    user_id: "u1",
    kind: "category_match",
    title: "Title",
    body: "Body",
    event_id: null,
    created_at: "2026-01-01T00:00:00Z",
    push_attempts: 0,
    ...overrides,
  };
}

function subscription(id: string): DispatchSubscription {
  return {
    id,
    user_id: "u1",
    endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
    p256dh: "p256dh-key",
    auth: "auth-key",
    failure_count: 0,
  };
}

function context(overrides: Partial<DispatchContext> = {}): DispatchContext {
  return {
    preferences: new Map([["u1", { all_enabled: true, saved_events_enabled: true }]]),
    subscriptionsByUser: new Map([["u1", [subscription("s1")]]]),
    events: new Map(),
    stillSaved: new Set(),
    ...overrides,
  };
}

function ok(subscriptionId = "s1"): PushSendOutcome {
  return { subscriptionId, ok: true, expired: false, statusCode: 201 };
}

function failure(subscriptionId = "s1", message = "Push failed.", uncertain = false): PushSendOutcome {
  return { subscriptionId, ok: false, expired: false, uncertain, message };
}

function makePort(overrides: Partial<PushDispatchPort> = {}): PushDispatchPort {
  return {
    claim: vi.fn(async () => [notification()]),
    loadContext: vi.fn(async () => context()),
    beginAttempt: vi.fn(async () => 1),
    send: vi.fn(async () => [ok()]),
    recordOutcomes: vi.fn(async () => ({ failed: 0, removed: 0 })),
    settle: vi.fn(async () => "settled" as const),
    release: vi.fn(async () => true),
    markUncertain: vi.fn(async () => true),
    ...overrides,
  };
}

describe("runPushDispatch", () => {
  it("does nothing when the claim is empty", async () => {
    const port = makePort({ claim: vi.fn(async () => []) });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(summary.claimed).toBe(0);
    expect(port.loadContext).not.toHaveBeenCalled();
  });

  it("does not send when the reservation is refused", async () => {
    const port = makePort({ beginAttempt: vi.fn(async () => null) });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.send).not.toHaveBeenCalled();
    expect(summary.leaseLost).toBe(1);
  });

  it("settles provider acceptance with the recorded request count", async () => {
    const port = makePort();
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "delivered", null, 1);
    expect(summary.pushed).toBe(1);
  });

  it("counts one recorded request per subscription", async () => {
    const subs = [subscription("s1"), subscription("s2"), subscription("s3")];
    const port = makePort({
      loadContext: vi.fn(async () => context({ subscriptionsByUser: new Map([["u1", subs]]) })),
      send: vi.fn(async () => [ok("s1"), ok("s2"), ok("s3")]),
    });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "delivered", null, 3);
    expect(summary.pushed).toBe(3);
  });

  it("keeps a partial success as delivered and reports the failed device", async () => {
    const subs = [subscription("s1"), subscription("s2")];
    const port = makePort({
      loadContext: vi.fn(async () => context({ subscriptionsByUser: new Map([["u1", subs]]) })),
      send: vi.fn(async () => [ok("s1"), failure("s2", "410 gone")]),
      recordOutcomes: vi.fn(async () => ({ failed: 1, removed: 1 })),
    });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "delivered", null, 2);
    expect(summary.failed).toBe(1);
    expect(summary.removed).toBe(1);
  });

  it("settles a failed cycle with the first provider message", async () => {
    const port = makePort({
      send: vi.fn(async () => [failure("s1", "provider 500")]),
    });
    await runPushDispatch(port, OPTIONS);
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "failed", "provider 500", 1);
  });

  it("marks a timed-out cycle as uncertain without treating it as accepted", async () => {
    const port = makePort({
      send: vi.fn(async () => [failure("s1", "Socket timeout", true)]),
    });
    await runPushDispatch(port, OPTIONS);
    const call = vi.mocked(port.settle).mock.calls[0];
    expect(call?.[2]).toBe("failed");
    expect(call?.[3]).toBe("uncertain: Socket timeout");
  });

  it("marks the row uncertain when settlement fails after acceptance", async () => {
    const port = makePort({
      settle: vi.fn(async () => {
        throw new Error("connection reset");
      }),
    });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.markUncertain).toHaveBeenCalledWith("n1", LEASE, expect.any(String));
    expect(summary.settleErrors).toBe(1);
  });

  it("counts a lost lease at settlement without reporting a delivery", async () => {
    const port = makePort({ settle: vi.fn(async () => "lease_lost" as const) });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(summary.leaseLost).toBe(1);
    expect(summary.settleErrors).toBe(0);
  });

  it("releases a failed row and continues with the rest of the batch", async () => {
    const port = makePort({
      claim: vi.fn(async () => [notification({ id: "n1" }), notification({ id: "n2" })]),
      send: vi
        .fn()
        .mockRejectedValueOnce(new Error("socket exploded"))
        .mockResolvedValueOnce([ok()]),
    });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.release).toHaveBeenCalledWith("n1", LEASE, "socket exploded", 60);
    expect(summary.rowErrors).toBe(1);
    expect(summary.pushed).toBe(1);
  });

  it("releases every lease when the batch context fails", async () => {
    const port = makePort({
      claim: vi.fn(async () => [notification({ id: "n1" }), notification({ id: "n2" })]),
      loadContext: vi.fn(async () => {
        throw new Error("database down");
      }),
    });
    await expect(runPushDispatch(port, OPTIONS)).rejects.toThrow("database down");
    expect(port.release).toHaveBeenCalledTimes(2);
    expect(port.send).not.toHaveBeenCalled();
  });

  it("skips an unsaved reminder without taking a reservation", async () => {
    const port = makePort({
      claim: vi.fn(async () => [
        notification({ kind: "reminder_day_before", event_id: "e1" }),
      ]),
    });
    const summary = await runPushDispatch(port, OPTIONS);
    expect(port.beginAttempt).not.toHaveBeenCalled();
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "skipped", "event_unsaved", 0);
    expect(summary.skipped).toBe(1);
  });

  it("skips when the member disabled notifications", async () => {
    const port = makePort({
      loadContext: vi.fn(async () =>
        context({
          preferences: new Map([["u1", { all_enabled: false, saved_events_enabled: false }]]),
        }),
      ),
    });
    await runPushDispatch(port, OPTIONS);
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "skipped", "preferences_off", 0);
  });

  it("skips when the member has no device", async () => {
    const port = makePort({
      loadContext: vi.fn(async () => context({ subscriptionsByUser: new Map() })),
    });
    await runPushDispatch(port, OPTIONS);
    expect(port.settle).toHaveBeenCalledWith("n1", LEASE, "skipped", "no_subscriptions", 0);
  });
});
