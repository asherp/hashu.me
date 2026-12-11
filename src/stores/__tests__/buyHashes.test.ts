import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";

const satKeys = { id: "satks", unit: "sat", keys: { 1: "02aa" } };
const wallet = {
  mintWallet: vi.fn(async (url: string, unit: string) => ({
    url,
    unit,
    keysetId: unit + "ks",
    keyChain: {
      getKeyset: () => ({
        toMintKeys: () => (unit === "sat" && noSatKeys ? null : satKeys),
      }),
    },
  })),
  requestMintBolt11: vi.fn(),
  meltQuote: vi.fn(),
  melt: vi.fn(async () => {}),
  checkInvoiceBolt11: vi.fn(async () => {}),
  send: vi.fn(async () => ({ keepProofs: [], sendProofs: split })),
  invoiceHistory: [] as any[],
};
let held = [{ amount: 32768 }, { amount: 8192 }, { amount: 1024 }]; // 41,984 msat
let satProofs: any[] = [];
let split: any[] = [];
let noSatKeys = false;
// Pays sat and msat invoices, like mint.hashpool.dev
const poolInfo = {
  nuts: {
    5: {
      methods: [
        { method: "bolt11", unit: "sat" },
        { method: "bolt11", unit: "msat" },
      ],
    },
  },
};
let poolMint: any = { url: "https://pool", info: poolInfo };

const proofs = {
  setReserved: vi.fn(async () => {}),
  addProofs: vi.fn(async () => {}),
  removeProofs: vi.fn(async () => {}),
};
const epochs = {
  outputsFor: vi.fn(async (_k: any, amount: number) => ({
    outputs: [{ blindedMessage: { amount, id: "satks", B_: "02bb" } }],
  })),
  toProofs: vi.fn(() => [{ id: "satks", amount: 7, secret: "new", C: "c" }]),
};

vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
vi.mock("src/stores/proofs", () => ({ useProofsStore: () => proofs }));
vi.mock("src/stores/epochs", () => ({ useEpochsStore: () => epochs }));
vi.mock("src/stores/mints", () => ({
  useMintsStore: () => ({
    mints: [poolMint, { url: "https://hashu" }],
    mintUnitProofs: (_m: any, unit: string) =>
      unit === "sat" ? satProofs : held,
  }),
}));
// Invoices "lnbc-<tih>" carry a route hint costing `hintFee` msat.
let hintFee = 0;
vi.mock("light-bolt11-decoder", () => ({
  decode: (req: string) => ({
    paymentRequest: req,
    sections: hintFee
      ? [
          { name: "amount", value: "6000" },
          {
            name: "route_hint",
            value: [{ fee_base_msat: hintFee, fee_proportional_millionths: 0 }],
          },
        ]
      : [],
  }),
}));
const priceState = reactive({
  hashuPrices: { "https://hashu": { msatPerPih: 600 } },
  hashuSatMints: {} as Record<string, string[]>,
  hashuSatsHeld: {} as Record<string, boolean>,
  fetchHashuPrice: vi.fn(),
});
vi.mock("src/stores/price", () => ({ usePriceStore: () => priceState }));
const receive = {
  receiveData: { tokensBase64: "" },
  showReceiveTokens: false,
  receiveToken: vi.fn(async () => {}),
};
vi.mock("src/stores/receiveTokensStore", () => ({
  useReceiveTokensStore: () => receive,
}));

import { useBuyHashesStore } from "src/stores/buyHashes";
import { invoiceSats } from "src/js/hashu";

