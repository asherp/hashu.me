/**
 * Share progress drawn as bits: what a redemption still owes, in binary,
 * sits on the left; what it has delivered, in binary with its highest bit
 * first too, sits on the right (so it reads like the owed side once the
 * redemption is done); each share flies from one to the other.
 * docs/share-transfer-animation.md explains it for other implementers.
 *
 * Only real shares fly. Each one the mine sends (over its stream, or
 * replayed from a poll spaced as the mine credited them) is sized by how
 * far it moved the delivered total ({@link ShareTransfer.arrive}). Every
 * share goes through these steps:
 *
 * 1. Subtract: the owed side takes it away one digit at a time, lowest
 *    bit first, as written subtraction would (borrows aren't drawn).
 *    Leading zeros fade out and the digits close up to the left.
 * 2. Cross: the share flies highest bit first, like the owed side it
 *    leaves, at a steady speed to the start of the delivered side. It
 *    leaves the moment the owed side's last digit changes.
 * 3. Add: the moment it lands, the delivered side adds it one digit at a
 *    time, lowest bit first.
 *
 * Both sides flip one digit every {@link BIT_STEP_MS}: the lowest digit
 * that changes flips at once, digits that don't change take no time. Only
 * the crossing varies (with the pool's round trip).
 *
 * When the mine says when the pool accepted a share, the share lands
 * (ends its crossing) at its accepted time and crosses in
 * 450 ms × log2(1 + round trip / 64 ms) (see `poolFlightMs`), so flight
 * length shows network latency while the landings keep the real share
 * rate. Its subtraction starts just early enough to finish as it leaves. Without the
 * send time (an older mine) the round trip is taken as 64 ms, a
 * {@link FLIGHT_MS} crossing. So the bar plays behind live, by the
 * longest subtraction + crossing seen so far, several shares can be in
 * the air at once, and they land in the order the pool accepted them.
 * Without an accepted time, a share starts subtracting when it arrives.
 *
 * Without shares to show (a mine that keeps none), the bar jumps to the
 * mine's reported number: nothing is made up.
 */

import type { ShareTone } from "src/js/share-notes";

/** Crossing time when the pool's round trip isn't known, in ms: the
 * flight for an assumed 64 ms round trip (about Braiins' median). */
export const FLIGHT_MS = 450;
/** Time between digit flips while a side adds or subtracts a share, ms
 * (Asher 12-16: 70 ms per bit, both sides). */
export const BIT_STEP_MS = 70;
/** Crossing times are kept to this range, in ms: one frame, so a 0 ms
 * reply is drawn at all, and a stalled one doesn't crawl for minutes. */
export const MIN_FLIGHT_MS = 16;
export const MAX_FLIGHT_MS = 60_000;
/** The bar never plays further behind live than this, in ms: past it, it
 * catches up (a share replayed long after it was accepted). */
export const MAX_LAG_MS = 90_000;
/** Distance between bit slots, and the size of a bit, in SVG units. */
export const SLOT = 10;
export const BIT = 7;
/** Fewest slots across, so small amounts still have room to fly. */
export const MIN_SLOTS = 47;

export type Flight = {
  value: number;
  /** Slot it leaves from (set when it leaves) and lands on (its leftmost
   * bit). */
  from: number;
  to: number;
  /** When it leaves; until then it is still in what's owed. Its
   * subtraction runs for the `subMs` before this. */
  bornMs: number;
  /** How long its subtraction takes (digits it changes × BIT_STEP_MS). */
  subMs: number;
  /** How long it takes to cross. */
  durationMs: number;
  /** It has left (it is drawn, and no longer counted as owed). */
  launched: boolean;
  /** Its subtraction from the owed side has started. */
  subtracting?: boolean;
  /** The note it plays as it lands, and the share's key. */
  tone?: ShareTone | null;
  key?: string;
  /** It has been drawn between the two piles (seen crossing). */
  shown?: boolean;
};

/** A share being worked into one side, one digit every `stepMs` from
 * `startMs`, lowest bit first, done at `endMs` (its last digit flips). */
export type DigitOp = {
  value: number;
  startMs: number;
  stepMs: number;
  endMs: number;
};

