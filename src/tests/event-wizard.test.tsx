import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EventWizard } from "@/components/organiser/EventWizard";
import { UIProvider } from "@/components/ui/UIProvider";
import { createEventAction, lookupEventByRequestIdAction } from "@/lib/actions/events";

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  usePathname: () => "/events/new",
}));

vi.mock("@/lib/actions/events", () => ({
  createEventAction: vi.fn(async () => ({ ok: true, id: "11111111-1111-4111-8111-111111111111" })),
  updateEventAction: vi.fn(async () => ({ ok: true, id: "11111111-1111-4111-8111-111111111111" })),
  lookupEventByRequestIdAction: vi.fn(async () => ({ ok: true, id: null })),
}));

vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowserClient: vi.fn() }));

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const REQUEST_ID = "33333333-3333-4333-8333-333333333333";

const futureDate = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

function renderWizard() {
  render(
    <UIProvider>
      <EventWizard mode="create" preview />
    </UIProvider>,
  );
}

function next() {
  fireEvent.click(screen.getByRole("button", { name: /next/i }));
}

function toast() {
  return document.querySelector(".toast")?.textContent ?? "";
}

function fillBasics() {
  fireEvent.change(screen.getByLabelText(/event \/ party name/i), { target: { value: "Lagos Rooftop Party" } });
  fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: futureDate() } });
}

function reachDetails() {
  fillBasics();
  next();
  expect(screen.getByText("Event Image")).toBeInTheDocument();
  next();
}

function reachReservations() {
  renderWizard();
  reachDetails();
  fireEvent.change(screen.getByLabelText(/location \/ venue/i), { target: { value: "Lekki Beach, Lagos" } });
  fireEvent.change(screen.getByLabelText(/description/i), {
    target: { value: "Sunset sets, afro house and small chops on the roof." },
  });
  next();
}

function reachTerms() {
  reachReservations();
  fireEvent.click(screen.getByRole("radio", { name: /add contact/i }));
  fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: "08012345678" } });
  fireEvent.click(screen.getByLabelText(/i agree to the oblee/i));
  fireEvent.click(screen.getByRole("button", { name: /review & publish/i }));
  fireEvent.click(screen.getByRole("button", { name: /^publish$/i }));
}

function publishNow() {
  fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
}

