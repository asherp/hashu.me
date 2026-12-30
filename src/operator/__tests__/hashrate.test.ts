import { describe, expect, it } from "vitest";
import { rigName } from "../format";
import {
  rentalsByRig,
  rigWork,
  slotRates,
  type RigWorkSample,
  type WorkSample,
} from "src/operator/hashrate";

// 1 s samples; a share of `d` hashes accepted at each time in `shares`.
function series(fromS: number, toS: number, shares: [number, number][]) {
  const out: WorkSample[] = [];
  let w = 0;
  for (let t = fromS; t <= toS; t++) {
    for (const [ts, d] of shares) if (ts === t) w += d;
    out.push({ t_ms: t * 1000, total_hashes: w });
  }
  return out;
}

describe("slotRates", () => {
  const shares: [number, number][] = [];
  for (let t = 7; t < 3000; t += 23) shares.push([t, 15e12]);

  it("never changes points already drawn when new samples arrive", () => {
    const before = slotRates(series(0, 1200, shares), 15_000, 60_000);
    for (const end of [1201, 1207, 1213, 1230, 1300]) {
      const after = slotRates(series(0, end, shares), 15_000, 60_000);
      expect(after.slice(0, before.length)).toEqual(before);
    }
  });

  it("is unchanged when old samples are dropped from the front", () => {
    const all = slotRates(series(0, 2000, shares), 15_000, 60_000, 1000_000);
    const kept = slotRates(series(600, 2000, shares), 15_000, 60_000, 1000_000);
    expect(kept).toEqual(all);
  });

  it("only returns closed wall-clock slots", () => {
    const pts = slotRates(series(3, 100, shares), 15_000, 15_000);
    expect(pts.map(([t]) => t)).toEqual([
      30_000, 45_000, 60_000, 75_000, 90_000,
    ]);
  });

  it("adds up to the shares' work", () => {
    const s = series(0, 900, shares);
    const pts = slotRates(s, 15_000, 15_000);
    const work = pts.reduce((a, [, r]) => a + r * 15, 0);
    expect(work).toBe(s[s.length - 1].total_hashes);
  });
});

describe("rigWork", () => {
  const name = (u: string) =>
    u.includes(".") ? u.slice(u.indexOf(".") + 1) : u;
  // 1 s samples, rig a every 10 s, rig b every 20 s from t=100.
  function rigSamples(toS: number) {
    const out: RigWorkSample[] = [];
    const rigs: Record<string, number> = {};
    let total = 0;
    for (let t = 0; t <= toS; t++) {
      if (t % 10 === 0) {
        rigs["acct.a"] = (rigs["acct.a"] || 0) + 1e12;
        total += 1e12;
      }
      if (t >= 100 && t % 20 === 0) {
        rigs["other.b"] = (rigs["other.b"] || 0) + 4e12;
        total += 4e12;
      }
      out.push({ t_ms: t * 1000, total_hashes: total, rigs: { ...rigs } });
    }
    return out;
  }

  it("stacks rigs to the total on the same slots", () => {
    const s = rigSamples(600);
    const total = slotRates(s, 15_000, 60_000);
    const work = rigWork(s, name);
    expect([...work.keys()].sort()).toEqual(["a", "b"]);
    const a = slotRates(work.get("a")!, 15_000, 60_000);
    const b = slotRates(work.get("b")!, 15_000, 60_000);
    expect(a.map(([t]) => t)).toEqual(total.map(([t]) => t));
    expect(b.map(([t]) => t)).toEqual(total.map(([t]) => t));
    total.forEach(([, r], i) => expect(a[i][1] + b[i][1]).toBeCloseTo(r, -3));
    expect(b[0][1]).toBe(0);
  });

  it("adds users sharing a rig name and survives a counter reset", () => {
    const s: RigWorkSample[] = [
      { t_ms: 0, total_hashes: 0, rigs: { "x.r": 5, "y.r": 1 } },
      { t_ms: 1000, total_hashes: 0, rigs: { "x.r": 8, "y.r": 2 } },
      { t_ms: 2000, total_hashes: 0, rigs: { "x.r": 2, "y.r": 2 } },
    ];
    const w = rigWork(s, name).get("r")!;
    expect(w.map((p) => p.total_hashes)).toEqual([0, 4, 6]);
  });
});

describe("rentalsByRig", () => {
  const op = (workers: Record<string, string[]>) => ({
    mrr: { workers },
    capacity: {
      rentals: [
        { source: "mrr", id: "1", label: "SN.2", ths: 67, hours_left: 3 },
        { source: "mrr", id: "2", label: "", ths: 76, hours_left: 3 },
        { source: "mrr", id: "3", label: "T21", ths: 195, hours_left: 0 },
        { source: "manual", id: "4", label: "x", ths: 1, hours_left: 3 },
      ],
    },
  });

  it("maps each rental's own worker to it", () => {
    const by = rentalsByRig(
      op({ "1": ["a.mrr-1", "b.backup"], "2": ["a.mrr-2"], "3": ["a.mrr-3"] }),
      rigName
    );
    expect(by).toEqual({
      "mrr-1": { id: "1", label: "SN.2", ths: 67 },
      backup: { id: "1", label: "SN.2", ths: 67 },
      "mrr-2": { id: "2", label: "MRR 2", ths: 76 },
    });
  });

  it("leaves a shared worker unmapped", () => {
    expect(
      rentalsByRig(op({ "1": ["a.mrr"], "2": ["a.mrr"] }), rigName)
    ).toEqual({});
    expect(rentalsByRig(undefined, rigName)).toEqual({});
  });
});
