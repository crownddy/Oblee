import { sameSitePath } from "@/lib/utils/same-site";

export const RECOVERY_STORAGE_KEY = "oblee:recovery";
/** Attempts older than this belong to an earlier failure, not this loop. */
export const RECOVERY_ATTEMPT_WINDOW_MS = 60_000;
export const MAX_RECOVERY_ATTEMPTS = 2;

export interface RecoveryAttempt {
  target: string;
  attempts: number;
  at: number;
}

export interface RecoveryState {
  attempts: number;
  exhausted: boolean;
}

/** Path, query and hash of the screen that failed, or discovery when unusable. */
export function recoveryTarget(pathname: string, search = "", hash = ""): string {
  return sameSitePath(`${pathname}${search}${hash}`, "/");
}

export function readRecoveryAttempt(
  storage: Storage | null,
  target: string,
  now: number,
  windowMs: number = RECOVERY_ATTEMPT_WINDOW_MS,
): RecoveryAttempt | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RecoveryAttempt>;
    if (parsed.target !== target) return null;
    if (typeof parsed.attempts !== "number" || !Number.isFinite(parsed.attempts)) return null;
    if (typeof parsed.at !== "number" || now - parsed.at > windowMs) return null;
    return { target, attempts: Math.max(0, Math.floor(parsed.attempts)), at: parsed.at };
  } catch {
    return null;
  }
}

/**
 * Counts one reload for this target. `exhausted` means the screen has already
 * failed after the allowed reloads, so the caller must stop reloading.
 */
export function recordRecoveryAttempt(
  storage: Storage | null,
  target: string,
  now: number,
  maxAttempts: number = MAX_RECOVERY_ATTEMPTS,
): RecoveryState {
  const previous = readRecoveryAttempt(storage, target, now);
  const attempts = (previous?.attempts ?? 0) + 1;
  const exhausted = attempts > maxAttempts;
  try {
    storage?.setItem(RECOVERY_STORAGE_KEY, JSON.stringify({ target, attempts, at: now }));
  } catch {
    // Storage can be unavailable; a single reload is still better than nothing.
  }
  return { attempts, exhausted };
}

export function resetRecoveryAttempts(storage: Storage | null): void {
  try {
    storage?.removeItem(RECOVERY_STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** A document reload, so failed client state is discarded and a fresh request runs. */
export function hardReload(target: string, loc: Pick<Location, "assign"> = window.location): void {
  loc.assign(target);
}
