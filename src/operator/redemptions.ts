// Redemption helpers shared by the operator tabs.
export function isOpen(r: any): boolean {
  return r && !["completed", "settled"].includes(r.state);
}

/** Seconds left: the mine's finish estimate (`finish_in_s`, sharing
 * rigs with the other open redemptions), else at `hs`; null if unknown. */
export function etaSeconds(
  r: any,
  hs: number | null | undefined,
): number | null {
  if (!(r.remaining_tih > 0)) return null;
  if (r.finish_in_s != null && Number.isFinite(Number(r.finish_in_s))) {
    return Math.max(0, Number(r.finish_in_s));
  }
  if (!hs) return null;
  return (r.remaining_tih * 2 ** 40) / hs;
}

export function stateLabel(r: any): string {
  if (r.paused_by) return "Paused";
  switch (r.state) {
    case "pending":
      return (r.rigs || []).length ? "Starting" : "Waiting for a rig";
    case "active":
      return (r.rigs || []).length ? "Mining" : "Waiting for a rig";
    case "completed":
      return "Delivered";
    case "settled":
      return "Stopped";
    default:
      return r.state;
  }
}

export interface RedemptionTotals {
  /** Redemptions counted. */
  count: number;
  /** Finished ones (delivered or stopped). */
  finished: number;
  /** TiH of work sent to pools, open redemptions' progress included. */
  deliveredTih: number;
  /** TiH of vouchers the finished ones used up (null: mine doesn't say). */
  redeemedTih: number | null;
}

/** Sums over every redemption the mine reports. */
export function redemptionTotals(list: any[]): RedemptionTotals {
  let deliveredTih = 0;
  let redeemedTih: number | null = null;
  let finished = 0;
  for (const r of list || []) {
    deliveredTih += Number(r.filled_tih) || 0;
    if (isOpen(r)) continue;
    finished++;
    if (typeof r.spent_tih === "number")
      redeemedTih = (redeemedTih || 0) + r.spent_tih;
  }
  return { count: (list || []).length, finished, deliveredTih, redeemedTih };
}