function draftFixture() {
  return {
    title: "Draft Rooftop",
    category: "party",
    visibility: "public",
    date: futureDate(),
    time: "18:00",
    venue: "Lekki Beach, Lagos",
    city: "Lagos",
    description: "Sunset sets, afro house and small chops on the roof.",
    securityNote: "On-site security",
    identityNote: "ID required",
    tags: [],
    tagDraft: "",
    heroImageUrl: null,
    colorFrom: "#6a47f5",
    colorTo: "#ff4fa3",
    paid: false,
    ladiesFree: false,
    tiers: {
      Regular: { on: false, price: "" },
      VIP: { on: false, price: "" },
      VVIP: { on: false, price: "" },
    },
    tables: [{ seats: "4", quantity: "1" }],
    contacts: [{ kind: "whatsapp", caption: "Chat", countryCode: "+234", value: "" }],
    agreeTerms: true,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.mocked(createEventAction).mockResolvedValue({ ok: true, id: EVENT_ID });
  vi.mocked(lookupEventByRequestIdAction).mockResolvedValue({ ok: true, id: null });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

describe("event creation wizard steps", () => {
  it("does not ask for a venue before the details screen is shown", () => {
    renderWizard();
    reachDetails();

    expect(screen.getByText("Event Details")).toBeInTheDocument();
    expect(screen.getByLabelText(/location \/ venue/i)).toBeInTheDocument();
    expect(toast()).not.toContain("Add a venue to continue.");
  });

  it("asks for the venue when leaving the details screen without one", () => {
    renderWizard();
    reachDetails();

    next();

    expect(toast()).toContain("Add a venue to continue.");
    expect(screen.getByText("Event Details")).toBeInTheDocument();
    expect(screen.queryByText("Table Reservations")).not.toBeInTheDocument();
  });

  it("asks for a description when leaving the details screen without one", () => {
    renderWizard();
    reachDetails();

    fireEvent.change(screen.getByLabelText(/location \/ venue/i), { target: { value: "Lekki Beach, Lagos" } });
    next();

    expect(toast()).toContain("Add a description of at least 10 characters.");
    expect(screen.queryByText("Table Reservations")).not.toBeInTheDocument();
  });

  it("continues to the reservations step once the details are complete", () => {
    reachReservations();

    expect(screen.getByText("Table Reservations")).toBeInTheDocument();
    expect(toast()).not.toContain("Add a venue to continue.");
  });

  it("starts the reservations step at the top of the scroll area", () => {
    renderWizard();
    reachDetails();

    fireEvent.change(screen.getByLabelText(/location \/ venue/i), { target: { value: "Lekki Beach, Lagos" } });
    fireEvent.change(screen.getByLabelText(/description/i), {
      target: { value: "Sunset sets, afro house and small chops on the roof." },
    });

    const body = document.querySelector(".body") as HTMLDivElement;
    Object.defineProperty(body, "scrollTop", { value: 260, writable: true, configurable: true });

    next();

    expect(screen.getByText("Table Reservations")).toBeInTheDocument();
    expect(body.scrollTop).toBe(0);
  });
});

describe("RSVP contact method", () => {
  it("starts on None and does not ask for a contact", () => {
    reachReservations();

    expect(screen.getByRole("radio", { name: /none/i })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByLabelText(/phone number/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/rsvp email/i)).not.toBeInTheDocument();
  });

  it("publishes with no RSVP contact", async () => {
    reachReservations();
    fireEvent.click(screen.getByLabelText(/i agree to the oblee/i));
    fireEvent.click(screen.getByRole("button", { name: /review & publish/i }));

    expect(screen.queryByText(/add a valid contact/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^publish$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    expect(await screen.findByText("Event Posted Successfully!")).toBeInTheDocument();
    expect(vi.mocked(createEventAction).mock.calls[0]![0].contacts).toEqual([]);
  });

  it("shows the contact card once a method is chosen and hides it again", () => {
    reachReservations();

    fireEvent.click(screen.getByRole("radio", { name: /add contact/i }));
    expect(screen.getByLabelText(/phone number/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^whatsapp$/i })).toHaveClass("on");

    fireEvent.click(screen.getByRole("radio", { name: /none/i }));
    expect(screen.queryByLabelText(/phone number/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add another rsvp/i })).not.toBeInTheDocument();
  });

  it("keeps every existing method selectable", () => {
    reachReservations();
    fireEvent.click(screen.getByRole("radio", { name: /add contact/i }));

    for (const [label, field] of [
      ["email", /rsvp email/i],
      ["call", /phone number/i],
      ["whatsapp", /phone number/i],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}$`, "i") }));
      expect(screen.getByLabelText(field)).toBeInTheDocument();
    }
  });
});

describe("gradient cover preview", () => {
  it("brands the Oblee cover art with the mark and the event name", () => {
    renderWizard();
    fillBasics();
    next();

    fireEvent.click(screen.getByRole("button", { name: /use oblee cover art/i }));

    expect(document.querySelector(".pvw .gcover-title")?.textContent).toBe("Lagos Rooftop Party");
    expect(document.querySelector(".pvw .gcover-mark img")?.getAttribute("src")).toBe("/brand/oblee-logo.png");
  });

  it("drops the branding when the organiser removes the cover", () => {
    renderWizard();
    fillBasics();
    next();

    fireEvent.click(screen.getByRole("button", { name: /use oblee cover art/i }));
    expect(document.querySelector(".pvw .gcover")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^remove$/i }));
    expect(document.querySelector(".pvw")).toBeNull();
  });
});

describe("event publish recovery", () => {
  it("does not resubmit after an uncertain publish", async () => {
    vi.mocked(createEventAction).mockRejectedValueOnce(new Error("network down"));
    reachTerms();

    publishNow();

    expect(await screen.findByText(/confirm your last attempt/i)).toBeInTheDocument();
    expect(createEventAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /^continue$/i })).not.toBeInTheDocument();
  });

  it("checks status without creating a second event", async () => {
    vi.mocked(createEventAction).mockRejectedValueOnce(new Error("network down"));
    reachTerms();
    publishNow();
    await screen.findByText(/confirm your last attempt/i);

    fireEvent.click(screen.getAllByRole("button", { name: /check status/i })[0]!);

    await waitFor(() => expect(lookupEventByRequestIdAction).toHaveBeenCalledTimes(1));
    expect(createEventAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(toast()).toContain("not posted"));
  });

  it("recovers the event when the status check finds it", async () => {
    vi.mocked(createEventAction).mockRejectedValueOnce(new Error("network down"));
    vi.mocked(lookupEventByRequestIdAction).mockResolvedValueOnce({ ok: true, id: EVENT_ID });
    reachTerms();
    publishNow();
    await screen.findByText(/confirm your last attempt/i);

    fireEvent.click(screen.getAllByRole("button", { name: /check status/i })[0]!);

    expect(await screen.findByText("Event Posted Successfully!")).toBeInTheDocument();
    expect(createEventAction).toHaveBeenCalledTimes(1);
  });

  it("reuses the same request id when publishing again after a definite failure", async () => {
    vi.mocked(createEventAction).mockResolvedValueOnce({ ok: false, error: "Pick a future date." });
    reachTerms();

    publishNow();
    await waitFor(() => expect(createEventAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast()).toContain("Pick a future date."));
    await waitFor(() => expect(screen.getByRole("button", { name: /^continue$/i })).toBeEnabled());
    const first = vi.mocked(createEventAction).mock.calls[0]![0].requestId;
    expect(first).toBeTruthy();

    publishNow();
    await waitFor(() => expect(createEventAction).toHaveBeenCalledTimes(2));
    expect(vi.mocked(createEventAction).mock.calls[1]![0].requestId).toBe(first);
  });

  it("clears the request id after a successful publish", async () => {
    reachTerms();
    publishNow();

    expect(await screen.findByText("Event Posted Successfully!")).toBeInTheDocument();
    expect(sessionStorage.getItem("oblee:event-request:create")).toBeNull();
  });

  it("does not publish while offline", () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    reachTerms();

    publishNow();

    expect(createEventAction).not.toHaveBeenCalled();
    expect(toast()).toContain("offline");
  });
});

describe("reload after an uncertain publish", () => {
  it("checks the pending request instead of submitting again", async () => {
    sessionStorage.setItem(
      "oblee:event-request:create",
      JSON.stringify({ id: REQUEST_ID, pending: true, at: Date.now() }),
    );

    renderWizard();

    await waitFor(() => expect(lookupEventByRequestIdAction).toHaveBeenCalledWith(REQUEST_ID));
    expect(createEventAction).not.toHaveBeenCalled();
  });

  it("shows the posted screen when the event already exists", async () => {
    vi.mocked(lookupEventByRequestIdAction).mockResolvedValueOnce({ ok: true, id: EVENT_ID });
    sessionStorage.setItem(
      "oblee:event-request:create",
      JSON.stringify({ id: REQUEST_ID, pending: true, at: Date.now() }),
    );

    renderWizard();

    expect(await screen.findByText("Event Posted Successfully!")).toBeInTheDocument();
    expect(createEventAction).not.toHaveBeenCalled();
  });

  it("restores the draft so the form is not lost", async () => {
    sessionStorage.setItem(
      "oblee:event-draft:create",
      JSON.stringify({ at: Date.now(), draft: draftFixture() }),
    );

    renderWizard();

    await waitFor(() =>
      expect(screen.getByLabelText(/event \/ party name/i)).toHaveValue("Draft Rooftop"),
    );
  });
});
