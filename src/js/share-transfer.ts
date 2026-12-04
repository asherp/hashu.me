/**
 * Share progress drawn as bits: what a redemption still owes, in binary,
 * sits on the left; what it has delivered, in binary with its lowest bit
 * first, sits on the right; each share flies from one to the other.
 *
 * A mine that streams shares sends each one as it is mined: it leaves the
 * moment it arrives ({@link ShareTransfer.arrive}), sized by how far it
 * moved the delivered total, so the bar moves exactly when, and as much
 * as, the rigs deliver.
 *
 * Without the stream, the mint reports delivered TiH every few seconds.
 * Each increase is split into share-sized pieces (random sizes, as real
 * shares come) that leave over the time until the next report, so the bar
 * keeps moving between polls and always ends on the mint's number.
 */

/** How long one share takes to cross, in ms. */
export const FLIGHT_MS = 850;
/** Shares sent per second while an increase is being shown. */
export const SHARES_PER_S = 4;
/** Distance between bit slots, and the size of a bit, in SVG units. */
export const SLOT = 10;
export const BIT = 7;
/** Fewest slots across, so small amounts still have room to fly. */
export const MIN_SLOTS = 47;

export type Flight = {
  value: number;
  /** Slot it leaves from and lands on (its leftmost bit). */
  from: number;
  to: number;
  bornMs: number;
};

/** One drawn frame. Bits are "0"/"1" strings; x values are in slots. */
export type TransferFrame = {
  slots: number;
  /** Remaining, highest bit first, drawn from slot 0. */
  left: string;
  /** Delivered, lowest bit first, drawn so it ends at the last slot. */
  right: string;
  flights: { bits: string; x: number }[];
};

const bits = (n: number): string => (n > 0 ? n.toString(2) : "");

/** Slots needed to draw `total` on both sides with a gap between. */
export function slotsFor(total: number): number {
  return Math.max(MIN_SLOTS, 2 * bits(total).length + 3);
}

export class ShareTransfer {
  total = 0;
  /** Not yet sent (shrinks as shares leave). */
  left = 0;
  /** Landed (grows as shares arrive). */
  right = 0;
  flights: Flight[] = [];
  /** Delivered by the mint but not yet sent. */
  pending = 0;
  private known: number | null = null;
  /** Fed by real shares: a poll that lags behind them is not a drop. */
  private streamed = false;
  /** When the last real share arrived, and the gap before it. */
  lastArrivalMs: number | null = null;
  lastGapMs: number | null = null;
  private windowStart = 0;
  private windowEnd = 0;
  private windowCount = 0;
  private windowSent = 0;
  private seed: number;

  constructor(seed = 1234567) {
    this.seed = seed >>> 0;
  }

