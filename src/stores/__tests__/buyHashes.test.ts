import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const wallet = {
  mintWallet: vi.fn(async (url: string, unit: string) => ({ url, unit })),
  requestMintBolt11: vi.fn(),
  meltQuote: vi.fn(),
  melt: vi.fn(async () => {}),
  checkInvoiceBolt11: vi.fn(async () => {}),
};
let held = [{ amount: 32768 }, { amount: 8192 }, { amount: 1024 }]; // 41,984 msat

vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
vi.mock("src/stores/mints", () => ({
  useMintsStore: () => ({
    mints: [{ url: "https://pool" }, { url: "https://hashu" }],
    mintUnitProofs: () => held,
  }),
}));
vi.mock("src/stores/price", () => ({
  usePriceStore: () => ({
    hashuPrices: { "https://hashu": { msatPerPih: 600 } },
    fetchHashuPrice: vi.fn(),
  }),
}));

import { useBuyHashesStore } from "src/stores/buyHashes";
import { invoiceSats } from "src/js/hashu";

describe("buy hashes store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    held = [{ amount: 32768 }, { amount: 8192 }, { amount: 1024 }];
    wallet.requestMintBolt11.mockImplementation(async (tih: number) => ({
      quote: `mq-${tih}`,
      request: `lnbc-${tih}`,
    }));
  });

  it("quotes within the msat balance, fee reserve included", async () => {
    // invoice is the TiH price in sats; reserve 2 sat
    wallet.meltQuote.mockImplementation(async (_w: any, req: string) => {
      const tih = Number(req.split("-")[1]);
      return {
        quote: "melt1",
        amount: invoiceSats(tih, 600) * 1000,
        fee_reserve: 2000,
      };
    });
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    expect(s.budgetSats).toBe(41);
    expect(await s.quote()).toBe(true);
    // 41 sat didn't fit with the 2 sat reserve; the retry spent 39
    expect(wallet.requestMintBolt11).toHaveBeenCalledTimes(2);
    expect(s.stage).toBe("quoted");
    expect(invoiceSats(s.tih, 600)).toBeLessThanOrEqual(39);
    expect(s.quotedTotalSats).toBeLessThanOrEqual(41);
  });

  it("pays from the source mine, then mints the vouchers", async () => {
    wallet.meltQuote.mockResolvedValue({
      quote: "melt1",
      amount: 30000,
      fee_reserve: 1000,
    });
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    await s.quote();
    expect(await s.pay()).toBe(true);
    expect(wallet.melt).toHaveBeenCalledWith(
      held,
      expect.objectContaining({ quote: "melt1" }),
      { url: "https://pool", unit: "msat" },
      true
    );
    expect(wallet.checkInvoiceBolt11).toHaveBeenCalledWith(s.mintQuote, false);
    expect(s.stage).toBe("done");
    expect(s.error).toBe("");
  });

  it("goes back to the quote when the payment fails", async () => {
    wallet.meltQuote.mockResolvedValue({
      quote: "melt1",
      amount: 30000,
      fee_reserve: 1000,
    });
    wallet.melt.mockRejectedValueOnce(new Error("route not found"));
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    await s.quote();
    expect(await s.pay()).toBe(false);
    expect(s.stage).toBe("quoted");
    expect(s.error).toBe("route not found");
    expect(wallet.checkInvoiceBolt11).not.toHaveBeenCalled();
  });

  it("says so when the budget is under 1 PiH", async () => {
    held = [{ amount: 0 }];
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 0;
    expect(await s.quote()).toBe(false);
    expect(s.error).toMatch(/minimum/);
  });
});