/** What the mine said about a share's timing. */
export type ShareTiming = {
  /** When the pool accepted it (the mine credited it), ms since the
   * epoch. */
  acceptedMs: number;
  /** How long it takes to cross, ms: from the pool's round trip
   * (`poolFlightMs`), or {@link FLIGHT_MS} when that isn't known. */
  travelMs: number;
  /** The note it plays as it lands (share-notes.ts), and a key naming
   * the share so it's heard once. */
  tone?: ShareTone | null;
  key?: string;
};

/** One drawn frame. Bits are "0"/"1" strings; x values are in slots. */
export type TransferFrame = {
  slots: number;
  /** Remaining, highest bit first, drawn from slot 0. Mid-subtraction it
   * is the partly worked number (lower digits already the result, upper
   * ones not yet), without leading zeros. */
  left: string;
  /** Delivered, highest bit first like `left`, drawn so its lowest bit
   * is on the last slot. Mid-addition it is the partly worked number. */
  right: string;
  /** Flying shares, highest bit first, like `left`; fastest first, so
   * slower ones draw on top. */
  flights: { bits: string; x: number }[];
};

const bits = (n: number): string => (n > 0 ? n.toString(2) : "");

/** Slots needed to draw `total` on both sides with a gap between. */
export function slotsFor(total: number): number {
  return Math.max(MIN_SLOTS, 2 * bits(total).length + 3);
}

const bitLen = (n: bigint): number => (n > 0n ? n.toString(2).length : 0);

/**
 * The digit flips that turn `a` into `b`, in order, lowest bit first:
 * each group flips at once. Only digits that change get a step. When an
 * addition grows a new top digit, it flips with the changed digit below
 * it (Asher's reference, 12-16).
 */
export function digitGroups(a: bigint, b: bigint, sign: 1 | -1): number[][] {
  const x = a ^ b;
  const groups: number[][] = [];
  for (let j = 0; j < bitLen(x); j++)
    if ((x >> BigInt(j)) & 1n) groups.push([j]);
  if (sign > 0 && bitLen(b) > bitLen(a) && groups.length >= 2) {
    const top = groups.pop()!;
    groups[groups.length - 1].push(...top);
  }
  return groups;
}

/** How long working `a` into `b` takes at `stepMs` per step: the first
 * group flips at once, each later one `stepMs` after the last. */
export function digitSpanMs(
  a: number,
  b: number,
  sign: 1 | -1,
  stepMs = BIT_STEP_MS
): number {
  if (!(stepMs > 0)) return 0;
  const n = digitGroups(BigInt(a), BigInt(b), sign).length;
  return Math.max(0, n - 1) * stepMs;
}

/**
 * A side's number partway through `ops` (in the order they started),
 * applied with `sign` (+1 adds, -1 subtracts) to `base`. Op i turns
 * v(i-1) into v(i) = v(i-1) ± value, one group of digits at a time from
 * the lowest bit ({@link digitGroups}): the first group flips at its
 * start, each later one `stepMs` after the last. A digit shows the value
 * of the latest op that has flipped it. Borrows and carries stay
 * internal: an unfinished number may be briefly off, as it would be
 * halfway through a written sum.
 */
export function partialSum(
  base: number,
  ops: DigitOp[],
  sign: 1 | -1,
  nowMs: number
): bigint {
  const values = [BigInt(base)];
  for (const op of ops)
    values.push(values[values.length - 1] + BigInt(sign * op.value));
  let out = values[0];
  ops.forEach((op, i) => {
    const t = nowMs - op.startMs;
    if (t < 0) return;
    const groups = digitGroups(values[i], values[i + 1], sign);
    const count =
      op.stepMs > 0
        ? Math.min(groups.length, 1 + Math.floor(t / op.stepMs))
        : groups.length;
    for (const g of groups.slice(0, count))
      for (const j of g) {
        const bit = 1n << BigInt(j);
        out = (out & ~bit) | (values[i + 1] & bit);
      }
  });
  return out;
}

const whole = (x: number, max: number) =>
  Math.min(max, Math.max(0, Math.floor(Number(x) || 0)));

