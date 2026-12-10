"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, type AlertTone } from "@/components/ui/Alert";
import { Icon } from "@/components/ui/Icon";
import { updateNameAction, type NameActionState } from "@/lib/actions/profile";
import { initials } from "@/lib/utils/format";
import type { UserRole } from "@/lib/types/domain";

const IDLE: NameActionState = { status: "idle" };

interface NameEditorProps {
  fullName: string;
  email: string;
  role: UserRole;
  /** Server verdict from my_name_status(); display only, the RPC re-checks. */
  canChange: boolean;
  nextChangeAt: string | null;
  /** nextChangeAt already formatted on the server, e.g. "7 January 2027". */
  nextChangeLabel: string | null;
}

export function NameEditor({ fullName, email, role, canChange, nextChangeAt, nextChangeLabel }: NameEditorProps) {
  const [state, action, pending] = useActionState(updateNameAction, IDLE);
  const [editing, setEditing] = useState(false);
  const [openedState, setOpenedState] = useState<NameActionState | null>(null);
  const [dismissed, setDismissed] = useState<NameActionState | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const refreshed = useRef(false);
  const router = useRouter();
  const inputId = useId();

  const blockedLabel = state.status === "blocked" ? (state.nextChangeLabel ?? null) : null;
  const settled = state !== openedState && (state.status === "notice" || state.status === "blocked");
  const showForm = editing && !settled;
  const eligible = canChange && !blockedLabel;
  const nextLabel = blockedLabel ?? nextChangeLabel;
  const alert: { tone: AlertTone; message: string } | null =
    dismissed === state || !state.message
      ? null
      : { tone: state.status === "notice" ? "success" : "error", message: state.message };

  // A saved or refused name changes what every screen shows, so re-render them.
  useEffect(() => {
    if (state.status === "notice" || state.status === "blocked") router.refresh();
  }, [state, router]);

  useEffect(() => {
    if (showForm) inputRef.current?.focus();
  }, [showForm]);

  // The 30 days can run out while this page is open; refresh once they do.
  useEffect(() => {
    if (canChange || !nextChangeAt || refreshed.current) return;
    const remaining = new Date(nextChangeAt).getTime() - Date.now();
    if (!Number.isFinite(remaining)) return;
    if (remaining <= 0) {
      refreshed.current = true;
      router.refresh();
      return;
    }
    const timer = window.setTimeout(() => router.refresh(), Math.min(remaining + 1000, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [canChange, nextChangeAt, router]);

  return (
    <>
      <div className="pf">
        <span className="av2">{initials(fullName || email)}</span>
        <div className="pf-main">
          <div className="pf-name">
            <b>{fullName || "Oblee member"}</b>
            {eligible && !showForm ? (
              <button
                type="button"
                className="pf-edit"
                onClick={() => {
                  setOpenedState(state);
                  setEditing(true);
                }}
              >
                <Icon name="edit" size={14} /> Edit name
              </button>
            ) : null}
          </div>
          <small>{email}</small>
          <span className="badge" style={{ marginTop: 4 }}>
            {role}
          </span>
        </div>
      </div>

      {showForm ? (
        <form className="name-form" action={action} noValidate>
          <label className="fl" htmlFor={inputId}>
            Your name
          </label>
          <input
            id={inputId}
            ref={inputRef}
            className="in"
            name="fullName"
            type="text"
            autoComplete="name"
            defaultValue={fullName}
            maxLength={80}
            required
          />
          <p className="note">Your name shows on your profile, your events and to anyone you contact on Oblee.</p>
          <div className="two">
            <button type="button" className="btn o" onClick={() => setEditing(false)} disabled={pending}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={pending}>
              {pending ? <span className="spin2" /> : null}
              {pending ? "Saving…" : "Save name"}
            </button>
          </div>
        </form>
      ) : null}

      {!eligible && nextLabel ? (
        <p className="note" style={{ marginTop: showForm ? 12 : 0 }}>
          Your name was recently updated. You can change it again on {nextLabel}. Names can be changed once every 30
          days.
        </p>
      ) : null}

      {alert ? (
        <Alert tone={alert.tone} onDismiss={() => setDismissed(state)}>
          {alert.message}
        </Alert>
      ) : null}
    </>
  );
}
