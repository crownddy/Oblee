"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/Alert";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useUI } from "@/components/ui/UIProvider";
import { cancelEventAction } from "@/lib/actions/events";

export function CancelEventButton({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const router = useRouter();
  const { toast } = useUI();

  const openSheet = () => {
    setError(null);
    setOpen(true);
  };

  const closeSheet = () => {
    if (pending || inFlight.current) return;
    setOpen(false);
    setError(null);
  };

  const cancelEvent = () => {
    if (pending || inFlight.current) return;
    inFlight.current = true;
    setError(null);

    startTransition(async () => {
      const result = await cancelEventAction(eventId);
      inFlight.current = false;

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setOpen(false);
      toast("Event cancelled. Everyone who saved it has been notified.");
      router.refresh();
    });
  };

  return (
    <>
      <button
        type="button"
        className="btn o"
        style={{ flex: "none", width: 48, height: 48, padding: 0 }}
        onClick={openSheet}
        aria-label="Cancel event"
        title="Cancel event"
      >
        <Icon name="warn" size={18} />
      </button>

      <Modal
        open={open}
        onClose={closeSheet}
        label="Cancel this event"
        labelledBy="cancel-sheet-title"
        dismissible={!pending}
      >
        <div className="sheethead">
          <span className="sheeticon" aria-hidden="true">
            <Icon name="warn" size={20} />
          </span>
          <div className="sheetheadtext">
            <h3 id="cancel-sheet-title">Cancel this event?</h3>
            <p className="sheetsub">Everyone who saved it will be told it is cancelled.</p>
          </div>
        </div>

        <p className="sheetcopy">
          A cancelled event disappears from Oblee for everyone else. People who saved it get a notification and stop
          receiving reminders. This cannot be undone.
        </p>

        {error ? (
          <Alert tone="error" title="Could not cancel" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        ) : null}

        <div className="sheetact">
          <button type="button" className="btn o" onClick={closeSheet} disabled={pending} data-autofocus>
            Keep event
          </button>
          <button type="button" className="btn warn" onClick={cancelEvent} disabled={pending} aria-busy={pending}>
            {pending ? <span className="spin2" /> : <Icon name="warn" size={18} />}
            {pending ? "Cancelling…" : "Cancel event"}
          </button>
        </div>
      </Modal>
    </>
  );
}
