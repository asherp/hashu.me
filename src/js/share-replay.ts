/**
 * Replays a redemption's recorded shares in real time, on a timeline you
 * can drag. Only shares the mine recorded play: each one at the time the
 * pool accepted it, taking the delivered total to what the mine said it
 * was after it. Nothing is made up; a share without those two numbers
 * (from an older mine) isn't replayed.
 *
 * The timeline is the recorded clock (ms since the epoch). Playing moves
 * it along with the wall clock; {@link ShareReplay.seek} jumps it. After a
 * seek the bar starts again from the delivered total at that moment
 * ({@link ShareReplay.filledAt}) and plays on from there.
 *
 * While the redemption is still open ({@link ShareReplay.live}) the
 * timeline runs on to its estimated finish, but only up to now can be
 * reached: shares recorded since join it ({@link ShareReplay.add}) and
 * play at their real times, so playing catches up and follows live.
 */

import { poolFlightMs } from "src/js/share-proofs";
import type { RetreatShare } from "src/js/share-retreat";
import { shareDifficulty, shareTone, type ShareTone } from "src/js/share-notes";

/** One recorded share, as replay needs it. */
export type ReplayShare = {
  /** When the pool accepted it (the mine credited it), ms since epoch. */
  creditedMs: number;
  /** The redemption's delivered TiH right after it. */
  filledTih: number;
  /** Its crossing time from the pool's round trip, ms (null: unknown). */
  flightMs: number | null;
  /** Its seq, and the note it plays (null: no header, or it misses its
   * target). */
  seq?: number;
  tone?: ShareTone | null;
  /** The difficulty its hash reached (with a tone), for a chime. */
  d?: number;
};

/** A stored share row (only the fields replay reads). */
export type ReplayRow = {
  seq: number;
  credited_ms?: number | null;
  filled_tih?: number | null;
  sent_ms?: number | null;
  header?: string;
  target_bits?: number;
  /** Its header misses its target (no work, no note). */
  bad?: boolean;
};

/** The timeline starts this long before the first share, so it has room
 * to leave the owed side before it lands. */
export const REPLAY_LEAD_MS = 2000;

/** Recorded shares that can be replayed, in the order they were
 * accepted. */
export function replayShares(rows: ReplayRow[]): ReplayShare[] {
  return rows
    .filter(
      (r) =>
        typeof r.credited_ms === "number" &&
        Number.isFinite(r.credited_ms) &&
        r.credited_ms > 0 &&
        typeof r.filled_tih === "number" &&
        Number.isFinite(r.filled_tih) &&
        r.filled_tih >= 0
    )
    .sort((a, b) => a.credited_ms! - b.credited_ms! || a.seq - b.seq)
    .map((r) => ({
      creditedMs: r.credited_ms!,
      filledTih: r.filled_tih!,
      flightMs: poolFlightMs(r.sent_ms, r.credited_ms),
      seq: r.seq,
      ...replayTone(r),
    }));
}

/** A row's note and the difficulty its hash reached (none when bad). */
function replayTone(r: ReplayRow): { tone: ShareTone | null; d?: number } {
  const tone = r.bad ? null : shareTone(r.header, r.target_bits);
  return tone ? { tone, d: shareDifficulty(r.header!) } : { tone };
}

/** Replay speeds the speed button cycles through (Asher 12-27: real
 * time, then 2x, 4x, 8x and so on). */
export const REPLAY_RATES = [1, 2, 4, 8, 16, 32, 64] as const;

/** The speed after `rate` (back to real time after the fastest). */
export function nextRate(rate: number): number {
  const i = REPLAY_RATES.indexOf(rate as (typeof REPLAY_RATES)[number]);
  return REPLAY_RATES[(i + 1) % REPLAY_RATES.length];
}

/** `rate` if it's one of {@link REPLAY_RATES}, else real time (a saved
 * setting can be anything). */
export function validRate(rate: unknown): number {
  return REPLAY_RATES.includes(rate as (typeof REPLAY_RATES)[number])
    ? (rate as number)
    : 1;
}

