import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// These tests use a SIMULATED AudioContext. They prove the scheduling, state
// handling and preference logic, not that a real speaker produced sound.

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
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

class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  ratio = new FakeParam();
}

type ResumeMode = "allow" | "block" | "hang" | "reject";
let initialState: string = "running";
let resumeMode: ResumeMode = "allow";

class FakeAudioContext {
  static latest: FakeAudioContext | null = null;
  static created = 0;
  state: string = initialState;
  currentTime = 0;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  silentStarts = 0;
  resume = vi.fn(() => {
    if (resumeMode === "hang") return new Promise<void>(() => {});
    if (resumeMode === "reject") return Promise.reject(new Error("NotAllowedError"));
    if (resumeMode === "allow") this.state = "running";
    return Promise.resolve();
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
  createDynamicsCompressor = vi.fn(() => new FakeCompressor());
  createBuffer = vi.fn(() => ({}));
  createBufferSource = vi.fn(() => {
    const source = { buffer: null as unknown, connect: vi.fn(), start: vi.fn(() => this.silentStarts++) };
    return source;
  });

  constructor() {
    FakeAudioContext.latest = this;
    FakeAudioContext.created++;
  }
}

function context(): FakeAudioContext {
  const current = FakeAudioContext.latest;
  if (!current) throw new Error("AudioContext was not created");
  return current;
}

function peakGain(ctx: FakeAudioContext): number {
  return Math.max(
    ...ctx.gains.flatMap((gain) => gain.gain.linearRampToValueAtTime.mock.calls.map((c) => c[0] as number)),
  );
}

beforeEach(() => {
  vi.resetModules();
  initialState = "running";
  resumeMode = "allow";
  FakeAudioContext.latest = null;
  FakeAudioContext.created = 0;
  window.localStorage.clear();
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("notification sound", () => {
  it("stays silent when the browser has no audio support", async () => {
    vi.unstubAllGlobals();
    const { playNotificationSound, previewNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("a")).toBe(false);
    expect(await previewNotificationSound()).toBe("unsupported");
  });

  it("plays a three-note chime, each note with a start and stop, when enabled", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("n1")).toBe(true);
    // Three notes, each a sine body plus a triangle overtone.
    expect(context().oscillators).toHaveLength(6);
    expect(
      context().oscillators.every((o) => o.start.mock.calls.length === 1 && o.stop.mock.calls.length === 1),
    ).toBe(true);
  });

  it("is clearly louder than the old 0.05 gain chime and goes through a limiter", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    await playNotificationSound("n1");
    expect(peakGain(context())).toBeGreaterThanOrEqual(0.5);
    expect(peakGain(context())).toBeLessThanOrEqual(1);
    expect(context().createDynamicsCompressor).toHaveBeenCalledTimes(1);
  });

  it("still plays on a browser without a dynamics compressor", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");
    class NoCompressor extends FakeAudioContext {
      constructor() {
        super();
        (this as { createDynamicsCompressor?: unknown }).createDynamicsCompressor = undefined;
      }
    }
    vi.stubGlobal("AudioContext", NoCompressor);

    expect(await playNotificationSound("n1")).toBe(true);
    expect(context().oscillators).toHaveLength(6);
  });

  it("stays silent and creates no AudioContext while the setting is off", async () => {
    const { playNotificationSound, setNotificationSoundEnabled, unlockNotificationSound } = await import(
      "@/lib/notifications/sound"
    );
    setNotificationSoundEnabled(false);

    expect(await playNotificationSound("n1")).toBe(false);
    expect(await unlockNotificationSound()).toBe(false);
    expect(FakeAudioContext.created).toBe(0);
  });

  it("turning the setting off stops the very next sound", async () => {
    const { playNotificationSound, setNotificationSoundEnabled } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("n1")).toBe(true);
    const before = context().oscillators.length;
    setNotificationSoundEnabled(false);

    expect(await playNotificationSound("n2")).toBe(false);
    expect(context().oscillators).toHaveLength(before);
  });

  it("does not play if the setting is turned off while waiting to resume", async () => {
    initialState = "suspended";
    const { playNotificationSound, setNotificationSoundEnabled } = await import("@/lib/notifications/sound");

    const pending = playNotificationSound("n1");
    setNotificationSoundEnabled(false);

    expect(await pending).toBe(false);
    expect(context().oscillators).toHaveLength(0);
  });

  it("persists the preference across a reload", async () => {
    const first = await import("@/lib/notifications/sound");
    expect(first.notificationSoundEnabled()).toBe(true);
    first.setNotificationSoundEnabled(false);

    vi.resetModules();
    const reloaded = await import("@/lib/notifications/sound");
    expect(reloaded.notificationSoundEnabled()).toBe(false);

    reloaded.setNotificationSoundEnabled(true);
    vi.resetModules();
    expect((await import("@/lib/notifications/sound")).notificationSoundEnabled()).toBe(true);
  });

  it("keeps the choice for the session when storage is unavailable", async () => {
    const { notificationSoundEnabled, setNotificationSoundEnabled } = await import("@/lib/notifications/sound");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });

