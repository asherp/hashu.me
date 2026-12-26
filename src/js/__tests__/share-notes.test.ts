import { describe, expect, it } from "vitest";
import {
  MAX_MIDI,
  MIN_MIDI,
  REF_MIDI,
  chimeTones,
  type ChimeStyle,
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
    expect(chimeTones([hard, g], "rising", 0)).toEqual([]);
    expect(chimeTones([])).toEqual([]);
  });

  // Bitcoin blocks 1 and 2: about difficulty 1.9 and 2.4.
  const b1 = {
    header:
      "010000006fe28c0ab6f1b372c1a6a246ae63f74f931e8365e15a089c68d61900" +
      "00000000982051fd1e4ba744bbbe680e1fee14677ba1a3c3540bf7b1cdb606e8" +
      "57233e0e61bc6649ffff001d01e36299",
    target_bits: 0x1d00ffff,
  };
  const b2 = {
    header:
      "010000004860eb18bf1b1620e37e9490fc8a427514416fd75159ab86688e9a83" +
      "00000000d5fdcc541e25de1c7a5addedf24858b8bb665c9f36ef744ee42c3160" +
      "22c90f9bb0bc6649ffff001d08d2bd61",
    target_bits: 0x1d00ffff,
  };
  const g = { header: GENESIS, target_bits: 0x1d00ffff };
  const s = (rows: (typeof g)[], style?: ChimeStyle, n?: number) =>
    chimeTones(rows, style, n).map((t) => t.step);
  // Blocks 1 and 2 sit on the lowest note; genesis is higher.

  it("chimes low to high, one share per note", () => {
    expect(s([g, b1, b2, g])).toEqual([1, 11]);
    expect(s([g, b1, b2, g], "rising", 1)).toEqual([11]);
  });

  it("chimes the luckiest five in the order found, repeats and all", () => {
    expect(s([b1, g, b2, b1, g], "found", 3)).toEqual([11, 1, 11]);
    expect(s([b2, g, b1], "found")).toEqual([1, 11, 0]);
  });

  it("chimes the luckiest unique in the order found", () => {
    expect(s([b1, g, b2, b1, g], "unique")).toEqual([11, 1]);
    expect(s([g, b1, b2], "unique")).toEqual([11, 1]);
  });
});