  /** A number in (0, 1), the same sequence for the same seed. */
  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.max(1e-10, this.seed / 4294967296);
  }

  /**
   * The mint's latest numbers. A first report, a new total, a drop, or
   * `animate: false` (reduced motion) jumps straight to them; an increase
   * is sent as shares over the next `spreadMs`.
   */
  update(
    totalTih: number,
    filledTih: number,
    nowMs: number,
    spreadMs: number,
    animate = true
  ): void {
    const total = Math.max(0, Math.floor(Number(totalTih) || 0));
    const filled = Math.min(
      total,
      Math.max(0, Math.floor(Number(filledTih) || 0))
    );
    if (
      this.streamed &&
      animate &&
      total === this.total &&
      this.known !== null &&
      filled < this.known
    ) {
      // An older poll answer than the last streamed share.
      return;
    }
    if (
      !animate ||
      this.known === null ||
      total !== this.total ||
      filled < this.known
    ) {
      this.total = total;
      this.left = total - filled;
      this.right = filled;
      this.flights = [];
      this.pending = 0;
      this.windowCount = this.windowSent = 0;
      this.known = filled;
      return;
    }
    if (filled === this.known) return;
    this.pending += filled - this.known;
    this.known = filled;
    // What wasn't sent from the last window goes out in this one.
    this.windowStart = nowMs;
    this.windowEnd = nowMs + Math.max(0, spreadMs);
    this.windowSent = 0;
    this.windowCount = Math.max(
      1,
      Math.min(this.pending, Math.round((spreadMs / 1000) * SHARES_PER_S))
    );
  }

  /**
   * A real share just arrived, taking the delivered total to `filledTih`.
   * What it added leaves now, as one share. Before any report, or with
   * `animate: false`, it jumps there instead.
   */
  arrive(
    totalTih: number,
    filledTih: number,
    nowMs: number,
    animate = true
  ): void {
    if (this.lastArrivalMs !== null) {
      this.lastGapMs = Math.max(0, nowMs - this.lastArrivalMs);
    }
    this.lastArrivalMs = nowMs;
    const total = Math.max(0, Math.floor(Number(totalTih) || 0));
    const filled = Math.min(
      total,
      Math.max(0, Math.floor(Number(filledTih) || 0))
    );
    if (!animate || this.known === null || total !== this.total) {
      this.update(totalTih, filledTih, nowMs, 0, false);
      this.streamed = true;
      return;
    }
    this.streamed = true;
    if (filled <= this.known) return;
    const value = filled - this.known;
    this.known = filled;
    this.pending += value;
    this.launch(value, nowMs);
  }

  /** Sends the shares due by `nowMs` and lands the ones that arrived.
   * True while anything is still moving or waiting to be sent. */
  step(nowMs: number): boolean {
    if (this.pending > 0) {
      const span = this.windowEnd - this.windowStart;
      // One share leaves as soon as the window opens, then evenly.
      const due =
        span > 0 && nowMs < this.windowEnd
          ? Math.min(
              this.windowCount,
              Math.floor(
                (this.windowCount * Math.max(0, nowMs - this.windowStart)) /
                  span
              ) + 1
            )
          : this.windowCount;
      while (this.windowSent < due && this.pending > 0) this.send(nowMs);
      // Rounding can leave a sliver once every planned share has left.
      if (this.windowSent >= this.windowCount && this.pending > 0) {
        this.send(nowMs, this.pending);
      }
    }
    const landed = this.flights.filter((f) => nowMs - f.bornMs >= FLIGHT_MS);
    if (landed.length) {
      this.flights = this.flights.filter((f) => nowMs - f.bornMs < FLIGHT_MS);
      for (const f of landed) this.right += f.value;
    }
    return this.pending > 0 || this.flights.length > 0;
  }

  /** Sends one share: random size around an even split of what's left of
   * the window, the last share taking the rest. */
  private send(nowMs: number, size?: number): void {
    const sharesLeft = Math.max(1, this.windowCount - this.windowSent);
    let value = size ?? this.pending;
    if (size === undefined && sharesLeft > 1) {
      const mean = this.pending / sharesLeft;
      value = Math.min(
        this.pending,
        Math.max(1, Math.round(-Math.log(this.rand()) * mean))
      );
    }
    this.windowSent++;
    this.launch(value, nowMs);
  }

  /** One share of `value` leaves the remaining pile now. */
  private launch(value: number, nowMs: number): void {
    const before = bits(this.left).length;
    const width = bits(value).length;
    const slots = slotsFor(this.total);
    this.left -= value;
    this.pending -= value;
    this.flights.push({
      value,
      from: Math.max(0, before - width),
      to: slots - width,
      bornMs: nowMs,
    });
  }

  /** Where everything is at `nowMs`. */
  frame(nowMs: number): TransferFrame {
    return {
      slots: slotsFor(this.total),
      left: bits(this.left),
      right: bits(this.right).split("").reverse().join(""),
      flights: this.flights.map((f) => {
        const p = Math.min(1, Math.max(0, (nowMs - f.bornMs) / FLIGHT_MS));
        // Ease out, so a share slows as it lands.
        const e = 1 - (1 - p) * (1 - p);
        return { bits: bits(f.value), x: f.from + (f.to - f.from) * e };
      }),
    };
  }
}
