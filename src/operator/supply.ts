// Supply charts (`GET /api/supply`), as on the built-in dashboard: hourly
// stock rows, the live row now, future epochs on sale, and running totals
// of hashes mined, sold and delivered. Operator only.

/** TiH in one TH/s held for an hour. */
export const TIH_PER_THH = 3274.18;

export type SegKind = "hour" | "stock" | "epoch";

export interface SupplySeg {
  kind: SegKind;
  start: number;
  end: number;
  hours: number;
  supply: number;
  redeem: number;
  held: number;
  avail: number;
  epoch?: number;
}

/** TiH over `hours` as TH/s, so a day and a two-week epoch share a scale. */
export function thsOf(tih: number, hours: number): number {
  return hours > 0 ? (tih || 0) / (hours * TIH_PER_THH) : 0;
}

/**
 * Each hourly row holds until the next (the last until now), the live
 * row's stock runs from now for its hours, then the future epochs.
 */
export function supplySegments(data: any, now: number): SupplySeg[] {
  if (!data) return [];
  const rows: any[] = data.rows || [];
  const segs: SupplySeg[] = rows
    .map((r, n) => ({
      kind: "hour" as const,
      start: r.at_ms,
      end: n + 1 < rows.length ? rows[n + 1].at_ms : now,
      hours: r.window_hours,
      supply: r.supply_tih,
      redeem: r.redeeming_tih || 0,
      held: r.held_tih,
      avail: r.available_tih,
    }))
    .filter((s) => s.end > s.start);
  const lv = data.live;
  if (lv) {
    segs.push({
      kind: "stock",
      start: now,
      end: now + Math.max(0, lv.window_hours) * 3600e3,
      hours: lv.window_hours,
      supply: lv.supply_tih,
      redeem: lv.redeeming_tih || 0,
      held: lv.held_tih,
      avail: lv.available_tih,
    });
  }
  for (const f of data.epochs || []) {
    if (!(f.hours_in_window > 0)) continue;
    const start = f.starts_at * 1000;
    segs.push({
      kind: "epoch",
      epoch: f.epoch,
      start,
      end: start + f.hours_in_window * 3600e3,
      hours: f.hours_in_window,
      supply: f.capacity_tih,
      redeem: 0,
      held: f.owed_tih,
      avail: f.free_tih,
    });
  }
  return segs;
}

export const BANDS = ["redeem", "held", "avail"] as const;
export type Band = (typeof BANDS)[number];

export interface SupplyChart {
  /** Stacked band shapes; `faded` for the current stock. */
  bands: { band: Band; d: string; faded: boolean }[];
  /** Total supply, stepped. */
  line: string;
  nowX: number;
  /** Top of the y axis, TH/s. */
  topThs: number;
  x0: number;
  x1: number;
}

const f1 = (n: number) => n.toFixed(1);

/** Geometry of the supply chart in a `w`×`h` box; null with nothing. */
export function supplyChart(
  segs: SupplySeg[],
  now: number,
  w = 600,
  h = 200
): SupplyChart | null {
  if (!segs.length) return null;
  const vals = segs.map((s) => ({
    ...s,
    redeem: thsOf(s.redeem, s.hours),
    held: thsOf(s.held, s.hours),
    avail: thsOf(s.avail, s.hours),
    supply: thsOf(s.supply, s.hours),
  }));
  const x0 = Math.min(...vals.map((s) => s.start));
  const x1 = Math.max(now, ...vals.map((s) => s.end));
  const topThs =
    Math.max(
      1e-9,
      ...vals.map((v) => Math.max(v.supply, v.redeem + v.held + v.avail))
    ) * 1.1;
  const X = (t: number) => ((t - x0) / Math.max(1, x1 - x0)) * w;
  const Y = (v: number) => h - (v / topThs) * h;
  // One shape per band per run of touching segments of one kind, so the
  // translucent fills don't double up where hours meet.
  const runs: (typeof vals)[] = [];
  for (const v of vals) {
    const run = runs[runs.length - 1];
    if (
      run &&
      run[0].kind === v.kind &&
      Math.abs(X(run[run.length - 1].end) - X(v.start)) < 1
    )
      run.push(v);
    else runs.push([v]);
  }
  const bands: SupplyChart["bands"] = [];
  for (const run of runs) {
    BANDS.forEach((band, bi) => {
      if (!run.some((v) => v[band] > 0)) return;
      const lo = (v: (typeof vals)[0]) =>
        BANDS.slice(0, bi).reduce((t, k) => t + Math.max(0, v[k]), 0);
      const hi = (v: (typeof vals)[0]) => lo(v) + Math.max(0, v[band]);
      let d = "";
      run.forEach((v, n) => {
        d += `${n ? "L" : "M"}${f1(X(v.start))},${f1(Y(hi(v)))}L${f1(
          X(v.end)
        )},${f1(Y(hi(v)))}`;
      });
      for (let n = run.length - 1; n >= 0; n--)
        d += `L${f1(X(run[n].end))},${f1(Y(lo(run[n])))}L${f1(
          X(run[n].start)
        )},${f1(Y(lo(run[n])))}`;
      bands.push({ band, d: `${d}Z`, faded: run[0].kind === "stock" });
    });
  }
  let line = "";
  let last: number | null = null;
  for (const v of vals) {
    const xa = X(v.start);
    const y = f1(Y(v.supply));
    line += `${last !== null && Math.abs(last - xa) < 1 ? "L" : "M"}${f1(
      xa
    )},${y}L${f1(X(v.end))},${y}`;
    last = X(v.end);
  }
  return { bands, line, nowX: X(now), topThs, x0, x1 };
}

