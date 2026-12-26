import { describe, expect, it } from "vitest";
import {
  MAX_MIDI,
  MIN_MIDI,
  REF_MIDI,
  chimeTones,
  difficultyStep,
  midiHz,
  shareTone,
  stepMidi,
  toneWave,
} from "src/js/share-notes";
/** The genesis block header. */
const GENESIS =
  "0100000000000000000000000000000000000000000000000000000000000000" +
  "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
  "4b1e5e4a29ab5f49ffff001d1dac2b7c";

describe("share notes", () => {
  it("steps once per doubling of difficulty", () => {
    expect(difficultyStep(1)).toBe(0);
    expect(difficultyStep(8192)).toBe(13);
    expect(difficultyStep(16383.9)).toBe(13);
    expect(difficultyStep(65536)).toBe(16);
    expect(difficultyStep(0)).toBeNull();
    expect(difficultyStep(NaN)).toBeNull();
  });

  it("climbs one fixed major pentatonic scale, 8,192 at C3", () => {
    expect(stepMidi(13)).toBe(REF_MIDI);
    expect([14, 15, 16, 17, 18].map(stepMidi)).toEqual([50, 52, 55, 57, 60]);
    expect([12, 11, 10].map(stepMidi)).toEqual([45, 43, 40]);
    // Kept in range.
    expect(stepMidi(-50)).toBe(MIN_MIDI);
    expect(stepMidi(80)).toBe(MAX_MIDI);
  });

  it("gives frequencies from MIDI notes", () => {
    expect(midiHz(69)).toBe(440);
    expect(midiHz(57)).toBeCloseTo(220);
  });

  it("picks a voice by target", () => {
    expect(toneWave(13)).toBe("triangle");
    expect(toneWave(16)).toBe("sine");
    expect(toneWave(-1)).toBe("triangle");
  });

  it("reads a share's tone from its header and target", () => {
    // The genesis hash reached about difficulty 2,536 on a difficulty 1
    // target.
    expect(shareTone(GENESIS, 0x1d00ffff)).toEqual({ step: 11, targetStep: 0 });
    expect(shareTone("abc", 0x1d00ffff)).toBeNull();
    expect(shareTone(null, 0x1d00ffff)).toBeNull();
    expect(shareTone(GENESIS, undefined)).toBeNull();
    expect(shareTone(GENESIS, 0)).toBeNull();
  });

  it("chimes the luckiest shares, lowest first", () => {
    const g = { header: GENESIS, target_bits: 0x1d00ffff };
    expect(chimeTones([g, { ...g, bad: true }, { header: "x" }])).toEqual([
      { step: 11, targetStep: 0 },
    ]);
    // One share per note.
    expect(chimeTones([g, g, g])).toHaveLength(1);
    const hard = {
      header: GENESIS,
      target_bits: 0x1d00ffff,
    };
    expect(chimeTones([hard, g], 0)).toEqual([]);
    expect(chimeTones([])).toEqual([]);
  });
});
