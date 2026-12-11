import { describe, expect, it } from "vitest";
import { useUiStore } from "src/stores/ui";
import { useSettingsStore } from "src/stores/settings";

describe("ui store", () => {
  it("formats custom Cashu units without throwing", () => {
    const ui = useUiStore();

    expect(ui.formatCurrency(12, "unit")).toBe("12 unit");
  });

  it("keeps cent-based fiat formatting", () => {
    const ui = useUiStore();

    expect(ui.formatCurrency(1234, "usd")).toContain("12.34");
  });

  it("formats large metadata limits without losing cents", () => {
    expect(
      useUiStore().formatCurrency(18446744073709551615n, "usd", true)
    ).toBe("$184,467,440,737,095,516.15");
  });

  it("scales a TiH amount to itself with auto scale on", () => {
    const ui = useUiStore();
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "TiH";
    settings.hashuAutoScaleUnit = true;
    ui.hideBalance = false;
    expect(ui.formatAmountFit(4035, "tih")).toMatch(/^3\.9\d* PiH$/);
    settings.hashuDisplayUnit = "nope";
    expect(ui.formatAmountFit(4035, "tih")).toMatch(/PiH$/);
    settings.hashuAutoScaleUnit = false;
    settings.hashuDisplayUnit = "TiH";
    expect(ui.formatAmountFit(4035, "tih")).toBe(
      ui.formatCurrency(4035, "tih")
    );
    expect(ui.formatAmountFit(12, "unit")).toBe("12 unit");
    settings.hashuAutoScaleUnit = true;
    ui.hideBalance = true;
    expect(ui.formatAmountFit(4035, "tih")).toBe("****");
    ui.hideBalance = false;
  });

  it("runs a queued foreground payment before background work", async () => {
    const ui = useUiStore();
    const order = [];

    await ui.lockMutex();
    const background = ui
      .lockMutex("background")
      .then(() => order.push("background"));

    ui.beginForegroundPayment();
    const foreground = ui
      .lockMutex("foreground")
      .then(() => order.push("foreground"));

    ui.unlockMutex();
    await foreground;

    expect(order).toEqual(["foreground"]);

    ui.unlockMutex();
    ui.endForegroundPayment();
    await background;

    expect(order).toEqual(["foreground", "background"]);
    ui.unlockMutex();
  });

  it("keeps background work out of the gap between foreground mutex sections", async () => {
    const ui = useUiStore();
    const order = [];

    ui.beginForegroundPayment();
    await ui.lockMutex("foreground");
    const background = ui
      .lockMutex("background")
      .then(() => order.push("background"));

    ui.unlockMutex();
    await Promise.resolve();
    expect(order).toEqual([]);
    expect(ui.globalMutexLock).toBe(false);

    await ui.lockMutex("foreground");
    order.push("foreground");
    ui.unlockMutex();
    ui.endForegroundPayment();
    await background;

    expect(order).toEqual(["foreground", "background"]);
    ui.unlockMutex();
  });
});
