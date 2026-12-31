import { describe, expect, it } from "vitest";
import {
  segAt,
  supplyChart,
  supplySegments,
  supplyTotals,
  thsOf,
  totalAt,
  totalsPath,
  TIH_PER_THH,
} from "src/operator/supply";

const H = 3600e3;
const NOW = 100 * H;
const row = (at: number, extra: any = {}) => ({
  at_ms: at,
  window_hours: 1,
  supply_tih: 2 * TIH_PER_THH,
  redeeming_tih: 0,
  held_tih: TIH_PER_THH,
  available_tih: TIH_PER_THH,
  sold_total_tih: 0,
  delivered_total_tih: 0,
  ...extra,
});
const data = {
  rows: [row(NOW - 2 * H), row(NOW - H, { redeeming_tih: 10 })],
  live: { ...row(NOW), window_hours: 2, sold_total_tih: 30 },
  epochs: [
    {
      epoch: 7,
      starts_at: (NOW + 3 * H) / 1000,
      hours_in_window: 4,
      capacity_tih: 4 * TIH_PER_THH,
      owed_tih: 0,
      free_tih: 4 * TIH_PER_THH,
    },
    { epoch: 8, starts_at: 0, hours_in_window: 0 },
  ],
  mined: [
    { hour: (NOW - H) / 1000, work_tih: 50 },
    { hour: (NOW - 3 * H) / 1000, work_tih: 999 }, // before the first row
    { hour: (NOW - 2 * H) / 1000 },
  ],
};

describe("supply segments", () => {
  it("holds each row to the next, then stock, then future epochs", () => {
    const s = supplySegments(data, NOW);
    expect(s.map((x) => x.kind)).toEqual(["hour", "hour", "stock", "epoch"]);
    expect(s[0].end).toBe(NOW - H);
    expect(s[1].end).toBe(NOW);
    expect(s[2].end).toBe(NOW + 2 * H);
    expect(s[3]).toMatchObject({ epoch: 7, redeem: 0, end: NOW + 7 * H });
    expect(supplySegments(null, NOW)).toEqual([]);
    expect(supplySegments({ rows: [row(NOW)] }, NOW)).toEqual([]);
    expect(thsOf(TIH_PER_THH, 0)).toBe(0);
    expect(thsOf(2 * TIH_PER_THH, 1)).toBe(2);
  });

  it("draws bands per run, the stock faded, and a stepped supply line", () => {
    const s = supplySegments(data, NOW);
    const c = supplyChart(s, NOW, 900, 100)!;
    expect(c.x0).toBe(NOW - 2 * H);
    expect(c.x1).toBe(NOW + 7 * H);
    expect(c.topThs).toBeCloseTo(2.2);
    expect(c.nowX).toBeCloseTo(200);
    // Hours: redeem (one row has some), held, avail; stock: held, avail;
    // epoch: avail only.
    expect(c.bands.map((b) => `${b.band}${b.faded ? "*" : ""}`)).toEqual([
      "redeem",
      "held",
      "avail",
      "held*",
      "avail*",
      "avail",
    ]);
    expect(c.line.startsWith("M0.0,")).toBe(true);
    expect(c.line).toContain("M500.0,"); // the epoch starts after a gap
    expect(supplyChart([], NOW)).toBeNull();
  });

  it("finds the segment under a time, else the stock", () => {
    const s = supplySegments(data, NOW);
    expect(segAt(s, NOW - 1.5 * H)!.start).toBe(NOW - 2 * H);
    expect(segAt(s, null)!.kind).toBe("stock");
    expect(segAt(s, NOW + 2.5 * H)!.kind).toBe("stock"); // in the gap
    expect(segAt(s.slice(0, 2), null)!.end).toBe(NOW);
    expect(segAt([], null)).toBeNull();
  });
});

describe("supply totals", () => {
  it("runs sold, delivered and mined from the first row", () => {
    const t = supplyTotals(data, NOW)!;
    expect(t.t0).toBe(NOW - 2 * H);
    expect(t.t1).toBe(NOW);
    expect(t.sold.map((p) => p.v)).toEqual([0, 0, 30]);
    expect(t.mined.map((p) => p.v)).toEqual([0, 0, 50]);
    expect(t.max).toBe(50);
    expect(totalAt(t.mined, NOW - 1)).toBe(0);
    expect(totalAt(t.mined, NOW)).toBe(50);
    const d = totalsPath(t.sold, t, 200, 110);
    expect(d.startsWith("M0.0,110.0")).toBe(true);
    expect(d.endsWith("L200.0,50.0")).toBe(true);
  });

  it("needs two points", () => {
    expect(supplyTotals({ rows: [row(NOW)] }, NOW)).toBeNull();
    expect(supplyTotals(null, NOW)).toBeNull();
    const t = supplyTotals({ rows: [row(0), row(H)] }, NOW)!;
    expect(t.max).toBe(1);
    expect(t.mined).toEqual([{ t: 0, v: 0 }]);
  });
});
