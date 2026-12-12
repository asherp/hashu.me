import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { setEhashShareScale, setEnergyEfficiency } from "src/js/hashu";
import { useHashpoolStore } from "src/stores/hashpool";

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

  it("offers ehash per ehash pool, at that pool's size today", async () => {
    setEhashShareScale(null);
    const settings = useSettingsStore();
    settings.hashuAutoScaleUnit = false;
    useMintsStore().mints = [];
    const w = await mountPage();
    const ehashRows = () =>
      w
        .findAll('[data-testid="hashu-display-unit"]')
        .filter((u) => u.attributes("data-unit") === "EHASH");
    // No ehash pool: one row, greyed out, saying why.
    expect(ehashRows()).toHaveLength(1);
    expect(ehashRows()[0].classes()).toContain("disabled");
    expect(ehashRows()[0].text()).toContain("Add an ehash pool");
    await ehashRows()[0].trigger("click");
    expect(settings.hashuDisplayUnit).not.toBe("EHASH");
    // Chosen anyway (an older setting): amounts show in TiH, not a guess.
    settings.hashuDisplayUnit = "EHASH";
    expect(settings.hashuUnit).toBe("TiH");

    // Two pools, each with its own size.
    const KEY = "02" + "ab".repeat(32);
    const OPEN = `hash_${KEY}_1883276439067173`;
    const info = {
      nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } },
    };
    const A = "https://mint.hashpool.dev";
    const B = "https://mint.otherpool.example";
    useMintsStore().mints = [
      { url: A, keys: [], keysets: [], info } as any,
      { url: B, keys: [], keysets: [], info } as any,
    ];
    const day = (share_scale: number | null) => [
      {
        unit: OPEN,
        number: 20,
        share_scale,
        issued_total: null,
        spent_total: null,
        pot_sats: null,
        paid_msat: null,
        settled_at: null,
      },
    ];
    const pool = useHashpoolStore();
    pool.byMint = {
      [A]: { epochs: day(13), fetchedAt: Date.now() },
      [B]: { epochs: day(null), fetchedAt: Date.now() },
    } as any;
    settings.hashuDisplayUnit = "TiH";
    await settle();
    const rows = ehashRows();
    expect(rows.map((r) => r.attributes("data-mint"))).toEqual([A, B]);
    expect(rows[0].text()).toContain("ehash at mint.hashpool.dev");
    expect(rows[0].text()).toContain("Today 1 ehash = 32 TiH here");
    expect(rows[1].text()).toContain("isn't known yet");
    await rows[0].trigger("click");
    await settle();
    expect(settings.hashuDisplayUnit).toBe("EHASH");
    expect(settings.hashuEhashMint).toBe(A);
    expect(ehashRows()[0].classes()).toContain("text-primary");
    setEhashShareScale(pool.ehashShareScale);
    expect(settings.hashuUnit).toBe("EHASH");
    settings.hashuEhashMint = "";
    settings.hashuDisplayUnit = "TiH";
    useMintsStore().mints = [];
    pool.byMint = {};
    setEhashShareScale(null);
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
      "W",
      "kW",
      "MW",
      "GW",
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

  it("offers energy as a hash unit and power as a speed unit", async () => {
    const settings = useSettingsStore();
    const MINE = "https://mine.example";
    useMintsStore().activeMintUrl = MINE;
    usePriceStore().hashuEfficiency = {};
    setEnergyEfficiency(null);
    const w = await mountPage();
    const row = (sel: string, unit: string) =>
      w.findAll(sel).find((u) => u.attributes("data-unit") === unit)!;
    // No stated efficiency at the active mine: they say where they apply.
    expect(row('[data-testid="hashu-display-unit"]', "KWH").text()).toContain(
      "Shown where a mine states"
    );
    expect(row('[data-testid="speed-unit"]', "W").text()).toContain(
      "speeds show in TH/s"
    );
    expect(
      row('[data-testid="hashu-display-unit"]', "PiH").text()
    ).not.toContain("J/TH");
    // The mine states 21.5 J/TH: 1 PiH ≈ 6.72 Wh; 1 TH/s draws 21.5 W.
    usePriceStore().hashuEfficiency = {
      [MINE]: { jPerTh: 21.5, watts: 150 },
    };
    await settle();
    expect(row('[data-testid="hashu-display-unit"]', "WH").text()).toContain(
      "At mine.example: 1 PiH = 6.724 Wh (21.5 J/TH"
    );
    expect(row('[data-testid="speed-unit"]', "W").text()).toContain(
      "At mine.example: 1 TH/s = 21.5 W (21.5 J/TH)"
    );
    await row('[data-testid="hashu-display-unit"]', "KWH").trigger("click");
    expect(settings.hashuDisplayUnit).toBe("KWH");
    await row('[data-testid="speed-unit"]', "kW").trigger("click");
    expect(settings.hashuSpeedUnit).toBe("kW");
    setEnergyEfficiency(null);
  });
});
