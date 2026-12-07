/**
 * A short two-note chat chime for in-app category alerts, synthesised with Web
 * Audio so there is no asset to load.
 *
 * Browsers start an AudioContext suspended until a gesture, and Safari can
 * interrupt it later (calls, Siri, backgrounding). Every play resumes first and
 * reports whether audio was actually produced.
 */
let context: AudioContext | null = null;
let output: GainNode | null = null;
let primed = false;

/** Master level and per-tone peak, loud enough to hear on a phone speaker. */
export const NOTIFICATION_SOUND_GAIN = 0.9;
export const NOTIFICATION_TONE_PEAK = 0.6;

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

function masterOutput(ctx: AudioContext): GainNode {
  if (output) return output;
  const gain = ctx.createGain();
  gain.gain.value = NOTIFICATION_SOUND_GAIN;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 6;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.18;
  gain.connect(limiter);
  limiter.connect(ctx.destination);
  output = gain;
  return gain;
}

function isRunning(ctx: AudioContext): boolean {
  return ctx.state === "running";
}

async function resume(ctx: AudioContext): Promise<boolean> {
  if (isRunning(ctx)) return true;
  try {
    await ctx.resume();
  } catch {
    return false;
  }
  return isRunning(ctx);
}

/** A silent buffer started inside the gesture unlocks older iOS builds. */
function prime(ctx: AudioContext): void {
  if (primed) return;
  primed = true;
  try {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Playback still works where priming is unnecessary.
  }
}

/** Call from a user gesture so later alerts are allowed to make a sound. */
export async function unlockNotificationSound(): Promise<void> {
  const ctx = audioContext();
  if (!ctx) return;
  prime(ctx);
  await resume(ctx);
}

function chime(
  ctx: AudioContext,
  frequency: number,
  start: number,
  duration: number,
  peak: number,
): void {
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(peak, start + 0.008);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  envelope.connect(masterOutput(ctx));

  const fundamental = ctx.createOscillator();
  fundamental.type = "triangle";
  fundamental.frequency.setValueAtTime(frequency, start);
  fundamental.connect(envelope);
  fundamental.start(start);
  fundamental.stop(start + duration + 0.02);

  // A quiet octave above the fundamental adds the "chat ping" brightness that
  // a pure sine lacks on small speakers.
  const sparkle = ctx.createOscillator();
  sparkle.type = "sine";
  sparkle.frequency.setValueAtTime(frequency * 2, start);
  const sparkleGain = ctx.createGain();
  sparkleGain.gain.value = 0.22;
  sparkle.connect(sparkleGain);
  sparkleGain.connect(envelope);
  sparkle.start(start);
  sparkle.stop(start + duration + 0.02);
}

/** Returns false when the device blocks audio; callers ignore the result. */
export async function playNotificationSound(): Promise<boolean> {
  const ctx = audioContext();
  if (!ctx) return false;
  if (!(await resume(ctx))) return false;
  try {
    const start = ctx.currentTime + 0.02;
    chime(ctx, 987.77, start, 0.16, NOTIFICATION_TONE_PEAK);
    chime(ctx, 1318.51, start + 0.1, 0.22, NOTIFICATION_TONE_PEAK * 0.75);
    return true;
  } catch {
    return false;
  }
}
