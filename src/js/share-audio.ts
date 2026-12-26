/**
 * Plays a share's note (src/js/share-notes.ts) through Web Audio as the
 * share lands on the delivered side. Off unless the user turns share
 * sounds on.
 */
import { midiHz, stepMidi, toneWave, type ShareTone } from "src/js/share-notes";

/** How long a note rings, s. */
export const NOTE_S = 1.6;
/** Peak gain of one note. */
export const NOTE_GAIN = 0.18;
/** Most notes ringing at once; more are skipped. */
export const MAX_VOICES = 16;
/** A share heard within this long (by its key) isn't played again, ms:
 * two bars showing the same redemption sound it once. */
export const DEDUPE_MS = 5000;

type Ctx = AudioContext;

/** How the player gets its audio context (tests replace it). */
export const audioDeps: { create: () => Ctx | null; now: () => number } = {
  create: () => {
    const C =
      typeof window !== "undefined"
        ? (window as any).AudioContext || (window as any).webkitAudioContext
        : null;
    return C ? new C() : null;
  },
  now: () => Date.now(),
};

let ctx: Ctx | null = null;
/** Bars that alone may play while mounted (the redemption sheet). */
let solos = 0;
let out: AudioNode | null = null;
let voices = 0;
const heard = new Map<string, number>();

function context(): Ctx | null {
  if (ctx) return ctx;
  try {
    ctx = audioDeps.create();
  } catch {
    ctx = null;
  }
  if (!ctx) return null;
  // Many shares at once stay at a safe level.
  const comp = ctx.createDynamicsCompressor();
  comp.connect(ctx.destination);
  out = comp;
  return ctx;
}

let waiting = false;
function resumeOnTap(c: Ctx): void {
  void c.resume().catch(() => undefined);
  if (waiting || typeof window === "undefined") return;
  waiting = true;
  window.addEventListener(
    "pointerdown",
    () => {
      waiting = false;
      void c.resume().catch(() => undefined);
    },
    { once: true }
  );
}

/** A bar that alone may play while it's mounted (the redemption sheet,
 * which covers the others); call the result when it goes. */
export function holdSolo(): () => void {
  solos++;
  let held = true;
  return () => {
    if (held) solos = Math.max(0, solos - 1);
    held = false;
  };
}

/** The wallet is out of view (another app in front, or locked). */
export function pageHidden(): boolean {
  return (
    typeof document !== "undefined" && document.visibilityState === "hidden"
  );
}

/** Whether a bar may play: a solo one always, others only while no solo
 * bar is mounted. */
export function mayPlay(solo: boolean): boolean {
  return solo || solos === 0;
}

/** Starts audio from a tap (browsers keep it silent until one). */
export function unlockShareAudio(): void {
  const c = context();
  if (c && c.state === "suspended") void c.resume().catch(() => undefined);
}

/** Forgets the context and what was heard (tests). */
export function resetShareAudio(): void {
  ctx = null;
  out = null;
  voices = 0;
  solos = 0;
  waiting = false;
  heard.clear();
}

/** Plays a share's note now. `key` names the share (redemption + seq),
 * so the same one isn't played twice. True when it sounded. */
export function playShareTone(
  tone: ShareTone,
  key = "",
  delayS = 0,
  ringS = NOTE_S
): boolean {
  const now = audioDeps.now();
  if (key) {
    for (const [k, at] of heard) if (now - at > DEDUPE_MS) heard.delete(k);
    if (heard.has(key)) return false;
  }
  if (voices >= MAX_VOICES) return false;
  const c = context();
  if (!c || !out || c.state === "closed") return false;
  // Silent until a tap (after a reload): the next tap starts it.
  if (c.state === "suspended") resumeOnTap(c);
  if (key) heard.set(key, now);
  const t = c.currentTime + Math.max(0, delayS);
  const osc = c.createOscillator();
  osc.type = toneWave(tone.targetStep);
  osc.frequency.value = midiHz(stepMidi(tone.step));
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(NOTE_GAIN, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ringS);
  osc.connect(g);
  g.connect(out);
  voices++;
  osc.onended = () => {
    voices = Math.max(0, voices - 1);
    osc.disconnect();
    g.disconnect();
  };
  osc.start(t);
  osc.stop(t + ringS + 0.05);
  return true;
}

/** Time between a chime's notes, s. */
export const CHIME_STEP_S = 0.18;
/** How long a chime's last note rings, s. */
export const CHIME_RING_S = 3;

/** Plays a finishing chime: the notes in order, the last one ringing
 * longer. `key` names the redemption, so it chimes once ("" for a
 * preview, which always plays). True when it started. */
export function playChime(tones: ShareTone[], key: string): boolean {
  if (!tones.length) return false;
  const k = key && `chime:${key}`;
  if (k && heard.has(k)) return false;
  let played = false;
  tones.forEach((tone, i) => {
    const last = i === tones.length - 1;
    played =
      playShareTone(tone, "", i * CHIME_STEP_S, last ? CHIME_RING_S : NOTE_S) ||
      played;
  });
  if (played && k) heard.set(k, audioDeps.now());
  return played;
}
