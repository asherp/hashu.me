import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const am = vi.hoisted(() => ({
  on: {} as Record<string, boolean>,
  setOn: vi.fn(),
  canAutoMine: vi.fn(),
}));

vi.mock("src/stores/autoMine", () => ({
  canAutoMine: am.canAutoMine,
  useAutoMineStore: () => ({
    isOn: (url: string) => am.on[url] === true,
    setOn: am.setOn,
  }),
}));

let C: any;

beforeAll(async () => {
  (globalThis as any).windowMixin = {};
  C = (await import("../CreateInvoiceDialog.vue")).default;
});

const mine = { url: "https://mint.hashu.io" };

function ctx(over: Record<string, unknown> = {}) {
  return {
    isHashuBuy: true,
    showAmountInput: true,
    activeMintUrl: mine.url,
    mints: [mine],
    ...over,
  };
}

describe("CreateInvoiceDialog Auto mine toggle", () => {
  beforeEach(() => {
    am.on = {};
    am.setOn.mockReset();
    am.canAutoMine.mockReset().mockReturnValue(true);
  });

  it("shows on a Hashu buy at a mine that redeems to pools", () => {
    expect(C.computed.showAutoMineToggle.call(ctx())).toBe(true);
    expect(am.canAutoMine).toHaveBeenCalledWith(mine);
  });

  it("hides on sat mints, mines without redemption, and off the amount step", () => {
    expect(C.computed.showAutoMineToggle.call(ctx({ isHashuBuy: false }))).toBe(
      false
    );
    expect(
      C.computed.showAutoMineToggle.call(ctx({ showAmountInput: false }))
    ).toBe(false);
    expect(C.computed.showAutoMineToggle.call(ctx({ mints: [] }))).toBe(false);
    am.canAutoMine.mockReturnValue(false);
    expect(C.computed.showAutoMineToggle.call(ctx())).toBe(false);
  });

  it("reflects and sets the mine's own switch", async () => {
    expect(C.computed.autoMineOn.call(ctx())).toBe(false);
    am.on[mine.url] = true;
    expect(C.computed.autoMineOn.call(ctx())).toBe(true);
    await C.methods.setAutoMine.call(ctx(), false);
    expect(am.setOn).toHaveBeenCalledWith(mine.url, false);
  });
});
