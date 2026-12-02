import { describe, expect, it } from "vitest";
import {
  hasBothSatUnits,
  isSatUnit,
  mergeSatBalances,
  primarySatUnit,
  toMsat,
} from "src/js/sat-units";

const bal =
  (b: Record<string, number>) =>
  (u: string): number =>
    b[u] ?? 0;

describe("sat-units", () => {
  it("knows sat and msat", () => {
    expect(isSatUnit("sat")).toBe(true);
    expect(isSatUnit("MSAT")).toBe(true);
    expect(isSatUnit("tih")).toBe(false);
    expect(isSatUnit(undefined)).toBe(false);
    expect(toMsat(3, "sat")).toBe(3000);
    expect(toMsat(3, "msat")).toBe(3);
    expect(hasBothSatUnits(["msat", "sat"])).toBe(true);
    expect(hasBothSatUnits(["sat", "usd"])).toBe(false);
  });

  it("picks the unit holding more, sat on a tie", () => {
    const units = ["sat", "msat"];
    expect(primarySatUnit(units, bal({}))).toBe("sat");
    expect(primarySatUnit(units, bal({ msat: 10_740 }))).toBe("msat");
    expect(primarySatUnit(units, bal({ sat: 11, msat: 10_740 }))).toBe("sat");
    expect(primarySatUnit(units, bal({ sat: 1, msat: 1000 }))).toBe("sat");
    expect(primarySatUnit(["msat"], bal({}))).toBe("msat");
    expect(primarySatUnit(["sat", "usd"], bal({}))).toBe("sat");
    expect(primarySatUnit(["tih"], bal({}))).toBeUndefined();
  });
});

describe("mergeSatBalances", () => {
  it("adds sat and msat into one msat row", () => {
    expect(
      mergeSatBalances(["sat", "msat", "hash_x"], {
        sat: 3,
        msat: 10_740,
        hash_x: 5,
      })
    ).toEqual([
      { unit: "sat", amount: 13_740, displayUnit: "msat" },
      { unit: "hash_x", amount: 5, displayUnit: "hash_x" },
    ]);
  });

  it("leaves a mint with one of them alone", () => {
    expect(mergeSatBalances(["sat", "usd"], { sat: 3 })).toEqual([
      { unit: "sat", amount: 3, displayUnit: "sat" },
      { unit: "usd", amount: 0, displayUnit: "usd" },
    ]);
  });
});
