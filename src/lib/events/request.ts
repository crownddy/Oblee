export const EVENT_REQUEST_PREFIX = "oblee:event-request:";
/** A request id is only reused inside this window; older ids are abandoned. */
export const EVENT_REQUEST_WINDOW_MS = 12 * 60 * 60 * 1000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EventRequestRecord {
  id: string;
  /** True between sending create_event and learning whether it committed. */
  pending: boolean;
  at: number;
}

export function eventRequestKey(scope: string): string {
  return `${EVENT_REQUEST_PREFIX}${scope}`;
}

export function isEventRequestId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function newEventRequestId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function write(storage: Storage, scope: string, record: EventRequestRecord): void {
  try {
    storage.setItem(eventRequestKey(scope), JSON.stringify(record));
  } catch {
    // Storage can be unavailable; the request id simply is not reused.
  }
}

export function readEventRequest(
  storage: Storage | null,
  scope: string,
  now: number,
  windowMs: number = EVENT_REQUEST_WINDOW_MS,
): EventRequestRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(eventRequestKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EventRequestRecord>;
    if (!isEventRequestId(parsed.id)) return null;
    if (typeof parsed.at !== "number" || now - parsed.at > windowMs) return null;
    return { id: parsed.id, pending: parsed.pending === true, at: parsed.at };
  } catch {
    return null;
  }
}

/** Reuses the current id or mints one, so a retry stays the same request. */
export function ensureEventRequest(
  storage: Storage | null,
  scope: string,
  now: number,
  createId: () => string = newEventRequestId,
): EventRequestRecord {
  const existing = readEventRequest(storage, scope, now);
  if (existing) return existing;
  const record: EventRequestRecord = { id: createId(), pending: false, at: now };
  if (storage) write(storage, scope, record);
  return record;
}

export function markEventRequestPending(
  storage: Storage | null,
  scope: string,
  id: string,
  now: number,
): EventRequestRecord {
  const record: EventRequestRecord = { id, pending: true, at: now };
  if (storage) write(storage, scope, record);
  return record;
}

/** A definite answer arrived, so the next attempt may safely reuse the id. */
export function settleEventRequest(
  storage: Storage | null,
  scope: string,
  id: string,
  now: number,
): EventRequestRecord {
  const record: EventRequestRecord = { id, pending: false, at: now };
  if (storage) write(storage, scope, record);
  return record;
}

export function clearEventRequest(storage: Storage | null, scope: string): void {
  try {
    storage?.removeItem(eventRequestKey(scope));
  } catch {
    // Nothing to clear.
  }
}