export class ShareTransfer {
  total = 0;
  /** Not yet sent (shrinks as shares leave). */
  left = 0;
  /** Landed (grows as shares arrive). */
  right = 0;
  /** Additions under way on the delivered side, in landing order, onto
   * {@link rightBase}. */
  adds: DigitOp[] = [];
  rightBase = 0;
  flights: Flight[] = [];
  /** Shares that landed in the last {@link ShareTransfer.step}, in
   * landing order (to play their notes). */
  landed: Flight[] = [];
  /** Subtractions under way on the owed side, in the order they started,
   * from {@link leftBase} (every finished one before them taken off). */
  subs: DigitOp[] = [];
  leftBase = 0;
  /** Delivered as far as the bar knows (landed or flying). */
  private known: number | null = null;
  /** Bar clock minus the mine's clock, from the first timed share. */
  private offsetMs: number | null = null;
  /** How far behind live the bar plays (only ever grows, up to
   * MAX_LAG_MS). */
  lagMs = 0;
  /** When the last share lands: the next lands no sooner. */
  private lastLandMs: number | null = null;

  /**
   * The mine's reported numbers. They're taken (as a jump, never animated)
   * on first sight, on a new total, or whenever shares don't drive the
   * bar. While `sharesDrive` (real shares are coming for this redemption),
   * a report only matters for those first two: the shares bring the rest.
   */
  update(totalTih: number, filledTih: number, sharesDrive = false): void {
    const total = whole(totalTih, Number.MAX_SAFE_INTEGER);
    if (sharesDrive && this.known !== null && total === this.total) return;
    this.jump(total, whole(filledTih, total));
  }

  /** The next timed share sets the clock again (a replay going from a
   * drag back to its recorded clock). */
  retime(): void {
    this.offsetMs = null;
    this.lagMs = 0;
    this.lastLandMs = null;
  }

  private jump(total: number, filled: number): void {
    this.total = total;
    this.left = this.leftBase = total - filled;
    this.right = this.rightBase = filled;
    this.flights = [];
    this.subs = [];
    this.adds = [];
    this.known = filled;
    this.lastLandMs = null;
  }

  /**
   * A real share arrived, taking the delivered total to `filledTih`. What
   * it added is one share: with `timing` it lands at its accepted time
   * (on the bar's lagging clock) after crossing for its round-trip
   * flight time, its subtraction ending as it leaves; without, its
   * subtraction starts now and it crosses in FLIGHT_MS.
   * Before any report, for a new total, or with `animate: false` (reduced
   * motion), it jumps there instead.
   */
  arrive(
    totalTih: number,
    filledTih: number,
    nowMs: number,
    animate = true,
    timing: ShareTiming | null = null
  ): void {
    const total = whole(totalTih, Number.MAX_SAFE_INTEGER);
    const filled = whole(filledTih, total);
    if (!animate || this.known === null || total !== this.total) {
      this.jump(total, filled);
      return;
    }
    if (filled <= this.known) return;
    const value = filled - this.known;
    // Shares subtract in arrival order, so this one works on what the
    // ones before it left.
    const subMs = digitSpanMs(total - this.known, total - filled, -1);
    this.known = filled;
    let durationMs = FLIGHT_MS;
    let bornMs = nowMs + subMs;
    if (timing && Number.isFinite(timing.acceptedMs)) {
      durationMs = Math.min(
        MAX_FLIGHT_MS,
        Math.max(MIN_FLIGHT_MS, timing.travelMs)
      );
      if (this.offsetMs === null) this.offsetMs = nowMs - timing.acceptedMs;
      // Its subtraction (just before it leaves) must not start before
      // now: play further behind if needed.
      let need =
        nowMs + subMs + durationMs - (timing.acceptedMs + this.offsetMs);
      if (need > MAX_LAG_MS) {
        // Far behind (a share replayed long after it was accepted):
        // catch up rather than fall ever further behind.
        this.offsetMs = nowMs - timing.acceptedMs;
        need = subMs + durationMs;
        this.lagMs = 0;
      }
      this.lagMs = Math.max(this.lagMs, need);
      let land = timing.acceptedMs + this.offsetMs + this.lagMs;
      // Landings stay in the order the pool accepted them.
      if (this.lastLandMs !== null) land = Math.max(land, this.lastLandMs);
      this.lastLandMs = land;
      bornMs = land - durationMs;
    }
    this.flights.push({
      value,
      from: 0,
      // It lands as it slides fully under the delivered side, its first
      // bit at that side's first (highest) digit.
      to: slotsFor(this.total) - bits(filled).length,
      bornMs,
      subMs,
      durationMs,
      launched: false,
      subtracting: false,
      tone: timing?.tone ?? null,
      key: timing?.key,
    });
    this.launch(nowMs);
  }

