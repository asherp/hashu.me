/**
 * The instruments a share's note can play on (Settings > Sounds). The
 * pitch is the share's (src/js/share-notes.ts); only the sound changes.
 * "tone" is the first sound: a sine or triangle by the share's target,
 * built in src/js/share-audio.ts. The rest are built here, into one
 * note's gain, so stopping that note stops them all.
 */

export const SHARE_VOICES = [
  "tone",
  "marimba",
  "bell",
  "kalimba",
  "pluck",
  "glass",
  "drop",
  "chip",
  "pad",
] as const;
export type ShareVoice = (typeof SHARE_VOICES)[number];

export function isShareVoice(v: unknown): v is ShareVoice {
  return (SHARE_VOICES as readonly unknown[]).includes(v);
}

/** A note's sources, and when the last of them stops (audio time, s). */
export type VoiceNote = { sources: AudioScheduledSourceNode[]; end: number };

type Ctx = BaseAudioContext;
/** One partial: frequency ratio, peak (of the note's peak), ring (s). */
type Partial = [number, number, number];

/** A gain into `dest` rising to `peak` over `attackS`, then dying away
 * by `ringS` after `t`. */
function envelope(
  c: Ctx,
  dest: AudioNode,
  t: number,
  peak: number,
  attackS: number,
  ringS: number
): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attackS);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ringS);
  g.connect(dest);
  return g;
}

function oscillator(
  c: Ctx,
  type: OscillatorType,
  hz: number,
  dest: AudioNode
): OscillatorNode {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = hz;
  o.connect(dest);
  return o;
}

/** Sines at `hz` times each ratio, each with its own ring. */
function partials(
  c: Ctx,
  dest: AudioNode,
  hz: number,
  t: number,
  peak: number,
  scale: number,
  list: Partial[]
): OscillatorNode[] {
  return list.map(([ratio, gain, ring]) =>
    oscillator(
      c,
      "sine",
      hz * ratio,
      envelope(c, dest, t, peak * gain, 0.004, ring * scale)
    )
  );
}

/** A plucked string (Karplus-Strong): noise one period long, averaged
 * into itself as it repeats. */
function pluck(c: Ctx, dest: AudioNode, hz: number, ringS: number) {
  const rate = c.sampleRate;
  const n = Math.max(1, Math.floor(rate * ringS));
  const period = Math.max(2, Math.round(rate / hz));
  const buffer = c.createBuffer(1, n, rate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < Math.min(period, n); i++) d[i] = Math.random() * 2 - 1;
  for (let i = period; i < n; i++)
    d[i] = 0.497 * (d[i - period] + d[i - period + 1]);
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.connect(dest);
  return src;
}

/** Builds one note of `voice` (not "tone") at `hz` into `dest`, starting
 * at `t`. `ringS` is how long a "tone" note would ring there: the others
 * keep their own length in the same proportion. `peak` is a "tone"
 * note's peak; each is set to sound about as loud. */
export function voiceNote(
  c: Ctx,
  dest: AudioNode,
  voice: Exclude<ShareVoice, "tone">,
  hz: number,
  t: number,
  ringS: number,
  peak: number
): VoiceNote {
  // Against the first sound's 1.6 s note.
  const scale = ringS / 1.6;
  let sources: AudioScheduledSourceNode[];
  let ring: number;
  switch (voice) {
    case "marimba":
      ring = 0.7 * scale;
      sources = partials(c, dest, hz, t, peak, scale, [
        [1, 1.35, 0.7],
        [3.99, 0.32, 0.18],
        [10, 0.09, 0.05],
      ]);
      break;
    case "bell": {
      // FM: an inharmonic modulator that dies away, leaving the tone.
      ring = 2.6 * scale;
      const carrier = oscillator(
        c,
        "sine",
        hz,
        envelope(c, dest, t, peak * 0.8, 0.003, ring)
      );
      const mod = c.createOscillator();
      mod.frequency.value = hz * 1.4;
      const depth = c.createGain();
      depth.gain.setValueAtTime(hz * 2.2, t);
      depth.gain.exponentialRampToValueAtTime(hz * 0.05, t + ring);
      mod.connect(depth);
      depth.connect(carrier.frequency);
      sources = [carrier, mod];
      break;
    }
    case "kalimba":
      ring = 1.1 * scale;
      sources = partials(c, dest, hz, t, peak, scale, [
        [1, 1.25, 1.1],
        [5.4, 0.22, 0.08],
        [2, 0.14, 0.3],
      ]);
      break;
    case "pluck": {
      ring = 1.3 * scale;
      const g = c.createGain();
      g.gain.value = peak * 1.6;
      g.connect(dest);
      sources = [pluck(c, g, hz, ring)];
      break;
    }
    case "glass":
      ring = 2.2 * scale;
      sources = partials(c, dest, hz * 2, t, peak, scale, [
        [1, 0.65, 2.2],
        [2.76, 0.18, 1.2],
        [5.4, 0.07, 0.6],
      ]);
      break;
    case "drop": {
      // Bends up into the note, like a water drop.
      ring = 0.35 * scale;
      const o = oscillator(
        c,
        "sine",
        hz * 0.55,
        envelope(c, dest, t, peak * 1.35, 0.003, ring)
      );
      o.frequency.setValueAtTime(hz * 0.55, t);
      o.frequency.exponentialRampToValueAtTime(hz * 1.5, t + 0.06);
      sources = [o];
      break;
    }
    case "chip": {
      ring = 0.28 * scale;
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3000;
      lp.connect(envelope(c, dest, t, peak, 0.002, ring));
      sources = [oscillator(c, "square", hz, lp)];
      break;
    }
    case "pad": {
      // Two saws a little apart, softened, swelling in.
      ring = 1.8 * scale;
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = hz * 3;
      lp.connect(envelope(c, dest, t, peak * 0.7, 0.12, ring));
      sources = [
        oscillator(c, "sawtooth", hz * 0.997, lp),
        oscillator(c, "sawtooth", hz * 1.003, lp),
      ];
      break;
    }
  }
  return { sources, end: t + ring };
}
