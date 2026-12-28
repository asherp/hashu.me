/**
 * Plays a share's note (src/js/share-notes.ts) through Web Audio as the
 * share lands on the delivered side. Off unless the user turns share
 * sounds on.
 */
import { midiHz, stepMidi, toneWave, type ShareTone } from "src/js/share-notes";
import { isShareVoice, voiceNote, type ShareVoice } from "src/js/share-voices";

/** How long a note rings, s. */
export const NOTE_S = 1.6;
/** Peak gain of one note. */
export const NOTE_GAIN = 0.18;
/** Most notes ringing at once; more are skipped. A note queued in a run
 * always plays: the run's spacing keeps few ringing together. */
export const MAX_VOICES = 48;
/** Shares' notes never start closer together than this by default, s:
 * many at once
 * (a jump on the timeline) play as a quick run in order instead of
 * stacking into one loud click. */
export const RUN_GAP_S = 0.06;
/** Spacing the user chose (Settings > Sounds): between shares' notes
 * in a run, and between a chime's notes, s. */
/** Time between a chime's notes by default, s. */
export const CHIME_STEP_S = 0.18;
const timing = { gapS: RUN_GAP_S, chimeStepS: CHIME_STEP_S };
/** The instrument the user chose (Settings > Sounds). */
let voice: ShareVoice = "tone";

/** Loudness the user chose, 0..1 (Settings > Sounds). */
let volume = 1;
/** The gain every note goes through, at `volume`. */
let level: GainNode | null = null;

/** Sets the loudness of every note and chime, percent (100 for anything
 * outside 0..100). */
export function setSoundVolume(pct: number): void {
  volume = Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct / 100 : 1;
  if (level) level.gain.value = volume;
}

export function soundVolume(): number {
  return volume;
}

/** Plays every note on `v` from now ("tone" for anything unknown). */
export function setSoundVoice(v: unknown): void {
  voice = isShareVoice(v) ? v : "tone";
}

export function soundVoice(): ShareVoice {
  return voice;
}

/** Sets the spacing between notes in a run and in a chime, ms (out of
 * range or not numbers: the defaults). */
export function setSoundSpacing(gapMs: number, chimeMs: number): void {
  timing.gapS = spacing(gapMs, RUN_GAP_S);
  timing.chimeStepS = spacing(chimeMs, CHIME_STEP_S);
}

/** The spacing in use: note gap and chime step, s. */
export function soundSpacing(): { gapS: number; chimeStepS: number } {
  return { ...timing };
}

function spacing(ms: number, fallbackS: number): number {
  return Number.isFinite(ms) && ms >= SPACING_MS[0] && ms <= SPACING_MS[1]
    ? ms / 1000
    : fallbackS;
}

/** The spacing a user can choose, ms. */
export const SPACING_MS = [30, 600] as const;

/** How long a note in a run rings, s (full length, like a lone note). */
export const RUN_RING_S = NOTE_S;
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
/** A chime's notes, so closing the sheet can stop them. */
/** A note; `freed` once it no longer counts against MAX_VOICES. */
type Note = {
  sources: AudioScheduledSourceNode[];
  g: GainNode;
  freed?: boolean;
};
const chimeNotes = new Set<Note>();
/** Share notes ringing or still queued in a run. */
const runNotes = new Set<Note>();
/** Audio time the next share's note may start, and when the last did. */
let nextAt = 0;
let lastAt = -Infinity;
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
  level = ctx.createGain();
  level.gain.value = volume;
  level.connect(comp);
  out = level;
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
  level = null;
  volume = 1;
  voices = 0;
  nextAt = 0;
  lastAt = -Infinity;
  solos = 0;
  waiting = false;
  heard.clear();
  chimeNotes.clear();
  runNotes.clear();
  timing.gapS = RUN_GAP_S;
  timing.chimeStepS = CHIME_STEP_S;
  voice = "tone";
}

/** Plays a share's note now, or as soon as the notes before it allow
 * (the chosen spacing apart; a note in a run rings RUN_RING_S). `key` names the
 * share (redemption + seq), so the same one isn't played twice. With
 * `run` false (a chime) it keeps its own time. True when it sounded. */
