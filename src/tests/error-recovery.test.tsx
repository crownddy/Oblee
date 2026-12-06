import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorScreen from "@/app/error";

const { hardReload } = vi.hoisted(() => ({ hardReload: vi.fn() }));

vi.mock("@/lib/navigation/recovery", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/navigation/recovery")>();
  return { ...actual, hardReload };
});

function setUrl(url: string) {
  window.history.replaceState({}, "", url);
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

function renderError() {
  return render(<ErrorScreen error={new Error("boom")} />);
}

beforeEach(() => {
  sessionStorage.clear();
  hardReload.mockClear();
  setUrl("/events/abc?tab=1");
  setOnline(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  setOnline(true);
  setUrl("/");
  vi.restoreAllMocks();
});

describe("error screen recovery", () => {
  it("reloads the intended screen with its query", () => {
    renderError();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(hardReload).toHaveBeenCalledWith("/events/abc?tab=1");
  });

  it("never diverts to discovery when the failure was elsewhere", () => {
    renderError();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(hardReload).not.toHaveBeenCalledWith("/");
  });

  it("reloads discovery only when discovery was the destination", () => {
    setUrl("/");
    renderError();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(hardReload).toHaveBeenCalledWith("/");
  });

  it("stops after repeated failures and keeps the way out", () => {
    renderError();
    const button = screen.getByRole("button", { name: /try again/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(hardReload).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Still no luck")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try once more/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to discovery/i })).toHaveAttribute("href", "/");
  });

  it("keeps the session by reloading the same path, never a sign-in redirect", () => {
    renderError();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    const target = hardReload.mock.calls[0]?.[0] as string;
    expect(target).toBe("/events/abc?tab=1");
    expect(target).not.toMatch(/login|signin|auth/i);
  });

  it("explains an offline failure and recovers when the connection returns", () => {
    setOnline(false);
    renderError();

    expect(screen.getByRole("button", { name: /try again/i })).toBeDisabled();
    expect(screen.getByText(/you’re offline/i)).toBeInTheDocument();

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event("online"));
    });

    expect(screen.getByRole("button", { name: /try again/i })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(hardReload).toHaveBeenCalledWith("/events/abc?tab=1");
  });
});
