import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_VOICES,
  runPlaying,
  setSoundSpacing,
  setSoundVoice,
  setSoundVolume,
  soundVoice,
  soundVolume,
  stopShareNotes,
  NOTE_S,
  RUN_GAP_S,
  RUN_RING_S,
  DEDUPE_MS,
  audioDeps,
  holdSolo,
  mayPlay,
  pageHidden,
  playChime,
  playShareTone,
  CHIME_RING_S,
  CHIME_AFTER_S,
  CHIME_STEP_S,
  resetShareAudio,
  stopChime,
  unlockShareAudio,
} from "src/js/share-audio";

function fakeContext(state = "running") {
  const oscs: any[] = [];
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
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
    sampleRate: 8000,
    createBiquadFilter: () => ({
      ...node(),
      type: "",
      frequency: { value: 0 },
    }),
    createOscillator: () => {
      const o: any = {
        ...node(),
        type: "",
        frequency: param(),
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
    for (let i = 0; i < MAX_VOICES; i++) {
      ctx.currentTime += 0.1;
      playShareTone(tone);
    }
    ctx.currentTime += 0.1;
    expect(playShareTone(tone)).toBe(false);
    oscs[0].onended();
    expect(playShareTone(tone)).toBe(true);
  });

  it("plays many notes at once as a quick run, every one of them", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    const tone = { step: 13, targetStep: 13 };
    const many = MAX_VOICES * 3;
    for (let i = 0; i < many; i++) expect(playShareTone(tone)).toBe(true);
    expect(oscs).toHaveLength(many);
    expect(oscs.at(-1).start.mock.calls[0][0]).toBeCloseTo(
      1 + (many - 1) * RUN_GAP_S
    );
    // In order, RUN_GAP_S apart, each ringing short.
    expect(oscs[0].start).toHaveBeenCalledWith(1);
    expect(oscs[0].stop).toHaveBeenCalledWith(1 + NOTE_S + 0.05);
    expect(oscs[1].start).toHaveBeenCalledWith(1 + RUN_GAP_S);
    expect(oscs[1].stop).toHaveBeenCalledWith(
      1 + RUN_GAP_S + RUN_RING_S + 0.05
    );
    // Once the run has played, a lone note rings full again.
    for (const o of [...oscs]) o.onended();
    ctx.currentTime = 100;
    playShareTone(tone);
    expect(oscs.at(-1).stop.mock.calls[0][0]).toBeCloseTo(100 + NOTE_S + 0.05);
  });

  it("stops a run still queued, and the next note starts afresh", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    const tone = { step: 13, targetStep: 13 };
    expect(runPlaying()).toBe(false);
    for (let i = 0; i < 20; i++) playShareTone(tone);
    expect(runPlaying()).toBe(true);
    stopShareNotes();
    expect(runPlaying()).toBe(false);
    for (const o of oscs) expect(o.stop).toHaveBeenLastCalledWith(1 + 0.04);
    expect(playShareTone(tone)).toBe(true);
    expect(oscs.at(-1).start).toHaveBeenCalledWith(1);
    expect(oscs.at(-1).stop).toHaveBeenCalledWith(1 + NOTE_S + 0.05);
    // A chime is left alone, and without a context it does nothing.
    playChime([tone], "");
    const chime = oscs.at(-1);
    stopShareNotes();
    expect(chime.stop).toHaveBeenCalledTimes(1);
    resetShareAudio();
    stopShareNotes();
  });

  it("a stopped run makes room for new notes at once", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    const tone = { step: 13, targetStep: 13 };
    for (let i = 0; i < MAX_VOICES; i++) playShareTone(tone);
    ctx.currentTime += 60;
    expect(playShareTone(tone)).toBe(false);
    stopShareNotes();
    expect(playShareTone(tone)).toBe(true);
    // Their ends, when they come, don't free room twice.
    for (const o of oscs.slice(0, MAX_VOICES)) o.onended();
    for (let i = 0; i < MAX_VOICES - 1; i++)
      playShareTone(tone, "", 0, NOTE_S, false);
    expect(playShareTone(tone, "", 0, NOTE_S, false)).toBe(false);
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

  it("plays at the chosen spacing", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    setSoundSpacing(100, 300);
    const tone = { step: 13, targetStep: 13 };
    playShareTone(tone);
    playShareTone(tone);
    expect(oscs[1].start.mock.calls[0][0]).toBeCloseTo(1.1);
    ctx.currentTime = 50;
    playChime([tone, tone], "");
    expect(oscs[3].start.mock.calls[0][0]).toBeCloseTo(50.3);
  });

  it("keeps a chime's own timing, and stops it on request", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    stopChime(); // nothing yet
    // A run of share notes is queued: the chime plays after it, with a
    // pause, and the run's notes keep their places.
    playShareTone({ step: 13, targetStep: 13 });
    playShareTone({ step: 13, targetStep: 13 });
    playChime([{ step: 16, targetStep: 13 }], "");
    expect(oscs[1].start).toHaveBeenCalledWith(1 + RUN_GAP_S);
    expect(oscs[2].start.mock.calls[0][0]).toBeCloseTo(
      1 + 2 * RUN_GAP_S + CHIME_AFTER_S
    );
    // With nothing queued, it starts now.
    ctx.currentTime = 5;
    playChime([{ step: 17, targetStep: 13 }], "");
    expect(oscs[3].start).toHaveBeenCalledWith(5);
    oscs.splice(3, 1);
    ctx.currentTime = 1;
    oscs[2].stop.mockClear();
    stopChime();
    expect(oscs[2].stop).toHaveBeenCalledWith(1.04);
    expect(oscs[0].stop).not.toHaveBeenCalledWith(1.04);
    // A stop the engine refuses is ignored; an ended note is forgotten.
    playChime([{ step: 17, targetStep: 13 }], "");
    oscs[3].stop.mockImplementation(() => {
      throw new Error("late");
    });
    expect(() => stopChime()).not.toThrow();
    playChime([{ step: 18, targetStep: 13 }], "");
    oscs[4].onended();
    oscs[4].stop.mockClear();
    stopChime();
    expect(oscs[4].stop).not.toHaveBeenCalled();
  });

  it("finds the browser's audio context", () => {
    const C = vi.fn(() => fakeContext().ctx);
    vi.stubGlobal("AudioContext", C);
    expect(realCreate()).toBeTruthy();
    vi.unstubAllGlobals();
  });
  it("plays on the chosen instrument, and stops all of it", () => {
    const { ctx, oscs } = fakeContext();
    audioDeps.create = () => ctx;
    setSoundVoice("marimba");
    expect(soundVoice()).toBe("marimba");
    expect(playShareTone({ step: 13, targetStep: 13 })).toBe(true);
    // Its partials, all started together and stopped by its own end.
    expect(oscs).toHaveLength(3);
    for (const o of oscs) expect(o.start).toHaveBeenCalledWith(1);
    expect(oscs[0].stop.mock.calls[0][0]).toBeCloseTo(1 + 0.7 + 0.05);
    // Stopped mid-note: every partial.
    stopShareNotes();
    for (const o of oscs) expect(o.stop).toHaveBeenCalledTimes(2);
    oscs[0].onended();
    for (const o of oscs) expect(o.disconnect).toHaveBeenCalled();
    // Unknown names, and a reset, go back to the first sound.
    setSoundVoice("theremin");
    expect(soundVoice()).toBe("tone");
    setSoundVoice("bell");
    resetShareAudio();
    expect(soundVoice()).toBe("tone");
  });
  it("plays every note through the chosen volume", () => {
    const gains: any[] = [];
    const { ctx } = fakeContext();
    const make = ctx.createGain;
    ctx.createGain = () => {
      const g = make();
      gains.push(g);
      return g;
    };
    audioDeps.create = () => ctx;
    setSoundVolume(30);
    expect(playShareTone({ step: 13, targetStep: 13 })).toBe(true);
    // The first gain made is the volume, between the notes and the
    // compressor; the note's own goes into it.
    const [vol, note] = gains;
    expect(vol.gain.value).toBe(0.3);
    expect(note.connect).toHaveBeenCalledWith(vol);
    // Changed while playing: at once.
    setSoundVolume(0);
    expect(vol.gain.value).toBe(0);
    expect(soundVolume()).toBe(0);
    setSoundVolume(-5);
    expect(soundVolume()).toBe(1);
    setSoundVolume(30);
    resetShareAudio();
    expect(soundVolume()).toBe(1);
  });
});
