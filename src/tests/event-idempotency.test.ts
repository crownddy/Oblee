import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventInput } from "@/lib/validation/event";

const REQUEST_ID = "33333333-3333-4333-8333-333333333333";

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => ({ id: "org-1", profile: { role: "organiser" } })),
  canPublish: vi.fn(() => true),
}));

vi.mock("@/lib/supabase/config", () => ({
  isSupabaseConfigured: true,
  CONFIG_REQUIRED_MESSAGE: "Connect Supabase to go live.",
}));

vi.mock("@/lib/services/age", () => ({
  AGE_VERIFICATION_REQUIRED: "Verify your age before publishing events.",
  getMyAgeStatus: vi.fn(async () => ({ dateOfBirth: "1990-01-01" })),
  needsAgeVerification: vi.fn(() => false),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const client = vi.hoisted(() => ({ rpc: vi.fn(), maybeSingle: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    rpc: client.rpc,
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: client.maybeSingle }),
        }),
      }),
    }),
  })),
}));

import { createEventAction, lookupEventByRequestIdAction } from "@/lib/actions/events";

const input: EventInput = {
  title: "Sunset Rooftop Party",
  category: "party",
  visibility: "public",
  date: "2099-01-01",
  time: "18:00",
  venue: "Lekki Beach, Lagos",
  city: "Lagos",
  description: "Sunset sets, afro house and small chops on the roof.",
  securityNote: "On-site security",
  identityNote: "ID required",
  tags: ["afro"],
  heroImageUrl: null,
  colorFrom: "#6a47f5",
  colorTo: "#ff4fa3",
  isFree: true,
  ladiesFree: false,
  tickets: [],
  tables: [],
  contacts: [{ kind: "whatsapp", caption: "Chat", countryCode: "+234", value: "08012345678" }],
  agreeTerms: true,
  requestId: REQUEST_ID,
};

beforeEach(() => {
  vi.clearAllMocks();
  client.maybeSingle.mockResolvedValue({ data: null, error: null });
});

describe("idempotent event creation", () => {
  it("sends the request id with the payload", async () => {
    client.rpc.mockResolvedValue({ data: "event-1", error: null });

    await expect(createEventAction(input)).resolves.toEqual({ ok: true, id: "event-1" });
    expect(client.rpc).toHaveBeenCalledWith("create_event", {
      payload: expect.objectContaining({ request_id: REQUEST_ID }),
    });
  });

  it("returns the existing event when the call fails but the row exists", async () => {
    client.rpc.mockResolvedValue({ data: null, error: { message: "connection reset" } });
    client.maybeSingle.mockResolvedValue({ data: { id: "event-9" }, error: null });

    await expect(createEventAction(input)).resolves.toEqual({ ok: true, id: "event-9" });
  });

  it("reports failure only when no row exists", async () => {
    client.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    client.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(createEventAction(input)).resolves.toEqual({
      ok: false,
      error: "We could not publish your event. Try again.",
    });
  });
});

describe("lookupEventByRequestIdAction", () => {
  it("finds the organiser's event", async () => {
    client.maybeSingle.mockResolvedValue({ data: { id: "event-9" }, error: null });
    await expect(lookupEventByRequestIdAction(REQUEST_ID)).resolves.toEqual({ ok: true, id: "event-9" });
  });

  it("reports a missing event without inventing one", async () => {
    client.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(lookupEventByRequestIdAction(REQUEST_ID)).resolves.toEqual({ ok: true, id: null });
  });

  it("rejects a malformed request id before querying", async () => {
    await expect(lookupEventByRequestIdAction("not-a-uuid")).resolves.toEqual({
      ok: false,
      error: "We could not check your event. Try again.",
    });
    expect(client.maybeSingle).not.toHaveBeenCalled();
  });
});
