import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bip21Address,
  hashuOnchainMethod,
  isPendingHashuOnchain,
  networkLabel,
  normalizeHashuOnchainQuote,
  useHashuOnchainStore,
} from "src/stores/hashuOnchain";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { useMintsStore } from "src/stores/mints";
import { PaymentMethod } from "src/stores/walletTypes";

vi.mock("src/js/notify", () => ({
  notifyApiError: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
  notifyWarning: vi.fn(),
  notify: vi.fn(),
}));

const { addProofs } = vi.hoisted(() => ({ addProofs: vi.fn(async () => {}) }));
vi.mock("src/stores/proofs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("src/stores/proofs")>();
  return { ...actual, useProofsStore: () => ({ addProofs }) };
});

vi.mock("src/stores/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("src/stores/ui")>();
  return {
    ...actual,
    useUiStore: () => ({
      lockMutex: vi.fn(async () => {}),
      unlockMutex: vi.fn(),
      vibrate: vi.fn(),
      formatCurrency: (a: number, u: string) => `${a} ${u}`,
    }),
  };
});

const MINT = "https://mint.example";
const QUOTE = {
  quote: "q1",
  request: "bitcoin:tb1qaddr?amount=0.0001",
  amount: 10240,
  unit: "tih",
  state: "UNPAID",
  expiry: 2_000_000_000,
  address: "tb1qaddr",
  amount_sats: 10000,
  amount_btc: "0.00010000",
  amount_tih: 10240,
  confirmations: 1,
  network: "testnet4",
};

