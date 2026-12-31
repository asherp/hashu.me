import { describe, expect, it } from "vitest";
import { horizonLabel, reserveGeometry } from "src/operator/reserve";
import { settleText, trackGeometry } from "src/operator/redemptions";

const pt = (t_ms: number, owed: number, gap = 0) => ({
  t_ms,
  owed,
  supply: 50,
  reserve: 40,
  gap,
  on: true,
});

describe("reserveGeometry", () => {
  it("is null with no history", () => {
    expect(reserveGeometry([])).toBeNull();
    expect(reserveGeometry(null)).toBeNull();
  });

  it("stacks reserve under supply under owed, gap only when short", () => {
    const g = reserveGeometry([pt(0, 80), pt(10, 100, 10)], 100, 100)!;
    expect(g.yTop).toBeCloseTo(108);
    expect(g.reserve.startsWith("M0.0,")).toBe(true);
    expect(g.reserve.endsWith("Z")).toBe(true);
    expect(g.gap).not.toBe("");
    expect(g.owed).toMatch(/^M0\.0,[\d.]+L100\.0,/);
    expect(reserveGeometry([pt(0, 80), pt(10, 80)])!.gap).toBe("");
  });

  it("draws one point as a bar", () => {
    const g = reserveGeometry([pt(5, 0)], 100, 100)!;
    expect(g.owed).toBe("M46.0,100.0L54.0,100.0");
    // All zero: the axis still has a top.
    expect(
      reserveGeometry([{ ...pt(5, 0), supply: 0, reserve: 0 }])!.yTop
    ).toBe(1);
  });

  it("labels the horizon in hours or days", () => {
    expect(horizonLabel(6)).toBe("6-hour");
    expect(horizonLabel(168)).toBe("7-day");
  });
});

describe("trackGeometry", () => {
  const t = {
    id: "r",
    amount_tih: 100,
    opened_ms: 0,
    points: [
      [0, 0],
      [30_000, 50 * 2 ** 40],
    ] as [number, number][],
  };

  it("is null without points", () => {
    expect(trackGeometry(null, 0, null)).toBeNull();
    expect(trackGeometry({ ...t, points: [] }, 0, null)).toBeNull();
  });

  it("runs the line to now and projects to the target at the ETA", () => {
    const g = trackGeometry(t, 60_000, 60, 120, 108)!;
    expect(g.doneTih).toBe(50);
    expect(g.spanMs).toBe(120_000);
    expect(g.targetY).toBeCloseTo(8);
    expect(g.line).toBe("M0.0,108.0L30.0,58.0L60.0,58.0");
    expect(g.projection).toBe("M60.0,58.0L120.0,8.0");
    expect(trackGeometry(t, 60_000, null)!.projection).toBe("");
  });

  it("ends a finished track where it finished, without a projection", () => {
    const g = trackGeometry({ ...t, completed_ms: 30_000 }, 90_000, 10)!;
    expect(g.spanMs).toBe(60_000); // at least a minute
    expect(g.projection).toBe("");
  });
});

describe("settleText", () => {
  it("says what the redeemer gets back", () => {
    expect(settleText({})).toContain("at least the minimum");
    expect(settleText({ stop_charge_tih: 5, stop_change_tih: 3 })).toBe(
      "The redeemer pays 5 TiH and gets 3 TiH back as change."
    );
    expect(settleText({ stop_charge_tih: 5, stop_change_tih: 0 })).toContain(
      "gets nothing back"
    );
  });
});
