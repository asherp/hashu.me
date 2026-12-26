/**
 * Which note a share plays (pure: no audio here, see share-audio.ts).
 *
 * Pitch is how hard the share's hash actually was: one step up a fixed
 * major pentatonic scale per doubling of difficulty, the same ladder for
 * every rig, so any shares sounding together fit. A rig's share target
 * is its lowest note; luck climbs from there. The target also picks the
 * voice, so rigs on different targets sound apart.
 */
import { hexToBytes } from "@noble/hashes/utils";
import {
  compactToTarget,
  difficultyOf,
  headerHashValue,
} from "src/js/share-proofs";

/** What a share sounds like: doublings of difficulty its hash reached,
 * and its target's. */
export type ShareTone = {
  /** floor(log2(difficulty the header hash reached)). */
  step: number;
  /** floor(log2(the share target's difficulty)). */
  targetStep: number;
};

/** Semitones of the major pentatonic scale above its root. */
export const PENTATONIC = [0, 2, 4, 7, 9] as const;
/** Difficulty 2^REF_STEP plays REF_MIDI (8,192 at C3). */
export const REF_STEP = 13;
export const REF_MIDI = 48;
/** Range kept to what phone speakers carry: C2 to C7. */
export const MIN_MIDI = 36;
export const MAX_MIDI = 96;

/** floor(log2(d)) for a difficulty; null for none. */
export function difficultyStep(d: number): number | null {
  if (!Number.isFinite(d) || d <= 0) return null;
  return Math.floor(Math.log2(d) + 1e-9);
}

/** A share's tone from its header and compact target; null when the
 * header isn't 80 bytes of hex or the target is empty. */
export function shareTone(
  header: string | null | undefined,
  targetBits: number | null | undefined
): ShareTone | null {
  if (!header || !/^[0-9a-fA-F]{160}$/.test(header)) return null;
  if (typeof targetBits !== "number") return null;
  const target = compactToTarget(targetBits);
  if (target <= 0n) return null;
  const step = difficultyStep(
    difficultyOf(headerHashValue(hexToBytes(header)))
  );
  const targetStep = difficultyStep(difficultyOf(target));
  if (step === null || targetStep === null) return null;
  return { step, targetStep };
}

/** MIDI note for a step on the scale, clamped to MIN_MIDI..MAX_MIDI. */
export function stepMidi(step: number): number {
  const i = step - REF_STEP;
  const octave = Math.floor(i / PENTATONIC.length);
  const degree = i - octave * PENTATONIC.length;
  const midi = REF_MIDI + 12 * octave + PENTATONIC[degree];
  return Math.min(MAX_MIDI, Math.max(MIN_MIDI, midi));
}

/** A MIDI note's frequency, Hz (A4 = 440). */
export function midiHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Voice for a share target: alternating by its step, so the two
 * targets a pool usually has in play (8,192 and 65,536) sound apart. */
export function toneWave(targetStep: number): "sine" | "triangle" {
  return Math.abs(targetStep) % 2 === 1 ? "triangle" : "sine";
}

/** Shares in a finishing chime. */
export const CHIME_SHARES = 5;

/** A held share, as far as the chime reads it. */
export type ChimeRow = {
  header?: string | null;
  target_bits?: number | null;
  bad?: boolean;
};

/**
 * The notes of a redemption's luckiest shares (hardest hashes), one share
 * per note, lowest first so the run ends on the luckiest. Shares whose
 * header misses its target are left out.
 */
export function chimeTones(rows: ChimeRow[], n = CHIME_SHARES): ShareTone[] {
  const scored: { tone: ShareTone; d: number }[] = [];
  for (const r of rows) {
    if (r.bad) continue;
    const tone = shareTone(r.header, r.target_bits);
    if (!tone) continue;
    scored.push({
      tone,
      d: difficultyOf(headerHashValue(hexToBytes(r.header!))),
    });
  }
  // The luckiest share on each note, so the run climbs instead of
  // repeating one note.
  const picked: ShareTone[] = [];
  const steps = new Set<number>();
  for (const { tone } of scored.sort((a, b) => b.d - a.d)) {
    if (picked.length >= n) break;
    if (steps.has(stepMidi(tone.step))) continue;
    steps.add(stepMidi(tone.step));
    picked.push(tone);
  }
  return picked.reverse();
}
