import { describe, expect, it } from "vitest";
import { arBase, arFor, arPill, arStop } from "src/operator/autorent";

const settings = {
  auto: false,
  base_ths: 1,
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

  it("prices the base only when a lane price is known", () => {
    const d: any = { has_key: true, settings, pool: {} };
    expect(arBase(d)).toBe("1 TH/s on 1 rig, 6 h each");
    expect(
      arBase({ ...d, proposals: [{ kind: "lane", sats_per_th_day: 99.6 }] })
    ).toMatch(/about 100 sats\/day$/);
  });
});
