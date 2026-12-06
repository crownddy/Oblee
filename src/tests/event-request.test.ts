import { beforeEach, describe, expect, it } from "vitest";
import { EVENT_DRAFT_PREFIX, clearEventDraft, readEventDraft, writeEventDraft } from "@/lib/events/draft";
import {
  EVENT_REQUEST_WINDOW_MS,
  clearEventRequest,
  ensureEventRequest,
  isEventRequestId,
  markEventRequestPending,
  newEventRequestId,
  readEventRequest,
  settleEventRequest,
} from "@/lib/events/request";

const ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => sessionStorage.clear());

describe("event request ids", () => {
  it("mints uuid-shaped ids", () => {
    expect(isEventRequestId(newEventRequestId())).toBe(true);
    expect(isEventRequestId("nope")).toBe(false);
  });

  it("reuses the current id so a retry stays the same request", () => {
    const first = ensureEventRequest(sessionStorage, "create", 1000, () => ID);
    const second = ensureEventRequest(sessionStorage, "create", 2000, () => "44444444-4444-4444-8444-444444444444");
    expect(first.id).toBe(ID);
    expect(second.id).toBe(ID);
  });

  it("tracks a pending submission until it settles", () => {
    ensureEventRequest(sessionStorage, "create", 1000, () => ID);
    markEventRequestPending(sessionStorage, "create", ID, 1000);
    expect(readEventRequest(sessionStorage, "create", 1000)).toEqual({ id: ID, pending: true, at: 1000 });

    settleEventRequest(sessionStorage, "create", ID, 2000);
    expect(readEventRequest(sessionStorage, "create", 2000)).toEqual({ id: ID, pending: false, at: 2000 });
  });

  it("ignores an expired id", () => {
    ensureEventRequest(sessionStorage, "create", 1000, () => ID);
    expect(readEventRequest(sessionStorage, "create", 1000 + EVENT_REQUEST_WINDOW_MS + 1)).toBeNull();
  });

  it("ignores a corrupted record", () => {
    sessionStorage.setItem("oblee:event-request:create", JSON.stringify({ id: "nope", pending: true, at: 1000 }));
    expect(readEventRequest(sessionStorage, "create", 1000)).toBeNull();
  });

  it("clears the record", () => {
    ensureEventRequest(sessionStorage, "create", 1000, () => ID);
    clearEventRequest(sessionStorage, "create");
    expect(readEventRequest(sessionStorage, "create", 1000)).toBeNull();
  });
});

describe("event drafts", () => {
  const hasTitle = (value: unknown): value is { title: string } =>
    !!value && typeof value === "object" && typeof (value as { title?: unknown }).title === "string";

  it("round-trips a draft", () => {
    writeEventDraft(sessionStorage, "create", { title: "Rooftop" }, 1000);
    expect(readEventDraft(sessionStorage, "create", 1000, hasTitle)).toEqual({ title: "Rooftop" });
  });

  it("drops a draft that fails validation", () => {
    sessionStorage.setItem(`${EVENT_DRAFT_PREFIX}create`, JSON.stringify({ at: 1000, draft: { title: 5 } }));
    expect(readEventDraft(sessionStorage, "create", 1000, hasTitle)).toBeNull();
  });

  it("drops an expired draft and clears on demand", () => {
    writeEventDraft(sessionStorage, "create", { title: "Rooftop" }, 1000);
    expect(readEventDraft(sessionStorage, "create", 1000 + EVENT_REQUEST_WINDOW_MS + 1, hasTitle)).toBeNull();

    writeEventDraft(sessionStorage, "create", { title: "Rooftop" }, 1000);
    clearEventDraft(sessionStorage, "create");
    expect(readEventDraft(sessionStorage, "create", 1000, hasTitle)).toBeNull();
  });
});