export function playShareTone(
  tone: ShareTone,
  key = "",
  delayS = 0,
  ringS = NOTE_S,
  run = true
): boolean {
  const now = audioDeps.now();
  if (key) {
    for (const [k, at] of heard) if (now - at > DEDUPE_MS) heard.delete(k);
    if (heard.has(key)) return false;
  }
  const c = context();
  if (!c || !out || c.state === "closed") return false;
  const queued = run && nextAt > c.currentTime + Math.max(0, delayS);
  if (voices >= MAX_VOICES && !queued) return false;
  // Silent until a tap (after a reload): the next tap starts it.
  if (c.state === "suspended") resumeOnTap(c);
  let t = c.currentTime + Math.max(0, delayS);
  if (run) {
    const at = t;
    t = Math.max(at, nextAt);
    // Queued behind others, or close after one: part of a run.
    if (t > at || t - lastAt < RUN_RING_S) ringS = Math.min(ringS, RUN_RING_S);
    nextAt = t + timing.gapS;
    lastAt = t;
  }
  if (key) heard.set(key, now);
  const hz = midiHz(stepMidi(tone.step));
  const g = c.createGain();
  let sources: AudioScheduledSourceNode[];
  let end = t + ringS;
  if (voice === "tone") {
    const osc = c.createOscillator();
    osc.type = toneWave(tone.targetStep);
    osc.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(NOTE_GAIN, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ringS);
    osc.connect(g);
    sources = [osc];
  } else {
    // The instrument shapes its own sound; this gain is only for stopping.
    g.gain.value = 1;
    ({ sources, end } = voiceNote(c, g, voice, hz, t, ringS, NOTE_GAIN));
  }
  g.connect(out);
  voices++;
  const note: Note = { sources, g };
  (run ? runNotes : chimeNotes).add(note);
  sources[0].onended = () => {
    chimeNotes.delete(note);
    runNotes.delete(note);
    free(note);
    for (const s of sources) s.disconnect();
    g.disconnect();
  };
  for (const s of sources) {
    s.start(t);
    s.stop(end + 0.05);
  }
  return true;
}

/** How long a chime's last note rings, s. */
export const CHIME_RING_S = 3;
/** Pause between a run of share notes and the chime after it, s. */
export const CHIME_AFTER_S = 0.25;

/** Plays a finishing chime: the notes in order, the last one ringing
 * longer, once any share notes still queued have played. `key` names the redemption, so it chimes once ("" for a
 * preview, which always plays). True when it started. */
export function playChime(tones: ShareTone[], key: string): boolean {
  if (!tones.length) return false;
  const k = key && `chime:${key}`;
  if (k && heard.has(k)) return false;
  // After the share notes still queued (a drag's run), with a breath.
  const c = context();
  const wait =
    c && nextAt > c.currentTime ? nextAt - c.currentTime + CHIME_AFTER_S : 0;
  let played = false;
  tones.forEach((tone, i) => {
    const last = i === tones.length - 1;
    played =
      playShareTone(
        tone,
        "",
        wait + i * timing.chimeStepS,
        last ? CHIME_RING_S : NOTE_S,
        false
      ) || played;
  });
  if (played && k) heard.set(k, audioDeps.now());
  return played;
}

/** A note stops counting against MAX_VOICES (once). */
function free(note: Note): void {
  if (note.freed) return;
  note.freed = true;
  voices = Math.max(0, voices - 1);
}

/** Silences notes with a short fade (no click), those not yet started
 * included. */
function silence(notes: Set<Note>): void {
  const c = ctx;
  if (!c) return;
  const t = c.currentTime;
  for (const note of notes) {
    const { sources, g } = note;
    // Fading out: room at once for the notes that follow.
    free(note);
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    for (const s of sources) {
      try {
        s.stop(t + 0.04);
      } catch {
        // not started yet in some engines: it ends at its own stop
      }
    }
  }
  notes.clear();
}

/** True while a run of share notes is still queued to play. */
export function runPlaying(): boolean {
  return !!ctx && nextAt > ctx.currentTime;
}

/** Stops a chime still ringing. */
export function stopChime(): void {
  silence(chimeNotes);
}

/** Stops a run of share notes still playing (sound turned off, or a jump
 * somewhere else): what is queued is dropped, and the next note starts a
 * new run. */
export function stopShareNotes(): void {
  silence(runNotes);
  nextAt = 0;
  lastAt = -Infinity;
}
