"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/ui/Icon";
import styles from "./FlyerPreview.module.css";

/**
 * Tapping the flyer opens the whole artwork, uncropped, over a dark scrim. The
 * trigger is transparent and sits below the hero's own controls, so Back, Save
 * and Share keep their own taps. The overlay only locks the page scroller: the
 * event page is never unmounted, so closing returns to the same position.
 */
export function FlyerPreview({ src, alt }: { src?: string | null; alt: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;

    const trigger = triggerRef.current;
    const scroller = trigger?.closest<HTMLElement>(".body") ?? null;
    const scrollTop = scroller?.scrollTop ?? 0;
    const scrollerOverflow = scroller?.style.overflow ?? "";
    const bodyOverflow = document.body.style.overflow;

    if (scroller) scroller.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      // The dialog holds one control, so Tab stays on it.
      if (event.key === "Tab") {
        event.preventDefault();
        closeRef.current?.focus();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      if (scroller) {
        scroller.style.overflow = scrollerOverflow;
        scroller.scrollTop = scrollTop;
      }
      document.body.style.overflow = bodyOverflow;
      trigger?.focus({ preventScroll: true });
    };
  }, [open, close]);

  if (!src) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-label="View flyer full screen"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      {open
        ? createPortal(
            <div
              className={styles.overlay}
              role="dialog"
              aria-modal="true"
              aria-label={`${alt} flyer`}
              onClick={(event) => {
                if (event.target === event.currentTarget) close();
              }}
            >
              <img className={styles.image} src={src} alt={alt} />
              <button
                ref={closeRef}
                type="button"
                className={styles.close}
                aria-label="Close flyer preview"
                onClick={(event) => {
                  event.stopPropagation();
                  close();
                }}
              >
                <Icon name="close" size={22} />
              </button>
            </div>,
            document.getElementById("app") ?? document.body,
          )
        : null}
    </>
  );
}
