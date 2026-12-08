/**
 * Share progress drawn as bits: what a redemption still owes, in binary,
 * sits on the left; what it has delivered, in binary with its lowest bit
 * first, sits on the right; each share flies from one to the other.
 *
 * Only real shares fly. Each one the mine sends (over its stream, or
 * replayed from a poll spaced as the mine credited them) leaves when it
 * arrives ({@link ShareTransfer.arrive}), sized by how far it moved the
 * delivered total. Shares fly highest bit first, like the owed side they
 * leave, and land at the start of the delivered side (which stays lowest
 * bit first).
 *
 * When the mine says when it sent a share to the pool and when the pool
 * accepted it, the share lands at its accepted time and crosses in
 * 225 ms × log2(1 + round trip / 64 ms) (see `poolFlightMs`): it leaves
 * that long before it lands. A mine that says only how fast the rig
 * hashes gives the rig's expected find time (difficulty × 2^32 / rate)
 * instead. So the bar plays behind live, by
 * the longest crossing seen so far, several shares can be in the air at
 * once, and they land in the order the pool accepted them. Without those
 * numbers (an older mine) a share leaves when it arrives and takes as long
 * to cross as the real gap before it.
 *
 * Without shares to show (a mine that keeps none), the bar jumps to the
 * mine's reported number: nothing is made up.
 */

/** How long the first share takes to cross (no gap known yet), in ms. */
export const FLIGHT_MS = 850;
/** Crossing times are kept to this range, in ms: a burst stays visible,
 * a long stall doesn't leave a share crawling for minutes. */
export const MIN_FLIGHT_MS = 300;
export const MAX_FLIGHT_MS = 60_000;
/** Floor for a round-trip flight (a 0 ms reply): one frame, so it is
 * drawn at all. */
export const MIN_EXACT_FLIGHT_MS = 16;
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
  /** When it leaves; until then it is still in what's owed. */
  bornMs: number;
  /** How long it takes to cross. */
  durationMs: number;
  /** It has left (it is drawn, and no longer counted as owed). */
  launched: boolean;
};

/** What the mine said about a share's timing. */
export type ShareTiming = {
  /** When the pool accepted it (the mine credited it), ms since the
   * epoch. */
  acceptedMs: number;
  /** How long it takes to cross, ms: from the pool's round trip, or
   * how long its rig is expected to take to find a share like it. */
  travelMs: number;
  /** `travelMs` is the round-trip flight: kept as is (no
   * {@link MIN_FLIGHT_MS} floor), since a fast pool should look fast. */
  exact?: boolean;
};

/** One drawn frame. Bits are "0"/"1" strings; x values are in slots. */
export type TransferFrame = {
  slots: number;
  /** Remaining, highest bit first, drawn from slot 0. */
  left: string;
  /** Delivered, lowest bit first, drawn so it ends at the last slot. */
  right: string;
  /** Flying shares, highest bit first, like `left`; fastest first, so
   * slower ones draw on top. */
  flights: { bits: string; x: number }[];
};

const bits = (n: number): string => (n > 0 ? n.toString(2) : "");
const lsbFirst = (n: number): string => bits(n).split("").reverse().join("");

/** Slots needed to draw `total` on both sides with a gap between. */
export function slotsFor(total: number): number {
  return Math.max(MIN_SLOTS, 2 * bits(total).length + 3);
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
  /** Delivered as far as the bar knows (landed or flying). */
  private known: number | null = null;
  /** When the last share arrived, and the gap before it. */
  lastArrivalMs: number | null = null;
  lastGapMs: number | null = null;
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
    this.left = total - filled;
    this.right = filled;
    this.flights = [];
    this.known = filled;
    this.lastLandMs = null;
  }

  /**
   * A real share arrived, taking the delivered total to `filledTih`. What
   * it added is one share: with `timing` it lands at its accepted time
   * (on the bar's lagging clock) after crossing for its expected find
   * time; without, it leaves now and crosses for the gap before it.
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
    if (this.lastArrivalMs !== null) {
      this.lastGapMs = Math.max(0, nowMs - this.lastArrivalMs);
    }
    this.lastArrivalMs = nowMs;
    const total = whole(totalTih, Number.MAX_SAFE_INTEGER);
    const filled = whole(filledTih, total);
    if (!animate || this.known === null || total !== this.total) {
      this.jump(total, filled);
      return;
    }
    if (filled <= this.known) return;
    const value = filled - this.known;
    this.known = filled;
    const clamp = (ms: number) =>
      Math.min(MAX_FLIGHT_MS, Math.max(MIN_FLIGHT_MS, ms));
    let bornMs = nowMs;
    let durationMs = clamp(this.lastGapMs ?? FLIGHT_MS);
    if (timing && Number.isFinite(timing.acceptedMs)) {
      durationMs = timing.exact
        ? Math.min(
            MAX_FLIGHT_MS,
            Math.max(MIN_EXACT_FLIGHT_MS, timing.travelMs)
          )
        : clamp(timing.travelMs);
      if (this.offsetMs === null) this.offsetMs = nowMs - timing.acceptedMs;
      // It must not leave before now: play further behind if needed.
      let need = nowMs + durationMs - (timing.acceptedMs + this.offsetMs);
      if (need > MAX_LAG_MS) {
        // Far behind (a share replayed long after it was accepted):
        // catch up rather than fall ever further behind.
        this.offsetMs = nowMs - timing.acceptedMs;
        need = durationMs;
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
      // It lands where the delivered side starts (its lowest bit).
      to: slotsFor(this.total) - bits(filled).length,
      bornMs,
      durationMs,
      launched: false,
    });
    this.launch(nowMs);
  }

  /** Sends off the shares due to leave by `nowMs`, in order. */
  private launch(nowMs: number): void {
    const due = this.flights
      .filter((f) => !f.launched && f.bornMs <= nowMs)
      .sort((a, b) => a.bornMs - b.bornMs);
    for (const f of due) {
      f.from = Math.max(0, bits(this.left).length - bits(f.value).length);
      this.left -= f.value;
      f.launched = true;
    }
  }

  /** Lands the shares that have arrived by `nowMs`. True while any is
   * still moving. */
  step(nowMs: number): boolean {
    this.launch(nowMs);
    const done = (f: Flight) => f.launched && nowMs - f.bornMs >= f.durationMs;
    const landed = this.flights.filter(done);
    if (landed.length) {
      this.flights = this.flights.filter((f) => !done(f));
      for (const f of landed) this.right += f.value;
    }
    return this.flights.length > 0;
  }

  /** Where everything is at `nowMs`. */
  frame(nowMs: number): TransferFrame {
    return {
      slots: slotsFor(this.total),
      left: bits(this.left),
      right: lsbFirst(this.right),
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
