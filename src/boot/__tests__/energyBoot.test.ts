import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { energyJPerTh, setEnergyEfficiency } from "src/js/hashu";
import bootEnergy, { watchEnergyEfficiency } from "../energy";

const MINE = "https://mine.example";
const OTHER = "https://other.example";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => setEnergyEfficiency(null));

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

  it("starts the watch at boot", () => {
    useMintsStore().activeMintUrl = MINE;
    usePriceStore().hashuEfficiency = { [MINE]: { jPerTh: 18, watts: 1 } };
    (bootEnergy as any)({ store: undefined });
    expect(energyJPerTh()).toBe(18);
  });
});