export class ShareReplay {
  readonly shares: ReplayShare[];
  /** Timeline ms played per wall ms (1: real time). */
  rate = 1;
  /** Timeline start, recorded clock. */
  readonly startMs: number;
  playing = false;
  /** The redemption is still open (see {@link ShareReplay.live}). */
  open = false;
  /** Its estimated finish while open, ms since epoch (null: unknown). */
  etaMs: number | null = null;
  /** Paused: time it still needs, ms; the finish moves on with now
   * (null: not paused, or unknown). */
  pausedLeftMs: number | null = null;
  /** Goes up on every seek: the bar starts over from `filledAt`. */
  seeks = 0;
  /** The last seek was a step of a drag still going (the bar carries on
   * from the step before instead of starting over). */
  scrubbing = false;
  /** After a seek: the shares dragged over, to send across in
   * succession from `filled` delivered. `dir` 1 (forward): earliest
   * first, owed to delivered; -1 (back): latest first, flying back.
   * Null when no share was dragged over. */
  dragged: {
    dir: 1 | -1;
    filled: number;
    shares: RetreatShare[];
  } | null = null;
  /** On the release of a drag: every share between where the drag
   * started and where it was let go (as `dragged`), for its chime. */
  dragSpan: ShareReplay["dragged"] = null;
  /** Where the drag going on started. */
  private dragFromMs = 0;
  /** Timeline position when last anchored, and the wall time then. */
  private posMs: number;
  private anchorNowMs = 0;
  /** Next share to send. */
  private next = 0;
  private listeners = new Set<() => void>();
  /** The wall clock, ms since epoch (the recorded clock's now). */
  private readonly wallNow: () => number;

  constructor(shares: ReplayShare[], wallNow: () => number = Date.now) {
    this.shares = shares;
    this.wallNow = wallNow;
    const first = shares.length ? shares[0].creditedMs : 0;
    this.startMs = first - REPLAY_LEAD_MS;
    this.posMs = this.startMs;
  }

  /** The last recorded share's time (0 with none). */
  private get lastMs(): number {
    const n = this.shares.length;
    return n ? this.shares[n - 1].creditedMs : 0;
  }

  /** Timeline end: the last share; while open, its estimated finish
   * (now, if that's later or unknown). */
  get endMs(): number {
    if (!this.open) return this.lastMs;
    const now = this.wallNow();
    const eta =
      this.pausedLeftMs != null ? now + this.pausedLeftMs : this.etaMs ?? 0;
    return Math.max(this.lastMs, now, eta);
  }

  /** The furthest it can go: now while open, else the end. */
  get liveMs(): number {
    return this.open ? Math.min(this.endMs, this.wallNow()) : this.endMs;
  }

  /** Open (still delivering) with its estimated finish, or closed.
   * Paused, `pausedLeftMs` instead: the time it still needs, so the
   * finish keeps moving later while it waits. */
  live(
    open: boolean,
    etaMs: number | null,
    pausedLeftMs: number | null = null
  ): void {
    const ok = (v: number | null) =>
      open && v != null && Number.isFinite(v) ? v : null;
    const eta = ok(etaMs);
    const left = ok(pausedLeftMs);
    if (open === this.open && eta === this.etaMs && left === this.pausedLeftMs)
      return;
    this.open = open;
    this.etaMs = eta;
    this.pausedLeftMs = left;
    this.changed();
  }

  /** Shares recorded since (all of them, in order, as replayShares gives
   * them): the new ones join the end and play at their real times. */
  add(all: ReplayShare[]): void {
    if (all.length <= this.shares.length) return;
    const last = this.lastMs;
    const fresh = all
      .slice(this.shares.length)
      .filter((s) => s.creditedMs >= last);
    if (!fresh.length) return;
    this.shares.push(...fresh);
    this.changed();
  }

  /** Calls `fn` after every play, pause and seek; returns the undo. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  /** Where the timeline is at wall time `nowMs`. */
  positionAt(nowMs: number): number {
    const p = this.playing
      ? this.posMs + (nowMs - this.anchorNowMs) * this.rate
      : this.posMs;
    return Math.min(this.liveMs, p);
  }