describe("buy hashes store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    held = [{ amount: 32768 }, { amount: 8192 }, { amount: 1024 }];
    satProofs = [];
    split = [{ id: "msatks", amount: 7000, secret: "s1", C: "c1" }];
    noSatKeys = false;
    hintFee = 0;
    poolMint = { url: "https://pool", info: poolInfo };
    priceState.hashuSatMints = {};
    priceState.hashuSatsHeld = {};
    receive.showReceiveTokens = false;
    receive.receiveToken.mockImplementation(async () => {});
    wallet.invoiceHistory = [];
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
      expect.objectContaining({ url: "https://pool", unit: "msat" }),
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
    expect(s.error).toBe(
      "pool couldn't pay the Hashu mine's invoice: its Lightning node found no route to the Hashu mine (pool said: route not found). Nothing was spent: your sats are still at pool."
    );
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

  // mint.hashpool.dev 2026-12-09: msat melts reserve 2% (120 msat on a
  // 6 sat invoice), sat melts at least 4 sat; the invoice's hint costs
  // 1,001 msat.
  function hashpoolQuotes() {
    hintFee = 1001;
    wallet.meltQuote.mockImplementation(async (w: any) =>
      w.unit === "msat"
        ? { quote: "m-msat", amount: 6000, fee_reserve: 120 }
        : { quote: "m-sat", amount: 6, fee_reserve: 4 }
    );
  }

  it("pays from whole sats when msat can't cover the invoice's fee", async () => {
    hashpoolQuotes();
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 5;
    expect(await s.quote()).toBe(true);
    expect(s.meltUnit).toBe("sat");
    expect(s.meltQuote?.quote).toBe("m-sat");
    expect(s.convertSats).toBe(10);
    expect(s.quotedTotalSats).toBe(10);
  });

  it("counts whole sats already held before converting msat", async () => {
    hashpoolQuotes();
    satProofs = [{ amount: 4 }];
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 5;
    expect(await s.quote()).toBe(true);
    expect(s.convertSats).toBe(6);
  });

  it("shrinks the buy when the sat reserve doesn't fit", async () => {
    hashpoolQuotes();
    held = [{ amount: 9000 }]; // 9 whole sats
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 9;
    // 6 + 4 > 9 on every try: the quotes don't shrink in this mock
    expect(await s.quote()).toBe(false);
    expect(s.error).toMatch(/fee reserve/);
    expect(wallet.requestMintBolt11).toHaveBeenCalledTimes(5);
  });

  it("refuses when the mine can't pay from sat either", async () => {
    hashpoolQuotes();
    poolMint = { url: "https://pool", info: { nuts: {} } };
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 5;
    expect(await s.quote()).toBe(false);
    expect(s.error).toMatch(/reserves too little .* \(1001 msat\)/);
  });

  it("refuses when the sat reserve is too small as well", async () => {
    hashpoolQuotes();
    hintFee = 5000;
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 5;
    expect(await s.quote()).toBe(false);
    expect(s.error).toMatch(/\(5000 msat\)/);
  });

  it("keeps paying from msat when its reserve covers the fee", async () => {
    hintFee = 100;
    wallet.meltQuote.mockResolvedValue({
      quote: "m-msat",
      amount: 6000,
      fee_reserve: 120,
    });
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 5;
    expect(await s.quote()).toBe(true);
    expect(s.meltUnit).toBe("msat");
    expect(s.convertSats).toBe(0);
  });

  describe("turning msat into whole sats", () => {
    const fetchMock = vi.fn();
    beforeEach(() => {
      fetchMock.mockReset();
      vi.stubGlobal("fetch", fetchMock);
    });

    it("swaps exactly the msat needed, then pays from sat", async () => {
      hashpoolQuotes();
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ signatures: [{ id: "satks", amount: 10 }] }),
      });
      poolMint.url = "https://pool/";
      const s = useBuyHashesStore();
      s.open("https://pool/", "msat", "https://hashu");
      s.budgetSats = 5;
      expect(await s.quote(), s.error).toBe(true);
      expect(await s.pay()).toBe(true);
      expect(wallet.send).toHaveBeenCalledWith(held, expect.anything(), 10000);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://pool/v1/swap");
      const body = JSON.parse(init.body);
      expect(body.inputs).toEqual([
        { id: "msatks", amount: 7000, secret: "s1", C: "c1" },
      ]);
      expect(body.outputs[0].amount).toBe(10);
      expect(proofs.addProofs).toHaveBeenCalled();
      expect(proofs.removeProofs).toHaveBeenCalledWith(split);
      expect(wallet.melt).toHaveBeenCalledWith(
        satProofs,
        expect.objectContaining({ quote: "m-sat" }),
        expect.objectContaining({ unit: "sat" }),
        true
      );
      expect(s.convertSats).toBe(0);
      expect(s.stage).toBe("done");
    });

    it("passes a witness along", async () => {
      hashpoolQuotes();
      split = [{ id: "k", amount: 10000, secret: "s", C: "c", witness: "w" }];
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ signatures: [] }),
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      s.budgetSats = 5;
      await s.quote();
      await s.toWholeSats(10);
      expect(
        JSON.parse(fetchMock.mock.calls[0][1].body).inputs[0].witness
      ).toBe("w");
    });

    it("gives the msat back when the mine refuses the swap", async () => {
      hashpoolQuotes();
      fetchMock.mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ detail: "Units mismatch", code: 11005 }),
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      s.budgetSats = 5;
      await s.quote();
      expect(await s.pay()).toBe(false);
      expect(proofs.setReserved).toHaveBeenCalledWith(split, false);
      expect(wallet.melt).not.toHaveBeenCalled();
      expect(s.stage).toBe("quoted");
      expect(s.error).toBe(
        "pool couldn't turn msat into the whole sats this payment needs (Units mismatch). Nothing was spent."
      );
    });

    it("says HTTP status when the refusal has no detail", async () => {
      hashpoolQuotes();
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new Error("not json");
        },
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      await expect(s.toWholeSats(1)).rejects.toThrow("HTTP 502");
    });

    it("unreserves when the swap never got an answer", async () => {
      hashpoolQuotes();
      fetchMock.mockRejectedValue(new Error("offline"));
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      await expect(s.toWholeSats(1)).rejects.toThrow("offline");
      expect(proofs.setReserved).toHaveBeenCalledWith(split, false);
    });

    it("stops without sat keys or with too many outputs", async () => {
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      noSatKeys = true;
      await expect(s.toWholeSats(1)).rejects.toThrow("no sat keys");
      noSatKeys = false;
      epochs.outputsFor.mockResolvedValueOnce({
        outputs: new Array(1001).fill({ blindedMessage: { amount: 1 } }),
      });
      await expect(s.toWholeSats(1)).rejects.toThrow("too many outputs");
      expect(fetchMock).not.toHaveBeenCalled();
      poolMint = { url: "elsewhere" };
      await expect(s.toWholeSats(1)).rejects.toThrow("mine not found");
    });
  });

  it("doesn't offer to pay again while the mine is still sending", async () => {
    wallet.meltQuote.mockResolvedValue({
      quote: "melt1",
      amount: 30000,
      fee_reserve: 1000,
    });
    wallet.melt.mockImplementationOnce(async () => {
      wallet.invoiceHistory = [{ quote: "melt1", status: "pending" }];
      throw new Error("timeout");
    });
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    await s.quote();
    expect(await s.pay()).toBe(true);
    expect(s.stage).toBe("done");
    expect(s.error).toMatch(/^pool is still sending the payment/);
  });

  it("shows the error when a quote can't be had", async () => {
    wallet.requestMintBolt11.mockRejectedValueOnce(new Error("paused"));
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    expect(await s.quote()).toBe(false);
    expect(s.error).toBe("paused");
  });

  it("pays nothing before a quote, or when the source mine is gone", async () => {
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    expect(await s.pay()).toBe(false);
    s.stage = "quoted";
    s.meltQuote = { quote: "x", amount: 1, fee_reserve: 0 } as any;
    s.fromUrl = "https://gone";
    expect(await s.pay()).toBe(false);
    expect(wallet.melt).not.toHaveBeenCalled();
  });

  it("says the hashes come later when the mine is slow to see the payment", async () => {
    vi.useFakeTimers();
    try {
      wallet.meltQuote.mockResolvedValue({
        quote: "melt1",
        amount: 30000,
        fee_reserve: 1000,
      });
      wallet.checkInvoiceBolt11.mockRejectedValue(new Error("not paid"));
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      await s.quote();
      const paid = s.pay();
      await vi.runAllTimersAsync();
      expect(await paid).toBe(true);
      expect(wallet.checkInvoiceBolt11).toHaveBeenCalledTimes(10);
      expect(s.stage).toBe("done");
      expect(s.error).toMatch(/^Paid\./);
    } finally {
      vi.useRealTimers();
      wallet.checkInvoiceBolt11.mockReset();
      wallet.checkInvoiceBolt11.mockResolvedValue(undefined);
    }
  });

  it("waits for the Hashu mine's price", async () => {
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://unpriced");
    expect(await s.quote()).toBe(false);
    expect(s.error).toMatch(/price isn't known/);
  });

  it("Max goes through: Spend drops to what fits beside the reserve", async () => {
    // Asher 12-10: 57.819 sat at Hashpool, Max = 57. The mine's invoice
    // can come a sat above the wallet's estimate (its price isn't a round
    // 600), and the sat reserve is 4: two tries weren't enough.
    hintFee = 1001;
    held = [{ amount: 57819 }];
    wallet.meltQuote.mockImplementation(async (w: any, req: string) => {
      const tih = Number(req.split("-")[1]);
      // The price moved between the first and second quote: +1 sat.
      const invoice =
        invoiceSats(tih, 600) +
        (wallet.requestMintBolt11.mock.calls.length >= 2 ? 1 : 0);
      return w.unit === "msat"
        ? { quote: "m-msat", amount: invoice * 1000, fee_reserve: 120 }
        : { quote: "m-sat", amount: invoice, fee_reserve: 4 };
    });
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    expect(s.budgetSats).toBe(57);
    expect(await s.quote(), s.error).toBe(true);
    expect(s.quotedTotalSats).toBeLessThanOrEqual(57);
    expect(s.budgetSats).toBeLessThan(57);
    expect(s.convertSats).toBe(s.quotedTotalSats);
    // 61 > 57, then 53 + 1 + 4 = 58 > 57 (where two tries gave up), then 57
    expect(wallet.requestMintBolt11).toHaveBeenCalledTimes(3);
    expect(s.budgetSats).toBe(52);
  });

  it("leaves Spend alone when the first quote fits", async () => {
    wallet.meltQuote.mockResolvedValue({
      quote: "melt1",
      amount: 5000,
      fee_reserve: 1000,
    });
    const s = useBuyHashesStore();
    s.open("https://pool", "msat", "https://hashu");
    s.budgetSats = 5;
    expect(await s.quote()).toBe(true);
    expect(s.budgetSats).toBe(5);
  });

  describe("sending ecash to a mine that holds it", () => {
    const fetchMock = vi.fn();
    const answer = (status: number, body: any) => ({
      ok: status < 400,
      status,
      json: async () => body,
    });
    // Quotes: the invoice's sats, no fee.
    const quoted = (init: any) => {
      const tih = JSON.parse(init.body).amount_tih;
      return answer(200, {
        quote: `sq-${tih}`,
        amount_tih: tih,
        amount_sats: invoiceSats(tih, 600),
        held: true,
      });
    };
    beforeEach(() => {
      fetchMock.mockReset();
      vi.stubGlobal("fetch", fetchMock);
      priceState.hashuSatMints = { "https://hashu": ["https://pool/"] };
      priceState.hashuSatsHeld = { "https://hashu": true };
      satProofs = [{ id: "satks", amount: 64, secret: "a", C: "c" }];
      split = [{ id: "satks", amount: 20, secret: "b", C: "c", witness: "w" }];
    });

    it("only when the mine takes this mint's sats and holds them", () => {
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      expect(s.sendsEcash).toBe(true);
      priceState.hashuSatsHeld = { "https://hashu": false };
      expect(s.sendsEcash).toBe(false);
      priceState.hashuSatsHeld = { "https://hashu": true };
      priceState.hashuSatMints = { "https://hashu": ["https://other"] };
      expect(s.sendsEcash).toBe(false);
      priceState.hashuSatMints = {};
      expect(s.sendsEcash).toBe(false);
    });

    it("quotes the exact sats, sends them, and receives the TiH", async () => {
      fetchMock.mockImplementation(async (url: string, init: any) => {
        if (url.endsWith("/quote")) return quoted(init);
        if (url.endsWith("/pay"))
          return answer(200, { token: "cashuBtih", amount_tih: 1 });
        throw new Error(url);
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 20;
      expect(await s.quote(), s.error).toBe(true);
      expect(wallet.requestMintBolt11).not.toHaveBeenCalled();
      expect(wallet.meltQuote).not.toHaveBeenCalled();
      expect(fetchMock.mock.calls[0][0]).toBe(
        "https://hashu/checkout/api/sats/quote"
      );
      expect(s.ecash?.amount_sats).toBe(invoiceSats(s.tih, 600));
      expect(s.quotedTotalSats).toBe(s.ecash?.amount_sats);
      expect(s.convertSats).toBe(0);
      expect(await s.pay()).toBe(true);
      expect(wallet.send).toHaveBeenCalledWith(
        satProofs,
        expect.objectContaining({ unit: "sat" }),
        s.ecash?.amount_sats
      );
      const [url, init] = fetchMock.mock.calls[1];
      expect(url).toBe("https://hashu/checkout/api/sats/pay");
      const body = JSON.parse(init.body);
      expect(body.quote).toBe(s.ecash?.quote);
      expect(body.mint).toBe("https://pool");
      expect(body.proofs).toEqual([
        { id: "satks", amount: 20, secret: "b", C: "c", witness: "w" },
      ]);
      expect(proofs.removeProofs).toHaveBeenCalledWith(split);
      expect(receive.receiveToken).toHaveBeenCalledWith("cashuBtih");
      expect(wallet.melt).not.toHaveBeenCalled();
      expect(s.stage).toBe("done");
    });

    it("shrinks the buy to the sats held, and turns msat into sats", async () => {
      // 41,984 msat held, no whole sats: at most 41 sat.
      satProofs = [];
      let first = true;
      fetchMock.mockImplementation(async (url: string, init: any) => {
        if (url.endsWith("/quote")) {
          if (first) {
            first = false;
            return answer(200, { quote: "big", amount_sats: 45 });
          }
          return quoted(init);
        }
        if (url.endsWith("/v1/swap"))
          return answer(200, { signatures: [{ id: "satks", amount: 1 }] });
        return answer(200, { token: "t" });
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "msat", "https://hashu");
      expect(await s.quote(), s.error).toBe(true);
      expect(s.ecash?.quote).not.toBe("big");
      expect(s.ecash!.amount_sats).toBeLessThanOrEqual(41);
      expect(s.convertSats).toBe(s.ecash?.amount_sats);
      expect(await s.pay()).toBe(true);
      expect(wallet.send).toHaveBeenCalledWith(
        held,
        expect.objectContaining({ unit: "msat" }),
        s.ecash!.amount_sats * 1000
      );
    });

    it("refuses what it can't quote", async () => {
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 0;
      expect(await s.quote()).toBe(false);
      expect(s.error).toContain("1 PiH");
      s.budgetSats = 20;
      fetchMock.mockResolvedValueOnce(answer(400, { error: "no sats here" }));
      expect(await s.quote()).toBe(false);
      expect(s.error).toBe("no sats here");
      fetchMock.mockResolvedValueOnce(answer(500, {}));
      expect(await s.quote()).toBe(false);
      expect(s.error).toBe("HTTP 500");
      fetchMock.mockResolvedValueOnce(answer(200, { amount_sats: 0 }));
      expect(await s.quote()).toBe(false);
      expect(s.error).toContain("no price");
      // One sat over what's held, every time.
      fetchMock.mockResolvedValue(answer(200, { quote: "q", amount_sats: 65 }));
      expect(await s.quote()).toBe(false);
      expect(s.error).toBe("Not enough sats for that.");
    });

    it("gives the sats back when the mine refuses them", async () => {
      fetchMock.mockImplementation(async (url: string, init: any) =>
        url.endsWith("/quote")
          ? quoted(init)
          : answer(400, { error: "too few. Nothing was spent" })
      );
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 20;
      await s.quote();
      expect(await s.pay()).toBe(false);
      expect(proofs.setReserved).toHaveBeenLastCalledWith(split, false);
      expect(s.stage).toBe("quoted");
      expect(s.error).toContain("Nothing was spent");
    });

    it("keeps them reserved when the mine may have taken them", async () => {
      fetchMock.mockImplementation(async (url: string, init: any) =>
        url.endsWith("/quote")
          ? quoted(init)
          : answer(502, { error: "took the sats but minting failed" })
      );
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 20;
      await s.quote();
      expect(await s.pay()).toBe(false);
      expect(proofs.setReserved).toHaveBeenLastCalledWith(split, true);
      expect(s.stage).toBe("done");
    });

    it("asks again for a lost answer and still gets the TiH", async () => {
      fetchMock.mockImplementation(async (url: string, init: any) => {
        if (url.endsWith("/quote")) return quoted(init);
        if (url.endsWith("/pay")) throw new Error("network");
        return answer(200, { state: "paid", token: "again" });
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 20;
      await s.quote();
      receive.receiveToken.mockRejectedValueOnce(new Error("offline"));
      expect(await s.pay()).toBe(true);
      expect(fetchMock.mock.calls[2][0]).toContain("/checkout/api/sats/quote/");
      expect(receive.showReceiveTokens).toBe(true);
      expect(receive.receiveData.tokensBase64).toBe("again");
    });

    it("stops when nothing comes back at all", async () => {
      fetchMock.mockImplementation(async (url: string, init: any) => {
        if (url.endsWith("/quote")) return quoted(init);
        throw new Error("network");
      });
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 20;
      await s.quote();
      expect(await s.pay()).toBe(false);
      expect(s.error).toBe("no answer");
      expect(s.stage).toBe("done");
    });

    it("says so when the sats can't be split off or converted", async () => {
      fetchMock.mockImplementation(async (url: string, init: any) =>
        quoted(init)
      );
      const s = useBuyHashesStore();
      s.open("https://pool", "sat", "https://hashu");
      s.budgetSats = 20;
      await s.quote();
      wallet.send.mockRejectedValueOnce(new Error("mint down"));
      expect(await s.pay()).toBe(false);
      expect(s.error).toContain("couldn't split off");
      expect(s.stage).toBe("quoted");
      // msat source whose conversion fails
      satProofs = [];
      s.open("https://pool", "msat", "https://hashu");
      s.budgetSats = 20;
      await s.quote();
      noSatKeys = true;
      expect(await s.pay()).toBe(false);
      expect(s.error).toContain("whole sats");
      // No quote, or the mint gone: nothing.
      s.reset();
      expect(await s.payEcash()).toBe(false);
    });
  });
});
