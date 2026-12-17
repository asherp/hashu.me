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
 */

import { poolFlightMs } from "src/js/share-proofs";
import type { RetreatShare } from "src/js/share-retreat";

/** One recorded share, as replay needs it. */
export type ReplayShare = {
  /** When the pool accepted it (the mine credited it), ms since epoch. */
  creditedMs: number;
  /** The redemption's delivered TiH right after it. */
  filledTih: number;
  /** Its crossing time from the pool's round trip, ms (null: unknown). */
  flightMs: number | null;
};

/** A stored share row (only the fields replay reads). */
export type ReplayRow = {
  seq: number;
  credited_ms?: number | null;
  filled_tih?: number | null;
  sent_ms?: number | null;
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
    }));
}

export class ShareReplay {
  readonly shares: ReplayShare[];
  /** Timeline ends, recorded clock. */
  readonly startMs: number;
  readonly endMs: number;
  playing = false;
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
  /** Timeline position when last anchored, and the wall time then. */
  private posMs: number;
  private anchorNowMs = 0;
  /** Next share to send. */
  private next = 0;
  private listeners = new Set<() => void>();

  constructor(shares: ReplayShare[]) {
    this.shares = shares;
    const first = shares.length ? shares[0].creditedMs : 0;
    this.startMs = first - REPLAY_LEAD_MS;
    this.endMs = shares.length ? shares[shares.length - 1].creditedMs : 0;
    this.posMs = this.startMs;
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
    if (!this.playing) return this.posMs;
    return Math.min(this.endMs, this.posMs + (nowMs - this.anchorNowMs));
  }

  /** At the end of the timeline. */
  endedAt(nowMs: number): boolean {
    return this.positionAt(nowMs) >= this.endMs;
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
    if (this.posMs >= this.endMs) this.seek(this.startMs, nowMs);
    this.playing = true;
    this.anchorNowMs = nowMs;
    this.changed();
  }

  pause(nowMs: number): void {
    if (!this.playing) return;
    this.posMs = this.positionAt(nowMs);
    this.playing = false;
    this.changed();
  }

  /** Jumps to `posMs` (kept on the timeline); keeps playing if it was.
   * `scrub`: a step of a drag still going, so the shares it passes go
   * across (or back) as the finger moves. */
  seek(posMs: number, nowMs: number, scrub = false): void {
    this.scrubbing = scrub;
    const p = Math.min(this.endMs, Math.max(this.startMs, posMs));
    this.dragged = this.draggedOver(this.positionAt(nowMs), p);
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
      })),
    };
  }

  /** Shares accepted since the last call, up to wall time `nowMs`. Stops
   * playing at the end. */
  due(nowMs: number): ReplayShare[] {
    const p = this.positionAt(nowMs);
    const out: ReplayShare[] = [];
    while (
      this.next < this.shares.length &&
      this.shares[this.next].creditedMs <= p
    ) {
      out.push(this.shares[this.next++]);
    }
    if (this.playing && p >= this.endMs) {
      this.posMs = this.endMs;
      this.playing = false;
    }
    return out;
  }
}
