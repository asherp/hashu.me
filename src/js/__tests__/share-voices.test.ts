import { describe, expect, it, vi } from "vitest";
import {
  SHARE_VOICES,
  isShareVoice,
  voiceNote,
  type ShareVoice,
} from "src/js/share-voices";

/** Enough of Web Audio to build notes, counting what's made. */
function fakeContext() {
  const made: Record<string, any[]> = {};
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = (kind: string, extra: object = {}) => {
    const n = { connect: vi.fn(), disconnect: vi.fn(), ...extra };
    (made[kind] ??= []).push(n);
    return n;
  };
  const ctx: any = {
    sampleRate: 8000,
    createGain: () => node("gain", { gain: param() }),
    createBiquadFilter: () =>
      node("filter", { type: "", frequency: { value: 0 } }),
    createOscillator: () =>
      node("osc", { type: "", frequency: param(), start: vi.fn() }),
    createBuffer: (_ch: number, n: number) => {
      const data = new Float32Array(n);
      return { getChannelData: () => data, data };
    },
    createBufferSource: () => node("buffer", { buffer: null }),
  };
  return { ctx, made };
}

describe("share voices", () => {
  it("knows its instruments, Tone first", () => {
    expect(SHARE_VOICES[0]).toBe("tone");
    expect(SHARE_VOICES).toHaveLength(9);
    expect(isShareVoice("bell")).toBe(true);
    expect(isShareVoice("theremin")).toBe(false);
    expect(isShareVoice(undefined)).toBe(false);
  });

  it("builds each instrument's note at the share's pitch, into the note", () => {
    const counts: Record<string, number> = {};
    for (const v of SHARE_VOICES.slice(1) as Exclude<ShareVoice, "tone">[]) {
      const { ctx, made } = fakeContext();
      const dest = { id: "note" };
      const n = voiceNote(ctx, dest as any, v, 220, 2, 1.6, 0.18);
      counts[v] = n.sources.length;
      // Ends after it starts, at its own length.
      expect(n.end).toBeGreaterThan(2);
      // Everything reaches the note's gain.
      const into = [...(made.gain ?? []), ...(made.buffer ?? [])].some((x) =>
        x.connect.mock.calls.some((c: any[]) => c[0] === dest)
      );
      expect(into).toBe(true);
      // At the share's pitch (glass an octave up; a drop bends up to it).
      const base = v === "glass" ? 440 : v === "drop" ? 121 : 220;
      if (made.osc) {
        expect(
          made.osc.some((o) => Math.abs(o.frequency.value - base) < 1)
        ).toBe(true);
      }
    }
    expect(counts).toEqual({
      marimba: 3,
      bell: 2,
      kalimba: 3,
      pluck: 1,
      glass: 3,
      drop: 1,
      chip: 1,
      pad: 2,
    });
  });

  it("rings longer when the note does (a chime's last), in proportion", () => {
    const { ctx } = fakeContext();
    const short = voiceNote(ctx, {} as any, "bell", 220, 0, 1.6, 0.18);
    const long = voiceNote(ctx, {} as any, "bell", 220, 0, 3.2, 0.18);
    expect(long.end).toBeCloseTo(short.end * 2);
  });

  it("plucks a string: noise one period long that settles", () => {
    const { ctx, made } = fakeContext();
    voiceNote(ctx, {} as any, "pluck", 1000, 0, 1.6, 0.18);
    const data: Float32Array = made.buffer[0].buffer.data;
    // 1.3 s at 8 kHz, 8 samples a period.
    expect(data.length).toBe(10400);
    const first = Math.max(...Array.from(data.slice(0, 8), Math.abs));
    const last = Math.max(...Array.from(data.slice(-8), Math.abs));
    expect(first).toBeGreaterThan(0);
    expect(last).toBeLessThan(first);
  });
});
