import { describe, expect, it } from "vitest";
import {
  arBase,
  arFor,
  arForSale,
  arPill,
  arPlaced,
  arLink,
  arRunning,
  arPlacedCounts,
  arStop,
} from "src/operator/autorent";

const settings = {
  auto: false,
  lanes: 1,
  lane_hours: 6,
  max_sats_per_rental: 0,
  max_sats_per_day: 0,
  finish_within_hours: 6,
  fee_bps: 0,
};

describe("autorent words", () => {
  it("names what a rental is for", () => {
    expect(arFor({ kind: "lane", lane: 0 })).toBe("Base rig 1");
    expect(arFor({ kind: "lane" })).toBe("Base rig 1");
    expect(arFor({ kind: "backlog" })).toBe("Redemptions");
    expect(arFor(null)).toBe("Redemptions");
  });

  it("says who placed a rental, nothing when unknown", () => {
    expect(arPlaced({ placed: "auto" })).toBe(" · Auto");
    expect(arPlaced({ placed: "manual" })).toBe(" · Manual");
    expect(arPlaced({})).toBe("");
    expect(arPlaced(null)).toBe("");
  });

  it("says whether a running rental is mining here", () => {
    expect(arLink({ link: "counted" })).toEqual({
      text: "connected",
      bad: false,
    });
    expect(arLink({ link: "uncounted" })).toEqual({
      text: "wrong password, not counted",
      bad: true,
    });
    expect(arLink({ link: "offline" })).toEqual({
      text: "not connected",
      bad: true,
    });
    expect(arLink({})).toBe(null);
    expect(arLink(null)).toBe(null);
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
    expect(arRunning(live)).toBe("157 TH/s on 2 rentals");
    expect(arRunning({ ...live, rentals: [{ ths: 76 }], running: [{}] })).toBe(
      "76 TH/s on 1 rental"
    );
  });

  it("counts running rentals by who placed them", () => {
    const d: any = { has_key: true, settings, pool: {} };
    expect(arPlacedCounts(d)).toBeNull();
    expect(
      arPlacedCounts({ ...d, rentals: [{ ended: true, placed: "auto" }] })
    ).toBeNull();
    expect(
      arPlacedCounts({
        ...d,
        rentals: [{ placed: "auto" }, { placed: "auto", ended: true }],
      })
    ).toBe("1 auto, 0 manual");
    expect(
      arPlacedCounts({
        ...d,
        rentals: [{ placed: "manual" }, {}, { placed: "auto" }],
      })
    ).toBe("1 auto, 1 manual, 1 unknown");
  });

  it("says what the budget puts up for sale", () => {
    const d: any = { has_key: true, settings, pool: {} };
    expect(arForSale(d)).toBeNull();
    expect(
      arForSale({ ...d, for_sale: { rigs: 0, cost_sats: 0, tih: 0 } })
    ).toBeNull();
    const f = { rigs: 9, cost_sats: 14979, tih: 17390 * 1024 };
    expect(arForSale({ ...d, for_sale: f })).toMatch(/^Auto purchase on: \+/);
    const on = { ...d, settings: { ...settings, auto: true }, for_sale: f };
    expect(arForSale({ ...on, for_sale_tih: f.tih })).toMatch(
      / on 9 rigs the budget rents$/
    );
    expect(arForSale({ ...on, for_sale: { ...f, rigs: 1 } })).toMatch(
      / on 1 rig the budget rents$/
    );
  });
});
