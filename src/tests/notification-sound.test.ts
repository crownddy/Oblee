import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeParam {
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

let initialState: AudioContextState = "running";

class FakeAudioContext {
  static latest: FakeAudioContext | null = null;
  state: AudioContextState = initialState;
  currentTime = 0;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  resume = vi.fn(async () => {
    this.state = "running";
  });
  createOscillator = vi.fn(() => {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  });
  createGain = vi.fn(() => new FakeGain());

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

    expect(playNotificationSound()).toBe(false);
  });

  it("plays a two-note chime when audio is running", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(playNotificationSound()).toBe(true);
    expect(context().createOscillator).toHaveBeenCalledTimes(2);
    expect(
      context().oscillators.every((oscillator) => oscillator.start.mock.calls.length === 1),
    ).toBe(true);
  });

  it("does not play while the device blocks audio", async () => {
    initialState = "suspended";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(playNotificationSound()).toBe(false);
    expect(context().createOscillator).not.toHaveBeenCalled();
  });

  it("unlocks audio on the first gesture", async () => {
    initialState = "suspended";
    const { unlockNotificationSound, playNotificationSound } = await import(
      "@/lib/notifications/sound"
    );

    unlockNotificationSound();
    expect(context().resume).toHaveBeenCalled();

    await Promise.resolve();
    expect(playNotificationSound()).toBe(true);
  });
});
