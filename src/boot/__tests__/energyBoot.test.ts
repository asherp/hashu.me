import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import {
  energyAssumed,
  energyJPerTh,
  setAssumedEfficiency,
  setEnergyEfficiency,
} from "src/js/hashu";
import bootEnergy, {
  watchAssumedEfficiency,
  watchEnergyAutoScale,
  watchEnergyEfficiency,
} from "../energy";

const MINE = "https://mine.example";
const OTHER = "https://other.example";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => {
  setEnergyEfficiency(null);
  setAssumedEfficiency(null);
});

describe("energy boot", () => {
  it("follows the efficiency the active mine states", async () => {
    const mints = useMintsStore();
    const price = usePriceStore();
    mints.activeMintUrl = MINE;
    price.hashuEfficiency = { [MINE]: { jPerTh: 21.5, watts: 150 } };
    const stop = watchEnergyEfficiency();
    expect(energyJPerTh()).toBe(21.5);
    mints.activeMintUrl = OTHER;
    await nextTick();
    expect(energyJPerTh()).toBeNull();
    price.hashuEfficiency = {
      ...price.hashuEfficiency,
      [OTHER]: { jPerTh: 30, watts: null },
    };
    await nextTick();
    expect(energyJPerTh()).toBe(30);
    stop();
  });

  it("follows the Auto scale setting for energy amounts", async () => {
    const { useSettingsStore } = await import("src/stores/settings");
    const { formatTih, TIH_PER_PIH } = await import("src/js/hashu");
    const settings = useSettingsStore();
    setEnergyEfficiency(20);
    const stop = watchEnergyAutoScale();
    const EIH = TIH_PER_PIH * TIH_PER_PIH;
    expect(formatTih(EIH, "en-US", "KJ")).toBe("23.058 MJ");
    settings.hashuAutoScaleUnit = false;
    await nextTick();
    expect(formatTih(EIH, "en-US", "KJ")).toBe("23,058.43 kJ");
    settings.hashuAutoScaleUnit = true;
    await nextTick();
    stop();
  });

  it("follows the assumed efficiency setting", async () => {
    const { useSettingsStore } = await import("src/stores/settings");
    const settings = useSettingsStore();
    const stop = watchAssumedEfficiency();
    // 17 J/TH until the user changes it
    expect(energyJPerTh()).toBe(17);
    expect(energyAssumed()).toBe(true);
    settings.hashuAssumedJPerTh = "25";
    await nextTick();
    expect(energyJPerTh()).toBe(25);
    expect(energyAssumed()).toBe(true);
    settings.hashuAssumedJPerTh = "";
    await nextTick();
    expect(energyJPerTh()).toBeNull();
    stop();
  });

  it("starts the watch at boot", () => {
    useMintsStore().activeMintUrl = MINE;
    usePriceStore().hashuEfficiency = { [MINE]: { jPerTh: 18, watts: 1 } };
    (bootEnergy as any)({ store: undefined });
    expect(energyJPerTh()).toBe(18);
  });
});
