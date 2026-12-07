import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

class FakeNode {
  connect = vi.fn();
}

class FakeOscillator extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  start = vi.fn();
  stop = vi.fn();
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeSource extends FakeNode {
  buffer: AudioBuffer | null = null;
  start = vi.fn();
}

let initialState: AudioContextState = "running";
let resumeFails = false;

class FakeAudioContext {
  static latest: FakeAudioContext | null = null;
  state: AudioContextState = initialState;
  currentTime = 0;
  sampleRate = 48000;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  sources: FakeSource[] = [];
  resume = vi.fn(async () => {
    if (resumeFails) throw new Error("audio blocked");
    this.state = "running";
  });
  createOscillator = vi.fn(() => {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  });
  createGain = vi.fn(() => {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  });
  createDynamicsCompressor = vi.fn(() => ({
    threshold: new FakeParam(),
    knee: new FakeParam(),
    ratio: new FakeParam(),
    attack: new FakeParam(),
    release: new FakeParam(),
    connect: vi.fn(),
  }));
  createBuffer = vi.fn(() => ({}) as AudioBuffer);
  createBufferSource = vi.fn(() => {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  });

  constructor() {
    FakeAudioContext.latest = this;
  }
}

function context(): FakeAudioContext {
  const current = FakeAudioContext.latest;
  if (!current) throw new Error("AudioContext was not created");
  return current;
}

beforeEach(() => {
  vi.resetModules();
  initialState = "running";
  resumeFails = false;
  FakeAudioContext.latest = null;
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notification sound", () => {
  it("stays silent when the browser has no audio support", async () => {
    vi.unstubAllGlobals();
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound()).toBe(false);
  });

  it("plays a loud two-note chime", async () => {
    const { playNotificationSound, NOTIFICATION_SOUND_GAIN, NOTIFICATION_TONE_PEAK } = await import(
      "@/lib/notifications/sound"
    );

    expect(await playNotificationSound()).toBe(true);

    const ctx = context();
    expect(ctx.oscillators).toHaveLength(4);
    expect(ctx.oscillators.every((oscillator) => oscillator.start.mock.calls.length === 1)).toBe(true);
    expect(ctx.createDynamicsCompressor).toHaveBeenCalledTimes(1);
    expect(ctx.gains.some((gain) => gain.gain.value === NOTIFICATION_SOUND_GAIN)).toBe(true);
    expect(
      ctx.gains.some((gain) =>
        gain.gain.exponentialRampToValueAtTime.mock.calls.some(([peak]) => peak === NOTIFICATION_TONE_PEAK),
      ),
    ).toBe(true);
  });

  it("keeps the volume loud enough to hear on a phone speaker", async () => {
    const { NOTIFICATION_SOUND_GAIN, NOTIFICATION_TONE_PEAK } = await import(
      "@/lib/notifications/sound"
    );

    // The original 0.06 peak was inaudible; guard against drifting back.
    expect(NOTIFICATION_TONE_PEAK).toBeGreaterThanOrEqual(0.4);
    expect(NOTIFICATION_SOUND_GAIN).toBeGreaterThanOrEqual(0.8);
  });

  it("stays silent and schedules nothing when the device blocks audio", async () => {
    initialState = "suspended";
    resumeFails = true;
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound()).toBe(false);
    expect(context().createOscillator).not.toHaveBeenCalled();
  });

  it("resumes a suspended context before playing", async () => {
    initialState = "suspended";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound()).toBe(true);
    expect(context().resume).toHaveBeenCalled();
    expect(context().oscillators).toHaveLength(4);
  });

  it("primes a silent buffer and resumes on the first gesture", async () => {
    initialState = "suspended";
    const { unlockNotificationSound } = await import("@/lib/notifications/sound");

    await unlockNotificationSound();

    const ctx = context();
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0]?.start).toHaveBeenCalled();
    expect(ctx.resume).toHaveBeenCalled();
  });

  it("does not throw when unlocking fails", async () => {
    initialState = "suspended";
    resumeFails = true;
    const { unlockNotificationSound } = await import("@/lib/notifications/sound");

    await expect(unlockNotificationSound()).resolves.toBeUndefined();
  });
});
