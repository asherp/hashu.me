import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";

let UnitsSettings: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  UnitsSettings = (await import("../UnitsSettings.vue")).default;
});
beforeEach(() => localStorage.clear());
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

async function mountPage() {
  wrapper = await mountApp(UnitsSettings, {
    global: { stubs: { RouterLink: true } },
  });
  await settle();
  return wrapper;
}

describe("UnitsSettings", () => {
  it("picks the hash display unit and auto scale", async () => {
    const w = await mountPage();
    const settings = useSettingsStore();
    const units = w.findAll('[data-testid="hashu-display-unit"]');
    expect(units.map((u) => u.attributes("data-unit"))).toContain("PiH");
    await units
      .find((u) => u.attributes("data-unit") === "PiH")!
      .trigger("click");
    expect(settings.hashuDisplayUnit).toBe("PiH");
    const before = settings.hashuAutoScaleUnit;
    await w.find('[data-testid="hashu-auto-scale"]').trigger("click");
    expect(settings.hashuAutoScaleUnit).toBe(!before);
  });

  it("picks the monetary unit, with an example in each", async () => {
    const w = await mountPage();
    const money = w.findAll('[data-testid="money-unit"]');
    expect(money.length).toBeGreaterThan(1);
    const msat = money.find((u) => u.attributes("data-unit") === "msat")!;
    await msat.trigger("click");
    expect(useSettingsStore().moneyUnit).toBe("msat");
    expect(w.vm.activeMoneyUnit).toBe("msat");
    expect(w.vm.moneyUnitExample("sat")).toMatch(/1,234/);
  });

  it("adds the active mine's hashprice to the examples", async () => {
    const mints = useMintsStore();
    mints.activeMintUrl = "https://mine.example";
    usePriceStore().hashuPrices = {
      "https://mine.example": { msatPerPih: 600 } as any,
    };
    const w = await mountPage();
    useSettingsStore().hashuDisplayUnit = "nonsense" as any;
    expect(w.vm.moneyUnitExample("sat")).toMatch(/ · /);
  });
});
