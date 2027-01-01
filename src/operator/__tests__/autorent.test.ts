import { describe, expect, it } from "vitest";
import {
  arBase,
  arFor,
  arPill,
  arRunning,
  arStop,
} from "src/operator/autorent";

const settings = {
  auto: false,
  lanes: 1,
  lane_hours: 6,
  max_sats_per_rental: 0,
  max_sats_per_day: 0,
  fee_bps: 0,
};

describe("autorent words", () => {
  it("names what a rental is for", () => {
    expect(arFor({ kind: "lane", lane: 0 })).toBe("Base rig 1");
    expect(arFor({ kind: "lane" })).toBe("Base rig 1");
    expect(arFor({ kind: "backlog" })).toBe("Redemptions");
    expect(arFor(null)).toBe("Redemptions");
  });

  it("says why nothing was proposed", () => {
    expect(arStop({ reason: "no_rig" })).toBe("No rig that size");
    expect(arStop({ reason: "price_cap", cheapest_sats_per_th_day: 140 })).toBe(
      "Price cap (cheapest 140)"
    );
    expect(arStop({ reason: "rental_cap", cheapest_cost_sats: 4000 })).toBe(
      "Per-rental cap (cheapest 4,000 sats)"
    );
    expect(arStop({ reason: "new_reason" })).toBe("new_reason");
    expect(arStop({})).toBe("");
  });

  it("shows who decides", () => {
    const d: any = { has_key: true, settings, pool: {} };
    expect(arPill({ ...d, has_key: false })).toBe("no MRR key");
    expect(arPill(d)).toBe("asks first");
    expect(arPill({ ...d, settings: { ...settings, auto: true } })).toBe(
      "auto purchase"
    );
    expect(
      arPill({
        ...d,
        settings: { ...settings, auto: true },
        paused_until_ms: 1,
      })
    ).toBe("auto paused");
  });

  it("lists the base rig sizes half the budget buys", () => {
    const d: any = { has_key: true, settings, pool: {} };
    expect(arBase({ ...d, settings: { ...settings, lanes: 0 } })).toBe(
      "No base"
    );
    expect(arBase(d)).toBe("Waiting for MRR prices");
    expect(arBase({ ...d, lane_ths: [96] })).toBe("96 TH/s, 6 h each");
    expect(arBase({ ...d, lane_ths: [8.857, 17.71, 35.43] })).toBe(
      "8.9 + 18 + 35 TH/s, 6 h each"
    );
  });

  it("counts every running rental, and the mine's own", () => {
    const d: any = { has_key: true, settings, pool: {} };
    expect(arRunning(d)).toMatch(/ on 0 rentals$/);
    const live = {
      ...d,
      rentals: [{ ths: 76 }, { ths: 81 }, { ths: 50, ended: true }],
      running: [],
    };
    expect(arRunning(live)).toBe("157 TH/s on 2 rentals, 0 by the mine");
    expect(arRunning({ ...live, rentals: [{ ths: 76 }], running: [{}] })).toBe(
      "76 TH/s on 1 rental, 1 by the mine"
    );
  });
});
