import { describe, expect, it } from "vitest";
import {
  formatEnergy,
  formatJPerTh,
  formatPower,
  isEnergyUnit,
  jPerTih,
  parseDeliveredEfficiency,
  parseMineEfficiency,
  tihToJoules,
} from "src/js/energy";

describe("energy", () => {
  it("knows its settings", () => {
    expect(isEnergyUnit("off")).toBe(true);
    expect(isEnergyUnit("Wh")).toBe(true);
    expect(isEnergyUnit("J")).toBe(true);
    expect(isEnergyUnit("kWh")).toBe(false);
    expect(isEnergyUnit(3)).toBe(false);
  });

  it("converts TiH to joules at a J/TH", () => {
    // 1 TiH = 2^40 hashes ≈ 1.0995 TH
    expect(jPerTih(20)).toBeCloseTo((20 * 2 ** 40) / 1e12, 12);
    expect(tihToJoules(1024, 20)).toBeCloseTo(1024 * jPerTih(20), 6);
    expect(tihToJoules(BigInt(2), 10)).toBeCloseTo(2 * jPerTih(10), 9);
  });

  it("formats energy at the scale that suits it", () => {
    expect(formatEnergy(3600, "Wh", "en-US")).toBe("1 Wh");
    expect(formatEnergy(3.6e6 * 4.2, "Wh", "en-US")).toBe("4.2 kWh");
    expect(formatEnergy(3.6e9 * 1.5, "Wh", "en-US", true)).toBe("≈ 1.5 MWh");
    expect(formatEnergy(15_100_000, "J", "en-US")).toBe("15.1 MJ");
    expect(formatEnergy(512, "J", "en-US")).toBe("512 J");
    expect(formatEnergy(0, "J", "en-US")).toBe("0 J");
    expect(formatEnergy(NaN, "J", "en-US")).toBe("0 J");
    expect(formatEnergy(0.5, "J", "en-US")).toBe("0.5 J");
  });

  it("formats power and efficiency", () => {
    expect(formatPower(350, "en-US")).toBe("350 W");
    expect(formatPower(1234, "en-US")).toBe("1.23 kW");
    expect(formatPower(2.5e6, "en-US")).toBe("2.5 MW");
    expect(formatJPerTh(21.456, "en-US")).toBe("21.5 J/TH");
  });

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
    expect(parseDeliveredEfficiency(null, 10)).toBeNull();
    expect(parseDeliveredEfficiency({ j_per_th: null }, 10)).toBeNull();
    // The mine's kWh wins.
    expect(parseDeliveredEfficiency({ j_per_th: 20, kwh: 0.5 }, 10)).toEqual({
      jPerTh: 20,
      joules: 1.8e6,
    });
    // Without one, J/TH × TiH delivered.
    const d = parseDeliveredEfficiency({ j_per_th: 20 }, 1024)!;
    expect(d.joules).toBeCloseTo(tihToJoules(1024, 20), 6);
    expect(parseDeliveredEfficiency({ j_per_th: 20 }, NaN)!.joules).toBe(0);
  });
});
