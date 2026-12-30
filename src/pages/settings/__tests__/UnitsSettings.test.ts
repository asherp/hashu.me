import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import {
  setAssumedEfficiency,
  setEhashShareScale,
  setEnergyEfficiency,
} from "src/js/hashu";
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

  it("picks a unit system; each keeps its own unit and Auto scale", async () => {
    const w = await mountPage();
    const settings = useSettingsStore();
    const systems = () => w.findAll('[data-testid="unit-system"]');
    const units = () =>
      w
        .findAll('[data-testid="hashu-display-unit"]')
        .map((u) => u.attributes("data-unit"));
    expect(systems().map((u) => u.attributes("data-unit"))).toEqual([
      "binary",
      "decimal",
      "energy",
    ]);
    expect(systems()[0].classes()).toContain("text-primary");
    expect(units()).toEqual(["TiH", "PiH", "EiH", "ZiH", "EHASH"]);
    settings.hashuAutoScaleUnit = false;
    settings.hashuDisplayUnit = "PiH";
    await settle();
    expect(w.find('[data-testid="speed-now"]').text()).toBe("Speeds in PiH/s");
    expect(settings.hashuAutoScaleSpeed).toBe(false);

    // Decimal: its own units, its default, Auto scale on; speeds in TH/s.
    await systems()[1].trigger("click");
    await settle();
    expect(settings.hashuUnitSystem).toBe("decimal");
    expect(settings.hashuDisplayUnit).toBe("THD");
    expect(settings.hashuAutoScaleUnit).toBe(true);
    expect(units()).toContain("THH");
    expect(units()).not.toContain("TiH");
    expect(units()).not.toContain("EHASH");
    settings.hashuAutoScaleUnit = false;
    expect(settings.hashuRateUnit).toBe("TH/s");
    await w
      .findAll('[data-testid="hashu-display-unit"]')
      .find((u) => u.attributes("data-unit") === "PHH")!
      .trigger("click");

    // Back to Binary: PiH with Auto scale off, as left; Decimal kept too.
    await systems()[0].trigger("click");
    expect(settings.hashuDisplayUnit).toBe("PiH");
    expect(settings.hashuAutoScaleUnit).toBe(false);
    await systems()[0].trigger("click");
    expect(settings.hashuDisplayUnit).toBe("PiH");
    await systems()[1].trigger("click");
    expect(settings.hashuDisplayUnit).toBe("PHH");
    expect(settings.hashuAutoScaleUnit).toBe(false);
    // A saved pick from the wrong system falls back to the default.
    settings.hashuUnitPicks = { energy: { unit: "TiH", auto: false } };
    await systems()[2].trigger("click");
    expect(settings.hashuDisplayUnit).toBe("KWH");
    expect(settings.hashuAutoScaleUnit).toBe(false);
    settings.hashuDisplayUnit = "TiH";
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

  it("sets an assumed J/TH in the Energy system", async () => {
    const settings = useSettingsStore();
    const MINE = "https://mine.example";
    useMintsStore().activeMintUrl = MINE;
    usePriceStore().hashuEfficiency = {};
    setEnergyEfficiency(null);
    settings.setUnitSystem("binary");
    const w = await mountPage();
    expect(w.find('[data-testid="hashu-assumed-efficiency"]').exists()).toBe(
      false
    );
    settings.setUnitSystem("energy");
    await settle();
    expect(w.find('[data-testid="hashu-assumed-efficiency"]').exists()).toBe(
      true
    );
    (w.vm as any).assumedJPerTh = "21.5";
    expect(settings.hashuAssumedJPerTh).toBe("21.5");
    setAssumedEfficiency(21.5);
    await settle();
    const wh = w
      .findAll('[data-testid="hashu-display-unit"]')
      .find((u) => u.attributes("data-unit") === "WH")!;
    expect(wh.text()).toContain(
      "At mine.example: 1 PiH = 6.724 Wh* (assumed 21.5 J/TH)"
    );
    for (const bad of ["0", "-2", "x", null]) {
      (w.vm as any).assumedJPerTh = bad;
      expect(settings.hashuAssumedJPerTh).toBe("");
    }
    setAssumedEfficiency(null);
    settings.setUnitSystem("binary");
  });

  it("offers energy units in the Energy system, speeds in W", async () => {
    const settings = useSettingsStore();
    settings.setUnitSystem("energy");
    const MINE = "https://mine.example";
    useMintsStore().activeMintUrl = MINE;
    usePriceStore().hashuEfficiency = {};
    setEnergyEfficiency(null);
    const w = await mountPage();
    const row = (sel: string, unit: string) =>
      w.findAll(sel).find((u) => u.attributes("data-unit") === unit)!;
    // No stated efficiency at the active mine: the default 17 J/TH, marked.
    expect(row('[data-testid="hashu-display-unit"]', "KWH").text()).toContain(
      "At mine.example: 1 PiH = 0.005317 kWh* (assumed 17 J/TH)"
    );
    // Cleared: they say where they apply.
    settings.hashuAssumedJPerTh = "";
    await settle();
    expect(row('[data-testid="hashu-display-unit"]', "KWH").text()).toContain(
      "Shown where a mine states"
    );
    expect(w.find('[data-testid="speed-now"]').text()).toBe("Speeds in W");
    // The mine states 21.5 J/TH: 1 PiH ≈ 6.72 Wh; 1 TH/s draws 21.5 W.
    usePriceStore().hashuEfficiency = {
      [MINE]: { jPerTh: 21.5, watts: 150 },
    };
    await settle();
    expect(row('[data-testid="hashu-display-unit"]', "WH").text()).toContain(
      "At mine.example: 1 PiH = 6.724 Wh (21.5 J/TH"
    );
    await row('[data-testid="hashu-display-unit"]', "KWH").trigger("click");
    expect(settings.hashuDisplayUnit).toBe("KWH");
    settings.hashuDisplayUnit = "TiH";
    setEnergyEfficiency(null);
  });
});
