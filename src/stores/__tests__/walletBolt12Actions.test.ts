// BOLT12 offers with the wallet store as `this` and a fake cashu-ts
// wallet: creating an offer, minting what was paid to it (first payment
// and later sub-payments), quoting an offer in sats, msat or fiat, and
// paying it through meltGeneric.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as b12 from "src/stores/walletBolt12";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";
import { PaymentMethod } from "src/stores/walletTypes";

const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyApiError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const MINT = "https://mint.example";
const PROOFS = [{ id: "ks", amount: 8, secret: "s", C: "c" }];

function fakeWallet() {
  const builder: any = {};
  for (const k of ["keyset", "asDeterministic", "proofsWeHave", "privkey"])
    builder[k] = vi.fn(() => builder);
  builder.run = vi.fn(async () => PROOFS);
  return {
    unit: "sat",
    keysetId: "ks",
    mint: {
      mintUrl: MINT,
      checkMeltQuoteBolt12: vi.fn(async () => ({ quote: "mq" })),
    },
    createMintQuoteBolt12: vi.fn(async () => ({
      quote: "oq",
      request: "lno1offer",
      amount: null,
      amount_paid: 0,
      amount_issued: 0,
    })),
    checkMintQuoteBolt12: vi.fn(async () => ({
      quote: "oq",
      request: "lno1offer",
      amount: null,
      amount_paid: 300,
      amount_issued: 100,
    })),
    createMeltQuoteBolt12: vi.fn(async (_offer: string, _msat?: number) => ({
      quote: "mq",
      amount: 21,
      fee_reserve: 1,
    })),
    ops: { mintBolt12: vi.fn(() => builder) },
  };
}

function walletThis(w: any) {
  const self: any = {
    t: (k: string) => k,
    invoiceData: {},
    invoiceHistory: [] as any[],
    payInvoiceData: {
      blocking: false,
      invoice: null,
      input: { amount: null },
      meltQuote: { error: "", response: null },
    },
    activeWallet: vi.fn(async () => w),
    mintWallet: vi.fn(async () => w),
    addPaymentHistory: vi.fn(async () => undefined),
    setInvoicePaid: vi.fn(async () => undefined),
    retryOnceOnRecoverableError: vi.fn(async (_id: string, fn: any) => fn()),
    hideInvoiceDetailsAfterReceiveSuccess: vi.fn(),
    syncPaymentHistoryCache: vi.fn(),
    meltGeneric: vi.fn(async () => ({ change: [] })),
    checkOutgoingInvoiceGeneric: vi.fn(async () => undefined),
  };
  for (const [name, fn] of Object.entries(b12)) {
    if (typeof fn === "function") self[name] = (fn as any).bind(self);
  }
  return self;
}

beforeEach(() => {
  const ms = useMintsStore();
  ms.mints = [
    { url: MINT, keys: [], keysets: [{ id: "ks", unit: "sat", active: true }] },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
  ms.activeProofs = [] as any;
  ms.assertMintError = vi.fn() as any;
  useProofsStore().addProofs = vi.fn(async () => undefined) as any;
  const tw = useTransactionWorkerStore();
  tw.waitForMintQuoteRelease = vi.fn(async () => undefined) as any;
  tw.mintQuoteIsClaimed = vi.fn(() => false) as any;
  const ph = usePaymentHistoryStore();
  ph.upsertMintQuote = vi.fn(async () => undefined) as any;
  ph.paymentHistory = [{ quote: "oq" }] as any;
  useUiStore().vibrate = vi.fn() as any;
  Object.values(notes).forEach((n) => n.mockClear());
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("receiving to an offer", () => {
  it("creates an offer locked to a fresh key and records it", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    await self.requestMintBolt12(500, w, "coffee");
    const [pubkey, opts] = w.createMintQuoteBolt12.mock.calls[0] as any[];
    expect(pubkey).toMatch(/^0[23][0-9a-f]{64}$/);
    expect(opts).toEqual({ amount: 500, description: "coffee" });
    expect(self.invoiceData).toMatchObject({
      request: "lno1offer",
      type: PaymentMethod.Bolt12,
      amount: 500,
    });
    expect(self.invoiceData.privKey).toMatch(/^[0-9a-f]{64}$/);
    expect(self.addPaymentHistory).toHaveBeenCalledWith(
      expect.objectContaining({ label: "Lightning Bolt12" })
    );

    w.createMintQuoteBolt12.mockRejectedValueOnce(new Error("no bolt12"));
    await expect(self.requestMintBolt12(undefined, w)).rejects.toThrow(
      "no bolt12"
    );
    expect(notes.notifyApiError).toHaveBeenCalled();
  });

  it("mints what's new, first as the payment, then as sub-payments", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    const invoice: any = {
      quote: "oq",
      mint: MINT,
      unit: "sat",
      privKey: "k",
      status: "pending",
    };
    self.invoiceHistory = [invoice];
    expect(await self.checkOfferAndMintBolt12("oq")).toEqual(PROOFS);
    expect(w.ops.mintBolt12).toHaveBeenCalledWith(200, expect.anything());
    expect(self.setInvoicePaid).toHaveBeenCalledWith("oq", {
      amount: 200,
      mintQuote: expect.objectContaining({ amount_paid: 300 }),
    });
    expect(self.syncPaymentHistoryCache).toHaveBeenCalled();
    expect(notes.notifySuccess).toHaveBeenCalled();

    invoice.status = "paid";
    await self.checkOfferAndMintBolt12("oq", false, false);
    expect(self.addPaymentHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        type: PaymentMethod.Bolt12Subpayment,
        parentQuote: "oq",
        amount: 200,
      })
    );
    expect(self.hideInvoiceDetailsAfterReceiveSuccess).toHaveBeenCalledTimes(1);
  });

  it("waits for another job's claim, and says when nothing is new", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.invoiceHistory = [{ quote: "oq", mint: MINT, unit: "sat" }];
    const tw = useTransactionWorkerStore();
    (tw.mintQuoteIsClaimed as any)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);
    w.checkMintQuoteBolt12.mockResolvedValueOnce({
      quote: "oq",
      amount_paid: 100,
      amount_issued: 100,
    } as any);
    await expect(self.checkOfferAndMintBolt12("oq")).rejects.toThrow(
      "no new funds"
    );
    expect(tw.waitForMintQuoteRelease).toHaveBeenCalledTimes(2);
    expect(notes.notify).toHaveBeenCalled();
    expect(notes.notifyApiError).toHaveBeenCalled();

    await expect(self.checkOfferAndMintBolt12("nope")).rejects.toThrow(
      "offer not found"
    );
    self.invoiceHistory = [{ quote: "x", mint: "https://gone", unit: "sat" }];
    await expect(self.checkOfferAndMintBolt12("x")).rejects.toThrow(
      "mint not found"
    );
  });

  it("mints through the shared paid-quote path", async () => {
    const self = walletThis(fakeWallet());
    const generic = await import("src/stores/walletWebsocket");
    const spy = vi
      .spyOn(generic, "mintOnPaidGeneric")
      .mockResolvedValue(undefined as any);
    await self.mintOnPaidBolt12("oq", false, false, false);
    expect(spy.mock.calls[0][1]).toEqual({
      type: PaymentMethod.Bolt12,
      verbose: false,
      kickOffInvoiceChecker: false,
      hideInvoiceDetailsOnMint: false,
    });
  });
});

