import { beforeEach, describe, expect, it } from "vitest";
import {
  chosenUnit,
  fmtAgo,
  fmtDuration,
  fmtHashes,
  fmtJ,
  fmtRate,
  fmtW,
  fmtSats,
  fmtThs,
  fmtTime,
} from "../format";
import { etaSeconds, isOpen, stateLabel } from "../redemptions";
import { useSettingsStore } from "src/stores/settings";

describe("operator number formatting", () => {
  it("writes rates in the largest unit that fits", () => {
    expect(fmtRate(null)).toBe("–");
    expect(fmtRate(Infinity)).toBe("–");
    expect(fmtRate(0)).toBe("0 TH/s");
    expect(fmtRate(93.2e12)).toBe("93.2 TH/s");
    expect(fmtRate(1.25e15)).toBe("1.25 PH/s");
    expect(fmtRate(980e9)).toBe("980 GH/s");
    expect(fmtRate(2e18)).toBe("2 EH/s");
    expect(fmtRate(5e6)).toBe("5 MH/s");
    expect(fmtRate(1234)).toBe("0 MH/s");
    expect(fmtThs(null)).toBe("–");
    expect(fmtThs(7)).toBe("7 TH/s");
  });

  it("writes sats with decimals only below ten", () => {
    expect(fmtSats(undefined)).toBe("–");
    expect(fmtSats(2.345)).toBe("2.35 sats");
    expect(fmtSats(12345.6)).toBe("12,346 sats");
  });

  it("writes durations and ages", () => {
    expect(fmtDuration(null)).toBe("–");
    expect(fmtDuration(-5)).toBe("0 s");
    expect(fmtDuration(42)).toBe("42 s");
    expect(fmtDuration(180)).toBe("3 min");
    expect(fmtDuration(2 * 3600)).toBe("2 h");
    expect(fmtDuration(2 * 3600 + 5 * 60)).toBe("2 h 5 min");
    expect(fmtDuration(4 * 86400)).toBe("4 d");
    expect(fmtAgo(0)).toBe("–");
    expect(fmtAgo(1000, 20_000)).toBe("just now");
    expect(fmtAgo(1000, 1000 + 5 * 60e3)).toBe("5 min ago");
    expect(fmtTime(Date.UTC(2026, 11, 1, 12, 0))).toMatch(/Dec/);
  });
});

describe("operator hash amounts", () => {
  beforeEach(() => localStorage.clear());

  it("use the unit chosen in Settings, auto scaled when that is on", () => {
    const settings = useSettingsStore();
    expect(fmtHashes(null)).toBe("–");
    settings.hashuDisplayUnit = "nonsense" as any;
    expect(chosenUnit()).toBe("TiH");
    settings.hashuDisplayUnit = "TiH" as any;
    settings.hashuAutoScaleUnit = false;
    expect(fmtHashes(1024.4)).toMatch(/^1,024 TiH$/);
    settings.hashuAutoScaleUnit = true;
    expect(fmtHashes(1024 * 1024)).not.toMatch(/TiH$/);
  });
});

describe("operator redemptions", () => {
  it("tells open redemptions from finished ones", () => {
    expect(isOpen({ state: "active" })).toBe(true);
    expect(isOpen({ state: "completed" })).toBe(false);
    expect(isOpen({ state: "settled" })).toBe(false);
    expect(isOpen(null)).toBeFalsy();
  });

  it("estimates time left at a hashrate", () => {
    expect(etaSeconds({ remaining_tih: 10 }, null)).toBeNull();
    expect(etaSeconds({ remaining_tih: 0 }, 1e12)).toBeNull();
    expect(etaSeconds({ remaining_tih: 1 }, 2 ** 40)).toBe(1);
    // The mine's finish estimate wins, even with no rig on it now.
    expect(etaSeconds({ remaining_tih: 1, finish_in_s: 90 }, 2 ** 40)).toBe(90);
    expect(etaSeconds({ remaining_tih: 1, finish_in_s: 90 }, 0)).toBe(90);
    expect(etaSeconds({ remaining_tih: 1, finish_in_s: null }, 0)).toBeNull();
  });

  it("labels each state", () => {
    expect(stateLabel({ state: "active", paused_by: "operator" })).toBe(
      "Paused",
    );
    expect(stateLabel({ state: "pending" })).toBe("Waiting for a rig");
    expect(stateLabel({ state: "pending", rigs: ["a"] })).toBe("Starting");
    expect(stateLabel({ state: "active", rigs: [] })).toBe("Waiting for a rig");
    expect(stateLabel({ state: "active", rigs: ["a"] })).toBe("Mining");
    expect(stateLabel({ state: "completed" })).toBe("Delivered");
    expect(stateLabel({ state: "settled" })).toBe("Stopped");
    expect(stateLabel({ state: "odd" })).toBe("odd");
  });
});

describe("fmtJ / fmtW", () => {
  it("writes stated efficiency and power, a dash when unknown", () => {
    expect(fmtJ(null)).toBe("–");
    expect(fmtJ(NaN)).toBe("–");
    expect(fmtJ(24.5)).toBe("24.5 J/TH");
    expect(fmtJ(21.33333)).toBe("21.33 J/TH");
    expect(fmtW(undefined)).toBe("–");
    expect(fmtW(171.5)).toBe("172 W");
    expect(fmtW(2130)).toBe("2.13 kW");
  });
});
