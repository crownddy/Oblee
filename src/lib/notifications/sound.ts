/**
 * In-app notification sound, synthesised with Web Audio so there is no audio
 * asset to load. It only ever plays while Oblee is open: mobile browsers
 * suspend audio once the page is closed or backgrounded.
 *
 * Why the previous chime was inaudible or unreliable:
 *  - its notes peaked at 0.05-0.06 gain (about -25 dBFS), far too quiet for a
 *    phone speaker, and it had no limiter, so raising it naively would clip;
 *  - it unlocked audio on `pointerdown` once. iOS Safari only treats `touchend`
 *    and `click` as audio-unlocking gestures, so on iPhone the context usually
 *    stayed suspended for the whole session;
 *  - after that single attempt it never tried again, and `play` gave up unless
 *    the state was exactly "running", so a context that iOS later suspended or
 *    "interrupted" (a call, Siri, switching apps) stayed silent forever.
 */

const PREF_KEY = "oblee:notification-sound";
const PREF_EVENT = "oblee:notification-sound";
const RESUME_TIMEOUT_MS = 600;

let context: AudioContext | null = null;
let memoryPreference: boolean | null = null;
const played = new Set<string>();

export type SoundPreviewResult = "played" | "blocked" | "unsupported";

/* ---------- preference (device-local, like browser alerts) ---------- */

/** Sound is ON unless this device explicitly turned it off. */
export function notificationSoundEnabled(): boolean {
  if (memoryPreference !== null) return memoryPreference;
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  memoryPreference = enabled;
  if (typeof window === "undefined") return;
  try {
    if (enabled) window.localStorage.removeItem(PREF_KEY);
    else window.localStorage.setItem(PREF_KEY, "off");
    // Storage is the source of truth again once it accepted the write.
    memoryPreference = null;
  } catch {
    // Storage can be disabled; the in-memory value still applies this session.
  }
  window.dispatchEvent(new Event(PREF_EVENT));
}

/** For useSyncExternalStore: re-reads when this tab or another one changes it. */
export function subscribeNotificationSound(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(PREF_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PREF_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/* ---------- audio context ---------- */

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (context && context.state === "closed") context = null;
  if (!context) {
    try {
      context = new Ctor();
    } catch {
      return null;
    }
  }
  return context;
}

/**
 * iOS only unlocks output if something is actually started inside the gesture,
 * so play one silent sample alongside resume().
 */
function primeSilently(ctx: AudioContext): void {
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Priming is best effort; resume() below is what matters.
  }
}

/**
 * Calls resume() synchronously (so it still counts as part of the gesture) and
 * resolves true only once the context is really running. On iOS a blocked
 * resume() can stay pending forever, hence the timeout.
 */
function resumeContext(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === "running") return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(ctx.state === "running"), RESUME_TIMEOUT_MS);
    try {
      ctx
        .resume()
        .then(() => {
          clearTimeout(timer);
          resolve(ctx.state === "running");
        })
        .catch(() => {
          clearTimeout(timer);
          resolve(false);
        });
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

/**
 * Call from a real user gesture (touchend / click / keydown). Safe to call
 * repeatedly; it also recovers a context iOS suspended or interrupted. Does
 * nothing, and creates no AudioContext, while the sound setting is off.
 */
export function unlockNotificationSound(): Promise<boolean> {
  if (!notificationSoundEnabled()) return Promise.resolve(false);
  const ctx = audioContext();
  if (!ctx) return Promise.resolve(false);
  if (ctx.state === "running") return Promise.resolve(true);
  primeSilently(ctx);
  return resumeContext(ctx);
}

const UNLOCK_EVENTS = ["touchend", "click", "keydown"] as const;

/**
 * Keeps trying on every gesture instead of once: the first tap may be too
 * early, and iOS can suspend the context again later. Returns a cleanup.
 */
export function installNotificationSoundUnlock(): () => void {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    void unlockNotificationSound();
  };
  for (const name of UNLOCK_EVENTS) {
    window.addEventListener(name, unlock, { capture: true, passive: true });
  }
  return () => {
    for (const name of UNLOCK_EVENTS) window.removeEventListener(name, unlock, { capture: true });
  };
}

/* ---------- the sound ---------- */

interface Note {
  frequency: number;
  at: number;
  length: number;
  peak: number;
}

// Three quick rising notes (G5, D6, G6): bright, short and high enough for a
// phone speaker, which reproduces little below ~500 Hz. An original motif.
const NOTES: readonly Note[] = [
  { frequency: 784, at: 0, length: 0.14, peak: 0.55 },
  { frequency: 1174.7, at: 0.09, length: 0.16, peak: 0.6 },
  { frequency: 1568, at: 0.19, length: 0.3, peak: 0.55 },
];

function voice(ctx: AudioContext, out: AudioNode, note: Note, base: number): void {
  const start = base + note.at;
  const end = start + note.length;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(note.peak, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  gain.connect(out);

  // Sine for the body plus a quieter triangle an octave up for presence.
  const body = ctx.createOscillator();
  body.type = "sine";
  body.frequency.setValueAtTime(note.frequency, start);
  body.connect(gain);
  body.start(start);
  body.stop(end + 0.02);

  const bright = ctx.createOscillator();
  const brightGain = ctx.createGain();
  bright.type = "triangle";
  bright.frequency.setValueAtTime(note.frequency * 2, start);
  brightGain.gain.setValueAtTime(0.28, start);
  bright.connect(brightGain);
  brightGain.connect(gain);
  bright.start(start);
  bright.stop(end + 0.02);
}

/** Schedules the chime on a running context. Returns false if it could not. */
function schedule(ctx: AudioContext): boolean {
  if (ctx.state !== "running") return false;
  try {
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.9, ctx.currentTime);
    // A gentle compressor keeps overlapping notes loud without clipping.
    const limiter = ctx.createDynamicsCompressor?.();
    if (limiter) {
      limiter.threshold.setValueAtTime(-14, ctx.currentTime);
      limiter.ratio.setValueAtTime(6, ctx.currentTime);
      master.connect(limiter);
      limiter.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }
    const base = ctx.currentTime + 0.02;
    for (const note of NOTES) voice(ctx, master, note, base);
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays the alert for a new notification. Resolves false (never throws) when
 * sound is off, the id was already played, audio is unsupported or the device
 * blocks it. Pass the notification id so a duplicate delivery stays silent.
 */
export async function playNotificationSound(id?: string): Promise<boolean> {
  if (!notificationSoundEnabled()) return false;
  if (id) {
    if (played.has(id)) return false;
    played.add(id);
    if (played.size > 100) played.delete(played.values().next().value as string);
  }
  const ctx = audioContext();
  if (!ctx) return false;
  try {
    if (!(await resumeContext(ctx))) return false;
    // The setting may have been turned off while we waited to resume.
    if (!notificationSoundEnabled()) return false;
    return schedule(ctx);
  } catch {
    return false;
  }
}

/**
 * The confirmation sound for the settings toggle. Call it directly inside the
 * click handler, before any await, so resume() belongs to the user's gesture.
 * Ignores the preference (the caller has just turned it on) and reports
 * honestly whether the device let it start.
 */
export function previewNotificationSound(): Promise<SoundPreviewResult> {
  const ctx = audioContext();
  if (!ctx) return Promise.resolve("unsupported");
  if (ctx.state !== "running") primeSilently(ctx);
  return resumeContext(ctx).then((running) => (running && schedule(ctx) ? "played" : "blocked"));
}