  /** At the end of the timeline (never while open: it follows live). */
  endedAt(nowMs: number): boolean {
    return !this.open && this.positionAt(nowMs) >= this.endMs;
  }

  /** Delivered TiH at timeline position `posMs`: the total after the
   * last share accepted by then (0 before the first). */
  filledAt(posMs: number): number {
    let lo = 0;
    let hi = this.shares.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.shares[mid].creditedMs <= posMs) lo = mid + 1;
      else hi = mid;
    }
    return lo === 0 ? 0 : this.shares[lo - 1].filledTih;
  }

  /** Plays from where it is (from the start again once at the end). */
  play(nowMs: number): void {
    if (this.playing) return;
    if (this.endedAt(nowMs)) this.seek(this.startMs, nowMs);
    this.playing = true;
    this.anchorNowMs = nowMs;
    this.changed();
  }

  /** Plays on from here at `rate` times real time. */
  setRate(rate: number, nowMs: number): void {
    if (!(rate > 0) || rate === this.rate) return;
    this.posMs = this.positionAt(nowMs);
    this.anchorNowMs = nowMs;
    this.rate = rate;
    this.changed();
  }

  pause(nowMs: number): void {
    if (!this.playing) return;
    this.posMs = this.positionAt(nowMs);
    this.playing = false;
    this.changed();
  }

  /** Jumps to `posMs` (kept on the timeline, and not past now while
   * open); keeps playing if it was. `scrub`: a step of a drag still
   * going, so the shares it passes go across (or back) as the finger
   * moves. */
  seek(posMs: number, nowMs: number, scrub = false): void {
    const from = this.positionAt(nowMs);
    const wasScrubbing = this.scrubbing;
    if (scrub && !wasScrubbing) this.dragFromMs = from;
    this.scrubbing = scrub;
    const p = Math.min(this.liveMs, Math.max(this.startMs, posMs));
    this.dragged = this.draggedOver(from, p);
    this.dragSpan =
      !scrub && wasScrubbing ? this.draggedOver(this.dragFromMs, p) : null;
    this.posMs = p;
    this.anchorNowMs = nowMs;
    let i = 0;
    while (i < this.shares.length && this.shares[i].creditedMs <= p) i++;
    this.next = i;
    this.seeks++;
    this.changed();
  }

  /** The shares accepted between `from` and `to` (either way), in the
   * order they cross: forward earliest first, back latest first. Each is
   * sized by how far it moved the delivered total. All of them (Asher:
   * no cap); `filled` is the total just before the first crosses. */
  private draggedOver(from: number, to: number): ShareReplay["dragged"] {
    if (to === from) return null;
    const dir: 1 | -1 = to > from ? 1 : -1;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const idx: number[] = [];
    this.shares.forEach((s, i) => {
      if (s.creditedMs > lo && s.creditedMs <= hi) idx.push(i);
    });
    if (!idx.length) return null;
    if (dir < 0) idx.reverse();
    const before = (i: number) => (i > 0 ? this.shares[i - 1].filledTih : 0);
    return {
      dir,
      filled: dir > 0 ? before(idx[0]) : this.shares[idx[0]].filledTih,
      shares: idx.map((i) => ({
        value: this.shares[i].filledTih - before(i),
        atMs: this.shares[i].creditedMs,
        flightMs: this.shares[i].flightMs ?? 0,
        seq: this.shares[i].seq,
        tone: this.shares[i].tone ?? null,
        d: this.shares[i].d,
      })),
    };
  }

  /** Shares accepted since the last call, up to wall time `nowMs`. Stops
   * playing at the end (not while open: it waits for new shares). */
  due(nowMs: number): ReplayShare[] {
    const p = this.positionAt(nowMs);
    const out: ReplayShare[] = [];
    while (
      this.next < this.shares.length &&
      this.shares[this.next].creditedMs <= p
    ) {
      out.push(this.shares[this.next++]);
    }
    if (this.playing && this.endedAt(nowMs)) {
      this.posMs = this.endMs;
      this.playing = false;
    }
    return out;
  }
}
