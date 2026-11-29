"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { useUI } from "@/components/ui/UIProvider";
import type { SimpleActionResult } from "@/lib/actions/events";

/** Vertical travel before the gesture commits to an axis. */
const AXIS_THRESHOLD = 8;
/** Furthest the indicator is allowed to open while dragging. */
const MAX_PULL = 76;
/** Pull distance that arms a refresh on release. */
const TRIGGER_PULL = 56;
/** Height held open while the refresh is in flight. */
const HOLD_HEIGHT = 52;
/** Finger travel is halved, as in the prototype, so the sheet feels weighted. */
const RESISTANCE = 0.5;

/**
 * Touch pull-to-refresh for a discovery screen. It must be the first child of
 * the scrolling `.body`: the indicator sits in normal flow above the content and
 * the listeners are attached to that parent.
 *
 * The listeners are native rather than React props because React registers
 * `touchmove` as passive, and a passive handler cannot `preventDefault()` the
 * browser's own overscroll. They are also attached to `.body` (which already
 * has `overscroll-behavior: contain`) rather than the document, so Safari and
 * Chrome never run their native gesture on this screen.
 */
export function PullToRefresh({ refresh }: { refresh: () => Promise<SimpleActionResult> }) {
  const indicator = useRef<HTMLDivElement>(null);
  const spinner = useRef<HTMLSpanElement>(null);
  const busy = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useUI();

  // The touch listeners are attached once; these refs keep them reading the
  // current action and toast without re-binding mid-gesture.
  const latest = useRef({ refresh, toast });
  useEffect(() => {
    latest.current = { refresh, toast };
  }, [refresh, toast]);

  const collapse = useCallback(() => {
    const element = indicator.current;
    if (!element) return;
    element.classList.remove("go");
    element.style.transition = "";
    element.style.height = "0px";
    if (spinner.current) spinner.current.style.transform = "";
  }, []);

  const startRefresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    setError(null);

    const element = indicator.current;
    if (element) {
      element.style.transition = "";
      element.style.height = `${HOLD_HEIGHT}px`;
      element.classList.add("go");
    }

    try {
      const result = await latest.current.refresh();
      if (result.ok) {
        latest.current.toast("Events updated");
      } else {
        setError(result.error);
      }
    } catch {
      setError("Could not refresh events. Check your connection and try again.");
    } finally {
      busy.current = false;
      setRefreshing(false);
      collapse();
    }
  }, [collapse]);

  useEffect(() => {
    const host = indicator.current;
    const scroller = host?.parentElement;
    if (!host || !scroller) return;

    let startY = 0;
    let startX = 0;
    let pull = 0;
    let axis: "x" | "y" | null = null;
    let tracking = false;

    const stop = () => {
      tracking = false;
      axis = null;
      pull = 0;
    };

    const reset = () => {
      stop();
      collapse();
    };

    const onStart = (event: TouchEvent) => {
      if (busy.current || event.touches.length !== 1 || scroller.scrollTop > 0) return;
      const target = event.target;
      // Dragging inside a text field is a selection, not a pull.
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']")) {
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      tracking = true;
      axis = null;
      pull = 0;
      startY = touch.clientY;
      startX = touch.clientX;
    };

    const onMove = (event: TouchEvent) => {
      if (!tracking) return;
      const touch = event.touches[0];
      if (!touch) return;

      const dy = touch.clientY - startY;
      const dx = touch.clientX - startX;

      if (axis === null) {
        if (Math.abs(dx) < AXIS_THRESHOLD && Math.abs(dy) < AXIS_THRESHOLD) return;
        // Horizontal wins: the carousel and the category strip own that gesture.
        if (Math.abs(dx) >= Math.abs(dy) || dy <= 0) {
          reset();
          return;
        }
        axis = "y";
      }

      if (scroller.scrollTop > 0 || dy <= 0) {
        reset();
        return;
      }

      // Non-passive: stop the browser's own overscroll before it starts.
      if (event.cancelable) event.preventDefault();

      pull = dy;
      host.style.transition = "none";
      host.style.height = `${Math.min(dy * RESISTANCE, MAX_PULL)}px`;
      if (spinner.current) spinner.current.style.transform = `rotate(${dy * 3}deg)`;
    };

    const onEnd = () => {
      if (!tracking) return;
      const ready = axis === "y" && pull * RESISTANCE >= TRIGGER_PULL;
      stop();
      if (ready) void startRefresh();
      else collapse();
    };

    // An interrupted touch (system gesture, call, app switch) is not a release:
    // close the sheet without firing a request the user did not finish.
    const onCancel = () => {
      if (!tracking) return;
      stop();
      collapse();
    };

    scroller.addEventListener("touchstart", onStart, { passive: true });
    scroller.addEventListener("touchmove", onMove, { passive: false });
    scroller.addEventListener("touchend", onEnd);
    scroller.addEventListener("touchcancel", onCancel);

    return () => {
      scroller.removeEventListener("touchstart", onStart);
      scroller.removeEventListener("touchmove", onMove);
      scroller.removeEventListener("touchend", onEnd);
      scroller.removeEventListener("touchcancel", onCancel);
    };
  }, [collapse, startRefresh]);

  return (
    <>
      <div ref={indicator} className="ptr" aria-hidden="true">
        <span ref={spinner} className="spin" />
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {refreshing ? "Refreshing events" : ""}
      </span>
      {error ? (
        <div className="pad" style={{ paddingTop: 0, paddingBottom: 0 }}>
          <Alert tone="error" title="Could not refresh" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        </div>
      ) : null}
    </>
  );
}
