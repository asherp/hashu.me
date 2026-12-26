import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_VOICES,
  DEDUPE_MS,
  audioDeps,
  holdSolo,
  mayPlay,
  pageHidden,
  playChime,
  playShareTone,
  CHIME_RING_S,
  CHIME_STEP_S,
  resetShareAudio,
  unlockShareAudio,
} from "src/js/share-audio";

function fakeContext(state = "running") {
  const oscs: any[] = [];
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const ctx: any = {
    state,
    currentTime: 1,
    destination: {},
    resume: vi.fn(() => {
      ctx.state = "running";
      return Promise.resolve();
    }),
    createDynamicsCompressor: () => node(),
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator: () => {
      const o: any = {
        ...node(),
        type: "",
        frequency: { value: 0 },
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscs.push(o);
      return o;
    },
  };
  return { ctx, oscs };
}

const realCreate = audioDeps.create;
const realNow = audioDeps.now;
afterEach(() => {
  audioDeps.create = realCreate;
  audioDeps.now = realNow;
  resetShareAudio();
  vi.restoreAllMocks();
});

describe("share audio", () => {
  it("plays a share's note at its pitch and voice", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    expect(playShareTone({ step: 13, targetStep: 13 })).toBe(true);
    expect(oscs).toHaveLength(1);
    expect(oscs[0].type).toBe("triangle");
    expect(oscs[0].frequency.value).toBeCloseTo(130.81, 1);
    expect(oscs[0].start).toHaveBeenCalledWith(1);
    oscs[0].onended();
    expect(oscs[0].disconnect).toHaveBeenCalled();
  });

  it("plays a share once, however many bars show it", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    let now = 0;
    audioDeps.now = () => now;
    const tone = { step: 16, targetStep: 16 };
    expect(playShareTone(tone, "r#1")).toBe(true);
    expect(playShareTone(tone, "r#1")).toBe(false);
    expect(playShareTone(tone, "r#2")).toBe(true);
    now = DEDUPE_MS + 1;
    expect(playShareTone(tone, "r#1")).toBe(true);
    expect(oscs).toHaveLength(3);
  });

  it("skips notes past the voice limit until some end", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    const tone = { step: 13, targetStep: 13 };
    for (let i = 0; i < MAX_VOICES; i++) playShareTone(tone);
    expect(playShareTone(tone)).toBe(false);
    oscs[0].onended();
    expect(playShareTone(tone)).toBe(true);
  });

  it("is silent without Web Audio", () => {
    audioDeps.create = () => null;
    expect(playShareTone({ step: 13, targetStep: 13 })).toBe(false);
    resetShareAudio();
    audioDeps.create = () => {
      throw new Error("no audio");
    };
    expect(playShareTone({ step: 13, targetStep: 13 })).toBe(false);
    unlockShareAudio();
  });

  it("starts a suspended context on the next tap", () => {
    const { ctx } = fakeContext("suspended");
    ctx.resume = vi.fn(() => Promise.resolve());
    audioDeps.create = () => ctx;
    playShareTone({ step: 13, targetStep: 13 });
    playShareTone({ step: 14, targetStep: 13 });
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("pointerdown"));
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    unlockShareAudio();
    expect(ctx.resume).toHaveBeenCalledTimes(4);
  });

  it("lets only the sheet's bar play while it's mounted; knows when hidden", () => {
    expect(mayPlay(false)).toBe(true);
    const release = holdSolo();
    expect(mayPlay(false)).toBe(false);
    expect(mayPlay(true)).toBe(true);
    release();
    release();
    expect(mayPlay(false)).toBe(true);
    expect(pageHidden()).toBe(false);
    const vis = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    expect(pageHidden()).toBe(true);
    vis.mockRestore();
  });

  it("chimes once per key, notes in a run, the last one ringing", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    const tones = [
      { step: 13, targetStep: 13 },
      { step: 16, targetStep: 13 },
    ];
    expect(playChime(tones, "r")).toBe(true);
    expect(oscs).toHaveLength(2);
    expect(oscs[1].start).toHaveBeenCalledWith(1 + CHIME_STEP_S);
    expect(oscs[1].stop).toHaveBeenCalledWith(
      1 + CHIME_STEP_S + CHIME_RING_S + 0.05
    );
    expect(playChime(tones, "r")).toBe(false);
    expect(playChime([], "s")).toBe(false);
    audioDeps.create = () => null;
    resetShareAudio();
    expect(playChime(tones, "t")).toBe(false);
  });

  it("finds the browser's audio context", () => {
    const C = vi.fn(() => fakeContext().ctx);
    vi.stubGlobal("AudioContext", C);
    expect(realCreate()).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
