"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { useUI } from "@/components/ui/UIProvider";
import type { SimpleActionResult } from "@/lib/actions/events";
import {
  GENERIC_REFRESH_MESSAGE,
  OFFLINE_REFRESH_MESSAGE,
  REFRESH_TIMEOUT_MS,
  TIMEOUT_REFRESH_MESSAGE,
  isBrowserOnline,
  refreshFailureMessage,
} from "@/lib/utils/refresh";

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

interface ActiveRefresh {
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  controller: AbortController;
}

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
  const active = useRef<ActiveRefresh | null>(null);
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

  const settle = useCallback(
    (request: ActiveRefresh, message?: string) => {
      if (request.settled) return;
      request.settled = true;
      if (request.timer) {
        clearTimeout(request.timer);
        request.timer = null;
      }
      // A server action cannot accept an AbortSignal. This aborts the local
      // wait and marks any late response stale; server-side work may continue.
      request.controller.abort();
      if (active.current === request) active.current = null;
      busy.current = false;
      setRefreshing(false);
      if (message) setError(message);
      collapse();
    },
    [collapse],
  );

  const startRefresh = useCallback(async () => {
    if (busy.current) return;
    if (!isBrowserOnline()) {
      setRefreshing(false);
      setError(OFFLINE_REFRESH_MESSAGE);
      collapse();
      return;
    }

    busy.current = true;
    setRefreshing(true);
    setError(null);

    const element = indicator.current;
    if (element) {
      element.style.transition = "";
      element.style.height = `${HOLD_HEIGHT}px`;
      element.classList.add("go");
    }

    const request: ActiveRefresh = {
      settled: false,
      timer: null,
      controller: new AbortController(),
    };
    active.current = request;

    const aborted = new Promise<never>((_, reject) => {
      const onAbort = () => {
        const abortError = new Error("Refresh aborted.");
        abortError.name = "AbortError";
        reject(abortError);
      };
      if (request.controller.signal.aborted) onAbort();
      else request.controller.signal.addEventListener("abort", onAbort, { once: true });
    });

    request.timer = setTimeout(() => {
      settle(request, TIMEOUT_REFRESH_MESSAGE);
    }, REFRESH_TIMEOUT_MS);

    try {
      const result = await Promise.race([
        Promise.resolve().then(() => latest.current.refresh()),
        aborted,
      ]);
      if (request.settled) return;
      if (result.ok) {
        settle(request);
        latest.current.toast("Events updated");
      } else {
        settle(request, result.error || GENERIC_REFRESH_MESSAGE);
      }
    } catch (caught) {
      if (request.settled) return;
      settle(request, refreshFailureMessage(caught, isBrowserOnline()));
    }
  }, [collapse, settle]);

  useEffect(() => {
    const onOffline = () => {
      const request = active.current;
      if (request) settle(request, OFFLINE_REFRESH_MESSAGE);
    };
    const onOnline = () => {
      // Restore the normal state but never start a request on our own.
      setError((current) => (current === OFFLINE_REFRESH_MESSAGE ? null : current));
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [settle]);

  useEffect(() => {
    return () => {
      const request = active.current;
      if (!request) return;
      request.settled = true;
      if (request.timer) clearTimeout(request.timer);
      request.controller.abort();
      active.current = null;
    };
  }, []);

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
