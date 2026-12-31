// Redemption helpers shared by the operator tabs.
export function isOpen(r: any): boolean {
  return r && !["completed", "settled"].includes(r.state);
}

/** Seconds left: the mine's finish estimate (`finish_in_s`, sharing
 * rigs with the other open redemptions), else at `hs`; null if unknown. */
export function etaSeconds(
  r: any,
  hs: number | null | undefined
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

/** `GET /api/track`: a redemption's delivered work over time. */
export interface RedemptionTrack {
  id: string;
  amount_tih: number;
  opened_ms: number;
  completed_ms?: number | null;
  /** `[Unix ms, hashes so far]`, oldest first. */
  points: [number, number][];
}

export interface TrackGeometry {
  /** SVG path of TiH delivered over time. */
  line: string;
  /** Under the line, to the axis. */
  area: string;
  /** Y of the target (the amount redeemed). */
  targetY: number;
  /** Dashed path from now to the target at the ETA, if one is known. */
  projection: string;
  /** Axis labels. */
  yTop: number;
  spanMs: number;
  doneTih: number;
}

/**
 * Chart geometry for one redemption in a `w`×`h` box: TiH delivered from
 * its opening, the target, and (open, not paused) a dashed line to the
 * target at `finishInS` seconds from `nowMs`. Null with nothing to draw.
 */
export function trackGeometry(
  t: RedemptionTrack | null | undefined,
  nowMs: number,
  finishInS: number | null,
  w = 600,
  h = 160
): TrackGeometry | null {
  if (!t || !(t.points || []).length) return null;
  const pts = t.points.map(([ms, hashes]) => [ms, hashes / 2 ** 40]);
  const end = t.completed_ms || Math.max(nowMs, pts[pts.length - 1][0]);
  if (!t.completed_ms) pts.push([end, pts[pts.length - 1][1]]);
  const doneTih = pts[pts.length - 1][1];
  const eta =
    !t.completed_ms && finishInS != null && doneTih < t.amount_tih
      ? end + Math.max(0, finishInS) * 1000
      : null;
  const x0 = t.opened_ms;
  const x1 = Math.max(eta ?? end, end, x0 + 60_000);
  const yTop = Math.max(t.amount_tih, doneTih) * 1.08 || 1;
  const X = (ms: number) => ((ms - x0) / (x1 - x0)) * w;
  const Y = (v: number) => h - (v / yTop) * h;
  const f = (n: number) => n.toFixed(1);
  const line = pts
    .map(([ms, v], i) => `${i ? "L" : "M"}${f(X(ms))},${f(Y(v))}`)
    .join("");
  const area = `${line}L${f(X(end))},${h}L${f(X(pts[0][0]))},${h}Z`;
  const projection =
    eta != null
      ? `M${f(X(end))},${f(Y(doneTih))}L${f(X(eta))},${f(Y(t.amount_tih))}`
      : "";
  return {
    line,
    area,
    targetY: Y(t.amount_tih),
    projection,
    yTop,
    spanMs: x1 - x0,
    doneTih,
  };
}

/** What the operator's Stop does to `r`, for the confirm dialog. */
export function settleText(r: any): string {
  if (r?.stop_change_tih == null)
    return "The redeemer pays for what was delivered (at least the minimum) and gets the rest back as change.";
  return r.stop_change_tih > 0
    ? `The redeemer pays ${r.stop_charge_tih} TiH and gets ${r.stop_change_tih} TiH back as change.`
    : `The redeemer gets nothing back: all ${r.stop_charge_tih} TiH are charged. Use this only to clear a stuck redemption.`;
}