/** The segment under time `t`, else the current stock, else the last. */
export function segAt(segs: SupplySeg[], t: number | null): SupplySeg | null {
  if (t != null) {
    const s = segs.find((x) => t >= x.start && t < x.end);
    if (s) return s;
  }
  return segs.find((s) => s.kind === "stock") || segs[segs.length - 1] || null;
}

export interface Totals {
  t0: number;
  t1: number;
  mined: { t: number; v: number }[];
  sold: { t: number; v: number }[];
  delivered: { t: number; v: number }[];
  max: number;
}

/**
 * Running totals since the first hourly row: sold and delivered from the
 * rows (and live now), mined from the reliability record's hourly work.
 * Null before there are two points.
 */
export function supplyTotals(data: any, now: number): Totals | null {
  const rows: any[] = (data?.rows || []).slice();
  if (data?.live) rows.push({ ...data.live, at_ms: now });
  if (rows.length < 2) return null;
  const t0 = rows[0].at_ms;
  const t1 = Math.max(now, rows[rows.length - 1].at_ms);
  const sold0 = rows[0].sold_total_tih || 0;
  const del0 = rows[0].delivered_total_tih || 0;
  const sold = rows.map((r) => ({
    t: r.at_ms,
    v: (r.sold_total_tih || 0) - sold0,
  }));
  const delivered = rows.map((r) => ({
    t: r.at_ms,
    v: (r.delivered_total_tih || 0) - del0,
  }));
  let acc = 0;
  const mined = [{ t: t0, v: 0 }];
  (data.mined || [])
    .map((x: any) => ({ t: (x.hour + 3600) * 1000, w: x.work_tih || 0 }))
    .filter((x: any) => x.t > t0)
    .sort((a: any, b: any) => a.t - b.t)
    .forEach((x: any) => {
      acc += x.w;
      mined.push({ t: x.t, v: acc });
    });
  const max = Math.max(
    1,
    ...mined.map((p) => p.v),
    ...sold.map((p) => p.v),
    ...delivered.map((p) => p.v)
  );
  return { t0, t1, mined, sold, delivered, max };
}

/** A running total's path, held flat to `t1`, in a `w`×`h` box. */
export function totalsPath(
  pts: { t: number; v: number }[],
  tt: Totals,
  w = 600,
  h = 200
): string {
  const X = (t: number) => ((t - tt.t0) / Math.max(1, tt.t1 - tt.t0)) * w;
  const Y = (v: number) => h - (v / (tt.max * 1.1)) * h;
  return (
    pts.map((p, n) => `${n ? "L" : "M"}${f1(X(p.t))},${f1(Y(p.v))}`).join("") +
    `L${f1(X(tt.t1))},${f1(Y(pts[pts.length - 1].v))}`
  );
}

/** A running total's value at time `t`. */
export function totalAt(pts: { t: number; v: number }[], t: number): number {
  let v = 0;
  for (const p of pts) {
    if (p.t <= t) v = p.v;
    else break;
  }
  return v;
}
