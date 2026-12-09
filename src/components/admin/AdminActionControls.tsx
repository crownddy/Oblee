"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useUI } from "@/components/ui/UIProvider";
import {
  archiveEventAction,
  broadcastNotificationAction,
  cancelEventAction,
  removeEventAction,
  restoreEventAction,
  setFeaturedAction,
  setUserSuspendedAction,
} from "@/lib/actions/admin";

export function SuspendControl({
  userId,
  suspended,
  disabled,
  disabledReason,
}: {
  userId: string;
  suspended: boolean;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const { toast } = useUI();

  if (disabled) {
    return <span className="admin-note">{disabledReason ?? "Protected account"}</span>;
  }

  if (suspended) {
    return (
      <button
        type="button"
        className="admin-btn"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await setUserSuspendedAction(userId, false);
            if (!result.ok) {
              toast(result.error);
              return;
            }
            toast("Account restored.");
            router.refresh();
          })
        }
      >
        {pending ? "Restoring…" : "Restore account"}
      </button>
    );
  }

  return (
    <div className="admin-inline-form" style={{ maxWidth: 320 }}>
      {confirming ? (
        <>
          <label>
            Reason (optional)
            <input
              value={reason}
              maxLength={200}
              placeholder="Shown in the audit log only"
              disabled={pending}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="admin-actions">
            <button
              type="button"
              className="admin-btn danger"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await setUserSuspendedAction(userId, true, reason);
                  if (!result.ok) {
                    toast(result.error);
                    return;
                  }
                  toast("Account suspended.");
                  setConfirming(false);
                  setReason("");
                  router.refresh();
                })
              }
            >
              {pending ? "Suspending…" : "Confirm suspension"}
            </button>
            <button type="button" className="admin-btn" disabled={pending} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="admin-btn danger" onClick={() => setConfirming(true)}>
          Suspend account
        </button>
      )}
      <p className="admin-note">
        Suspension blocks publishing, editing and saving events. It does not revoke an existing sign-in, which needs
        the Supabase Auth admin API.
      </p>
    </div>
  );
}

export function EventModeration({
  eventId,
  status,
  isFeatured,
}: {
  eventId: string;
  status: string;
  isFeatured: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const router = useRouter();
  const { toast } = useUI();

  const run = (label: string, action: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast(result.error ?? "That action failed.");
        return;
      }
      toast(label);
      router.refresh();
    });

  return (
    <div className="admin-actions">
      {status === "published" ? (
        <>
          <button
            type="button"
            className="admin-btn"
            disabled={pending}
            onClick={() => run("Event archived.", () => archiveEventAction(eventId))}
          >
            Archive
          </button>
          <button
            type="button"
            className="admin-btn"
            disabled={pending}
            onClick={() => run("Event cancelled.", () => cancelEventAction(eventId))}
          >
            Cancel event
          </button>
        </>
      ) : null}

      {status !== "published" && status !== "removed" ? (
        <button
          type="button"
          className="admin-btn primary"
          disabled={pending}
          onClick={() => run("Event restored to published.", () => restoreEventAction(eventId))}
        >
          Restore
        </button>
      ) : null}

      {status === "removed" ? (
        <button
          type="button"
          className="admin-btn"
          disabled={pending}
          onClick={() => run("Event restored to published.", () => restoreEventAction(eventId))}
        >
          Restore
        </button>
      ) : null}

      {status === "published" ? (
        <button
          type="button"
          className="admin-btn"
          disabled={pending}
          onClick={() => run(isFeatured ? "Removed from featured." : "Featured on the home carousel.", () => setFeaturedAction(eventId, !isFeatured))}
        >
          {isFeatured ? "Unfeature" : "Feature"}
        </button>
      ) : null}

      {status !== "removed" ? (
        <button
          type="button"
          className="admin-btn danger"
          disabled={pending}
          onClick={() => {
            if (!confirmingRemove) {
              setConfirmingRemove(true);
              window.setTimeout(() => setConfirmingRemove(false), 4000);
              return;
            }
            run("Event removed.", () => removeEventAction(eventId));
            setConfirmingRemove(false);
          }}
        >
          {confirmingRemove ? "Confirm remove" : "Remove"}
        </button>
      ) : null}
    </div>
  );
}

export function BroadcastForm() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const { toast } = useUI();

  return (
    <form
      className="admin-inline-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirming) {
          setConfirming(true);
          return;
        }
        startTransition(async () => {
          const result = await broadcastNotificationAction(title, body);
          if (!result.ok) {
            toast(result.error);
            setConfirming(false);
            return;
          }
          toast(`Announcement sent to ${result.recipients} ${result.recipients === 1 ? "account" : "accounts"}.`);
          setTitle("");
          setBody("");
          setConfirming(false);
          router.refresh();
        });
      }}
    >
      <label>
        Title
        <input
          value={title}
          maxLength={120}
          required
          minLength={3}
          disabled={pending}
          placeholder="Platform update"
          onChange={(event) => {
            setTitle(event.target.value);
            setConfirming(false);
          }}
        />
      </label>
      <label>
        Message
        <textarea
          value={body}
          maxLength={600}
          required
          minLength={3}
          disabled={pending}
          placeholder="What changed, in one or two sentences."
          onChange={(event) => {
            setBody(event.target.value);
            setConfirming(false);
          }}
        />
      </label>
      <div className="admin-actions">
        <button type="submit" className="admin-btn primary" disabled={pending || !title.trim() || !body.trim()}>
          {pending ? "Sending…" : confirming ? "Confirm send to every active account" : "Prepare announcement"}
        </button>
        {confirming ? (
          <button type="button" className="admin-btn" disabled={pending} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        ) : null}
      </div>
      <p className="admin-note">
        The announcement is written to every active account&apos;s notifications. Suspended accounts are skipped, and
        repeating the same title and message never sends twice.
      </p>
    </form>
  );
}
