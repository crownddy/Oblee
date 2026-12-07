/**
 * A short two-note chime for in-app category alerts, synthesised with Web Audio
 * so there is no audio asset to load. Browsers keep audio suspended until a
 * gesture, so playback silently no-ops when the device blocks it.
 */
let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) {
    try {
      context = new Ctor();
    } catch {
      return null;
    }
  }
  return context;
}

/** Call from a user gesture so later alerts are allowed to make a sound. */
export function unlockNotificationSound(): void {
  const ctx = audioContext();
  if (!ctx || ctx.state === "running") return;
  void ctx.resume().catch(() => {});
}

function chime(
  ctx: AudioContext,
  frequency: number,
  start: number,
  duration: number,
  peak: number,
): void {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

/** Returns false when the device blocks audio; callers ignore the result. */
export function playNotificationSound(): boolean {
  const ctx = audioContext();
  if (!ctx || ctx.state !== "running") return false;
  try {
    const start = ctx.currentTime + 0.01;
    chime(ctx, 880, start, 0.16, 0.06);
    chime(ctx, 1318.5, start + 0.12, 0.24, 0.05);
    return true;
  } catch {
    return false;
  }
}