    setNotificationSoundEnabled(false);
    expect(notificationSoundEnabled()).toBe(false);
    vi.restoreAllMocks();
  });

  it("notifies subscribers when the preference changes", async () => {
    const { setNotificationSoundEnabled, subscribeNotificationSound } = await import("@/lib/notifications/sound");
    const listener = vi.fn();
    const off = subscribeNotificationSound(listener);

    setNotificationSoundEnabled(false);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    setNotificationSoundEnabled(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("recovers a suspended context by resuming it before playing", async () => {
    initialState = "suspended";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("n1")).toBe(true);
    expect(context().resume).toHaveBeenCalled();
    expect(context().oscillators.length).toBeGreaterThan(0);
  });

  it("recovers an iOS 'interrupted' context", async () => {
    initialState = "interrupted";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("n1")).toBe(true);
    expect(context().resume).toHaveBeenCalled();
  });

  it("plays again after the context is suspended mid-session", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");
    await playNotificationSound("n1");

    context().state = "suspended";

    expect(await playNotificationSound("n2")).toBe(true);
    expect(context().resume).toHaveBeenCalledTimes(1);
  });

  it("creates a fresh context if the old one was closed", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");
    await playNotificationSound("n1");
    context().state = "closed";

    expect(await playNotificationSound("n2")).toBe(true);
    expect(FakeAudioContext.created).toBe(2);
  });

  it("returns false (and never throws) when the device refuses to resume", async () => {
    initialState = "suspended";
    resumeMode = "block";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("n1")).toBe(false);
    expect(context().oscillators).toHaveLength(0);
  });

  it("gives up when resume() rejects", async () => {
    initialState = "suspended";
    resumeMode = "reject";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("n1")).toBe(false);
  });

  it("does not hang forever when iOS leaves resume() pending", async () => {
    vi.useFakeTimers();
    initialState = "suspended";
    resumeMode = "hang";
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    const result = playNotificationSound("n1");
    await vi.advanceTimersByTimeAsync(1000);

    expect(await result).toBe(false);
  });

  it("plays one notification id only once", async () => {
    const { playNotificationSound } = await import("@/lib/notifications/sound");

    expect(await playNotificationSound("same")).toBe(true);
    expect(await playNotificationSound("same")).toBe(false);
    expect(context().oscillators).toHaveLength(6);
  });

  it("unlocks from a gesture with resume() plus a silent primer (iOS)", async () => {
    initialState = "suspended";
    const { unlockNotificationSound } = await import("@/lib/notifications/sound");

    expect(await unlockNotificationSound()).toBe(true);
    expect(context().resume).toHaveBeenCalled();
    expect(context().silentStarts).toBe(1);
    expect(context().oscillators).toHaveLength(0); // unlocking makes no audible sound
  });

  it("listens for touchend, click and keydown, keeps listening, and cleans up", async () => {
    initialState = "suspended";
    resumeMode = "block";
    const { installNotificationSoundUnlock } = await import("@/lib/notifications/sound");
    const off = installNotificationSoundUnlock();

    window.dispatchEvent(new Event("touchend"));
    window.dispatchEvent(new Event("click"));
    window.dispatchEvent(new Event("keydown"));
    // First attempts failed, later ones still try: not a one-shot listener.
    expect(context().resume).toHaveBeenCalledTimes(3);

    off();
    window.dispatchEvent(new Event("click"));
    expect(context().resume).toHaveBeenCalledTimes(3);
  });

  it("does not rely on pointerdown, which iOS does not treat as an audio gesture", async () => {
    initialState = "suspended";
    const { installNotificationSoundUnlock } = await import("@/lib/notifications/sound");
    const off = installNotificationSoundUnlock();

    window.dispatchEvent(new Event("pointerdown"));

    expect(FakeAudioContext.created).toBe(0);
    off();
  });

  describe("preview (confirmation sound)", () => {
    it("plays one chime and reports played", async () => {
      const { previewNotificationSound } = await import("@/lib/notifications/sound");

      expect(await previewNotificationSound()).toBe("played");
      expect(context().oscillators).toHaveLength(6);
    });

    it("calls resume() synchronously so it stays inside the user's gesture", async () => {
      initialState = "suspended";
      const { previewNotificationSound } = await import("@/lib/notifications/sound");

      const pending = previewNotificationSound();
      expect(context().resume).toHaveBeenCalledTimes(1); // before any await
      expect(await pending).toBe("played");
    });

    it("plays even when the saved preference is off (the caller is turning it on)", async () => {
      const { previewNotificationSound, setNotificationSoundEnabled } = await import("@/lib/notifications/sound");
      setNotificationSoundEnabled(false);

      expect(await previewNotificationSound()).toBe("played");
    });

    it("reports blocked, not played, when the browser refuses", async () => {
      initialState = "suspended";
      resumeMode = "block";
      const { previewNotificationSound } = await import("@/lib/notifications/sound");

      expect(await previewNotificationSound()).toBe("blocked");
      expect(context().oscillators).toHaveLength(0);
    });
  });
});
