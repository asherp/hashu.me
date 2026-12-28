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

import type { ShareTone } from "src/js/share-notes";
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

/** A share going back: its size and crossing time; `atMs` is when it was
 * accepted (orders and spaces the departures). */
export type RetreatShare = {
  value: number;
  atMs: number;
  flightMs: number;
  /** Its seq and note, for a forward drag to play (share-notes.ts). */
  seq?: number;
  tone?: ShareTone | null;
  /** The difficulty its hash reached, for a jump's chime. */
  d?: number;
};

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
  /** Owed and delivered as the sides end up once every share is back. */
  private left: number;
  private right: number;
  private lastLand = -Infinity;
  private rightBase: number;
  private rightSubs: DigitOp[] = [];
  private leftBase: number;
  private leftAdds: DigitOp[] = [];
  private backs: Back[] = [];

  /**
   * From `filled` delivered of `total`, sends `shares` (latest first)
   * back, starting at `nowMs`, their departures spread over at most
   * `windowMs`.
   */
  constructor(
    total: number,
    filled: number,
    shares: RetreatShare[],
    nowMs: number,
    windowMs = DRAG_MS
  ) {
    this.total = total;
    this.right = this.rightBase = filled;
    this.left = this.leftBase = total - filled;
    this.add(shares, nowMs, windowMs);
  }

  /** When each share of the last add() lands on the owed side, ms (NaN
   * for one with nothing left to take back), in the order given. */
  lands: number[] = [];

  /** Owed as the left side ends up after every share is back. */
  get endLeft(): number {
    return this.left;
  }

  /**
   * More shares (latest first) go back, from where the ones before them
   * leave things, starting at `nowMs` (a drag still moving back). They
   * may overlap the ones still going.
   */
  add(shares: RetreatShare[], nowMs: number, windowMs = DRAG_MS): number[] {
    this.lands = [];
    const span = shares.length
      ? Math.max(0, shares[0].atMs - shares[shares.length - 1].atMs)
      : 0;
    const scale = span > windowMs ? windowMs / span : 1;
    const slots = slotsFor(this.total);
    for (const s of shares) {
      const right = this.right;
      const left = this.left;
      const value = Math.min(s.value, right);
      if (!(value > 0)) {
        this.lands.push(NaN);
        continue;
      }
      // Departures keep the recorded spacing (squeezed). Sums may
      // overlap (Asher 12-17), so a long drag never queues up.
      const start = nowMs + (shares[0].atMs - s.atMs) * scale;
      const subMs = digitSpanMs(right, right - value, -1);
      this.rightSubs.push({
        value,
        startMs: start,
        stepMs: BIT_STEP_MS,
        endMs: start + subMs,
      });
      const flight = Math.min(
        MAX_FLIGHT_MS,
        Math.max(MIN_FLIGHT_MS, s.flightMs || FLIGHT_MS)
      );
      const leaveMs = start + subMs;
      const landMs = Math.max(leaveMs + flight, this.lastLand);
      this.lastLand = landMs;
      this.lands.push(landMs);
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
      this.right = right - value;
      this.left = left + value;
    }
    return this.lands;
  }

  /** True while anything still moves at `nowMs`. */
  moving(nowMs: number): boolean {
    // Sums overlap, so any may end last.
    return [...this.leftAdds, ...this.rightSubs].some((op) => nowMs < op.endMs);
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