describe("paying an offer", () => {
  const quote = async (self: any) => self.meltQuoteInvoiceDataBolt12();

  it("lets a fixed-amount offer set its own amount", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.payInvoiceData.invoice = { bolt12: "lno1pay", msat: 21000 };
    const q = await quote(self);
    expect(w.createMeltQuoteBolt12).toHaveBeenCalledWith("lno1pay", undefined);
    expect(q.quote).toBe("mq");
    expect(self.payInvoiceData.blocking).toBe(false);
  });

  it("converts the typed amount from sat, msat or fiat", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    const ms = useMintsStore();
    self.payInvoiceData.invoice = { bolt12: "lno1pay", msat: 0 };
    self.payInvoiceData.input.amount = 50;
    await quote(self);
    expect(w.createMeltQuoteBolt12).toHaveBeenLastCalledWith("lno1pay", 50_000);
    ms.activeUnit = "msat";
    await quote(self);
    expect(w.createMeltQuoteBolt12).toHaveBeenLastCalledWith("lno1pay", 50);
    ms.activeUnit = "usd";
    const price = usePriceStore();
    price.bitcoinPrices = { usd: 100_000 } as any;
    self.payInvoiceData.input.amount = 1; // $1 at $100k = 1,000 sats
    await quote(self);
    expect(w.createMeltQuoteBolt12).toHaveBeenLastCalledWith(
      "lno1pay",
      1_000_000
    );
    price.bitcoinPrices = {} as any;
    price.bitcoinPrice = 0;
    await expect(quote(self)).rejects.toThrow("no price data");
    expect(self.payInvoiceData.meltQuote.error).toBe("no price data");
  });

  it("refuses without an offer or amount, or while busy", async () => {
    const self = walletThis(fakeWallet());
    await expect(quote(self)).rejects.toThrow("no offer");
    self.payInvoiceData.invoice = { bolt12: "lno1pay" };
    await expect(quote(self)).rejects.toThrow("no amount");
    self.payInvoiceData.blocking = true;
    await expect(quote(self)).rejects.toThrow("already processing");
  });

  it("melts with the BOLT12 quote check and checks it later", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    await expect(self.meltInvoiceDataBolt12()).rejects.toThrow("no invoice");
    self.payInvoiceData.invoice = { bolt12: "lno1pay" };
    await expect(self.meltInvoiceDataBolt12()).rejects.toThrow("no quote");
    self.payInvoiceData.meltQuote.response = { quote: "mq", amount: 21 };
    await self.meltInvoiceDataBolt12(true, "foreground");
    const args = self.meltGeneric.mock.calls[0];
    expect(args[5]).toBe(PaymentMethod.Bolt12);
    expect(args[8]).toBe("foreground");
    await args[4]("mq");
    expect(w.mint.checkMeltQuoteBolt12).toHaveBeenCalledWith("mq");

    await self.checkOutgoingInvoiceBolt12("mq", false);
    const [id, verbose, check] = self.checkOutgoingInvoiceGeneric.mock.calls[0];
    expect([id, verbose]).toEqual(["mq", false]);
    await check(w, "mq2");
    expect(w.mint.checkMeltQuoteBolt12).toHaveBeenCalledWith("mq2");
  });
});