  /** The owed side as drawn at `nowMs` (partly subtracted). */
  private leftAt(nowMs: number): bigint {
    return partialSum(this.leftBase, this.subs, -1, nowMs);
  }

  /** Starts the subtractions due by `nowMs` and sends off the shares due
   * to leave, in order. */
  private launch(nowMs: number): void {
    // Subtractions end as the share leaves. They start in arrival order,
    // so each works on the number the one before left.
    for (const f of this.flights) {
      if (f.subtracting) continue;
      if (f.bornMs - f.subMs > nowMs) break;
      f.subtracting = true;
      this.subs.push({
        value: f.value,
        startMs: f.bornMs - f.subMs,
        stepMs: BIT_STEP_MS,
        endMs: f.bornMs,
      });
    }
    for (const f of this.flights
      .filter((f) => !f.launched && f.bornMs <= nowMs)
      .sort((a, b) => a.bornMs - b.bornMs)) {
      // Its lowest bit leaves from under the owed side's last digit.
      f.from = Math.max(0, bitLen(this.leftAt(nowMs)) - bits(f.value).length);
      this.left -= f.value;
      f.launched = true;
    }
  }

  /** Moves every share along to `nowMs`: starts subtractions, sends off
   * shares, starts adding them to the delivered side as they land, and
   * folds finished sums in. True while anything is still moving. */
  step(nowMs: number): boolean {
    this.launch(nowMs);
    const landed = (f: Flight) =>
      f.launched && nowMs - f.bornMs >= f.durationMs;
    // The delivered side starts adding each share the moment it lands.
    this.landed = this.flights
      .filter(landed)
      .sort((a, b) => a.bornMs - b.bornMs);
    for (const f of this.landed) {
      const startMs = f.bornMs + f.durationMs;
      this.adds.push({
        value: f.value,
        startMs,
        stepMs: BIT_STEP_MS,
        endMs: startMs + digitSpanMs(this.right, this.right + f.value, 1),
      });
      this.right += f.value;
    }
    this.flights = this.flights.filter((f) => !landed(f));
    // Fold finished sums in, in order, so the bases stay whole.
    const done = (op: DigitOp) => nowMs >= op.endMs;
    while (this.subs.length && done(this.subs[0]))
      this.leftBase -= this.subs.shift()!.value;
    while (this.adds.length && done(this.adds[0]))
      this.rightBase += this.adds.shift()!.value;
    return (
      this.flights.length > 0 || this.subs.length > 0 || this.adds.length > 0
    );
  }

  /** Where everything is at `nowMs`. */
  frame(nowMs: number): TransferFrame {
    const left = this.leftAt(nowMs);
    const right = partialSum(this.rightBase, this.adds, 1, nowMs);
    const leftBits = left > 0n ? left.toString(2) : "";
    const rightBits = right > 0n ? right.toString(2) : "";
    const slots = slotsFor(this.total);
    return {
      slots,
      left: leftBits,
      right: rightBits,
      // Drawn fastest first, so a faster share passes behind a slower one.
      flights: this.flights
        .filter((f) => f.launched)
        .map((f) => ({ f, speed: Math.abs(f.to - f.from) / f.durationMs }))
        .sort((a, b) => b.speed - a.speed)
        .map(({ f }) => {
          const p = Math.min(1, Math.max(0, (nowMs - f.bornMs) / f.durationMs));
          // Steady speed, so back-to-back shares read as one stream.
          const x = f.from + (f.to - f.from) * p;
          const b = bits(f.value);
          // Only the gap between the piles shows flights.
          if (x + b.length > leftBits.length && x < slots - rightBits.length)
            f.shown = true;
          return { bits: b, x };
        }),
    };
  }
}
