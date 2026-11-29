import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PullToRefresh } from "@/components/ui/PullToRefresh";
import { UIProvider } from "@/components/ui/UIProvider";
import type { SimpleActionResult } from "@/lib/actions/events";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

type Point = { x: number; y: number };
type TouchType = "touchstart" | "touchmove" | "touchend" | "touchcancel";

function touch(target: Element, type: TouchType, points: Point[] = []) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const list = points.map((point) => ({ clientX: point.x, clientY: point.y }));
  const active = type === "touchstart" || type === "touchmove" ? list : [];
  Object.defineProperty(event, "touches", { value: active });
  Object.defineProperty(event, "changedTouches", { value: list });
  target.dispatchEvent(event);
  return event;
}

function setup(refresh: () => Promise<SimpleActionResult>, extra?: ReactNode) {
  const { container } = render(
    <UIProvider>
      <div className="body" data-testid="scroller">
        <PullToRefresh refresh={refresh} />
        {extra}
        <div className="pad">content</div>
      </div>
    </UIProvider>,
  );
  const scroller = screen.getByTestId("scroller");
  const indicator = container.querySelector<HTMLElement>(".ptr");
  if (!indicator) throw new Error("indicator not rendered");
  return { scroller, indicator };
}

async function pull(scroller: Element, from: Point, to: Point) {
  await act(async () => {
    touch(scroller, "touchstart", [from]);
    touch(scroller, "touchmove", [to]);
    touch(scroller, "touchend", [to]);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("pull to refresh wiring", () => {
  it("mounts the gesture on the shared discovery screen behind Home and Explore", () => {
    const source = read("src/components/events/DiscoverScreen.tsx");
    expect(source).toContain("<PullToRefresh refresh={refreshDiscoveryAction} />");
    expect(source.indexOf("<PullToRefresh")).toBeLessThan(source.indexOf('<div className="pad">'));
  });
});

describe("pull to refresh", () => {
  it("opens the indicator while pulling and refreshes past the threshold", async () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller, indicator } = setup(refresh);

    act(() => {
      touch(scroller, "touchstart", [{ x: 100, y: 100 }]);
    });
    let move: Event | undefined;
    act(() => {
      move = touch(scroller, "touchmove", [{ x: 100, y: 240 }]);
    });
    expect(move?.defaultPrevented).toBe(true);
    expect(indicator.style.height).toBe("70px");

    act(() => {
      touch(scroller, "touchend", [{ x: 100, y: 240 }]);
    });
    expect(indicator.style.height).toBe("52px");
    expect(indicator.classList.contains("go")).toBe(true);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(indicator.style.height).toBe("0px"));
    expect(indicator.classList.contains("go")).toBe(false);
  });

  it("collapses without refreshing below the threshold", async () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller, indicator } = setup(refresh);

    act(() => {
      touch(scroller, "touchstart", [{ x: 100, y: 100 }]);
      touch(scroller, "touchmove", [{ x: 100, y: 180 }]);
    });
    expect(indicator.style.height).toBe("40px");

    act(() => {
      touch(scroller, "touchend", [{ x: 100, y: 180 }]);
    });
    expect(refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(indicator.style.height).toBe("0px"));
  });

  it("ignores horizontal swipes so the carousel keeps its gesture", () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller, indicator } = setup(refresh);

    let move: Event | undefined;
    act(() => {
      touch(scroller, "touchstart", [{ x: 100, y: 100 }]);
      move = touch(scroller, "touchmove", [{ x: 40, y: 102 }]);
      touch(scroller, "touchend", [{ x: 40, y: 102 }]);
    });

    expect(move?.defaultPrevented).toBe(false);
    expect(indicator.style.height).toBe("0px");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ignores an upward drag so ordinary scrolling is untouched", () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller } = setup(refresh);

    let move: Event | undefined;
    act(() => {
      touch(scroller, "touchstart", [{ x: 100, y: 200 }]);
      move = touch(scroller, "touchmove", [{ x: 100, y: 100 }]);
      touch(scroller, "touchend", [{ x: 100, y: 100 }]);
    });

    expect(move?.defaultPrevented).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ignores a pull when the list is already scrolled", async () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller, indicator } = setup(refresh);
    Object.defineProperty(scroller, "scrollTop", { value: 120, configurable: true });

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });

    expect(indicator.style.height).toBe("");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ignores gestures that start inside a text field", async () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller } = setup(
      refresh,
      <input data-testid="search" defaultValue="" />,
    );
    const input = screen.getByTestId("search");

    act(() => {
      touch(input, "touchstart", [{ x: 100, y: 100 }]);
      touch(input, "touchmove", [{ x: 100, y: 240 }]);
      touch(input, "touchend", [{ x: 100, y: 240 }]);
    });

    expect(refresh).not.toHaveBeenCalled();
    expect(scroller).toBeInTheDocument();
  });

  it("does not start a second refresh while one is in flight", async () => {
    let resolve: (value: SimpleActionResult) => void = () => {};
    const refresh = vi.fn(
      () =>
        new Promise<SimpleActionResult>((done) => {
          resolve = done;
        }),
    );
    const { scroller } = setup(refresh);

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });
    expect(refresh).toHaveBeenCalledTimes(1);

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve({ ok: true });
    });

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    await act(async () => {
      resolve({ ok: true });
    });
  });

  it("announces the refresh and confirms it with the existing toast", async () => {
    let resolve: (value: SimpleActionResult) => void = () => {};
    const refresh = vi.fn(
      () =>
        new Promise<SimpleActionResult>((done) => {
          resolve = done;
        }),
    );
    const { scroller } = setup(refresh);

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });
    expect(screen.getByText("Refreshing events")).toBeInTheDocument();

    await act(async () => {
      resolve({ ok: true });
    });

    expect(screen.getByText("Events updated")).toBeInTheDocument();
    expect(screen.queryByText("Refreshing events")).toBeNull();
  });

  it("surfaces a refresh failure as a dismissible alert", async () => {
    const refresh = vi.fn(async () => ({ ok: false, error: "Could not refresh events." }) as const);
    const { scroller, indicator } = setup(refresh);

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not refresh events.");
    await waitFor(() => expect(indicator.style.height).toBe("0px"));
    expect(screen.queryByText("Events updated")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("treats a rejected action as a failure", async () => {
    const refresh = vi.fn(() => Promise.reject(new Error("offline")));
    const { scroller } = setup(refresh);

    await pull(scroller, { x: 100, y: 100 }, { x: 100, y: 240 });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not refresh events");
    expect(alert).not.toHaveTextContent("offline");
  });

  it("collapses on touchcancel without refreshing", async () => {
    const refresh = vi.fn(async () => ({ ok: true }) as const);
    const { scroller, indicator } = setup(refresh);

    act(() => {
      touch(scroller, "touchstart", [{ x: 100, y: 100 }]);
      touch(scroller, "touchmove", [{ x: 100, y: 240 }]);
      touch(scroller, "touchcancel", [{ x: 100, y: 240 }]);
    });

    expect(indicator.style.height).toBe("0px");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("registers touchmove as a non-passive listener so overscroll can be cancelled", () => {
    const add = vi.spyOn(EventTarget.prototype, "addEventListener");
    setup(async () => ({ ok: true }) as const);

    const nonPassiveMove = add.mock.calls.some(
      ([type, , options]) =>
        type === "touchmove" &&
        typeof options === "object" &&
        options !== null &&
        (options as AddEventListenerOptions).passive === false,
    );
    expect(nonPassiveMove).toBe(true);
  });
});
