export const EVENT_DRAFT_PREFIX = "oblee:event-draft:";
/** Drafts die with the tab; this window only guards against a very old restore. */
export const EVENT_DRAFT_WINDOW_MS = 12 * 60 * 60 * 1000;

export function eventDraftKey(scope: string): string {
  return `${EVENT_DRAFT_PREFIX}${scope}`;
}

export function readEventDraft<T>(
  storage: Storage | null,
  scope: string,
  now: number,
  isValid: (value: unknown) => value is T,
  windowMs: number = EVENT_DRAFT_WINDOW_MS,
): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(eventDraftKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; draft?: unknown };
    if (typeof parsed.at !== "number" || now - parsed.at > windowMs) return null;
    return isValid(parsed.draft) ? parsed.draft : null;
  } catch {
    return null;
  }
}

export function writeEventDraft(storage: Storage | null, scope: string, draft: unknown, now: number): void {
  try {
    storage?.setItem(eventDraftKey(scope), JSON.stringify({ at: now, draft }));
  } catch {
    // Quota or private mode: losing the draft is acceptable, failing is not.
  }
}

export function clearEventDraft(storage: Storage | null, scope: string): void {
  try {
    storage?.removeItem(eventDraftKey(scope));
  } catch {
    // Nothing to clear.
  }
}
