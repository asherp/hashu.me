import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  TIH_PER_PIH,
  activeEnergyJPerTh,
  assumedEnergyJPerTh,
  assumedMark,
  energyAssumed,
  setAssumedEfficiency,
  atEfficiency,
  autoScaleDisplayUnit,
  displayUnitLabel,
  energyJPerTh,
  formatHashprice,
  formatHashcost,
  formatTih,
  hashTypingUnit,
  isEnergyDisplayUnit,
  joulesPerTih,
  setEnergyAutoScale,
  setEnergyEfficiency,
  tihPerDisplayUnit,
  usableDisplayUnit,
} from "src/js/hashu";
import {
  autoScaleSpeedUnit,
  formatHashrate,
  hashrateUnitFor,
  isPowerUnit,
  isSpeedUnit,
} from "src/js/hashu-redeem";
import { useSettingsStore } from "src/stores/settings";

const L = "en-US";
const EIH = TIH_PER_PIH * TIH_PER_PIH;

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  setEnergyEfficiency(null);
});
afterEach(() => {
  setEnergyEfficiency(null);
  setAssumedEfficiency(null);
});

describe("energy units", () => {
  it("knows which units are energy and power", () => {
    expect(isEnergyDisplayUnit("KWH")).toBe(true);
    expect(isEnergyDisplayUnit("TJ")).toBe(true);
    expect(isEnergyDisplayUnit("PiH")).toBe(false);
    expect(isEnergyDisplayUnit(4)).toBe(false);
    expect(isPowerUnit("kW")).toBe(true);
    expect(isPowerUnit("TH/s")).toBe(false);
    expect(isSpeedUnit("MW")).toBe(true);
    expect(displayUnitLabel("KWH")).toBe("kWh");
    expect(displayUnitLabel("MJ")).toBe("MJ");
  });

  it("shows hashes, never a guess, while no efficiency is stated", () => {
    expect(energyJPerTh()).toBeNull();
    expect(usableDisplayUnit("KWH")).toBe("TiH");
    expect(formatTih(EIH * 2, L, "KWH")).toBe("2 EiH");
    expect(formatTih(512, L, "J")).toBe("512 TiH");
    expect(hashTypingUnit("KWH")).toBeNull();
    expect(formatHashrate(7.2e12, "W", L)).toBe("7.2 TH/s");
    expect(formatHashrate(7.2e15, "kW", L)).toBe("7.2 PH/s");
    expect(autoScaleSpeedUnit("W", 1e15)).toBe("W");
    expect(hashrateUnitFor("KWH").label).toBe("TH/s");
  });

  it("converts at the stated J/TH", () => {
    setEnergyEfficiency(20);
    expect(energyJPerTh()).toBe(20);
    expect(activeEnergyJPerTh()).toBe(20);
    expect(joulesPerTih(20)).toBeCloseTo((20 * 2 ** 40) / 1e12, 12);
    // 1 EiH at 20 J/TH = 23.06 MJ = 6.405 kWh
    expect(formatTih(EIH, L, "KWH")).toBe("6.405 kWh");
    expect(formatTih(EIH, L, "MJ")).toBe("23.058 MJ");
    expect(tihPerDisplayUnit("WH")).toBeCloseTo(3600 / joulesPerTih(20), 9);
    // Auto scale stays in the family.
    expect(autoScaleDisplayUnit("WH", EIH)).toBe("KWH");
    expect(autoScaleDisplayUnit("J", EIH)).toBe("MJ");
    // Typed in kWh, kept in TiH.
    expect(hashTypingUnit("KWH")!.label).toBe("kWh");
    // Hashprice is per hash, so energy units price per TiH...
    for (const u of ["WH", "KWH", "J", "KJ", "MJ", "TJ"] as const) {
      expect(formatHashprice(600, u, L, "sat", false)).toBe("0.586 msat/TiH");
      expect(formatHashprice(600, u, L)).toBe("614 sats/EiH");
    }
    // ...and hashcost (hashprice ÷ efficiency) is sats per kWh, in any
    // money unit: 600 msat/PiH at 20 J/TH ≈ 96 sats/kWh.
    expect(formatHashcost(600, L)).toBe("96 sats/kWh");
    expect(formatHashcost(0, L)).toBe("");
    expect(atEfficiency(null, () => formatHashcost(600, L))).toBe("");
    expect(atEfficiency(40, () => formatHashcost(600, L))).toBe("48 sats/kWh");
    // Power: 7.2 TH/s at 20 J/TH = 144 W.
    expect(formatHashrate(7.2e12, "W", L)).toBe("144 W");
    expect(formatHashrate(7.2e15, "W", L, true)).toBe("144 kW");
    expect(formatHashrate(7.2e12, "KWH", L)).toBe("144 W");
    expect(hashrateUnitFor("KWH")).toEqual({ label: "W", hs: 1e12 / 20 });
  });

  it("auto scales each energy amount on its own, when on", () => {
    setEnergyEfficiency(20);
    // 1 EiH at 20 J/TH = 23.058 MJ, whatever size was chosen.
    expect(formatTih(EIH, L, "KJ")).toBe("23.058 MJ");
    expect(formatTih(EIH / 1024, L, "MJ")).toBe("22.518 kJ");
    setEnergyAutoScale(false);
    expect(formatTih(EIH, L, "KJ")).toBe("23,058.43 kJ");
    setEnergyAutoScale(true);
  });

  it("converts at another figure inside atEfficiency", () => {
    setEnergyEfficiency(20);
    expect(atEfficiency(40, () => formatTih(EIH, L, "KWH"))).toBe("12.81 kWh");
    // Nested, then back.
    expect(
      atEfficiency(40, () => atEfficiency(null, () => formatTih(EIH, L, "KWH")))
    ).toBe("1 EiH");
    expect(atEfficiency("x", () => energyJPerTh())).toBeNull();
    expect(energyJPerTh()).toBe(20);
    expect(() =>
      atEfficiency(10, () => {
        throw new Error("boom");
      })
    ).toThrow("boom");
    expect(energyJPerTh()).toBe(20);
    expect(activeEnergyJPerTh()).toBe(20);
  });

  it("picks the hash and speed unit in settings", () => {
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "KWH";
    // No stated efficiency: the energy unit stays chosen, shown as hashes.
    expect(settings.hashuUnit).toBe("KWH");
    expect(settings.hashuRateUnit).toBe("W");
    setEnergyEfficiency(20);
    settings.hashuAutoScaleUnit = false;
    expect(settings.hashuUnit).toBe("KWH");
    // The speed goes with the unit system, auto scaled with it.
    expect(settings.hashuAutoScaleSpeed).toBe(false);
    expect(settings.hashuUnitSystem).toBe("energy");
  });
});

