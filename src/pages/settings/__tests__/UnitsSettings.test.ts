import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { setEhashShareScale } from "src/js/hashu";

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

  it("offers ehash only at the size today's Hashpool day gives", async () => {
    setEhashShareScale(null);
    const w = await mountPage();
    const settings = useSettingsStore();
    settings.hashuAutoScaleUnit = false;
    const ehash = () =>
      w
        .findAll('[data-testid="hashu-display-unit"]')
        .find((u) => u.attributes("data-unit") === "EHASH")!;
    expect(w.find('[data-testid="hashu-ehash-rate"]').text()).toContain(
      "Add a Hashpool mine"
    );
    expect(ehash().classes()).toContain("disabled");
    // Chosen anyway (an older setting): amounts show in TiH, not a guess.
    settings.hashuDisplayUnit = "EHASH";
    expect(settings.hashuUnit).toBe("TiH");
    setEhashShareScale(13);
    await settle();
    expect(w.find('[data-testid="hashu-ehash-rate"]').text()).toContain(
      "Today 1 ehash = 32 TiH"
    );
    expect(ehash().classes()).not.toContain("disabled");
    expect(settings.hashuUnit).toBe("EHASH");
    setEhashShareScale(14);
    await settle();
    expect(w.find('[data-testid="hashu-ehash-rate"]').text()).toContain(
      "64 TiH"
    );
    setEhashShareScale(null);
    settings.hashuDisplayUnit = "TiH";
  });

  it("picks the speed unit; Auto follows the hash unit", async () => {
    const w = await mountPage();
    const settings = useSettingsStore();
    settings.hashuAutoScaleUnit = false;
    settings.hashuDisplayUnit = "PiH";
    await settle();
    const units = w.findAll('[data-testid="speed-unit"]');
    expect(units.map((u) => u.attributes("data-unit"))).toEqual([
      "auto",
      "TH/s",
      "PH/s",
      "EH/s",
      "TiH/s",
      "PiH/s",
      "EiH/s",
      "ZiH/s",
    ]);
    expect(settings.hashuSpeedUnit).toBe("auto");
    expect(settings.hashuAutoScaleSpeed).toBe(true);
    await w.find('[data-testid="speed-auto-scale"]').trigger("click");
    expect(settings.hashuAutoScaleSpeed).toBe(false);
    expect(settings.hashuRateUnit).toBe("PiH/s");
    expect(units[0].text()).toContain("Now PiH/s");
    expect(units[0].classes()).toContain("text-primary");
    await units[1].trigger("click");
    expect(settings.hashuSpeedUnit).toBe("TH/s");
    expect(settings.hashuRateUnit).toBe("TH/s");
    // A stored value it doesn't know counts as Auto.
    settings.hashuSpeedUnit = "nope" as any;
    settings.hashuDisplayUnit = "THD";
    await settle();
    expect(settings.hashuRateUnit).toBe("TH/s");
    expect(w.findAll('[data-testid="speed-unit"]')[0].classes()).toContain(
      "text-primary"
    );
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
