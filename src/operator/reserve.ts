// Ehash reserve (`GET /api/reserve`): what the mine owes against its
// planned supply (a forecast) plus the ehash it holds for holders.

export interface ReservePoint {
  t_ms: number;
  owed: number;
  supply: number;
  reserve: number;
  gap: number;
  on: boolean;
}

export interface ReserveGeometry {
  /** Reserve band from 0. */
  reserve: string;
  /** Planned supply band on top of it. */
  supply: string;
  /** The part of owed neither covers. */
  gap: string;
  owed: string;
  /** Top of the y axis, TiH. */
  yTop: number;
}

/**
 * Stacked bands (reserve, then planned supply) under the owed line in a
 * `w`×`h` box. One point draws as a bar in the middle. Null with none.
 */
export function reserveGeometry(
  pts: ReservePoint[] | null | undefined,
  w = 600,
  h = 160
): ReserveGeometry | null {
  if (!pts?.length) return null;
  const top =
    Math.max(...pts.map((p) => Math.max(p.owed, p.reserve + p.supply))) *
      1.08 || 1;
  const f = (n: number) => n.toFixed(1);
  const Y = (v: number) => h - (v / top) * h;
  // One point: a bar 8% of the width, centred.
  const xs =
    pts.length === 1
      ? [w * 0.46, w * 0.54]
      : pts.map(
          (p) =>
            ((p.t_ms - pts[0].t_ms) /
              (pts[pts.length - 1].t_ms - pts[0].t_ms || 1)) *
            w
        );
  const ps = pts.length === 1 ? [pts[0], pts[0]] : pts;
  const band = (
    lo: (p: ReservePoint) => number,
    hi: (p: ReservePoint) => number
  ) => {
    const up = ps.map((p, i) => `${i ? "L" : "M"}${f(xs[i])},${f(Y(hi(p)))}`);
    const down = ps.map((p, i) => `L${f(xs[i])},${f(Y(lo(p)))}`).reverse();
    return `${up.join("")}${down.join("")}Z`;
  };
  return {
    reserve: band(
      () => 0,
      (p) => p.reserve
    ),
    supply: band(
      (p) => p.reserve,
      (p) => p.reserve + p.supply
    ),
    gap: ps.some((p) => p.gap > 0)
      ? band(
          (p) => p.owed - p.gap,
          (p) => p.owed
        )
      : "",
    owed: ps
      .map((p, i) => `${i ? "L" : "M"}${f(xs[i])},${f(Y(p.owed))}`)
      .join(""),
    yTop: top,
  };
}

/** "42-hour" or "7-day": the plan's horizon. */
export function horizonLabel(h: number): string {
  return h >= 48 ? `${Math.round(h / 24)}-day` : `${Math.round(h)}-hour`;
}

export const STAGE_LABEL: Record<string, string> = {
  paid: "paid out",
  waiting: "not paid out yet",
  mining: "still mining",
};