describe("assumed efficiency", () => {
  it("stands in only where no J/TH is stated, marked *", () => {
    expect(assumedEnergyJPerTh()).toBeNull();
    expect(formatTih(TIH_PER_PIH, L, "WH")).toBe("1 PiH");
    setAssumedEfficiency("20");
    expect(assumedEnergyJPerTh()).toBe(20);
    expect(energyJPerTh()).toBe(20);
    expect(activeEnergyJPerTh()).toBe(20);
    expect(energyAssumed()).toBe(true);
    expect(assumedMark()).toBe("*");
    // 1 PiH at 20 J/TH ≈ 6.25 Wh; 1 TH/s draws 20 W.
    expect(formatTih(TIH_PER_PIH, L, "WH")).toBe("6.255 Wh*");
    expect(formatHashrate(1e12, "W", L)).toBe("20 W*");
    expect(formatHashcost(600_000, L)).toMatch(/sats\/kWh\*$/);
    // Hash units are never marked.
    expect(formatTih(TIH_PER_PIH, L, "PiH")).toBe("1 PiH");
    expect(formatHashrate(1e12, "TH/s", L)).toBe("1 TH/s");
    // A stated figure wins and is not marked.
    setEnergyEfficiency(30);
    expect(energyJPerTh()).toBe(30);
    expect(energyAssumed()).toBe(false);
    expect(formatTih(TIH_PER_PIH, L, "WH")).toBe("9.382 Wh");
    // Another mine with none stated: assumed again.
    expect(atEfficiency(null, () => formatTih(TIH_PER_PIH, L, "WH"))).toBe(
      "6.255 Wh*"
    );
    expect(atEfficiency(25, () => energyAssumed())).toBe(false);
  });

  it("ignores figures that are not a positive number", () => {
    for (const v of ["", "0", "-3", "abc", null, undefined]) {
      setAssumedEfficiency(v);
      expect(assumedEnergyJPerTh()).toBeNull();
      expect(energyAssumed()).toBe(false);
      expect(assumedMark()).toBe("");
    }
  });
});
