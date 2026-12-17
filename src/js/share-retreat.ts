/**
 * Shares flying back: the share transfer run in reverse, for dragging a
 * replay's timeline back (Asher 12-16). Each share, latest first:
 *
 * 1. Subtract it from the delivered side, one digit at a time, lowest bit
 *    first.
 * 2. Cross back, from the delivered side to the owed side, at its own
 *    crossing time.
 * 3. Add it to the owed side, one digit at a time, lowest bit first.
 *
 * Only real shares go back: the ones recorded between where the timeline
 * was and where it was dragged to. Their recorded gaps are squeezed into
 * {@link DRAG_MS} so a long drag still plays back at once.
 */

import {
  BIT_STEP_MS,
  FLIGHT_MS,
  MAX_FLIGHT_MS,
  MIN_FLIGHT_MS,
  digitSpanMs,
  partialSum,
  slotsFor,
  type DigitOp,
  type TransferFrame,
} from "src/js/share-transfer";

/** Longest a drag spreads its shares' departures over, ms (either way;
 * the digit-by-digit sums can stretch it). */
export const DRAG_MS = 1500;
/** Most shares one drag sends across (either way); past it the bar
 * jumps over the ones furthest from where the drag stopped. */
export const MAX_DRAG_SHARES = 64;

/** A share going back: its size and crossing time; `atMs` is when it was
 * accepted (orders and spaces the departures). */
export type RetreatShare = { value: number; atMs: number; flightMs: number };

type Back = {
  value: number;
  /** Leaves the delivered side (its subtraction ends) and lands. */
  leaveMs: number;
  landMs: number;
  from: number;
  to: number;
};

const bits = (n: number): string => (n > 0 ? n.toString(2) : "");

export class ShareRetreat {
  readonly total: number;
  /** Owed as the left side ends up after every share is back. */
  readonly endLeft: number;
  private rightBase: number;
  private rightSubs: DigitOp[] = [];
  private leftBase: number;
  private leftAdds: DigitOp[] = [];
  private backs: Back[] = [];

  /**
   * From `filled` delivered of `total`, sends `shares` (latest first)
   * back, starting at `nowMs`.
   */
  constructor(
    total: number,
    filled: number,
    shares: RetreatShare[],
    nowMs: number
  ) {
    this.total = total;
    this.rightBase = filled;
    this.leftBase = total - filled;
    const span = shares.length
      ? Math.max(0, shares[0].atMs - shares[shares.length - 1].atMs)
      : 0;
    const scale = span > DRAG_MS ? DRAG_MS / span : 1;
    let right = filled;
    let left = total - filled;
    let lastLand = -Infinity;
    let lastSubEnd = nowMs;
    const slots = slotsFor(total);
    for (const s of shares) {
      const value = Math.min(s.value, right);
      if (!(value > 0)) continue;
      // Departures keep the recorded spacing (squeezed); a subtraction
      // never starts before the one before it ends.
      const start = Math.max(
        nowMs + (shares[0].atMs - s.atMs) * scale,
        lastSubEnd
      );
      const subMs = digitSpanMs(right, right - value, -1);
      this.rightSubs.push({
        value,
        startMs: start,
        stepMs: BIT_STEP_MS,
        endMs: start + subMs,
      });
      lastSubEnd = start + subMs;
      const flight = Math.min(
        MAX_FLIGHT_MS,
        Math.max(MIN_FLIGHT_MS, s.flightMs || FLIGHT_MS)
      );
      const leaveMs = start + subMs;
      const landMs = Math.max(leaveMs + flight, lastLand);
      lastLand = landMs;
      this.backs.push({
        value,
        leaveMs,
        landMs,
        // Leaves with its first bit under the delivered side's first
        // digit; lands with its last bit under the owed side's last.
        from: slots - bits(right).length,
        to: Math.max(0, bits(left).length - bits(value).length),
      });
      this.leftAdds.push({
        value,
        startMs: landMs,
        stepMs: BIT_STEP_MS,
        endMs: landMs + digitSpanMs(left, left + value, 1),
      });
      right -= value;
      left += value;
    }
    this.endLeft = left;
  }

  /** True while anything still moves at `nowMs`. */
  moving(nowMs: number): boolean {
    const lastAdd = this.leftAdds[this.leftAdds.length - 1];
    const lastSub = this.rightSubs[this.rightSubs.length - 1];
    return (
      (!!lastAdd && nowMs < lastAdd.endMs) ||
      (!!lastSub && nowMs < lastSub.endMs)
    );
  }

  /** Where everything is at `nowMs`. */
  frame(nowMs: number): TransferFrame {
    const left = partialSum(this.leftBase, this.leftAdds, 1, nowMs);
    const right = partialSum(this.rightBase, this.rightSubs, -1, nowMs);
    return {
      slots: slotsFor(this.total),
      left: left > 0n ? left.toString(2) : "",
      right: right > 0n ? right.toString(2) : "",
      flights: this.backs
        .filter((b) => nowMs >= b.leaveMs && nowMs < b.landMs)
        .map((b) => {
          const p = (nowMs - b.leaveMs) / (b.landMs - b.leaveMs);
          return { bits: bits(b.value), x: b.from + (b.to - b.from) * p };
        }),
    };
  }
}
