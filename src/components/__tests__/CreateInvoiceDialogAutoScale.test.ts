import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSettingsStore } from "src/stores/settings";
import { usePriceStore } from "src/stores/price";

let C: any;

beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  C = (await import("../CreateInvoiceDialog.vue")).default;
});

const url = "https://mine.example";

function ctx(over: Record<string, unknown> = {}) {
  const c: any = {
    isHashuBuy: true,
    activeMintUrl: url,
    buyEpoch: null,
    buyFitUnit: null,
    buySliderRange: { min: 1024, max: 9980768 },
    buyLimits: { min: 1024, max: null },
    invoiceData: { amount: 0 },
    ...over,
  };
  return c;
}

describe("CreateInvoiceDialog auto scale (buy screen)", () => {
  beforeEach(() => {
    const s = useSettingsStore();
    s.hashuDisplayUnit = "TiH";
    s.hashuAutoScaleUnit = true;
  });

  it("fits the for-sale amount itself, not the wallet balance", () => {
    usePriceStore().hashuStock[url] = { availableTih: 9980768 } as any;
    expect(C.computed.hashuSupplyText.call(ctx())).toMatch(
      /^9\.5\d* EiH for sale$/
    );
    useSettingsStore().hashuAutoScaleUnit = false;
    expect(C.computed.hashuSupplyText.call(ctx())).toMatch(/TiH for sale$/);
  });

  it("types in the unit fitting the minimum until the slider moves", () => {
    expect(C.computed.hashuDisplay.call(ctx())).toEqual({
      factor: 1024,
      label: "PiH",
    });
    const c = ctx();
    C.methods.setBuyAmount.call(c, 3 * 1024 ** 2);
    expect(c.invoiceData.amount).toBe(3 * 1024 ** 2);
    expect(c.buyFitUnit).toBe("EiH");
    expect(C.computed.hashuDisplay.call(c).label).toBe("EiH");
  });

  it("keeps the chosen unit with auto scale off", () => {
    useSettingsStore().hashuAutoScaleUnit = false;
    expect(C.computed.hashuDisplay.call(ctx())).toBeNull();
    useSettingsStore().hashuDisplayUnit = "PiH";
    expect(C.computed.hashuDisplay.call(ctx()).label).toBe("PiH");
  });

  it("is off away from Hashu buys", () => {
    expect(C.computed.hashuDisplay.call(ctx({ isHashuBuy: false }))).toBeNull();
  });
});
