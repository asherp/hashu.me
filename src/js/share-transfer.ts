/**
 * Share progress drawn as bits: what a redemption still owes, in binary,
 * sits on the left; what it has delivered, in binary with its lowest bit
 * first, sits on the right; each share flies from one to the other.
 *
 * Only real shares fly. Each one the mine sends (over its stream, or
 * replayed from a poll spaced as the mine credited them) leaves when it
 * arrives ({@link ShareTransfer.arrive}), sized by how far it moved the
 * delivered total. Without shares to show (a mine that keeps none), the
 * bar jumps to the mine's reported number: nothing is made up.
 */

/** How long one share takes to cross, in ms. */
export const FLIGHT_MS = 850;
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
  }

  /**
   * A real share arrived, taking the delivered total to `filledTih`. What
   * it added leaves now, as one share. Before any report, for a new total,
   * or with `animate: false` (reduced motion), it jumps there instead.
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
    const total = whole(totalTih, Number.MAX_SAFE_INTEGER);
    const filled = whole(filledTih, total);
    if (!animate || this.known === null || total !== this.total) {
      this.jump(total, filled);
      return;
    }
    if (filled <= this.known) return;
    const value = filled - this.known;
    this.known = filled;
    const before = bits(this.left).length;
    const width = bits(value).length;
    this.left -= value;
    this.flights.push({
      value,
      from: Math.max(0, before - width),
      to: slotsFor(this.total) - width,
      bornMs: nowMs,
    });
  }

  /** Lands the shares that have arrived by `nowMs`. True while any is
   * still moving. */
  step(nowMs: number): boolean {
    const landed = this.flights.filter((f) => nowMs - f.bornMs >= FLIGHT_MS);
    if (landed.length) {
      this.flights = this.flights.filter((f) => nowMs - f.bornMs < FLIGHT_MS);
      for (const f of landed) this.right += f.value;
    }
    return this.flights.length > 0;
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
