/** Maximum time a pull-to-refresh request may occupy the gesture. */
export const REFRESH_TIMEOUT_MS = 15_000;

export const OFFLINE_REFRESH_MESSAGE =
  "You’re offline. Check your internet connection and try again.";
export const TIMEOUT_REFRESH_MESSAGE = "The refresh took too long. Please try again.";
export const SERVER_REFRESH_MESSAGE = "Oblee is temporarily unavailable. Please try again.";
export const AUTH_REFRESH_MESSAGE = "Your session has expired. Sign in again to refresh events.";
export const NETWORK_REFRESH_MESSAGE =
  "Could not reach Oblee. Check your internet connection and try again.";
export const GENERIC_REFRESH_MESSAGE =
  "Could not refresh events. Check your connection and try again.";

export class RefreshTimeoutError extends Error {
  constructor() {
    super("Refresh timed out.");
    this.name = "RefreshTimeoutError";
  }
}

/**
 * The server action can continue after this rejects. The timeout only releases
 * the caller; it never claims that the server-side query was cancelled.
 */
export function withRefreshTimeout<T>(
  task: Promise<T>,
  timeoutMs: number = REFRESH_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RefreshTimeoutError()), timeoutMs);
  });

  return Promise.race([task, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return typeof value === "object" && value !== null ? (value as UnknownRecord) : null;
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d{3}$/.test(value)) return Number(value);
  return null;
}

function statusOf(error: unknown): number | null {
  const record = asRecord(error);
  if (!record) return null;

  const direct = numberValue(record.status) ?? numberValue(record.statusCode);
  if (direct !== null) return direct;

  const response = asRecord(record.response);
  const responseStatus = response ? numberValue(response.status) : null;
  if (responseStatus !== null) return responseStatus;

  const cause = asRecord(record.cause);
  return cause ? numberValue(cause.status) ?? numberValue(cause.statusCode) : null;
}

function nameOf(error: unknown): string {
  const record = asRecord(error);
  return typeof record?.name === "string" ? record.name : "";
}

function messageOf(error: unknown): string {
  if (typeof error === "string") return error;
  const record = asRecord(error);
  return typeof record?.message === "string" ? record.message : "";
}

/**
 * Maps transport and server failures to fixed, user-facing copy. Raw error
 * messages, status codes and implementation details never reach the screen.
 */
export function refreshFailureMessage(error: unknown, online: boolean = true): string {
  if (!online) return OFFLINE_REFRESH_MESSAGE;

  const status = statusOf(error);
  if (status === 401 || status === 403) return AUTH_REFRESH_MESSAGE;
  if (status === 408 || status === 504) return TIMEOUT_REFRESH_MESSAGE;
  if (status === 429) return "Too many refresh attempts. Please wait a moment and try again.";
  if (status === 0) return NETWORK_REFRESH_MESSAGE;
  if (status !== null && status >= 500) return SERVER_REFRESH_MESSAGE;

  const name = nameOf(error).toLowerCase();
  const message = messageOf(error).toLowerCase();

  if (name === "refreshtimeouterror" || name === "aborterror") return TIMEOUT_REFRESH_MESSAGE;
  if (/offline|err_internet|err_network/.test(message)) return OFFLINE_REFRESH_MESSAGE;
  if (/timeout|timed out|aborted|abort/.test(message)) return TIMEOUT_REFRESH_MESSAGE;
  if (/401|403|unauthor|forbidden|jwt|session|auth/.test(message)) return AUTH_REFRESH_MESSAGE;
  if (
    /500|502|503|504|internal server|bad gateway|service unavailable|gateway timeout|unexpected response|unexpected token/.test(
      message,
    )
  ) {
    return SERVER_REFRESH_MESSAGE;
  }
  if (
    /failed to fetch|networkerror|network error|load failed|network request failed|fetch failed/.test(
      message,
    )
  ) {
    return NETWORK_REFRESH_MESSAGE;
  }

  return GENERIC_REFRESH_MESSAGE;
}