function mockFetch(responses: Array<Record<string, any>>) {
  const calls: Array<{ url: string; init: any }> = [];
  const fn = vi.fn(async (url: string, init: any) => {
    calls.push({ url, init });
    const body = responses.shift() ?? {};
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => body,
    } as any;
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

function fakeMintWallet(nut20 = true) {
  return {
    unit: "tih",
    keysetId: "ks",
    mint: { mintUrl: MINT },
    loadMint: vi.fn(async () => {}),
    getMintInfo: () => ({ isSupported: () => ({ supported: nut20 }) }),
    mintProofs: vi.fn(async () => [
      { id: "ks", amount: 8192, secret: "s1", C: "02aa" },
      { id: "ks", amount: 2048, secret: "s2", C: "02bb" },
    ]),
  };
}

function fakeWalletStore(mintWallet: any) {
  const store: any = {
    invoiceHistory: [] as any[],
    invoiceData: {},
    addPaymentHistory: vi.fn(async (invoice: any) => {
      store.invoiceHistory.push(invoice);
    }),
    setInvoicePaid: vi.fn(async (quote: string) => {
      const i = store.invoiceHistory.find((x: any) => x.quote === quote);
      if (i) i.status = "paid";
    }),
    mintWallet: vi.fn(async () => mintWallet),
    retryOnceOnRecoverableError: async (_k: string, op: () => any) => op(),
    syncPaymentHistoryCache: vi.fn(),
  };
  return store;
}

describe("Hashu on-chain helpers", () => {
  it("reads the address out of a BIP-21 request", () => {
    expect(bip21Address("bitcoin:tb1qx?amount=0.1")).toBe("tb1qx");
    expect(bip21Address("bitcoin:bc1qy")).toBe("bc1qy");
  });

  it("names networks", () => {
    expect(networkLabel("testnet4")).toBe("Testnet4");
    expect(networkLabel("bitcoin")).toBe("Bitcoin");
  });

  it("normalizes the mint's quote", () => {
    const q = normalizeHashuOnchainQuote({
      ...QUOTE,
      state: "paid",
      address: undefined,
    });
    expect(q.state).toBe("PAID");
    expect(q.address).toBe("tb1qaddr");
    expect(q.amount).toBe(10240);
  });

  it("reads the state from amount_paid/amount_issued (cdk 0.18)", () => {
    const { state: _, ...noState } = QUOTE;
    const at = (paid: number, issued: number) =>
      normalizeHashuOnchainQuote({
        ...noState,
        amount_paid: paid,
        amount_issued: issued,
      }).state;
    expect(at(0, 0)).toBe("UNPAID");
    expect(at(10240, 0)).toBe("PAID");
    expect(at(10240, 10240)).toBe("ISSUED");
    expect(normalizeHashuOnchainQuote(noState).state).toBe("UNPAID");
  });

  it("uses the mine's rail name: btc, or onchain on older mines", () => {
    const mints = useMintsStore();
    const withMethods = (methods: string[]) => {
      mints.mints = [
        {
          url: MINT,
          keysets: [],
          info: {
            nuts: { 4: { methods: methods.map((method) => ({ method })) } },
          },
        } as any,
      ];
    };
    withMethods(["bolt11", "onchain"]);
    expect(hashuOnchainMethod(MINT)).toBe("onchain");
    withMethods(["bolt11", "btc"]);
    expect(hashuOnchainMethod(MINT)).toBe("btc");
    withMethods(["bolt11"]);
    expect(hashuOnchainMethod(MINT)).toBe("btc");
    mints.mints = [];
    expect(hashuOnchainMethod(MINT)).toBe("btc");
  });

  it("keeps checking pending orders for two weeks only", () => {
    const base = {
      type: PaymentMethod.HashuOnchain,
      status: "pending",
      amount: 1024,
    } as any;
    const now = Date.parse("2026-11-29T12:00:00Z");
    expect(
      isPendingHashuOnchain({ ...base, date: "2026-11-28 12:00:00" }, now)
    ).toBe(true);
    expect(
      isPendingHashuOnchain({ ...base, date: "2026-11-01 12:00:00" }, now)
    ).toBe(false);
    expect(
      isPendingHashuOnchain(
        { ...base, status: "paid", date: "2026-11-28 12:00:00" },
        now
      )
    ).toBe(false);
  });
});

describe("useHashuOnchainStore", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });
  afterEach(() => {
    useHashuOnchainStore().stop();
    vi.unstubAllGlobals();
  });

  it("asks for a fixed TiH amount and saves the order before returning", async () => {
    const calls = mockFetch([QUOTE]);
    const mw = fakeMintWallet();
    const ws = fakeWalletStore(mw);
    const invoice = await useHashuOnchainStore().requestQuote(
      ws,
      mw as any,
      10240
    );

    expect(calls[0].url).toBe(`${MINT}/v1/mint/quote/btc`);
    expect(calls[0].init.method).toBe("POST");
    const body = JSON.parse(calls[0].init.body);
    expect(body.amount).toBe(10240);
    expect(body.unit).toBe("tih");
    expect(body.pubkey).toMatch(/^0[23][0-9a-f]{64}$/);

    expect(ws.addPaymentHistory).toHaveBeenCalledTimes(1);
    expect(invoice.type).toBe(PaymentMethod.HashuOnchain);
    expect(invoice.amount).toBe(10240);
    expect(invoice.privKey).toBeTruthy();
    expect(invoice.request).toBe(QUOTE.request);
    expect(ws.invoiceHistory).toHaveLength(1);
    expect(ws.invoiceData.quote).toBe("q1");
  });

  it("sends no pubkey when the mint lacks NUT-20", async () => {
    const calls = mockFetch([QUOTE]);
    const mw = fakeMintWallet(false);
    const ws = fakeWalletStore(mw);
    const invoice = await useHashuOnchainStore().requestQuote(
      ws,
      mw as any,
      10240
    );
    expect(JSON.parse(calls[0].init.body).pubkey).toBeUndefined();
    expect(invoice.privKey).toBeUndefined();
  });

  it("leaves an unpaid order pending", async () => {
    mockFetch([QUOTE, { ...QUOTE }]);
    const mw = fakeMintWallet();
    const ws = fakeWalletStore(mw);
    const store = useHashuOnchainStore();
    await store.requestQuote(ws, mw as any, 10240);
    expect(await store.check(ws, "q1")).toBe("unpaid");
    expect(mw.mintProofs).not.toHaveBeenCalled();
    expect(ws.invoiceHistory[0].status).toBe("pending");
  });

  it("mints the vouchers once the mint says paid", async () => {
    const calls = mockFetch([QUOTE, { ...QUOTE, state: "PAID" }]);
    const mw = fakeMintWallet();
    const ws = fakeWalletStore(mw);
    const mints = useMintsStore();
    mints.mints = [{ url: MINT, keysets: [] } as any];
    vi.spyOn(mints, "mintUnitProofs").mockReturnValue([]);
    const store = useHashuOnchainStore();
    await store.requestQuote(ws, mw as any, 10240);
    expect(await store.check(ws, "q1")).toBe("minted");

    expect(calls[1].url).toBe(`${MINT}/v1/mint/quote/btc/q1`);
    const args = mw.mintProofs.mock.calls[0] as any[];
    expect(args[0]).toBe("btc");
    expect(args[1]).toBe(10240);
    expect(args[2].quote).toBe("q1");
    expect(args[3].privkey).toBe(ws.invoiceHistory[0].privKey);
    expect(args[4]).toEqual({ type: "deterministic", counter: 0 });
    expect(addProofs).toHaveBeenCalledTimes(1);
    expect(ws.setInvoicePaid).toHaveBeenCalledWith("q1", expect.anything());
    expect(ws.invoiceHistory[0].status).toBe("paid");
    // The claim is released for the next check.
    expect(useTransactionWorkerStore().mintQuoteIsClaimed(MINT, "q1")).toBe(
      false
    );
  });

  it("does not check an order another check holds", async () => {
    mockFetch([QUOTE]);
    const mw = fakeMintWallet();
    const ws = fakeWalletStore(mw);
    const store = useHashuOnchainStore();
    await store.requestQuote(ws, mw as any, 10240);
    useTransactionWorkerStore().claimMintQuotes(MINT, ["q1"]);
    expect(await store.check(ws, "q1")).toBe("unpaid");
    expect(mw.mintProofs).not.toHaveBeenCalled();
  });

  it("paces checks", () => {
    const store = useHashuOnchainStore();
    const now = Date.now();
    const date = new Date(now - 60_000)
      .toISOString()
      .replace("T", " ")
      .slice(0, 19);
    const ws = {
      invoiceHistory: [
        {
          quote: "a",
          type: PaymentMethod.HashuOnchain,
          status: "pending",
          amount: 1024,
          date,
        },
      ],
    };
    expect(store.dueQuotes(ws, now)).toEqual(["a"]);
    store.lastChecked.a = now - 10_000;
    expect(store.dueQuotes(ws, now)).toEqual([]);
    store.lastChecked.a = now - 31_000;
    expect(store.dueQuotes(ws, now)).toEqual(["a"]);
  });
});

describe("transaction worker", () => {
  it("leaves Hashu on-chain orders to their own checker", () => {
    const worker = useTransactionWorkerStore();
    expect(
      worker.shouldCheckInvoice({
        type: PaymentMethod.HashuOnchain,
        status: "pending",
        amount: 1024,
        date: new Date().toISOString(),
      })
    ).toBe(false);
  });
});
