import { describe, expect, it } from "vitest";
import { energyJPerTh, setEnergyEfficiency } from "src/js/hashu";
import {
  deliveredJPerTh,
  deliveredParts,
  noRigRunning,
  formatJPerTh,
  parseMineEfficiency,
} from "src/js/energy";

describe("energy", () => {
  it("reads a mine's stated efficiency, never guessing one", () => {
    expect(parseMineEfficiency(null)).toBeNull();
    expect(parseMineEfficiency("x")).toBeNull();
    expect(parseMineEfficiency({ j_per_th: null, watts: null })).toBeNull();
    expect(parseMineEfficiency({ j_per_th: 0 })).toBeNull();
    expect(parseMineEfficiency({ j_per_th: "" })).toBeNull();
    expect(parseMineEfficiency({ j_per_th: 21.5, watts: 150 })).toEqual({
      jPerTh: 21.5,
      watts: 150,
    });
    expect(parseMineEfficiency({ j_per_th: 21.5 })).toEqual({
      jPerTh: 21.5,
      watts: null,
    });
    expect(parseMineEfficiency({ j_per_th: 21.5, watts: -1 })).toEqual({
      jPerTh: 21.5,
      watts: null,
    });
  });

  it("reads a redemption's delivered efficiency", () => {
    expect(deliveredJPerTh(null)).toBeNull();
    expect(deliveredJPerTh(7)).toBeNull();
    expect(deliveredJPerTh({ j_per_th: null })).toBeNull();
    expect(deliveredJPerTh({ j_per_th: 20, kwh: 0.5 })).toBe(20);
  });

  it("tells an idle mine from one with an unstated rig", () => {
    expect(noRigRunning({ j_per_th: null, rigs: 0, rigs_stated: 0 })).toBe(
      true
    );
    expect(noRigRunning({ j_per_th: null, rigs: 2, rigs_stated: 1 })).toBe(
      false
    );
    expect(noRigRunning({ j_per_th: null })).toBe(false);
    expect(noRigRunning(null)).toBe(false);
  });

  it("formats a J/TH figure", () => {
    expect(formatJPerTh(21.456, "en-US")).toBe("21.5 J/TH");
  });
});

describe("deliveredParts", () => {
  const fmt = (tih: number) => `${tih}@${energyJPerTh() ?? "-"}`;
  it("keeps the whole only where it reads at the same rigs", () => {
    setEnergyEfficiency(20);
    expect(deliveredParts(fmt, 1, 4, true, undefined, undefined)).toEqual({
      filled: "1@20",
      amount: "4@20",
    });
    expect(deliveredParts(fmt, 1, 4, true, 30, undefined)).toEqual({
      filled: "1@30",
      amount: "4@30",
    });
    expect(deliveredParts(fmt, 1, 4, true, 30, null)).toEqual({
      filled: "1@-",
      amount: "4@-",
    });
    expect(deliveredParts(fmt, 1, 4, true, 30, 40)).toEqual({
      filled: "1@40",
      amount: null,
    });
    expect(deliveredParts(fmt, 1, 4, true, undefined, 20)).toEqual({
      filled: "1@20",
      amount: "4@20",
    });
    // Nothing delivered yet: read like the whole, even with no figure.
    expect(deliveredParts(fmt, 0, 4, true, 30, null)).toEqual({
      filled: "0@30",
      amount: "4@30",
    });
    expect(deliveredParts(fmt, 0, 4, true, 30, 40)).toEqual({
      filled: "0@30",
      amount: "4@30",
    });
    // Hash units: the whole always shows.
    expect(deliveredParts(fmt, 1, 4, false, 30, 40)).toEqual({
      filled: "1@40",
      amount: "4@30",
    });
    setEnergyEfficiency(null);
  });
});
