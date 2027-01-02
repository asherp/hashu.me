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
  surfaceGrid,
  finishAt,
  finishPosOf,
  fmtFinish,
  FINISH_STEPS,
  surfHours,
  type PriceSurface,
} from "src/operator/autorent";
import surface from "./fixtures/price-surface.json";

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

describe("price surface", () => {
  // Real: MRR's 2026-12-31 listing, own 7 TH/s, hashprice 650 msat/PiH.
  const p = surface as PriceSurface;

  it("maps the Finish within slider on a log scale", () => {
    expect(finishAt(0)).toBeCloseTo(1 / 60);
    expect(finishAt(FINISH_STEPS)).toBe(24);
    expect(finishPosOf(1 / 60)).toBe(0);
    expect(finishPosOf(24)).toBe(FINISH_STEPS);
    expect(finishPosOf(100)).toBe(FINISH_STEPS);
    expect(finishPosOf(0)).toBe(0);
    for (const h of [1 / 60, 0.25, 0.5, 3, 6, 24])
      expect(Math.abs(finishAt(finishPosOf(h)) - h) / h).toBeLessThan(0.1);
    // Whole minutes under an hour, quarter hours above.
    const xs = Array.from({ length: FINISH_STEPS + 1 }, (_, x) => finishAt(x));
    for (const h of xs)
      expect(
        h < 1 ? Math.round(h * 60) - h * 60 : h * 4 - Math.round(h * 4)
      ).toBeCloseTo(0);
    expect(fmtFinish(0.5)).toBe("30 min");
    expect(fmtFinish(6)).toBe("6 h");
    expect(fmtFinish(1.25)).toBe("1.25 h");
  });

  it("names finish targets", () => {
    expect(surfHours(0.25)).toBe("15m");
    expect(surfHours(0.5)).toBe("30m");
    expect(surfHours(6)).toBe("6h");
  });

  it("shows each cell: too soon, own, a price, over the limits", () => {
    const g = surfaceGrid(p, false);
    expect(g.length).toBe(9);
    expect(g[0][0]).toMatchObject({ text: "×", kind: "too_soon", tint: null });
    expect(g[0][0].title).toBe("16 PiH in 15m: rentals need 15 min to connect");
    expect(g[0][2]).toMatchObject({ text: "0.7", kind: "own" });
    expect(g[0][2].title).toMatch(
      /your rigs are enough.* · at your rigs' price/
    );
    expect(g[0][1].text).toBe(String(Math.round(p.cells[0][1].sats_per_pih!)));
    // No hashprice: just "own", never a best.
    const noHp = surfaceGrid({ ...p, hashprice_msat_per_pih: null }, false);
    expect(noHp[0][2]).toMatchObject({ text: "own", best: false });
    expect(g[1][2].text).toBe(p.cells[1][2].sats_per_pih!.toFixed(1));
    expect(g[0][1].title).toMatch(
      /^16 PiH in 30m: 1 rig, .* sats · 102 PiH left over · done in \d+ min$/
    );
    expect(g[8][1]).toMatchObject({ text: "–", kind: "over", tint: null });
    // Dearest cell is darkest; all tints within 0..1.
    const tints = g
      .flat()
      .map((c) => c.tint)
      .filter((t) => t != null) as number[];
    expect(Math.max(...tints)).toBeCloseTo(1);
    expect(Math.min(...tints)).toBeGreaterThanOrEqual(0);
  });

  it("marks each row's cheapest price, the soonest of a tie", () => {
    const g = surfaceGrid(p, false);
    const bestAt = g.map((row) => row.findIndex((c) => c.best));
    // 16 PiH: own rigs at hashprice (0.65) beat renting for 30 min.
    expect(bestAt[0]).toBe(2);
    expect(g[0][2].title).toMatch(/cheapest for this size$/);
    expect(bestAt[5]).toBe(7);
    // 2,048 PiH: 0.7 at 12 h and 24 h; the sooner one wins.
    expect(g[7][6].text).toBe(g[7][7].text);
    expect(bestAt[7]).toBe(6);
    expect(g[7][6].title).toMatch(/cheapest for this size$/);
    for (const row of g) expect(row.filter((c) => c.best).length).toBe(1);
    // Net view has its own best.
    expect(surfaceGrid(p, true).every((row) => row.some((c) => c.best))).toBe(
      true
    );
    // A row with no price has none.
    const none = {
      ...p,
      cells: [p.cells[0].map((c) => ({ ...c, kind: "too_soon" as const }))],
    };
    expect(surfaceGrid(none, false)[0].some((c) => c.best)).toBe(false);
  });

  it("names the own rigs' share of a rented cell", () => {
    const c = {
      ...p.cells[0][1],
      own_pih: 40.4,
      leftover_pih: 0,
      net_sats_per_pih: 1,
    };
    const g = surfaceGrid({ ...p, cells: [[c]] }, false);
    expect(g[0][0].title).toMatch(
      / sats \+ 40 PiH from your rigs at their price · done in/
    );
    expect(g[0][0].title).not.toMatch(/left over/);
  });

  it("prices own rigs at hashprice plus markup, and fades past Finish within", () => {
    const rows = p.sizes_pih.map((_, i) => (i === 8 ? null : 0.81));
    const q = { ...p, row_sats_per_pih: rows, finish_within_hours: 6 };
    const g = surfaceGrid(q, false, 1);
    // Prices: 16 PiH own at 1 h is the hashprice, and the cheapest, even
    // where the size's own row would sell dearer.
    expect(g[0][2]).toMatchObject({ text: "0.7", kind: "own", best: true });
    expect(g[0][2].title).toMatch(/your rigs' price plus markup · cheapest/);
    // With markup: every price scales; own rigs too (650 x 1.5).
    const mk = surfaceGrid(q, true, 1.5);
    expect(mk[0][2].text).toBe("1.0");
    expect(mk[0][1].text).toBe(
      Math.round(p.cells[0][1].sats_per_pih! * 1.5).toLocaleString()
    );
    // Costs: own rigs at hashprice.
    expect(surfaceGrid(q, false)[0][2].title).toMatch(/ · at your rigs' price/);
    // Rigs here priced at running rentals, above hashprice: 0.8 x 1.5.
    expect(
      surfaceGrid({ ...q, own_msat_per_pih: 800 }, false, 1.5)[0][2].text
    ).toBe("1.2");
    // No hashprice: own rigs say "own".
    expect(
      surfaceGrid({ ...q, hashprice_msat_per_pih: null }, false, 1.5)[0][2].text
    ).toBe("own");
    // Past 6 h: faded, never the cheapest.
    const late = p.hours.findIndex((h) => h > 6);
    expect(g[5][late].past).toBe(true);
    expect(g[5][2].past).toBeUndefined();
    for (const row of g)
      expect(row.findIndex((c) => c.best)).toBeLessThan(
        p.hours.findIndex((h) => h > 6)
      );
  });

  it("nets leftover time at the hashprice when asked", () => {
    const gross = surfaceGrid(p, false);
    const net = surfaceGrid(p, true);
    expect(net[0][1].text).toBe(p.cells[0][1].net_sats_per_pih!.toFixed(1));
    expect(Number(net[0][1].text)).toBeLessThan(Number(gross[0][1].text));
  });

  it("rounds big prices, and copes with a grid of no prices", () => {
    const one = {
      ...p,
      sizes_pih: [16],
      hours: [1],
      cells: [
        [
          {
            ...p.cells[0][1],
            sats_per_pih: 1234.4,
            finish_s: 7200,
            net_sats_per_pih: null,
          },
        ],
      ],
    };
    const g = surfaceGrid(one, false);
    expect(g[0][0].text).toBe((1234).toLocaleString());
    expect(g[0][0].tint).toBe(0);
    expect(g[0][0].title).toMatch(/done in 2\.0 h · cheapest for this size$/);
    expect(g[0][0].title).not.toMatch(/left over/);
    const none = {
      ...one,
      cells: [
        [
          {
            ...one.cells[0][0],
            kind: "rent" as const,
            sats_per_pih: null,
            finish_s: null,
          },
        ],
      ],
    };
    expect(surfaceGrid(none, false)[0][0]).toMatchObject({
      text: "–",
      kind: "over",
    });
  });
});
