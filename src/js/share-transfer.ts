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
 * share goes through three steps, each as long as its crossing:
 *
 * 1. Subtract: the owed side takes it away one digit at a time, lowest
 *    bit first, as written subtraction would (borrows aren't drawn).
 *    Leading zeros fade out and the digits close up to the left.
 * 2. Cross: the share flies highest bit first, like the owed side it
 *    leaves, at a steady speed to the start of the delivered side.
 * 3. Add: the delivered side takes it in one digit at a time, lowest bit
 *    first (carries aren't drawn), growing a new top digit on its left
 *    end when it needs one. The first share onto an empty delivered side
 *    shows whole the moment it lands.
 *
 * The step per digit is the crossing time over the digits that step
 * touches, so both sums take exactly as long as the crossing.
 *
 * When the mine says when the pool accepted a share, the share lands
 * (ends its crossing) at its accepted time and crosses in
 * 450 ms × log2(1 + round trip / 64 ms) (see `poolFlightMs`), so flight
 * length shows network latency while the landings keep the real share
 * rate. Its subtraction starts one crossing before it leaves. Without the
 * send time (an older mine) the round trip is taken as 64 ms, a
 * {@link FLIGHT_MS} crossing. So the bar plays behind live, by the
 * longest subtraction + crossing seen so far, several shares can be in
 * the air at once, and they land in the order the pool accepted them.
 * Without an accepted time, a share starts subtracting when it arrives.
 *
 * Without shares to show (a mine that keeps none), the bar jumps to the
 * mine's reported number: nothing is made up.
 */

/** Crossing time when the pool's round trip isn't known, in ms: the
 * flight for an assumed 64 ms round trip (about Braiins' median). */
export const FLIGHT_MS = 450;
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
   * subtraction runs for the `durationMs` before this. */
  bornMs: number;
  /** How long it takes to cross. */
  durationMs: number;
  /** It has left (it is drawn, and no longer counted as owed). */
  launched: boolean;
  /** Its subtraction from the owed side has started. */
  subtracting?: boolean;
};

/** A share being worked into one side, one digit per step from the
 * lowest bit, over `durationMs` from `startMs`. */
export type DigitOp = { value: number; startMs: number; durationMs: number };

/** What the mine said about a share's timing. */
export type ShareTiming = {
  /** When the pool accepted it (the mine credited it), ms since the
   * epoch. */
  acceptedMs: number;
  /** How long it takes to cross, ms: from the pool's round trip
   * (`poolFlightMs`), or {@link FLIGHT_MS} when that isn't known. */
  travelMs: number;
};

/** One drawn frame. Bits are "0"/"1" strings; x values are in slots. */
export type TransferFrame = {
  slots: number;
  /** Remaining, highest bit first, drawn from slot 0. Mid-subtraction it
   * is the partly worked number (lower digits already the result, upper
   * ones not yet), without leading zeros. */
  left: string;
  /** Delivered, highest bit first like `left`, drawn so its lowest bit
   * is on the last slot.
   * Mid-addition it is the partly worked number, kept at least as wide as
   * before the addition (zeros a carry is passing through stay drawn). */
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
 * A side's number partway through `ops` (in the order they started),
 * applied with `sign` (+1 adds, -1 subtracts) to `base`. Op i turns
 * v(i-1) into v(i) = v(i-1) ± value, one digit at a time from the lowest
 * bit, over the digits it changes (an op with n of them sets digit j at
 * (j+1)/n of its time). A digit shows the latest v(i) whose op, and every
 * op before it, has reached that digit. Borrows and carries stay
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
  // reached[i]: digits below this have taken op i.
  const reached = ops.map((op, i) => {
    const n = bitLen(values[i] ^ values[i + 1]);
    const t = nowMs - op.startMs;
    if (t >= op.durationMs) return Infinity;
    return Math.max(0, Math.min(n, Math.floor((t * n) / op.durationMs)));
  });
  const width = Math.max(...values.map(bitLen));
  let out = 0n;
  for (let j = 0; j < width; j++) {
    let m = 0;
    while (m < ops.length && reached[m] > j) m++;
    if ((values[m] >> BigInt(j)) & 1n) out |= 1n << BigInt(j);
  }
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
  flights: Flight[] = [];
  /** Subtractions under way on the owed side, in the order they started,
   * from {@link leftBase} (every finished one before them taken off). */
  subs: DigitOp[] = [];
  leftBase = 0;
  /** Additions under way on the delivered side, in landing order, onto
   * {@link rightBase}. */
  adds: DigitOp[] = [];
  rightBase = 0;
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
   * flight time, its subtraction starting one crossing before it leaves;
   * without, its subtraction starts now and it crosses in FLIGHT_MS.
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
    this.known = filled;
    let durationMs = FLIGHT_MS;
    let bornMs = nowMs + durationMs;
    if (timing && Number.isFinite(timing.acceptedMs)) {
      durationMs = Math.min(
        MAX_FLIGHT_MS,
        Math.max(MIN_FLIGHT_MS, timing.travelMs)
      );
      if (this.offsetMs === null) this.offsetMs = nowMs - timing.acceptedMs;
      // Its subtraction (one crossing long, before it leaves) must not
      // start before now: play further behind if needed.
      let need = nowMs + 2 * durationMs - (timing.acceptedMs + this.offsetMs);
      if (need > MAX_LAG_MS) {
        // Far behind (a share replayed long after it was accepted):
        // catch up rather than fall ever further behind.
        this.offsetMs = nowMs - timing.acceptedMs;
        need = 2 * durationMs;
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
      durationMs,
      launched: false,
      subtracting: false,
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
    const byStart = (f: Flight) => f.bornMs - f.durationMs;
    // Subtractions start one crossing before the share leaves.
    for (const f of this.flights
      .filter((f) => !f.subtracting && byStart(f) <= nowMs)
      .sort((a, b) => byStart(a) - byStart(b))) {
      f.subtracting = true;
      this.subs.push({
        value: f.value,
        startMs: byStart(f),
        durationMs: f.durationMs,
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
   * shares, lands them and starts their additions, and folds finished
   * sums into the sides. True while anything is still moving. */
  step(nowMs: number): boolean {
    this.launch(nowMs);
    const landed = (f: Flight) =>
      f.launched && nowMs - f.bornMs >= f.durationMs;
    const down = this.flights
      .filter(landed)
      .sort((a, b) => a.bornMs + a.durationMs - (b.bornMs + b.durationMs));
    if (down.length) {
      this.flights = this.flights.filter((f) => !landed(f));
      for (const f of down) {
        this.right += f.value;
        // The first share onto an empty delivered side shows whole the
        // moment it lands: there is nothing to add it to digit by digit.
        if (this.rightBase === 0 && this.adds.length === 0) {
          this.rightBase = f.value;
          continue;
        }
        this.adds.push({
          value: f.value,
          startMs: f.bornMs + f.durationMs,
          durationMs: f.durationMs,
        });
      }
    }
    // Fold finished sums in, in order, so the bases stay whole numbers.
    const done = (op: DigitOp) => nowMs - op.startMs >= op.durationMs;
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
    const rightBits = right
      .toString(2)
      .padStart(Math.max(bitLen(right), bits(this.rightBase).length), "0");
    return {
      slots: slotsFor(this.total),
      left: left > 0n ? left.toString(2) : "",
      right: right > 0n || this.rightBase > 0 ? rightBits : "",
      // Drawn fastest first, so a faster share passes behind a slower one.
      flights: this.flights
        .filter((f) => f.launched)
        .map((f) => ({ f, speed: Math.abs(f.to - f.from) / f.durationMs }))
        .sort((a, b) => b.speed - a.speed)
        .map(({ f }) => {
          const p = Math.min(1, Math.max(0, (nowMs - f.bornMs) / f.durationMs));
          // Steady speed, so back-to-back shares read as one stream.
          return { bits: bits(f.value), x: f.from + (f.to - f.from) * p };
        }),
    };
  }
}
