// The wallet's Lightning (bolt11) actions, called the way wallet.ts
// attaches them: with the wallet store as `this`. Mints are fake
// cashu-ts wallets.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MintQuoteState } from "@cashu/cashu-ts";
import * as b11 from "src/stores/walletBolt11";
import { useMintsStore } from "src/stores/mints";
import { useEpochsStore } from "src/stores/epochs";
import { useProofsStore } from "src/stores/proofs";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { useUiStore } from "src/stores/ui";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { PaymentMethod } from "src/stores/walletTypes";

const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyApiError: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const MINT = "https://mint.example";
const INVOICE =
  "lnbc20u1p3y0x3hpp5743k2g0fsqqxj7n8qzuhns5gmkk4djeejk3wkp64ppevgekvc0jsdqcve5kzar2v9nr5gpqd4hkuetesp5ez2g297jduwc20t6lmqlsg3man0vf2jfd8ar9fh8fhn2g8yttfkqxqy9gcqcqzys9qrsgqrzjqtx3k77yrrav9hye7zar2rtqlfkytl094dsp0ms5majzth6gt7ca6uhdkxl983uywgqqqqlgqqqvx5qqjqrzjqd98kxkpyw0l9tyy8r8q57k7zpy9zjmh6sez752wj6gcumqnj3yxzhdsmg6qq56utgqqqqqqqqqqqeqqjq7jd56882gtxhrjm03c93aacyfy306m4fq0tskf83c0nmet8zc2lxyyg3saz8x6vwcp26xnrlagf9semau3qm2glysp7sv95693fphvsp54l567";

const PROOFS = [{ id: "ks", amount: 8, secret: "s", C: "c" }];

/** A cashu-ts Wallet stand-in for one mint. */
function fakeWallet(nut20 = false) {
  const run = vi.fn(async () => PROOFS);
  const builder: any = {};
  for (const k of ["keyset", "asDeterministic", "proofsWeHave", "privkey"])
    builder[k] = vi.fn(() => builder);
  builder.run = run;
  return {
    unit: "sat",
    keysetId: "ks",
    mint: {
      mintUrl: MINT,
      checkMeltQuoteBolt11: vi.fn(async () => ({ state: "PAID" })),
    },
    loadMint: vi.fn(async () => undefined),
    getMintInfo: () => ({ isSupported: () => ({ supported: nut20 }) }),
    createLockedMintQuote: vi.fn(async (amount: number, pubkey: string) => ({
      quote: "locked",
      request: "lnbc-locked",
      amount,
      pubkey,
      state: MintQuoteState.UNPAID,
    })),
    createMintQuoteBolt11: vi.fn(async (amount: number) => ({
      quote: "plain",
      request: "lnbc-plain",
      amount,
      state: MintQuoteState.UNPAID,
    })),
    checkMintQuoteBolt11: vi.fn(async () => ({
      quote: "q",
      amount: 21,
      state: MintQuoteState.PAID,
    })),
    createMeltQuoteBolt11: vi.fn(async (request: string) => ({
      quote: "mq",
      amount: 2000,
      fee_reserve: 10,
      request,
    })),
    createMultiPathMeltQuote: vi.fn(async (request: string, msat: number) => ({
      quote: "mpp",
      amount: msat / 1000,
      fee_reserve: 1,
      request,
    })),
    ops: { mintBolt11: vi.fn(() => builder) },
    _builder: builder,
  };
}

/** The wallet store as `this`, with the helpers these actions call. */
function walletThis(w: any) {
  const self: any = {
    t: (k: string) => k,
    invoiceData: null,
    invoiceHistory: [] as any[],
    payInvoiceData: {
      show: false,
      blocking: false,
      invoice: null,
      input: { request: "" },
      meltQuote: { error: "", payload: null, response: null },
    },
    addPaymentHistory: vi.fn(async () => undefined),
    mintWallet: vi.fn(async () => w),
    activeWallet: vi.fn(async () => w),
    retryOnceOnRecoverableError: vi.fn(async (_id: string, fn: any) => fn()),
    setInvoicePaid: vi.fn(async () => undefined),
    syncPaymentHistoryCache: vi.fn(),
    hideInvoiceDetailsAfterReceiveSuccess: vi.fn(),
    meltGeneric: vi.fn(async () => ({ change: [] })),
    checkOutgoingInvoiceGeneric: vi.fn(async () => "checked"),
  };
  for (const [name, fn] of Object.entries(b11)) {
    if (typeof fn === "function") self[name] = (fn as any).bind(self);
  }
  return self;
}

beforeEach(() => {
  const ms = useMintsStore();
  ms.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [{ id: "ks", unit: "sat", active: true }],
      info: { nuts: { 5: { methods: [{ method: "bolt11", unit: "sat" }] } } },
    },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
  ms.activeProofs = [] as any;
  useProofsStore().addProofs = vi.fn(async () => undefined) as any;
  // happy-dom has no vibration API; the real call rejects unhandled.
  useUiStore().vibrate = vi.fn() as any;
  const tw = useTransactionWorkerStore();
  tw.waitForMintQuoteRelease = vi.fn(async () => undefined) as any;
  tw.mintQuoteIsClaimed = vi.fn(() => false) as any;
  tw.removeInvoiceFromChecker = vi.fn() as any;
  const ph = usePaymentHistoryStore();
  ph.upsertMintQuote = vi.fn(async () => undefined) as any;
  ph.paymentHistory = [] as any;
  Object.values(notes).forEach((n) => n.mockClear());
});

describe("requestMintBolt11", () => {
  it("locks the quote to a fresh key when the mint has NUT-20", async () => {
    const w = fakeWallet(true);
    const self = walletThis(w);
    const data = await self.requestMintBolt11(21, w);
    expect(data.quote).toBe("locked");
    expect(w.createLockedMintQuote).toHaveBeenCalledWith(
      21,
      expect.stringMatching(/^0[23][0-9a-f]{64}$/)
    );
    expect(self.invoiceData.privKey).toMatch(/^[0-9a-f]{64}$/);
    expect(self.addPaymentHistory).toHaveBeenCalledWith(self.invoiceData);
  });

  it("asks for a plain quote without NUT-20", async () => {
    const w = fakeWallet(false);
    const self = walletThis(w);
    await self.requestMintBolt11(21, w);
    expect(w.createMintQuoteBolt11).toHaveBeenCalledWith(21);
    expect(self.invoiceData.privKey).toBeUndefined();
    expect(self.invoiceData.mintQuote.amount).toBe(21);
  });

  it("buys a future epoch through the Hashu quote API", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    useEpochsStore().requestFutureQuote = vi.fn(async () => ({
      quote: "fq",
      request: "lnbc-future",
      amount: 1024,
      state: MintQuoteState.UNPAID,
    })) as any;
    await self.requestMintBolt11(1024, w, 7);
    expect(self.invoiceData.memo).toBe("Epoch 7");
    expect(w.loadMint).not.toHaveBeenCalled();
  });

  it("tells the user when the mint refuses", async () => {
    const w = fakeWallet();
    w.loadMint.mockRejectedValueOnce(new Error("offline"));
    const self = walletThis(w);
    await expect(self.requestMintBolt11(21, w)).rejects.toThrow("offline");
    expect(notes.notifyApiError).toHaveBeenCalled();
  });
});

describe("mintBolt11", () => {
  const invoice = () =>
    ({
      quote: "q",
      mint: MINT,
      unit: "sat",
      amount: 21,
      privKey: "k",
    } as any);

  it("issues proofs for a paid quote", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    usePaymentHistoryStore().paymentHistory = [{ quote: "q" }] as any;
    const proofs = await self.mintBolt11(invoice());
    expect(proofs).toEqual(PROOFS);
    expect(w._builder.privkey).toHaveBeenCalledWith("k");
    expect(useProofsStore().addProofs).toHaveBeenCalledWith(PROOFS);
    expect(self.setInvoicePaid).toHaveBeenCalledWith("q");
    expect(self.syncPaymentHistoryCache).toHaveBeenCalled();
    expect(
      useTransactionWorkerStore().removeInvoiceFromChecker
    ).toHaveBeenCalledWith("q");
  });

  it("waits while the background worker holds the quote", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    const claimed = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    useTransactionWorkerStore().mintQuoteIsClaimed = claimed as any;
    await self.mintBolt11(invoice());
    expect(claimed).toHaveBeenCalledTimes(2);
  });

  it("issues a future-epoch quote at Hashu's endpoint", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    const epochs = useEpochsStore();
    epochs.futureQuote = vi.fn(() => ({ quote: "q" })) as any;
    epochs.mintFutureQuote = vi.fn(async () => ["future"]) as any;
    expect(await self.mintBolt11(invoice())).toEqual(["future"]);
    expect(w.ops.mintBolt11).not.toHaveBeenCalled();
    epochs.futureQuote = vi.fn(() => undefined) as any;
  });

  it("refuses unpaid, issued and unknown quotes", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    w.checkMintQuoteBolt11.mockResolvedValueOnce({
      quote: "q",
      amount: 21,
      state: MintQuoteState.UNPAID,
    });
    await expect(self.mintBolt11(invoice())).rejects.toThrow("pending");
    expect(notes.notify).toHaveBeenCalled();
    w.checkMintQuoteBolt11.mockResolvedValueOnce({
      quote: "q",
      amount: 21,
      state: MintQuoteState.ISSUED,
    });
    await expect(self.mintBolt11(invoice(), false)).rejects.toThrow(
      "already issued"
    );
    w.checkMintQuoteBolt11.mockResolvedValueOnce({
      quote: "q",
      amount: 21,
      state: "WEIRD",
    } as any);
    await expect(self.mintBolt11(invoice())).rejects.toThrow("unknown state");
    expect(notes.notifyApiError).toHaveBeenCalled();
  });

  it("needs the mint to be known", async () => {
    const self = walletThis(fakeWallet());
    await expect(
      self.mintBolt11({ ...invoice(), mint: "https://gone" })
    ).rejects.toThrow("mint not found");
  });
});

describe("checkInvoiceBolt11", () => {
  const stored = { quote: "q", mint: MINT, unit: "sat", amount: 21 };

  it("mints a paid invoice and tells the user", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.invoiceHistory = [stored];
    self.mintBolt11 = vi.fn(async () => PROOFS);
    expect(await self.checkInvoiceBolt11("q")).toEqual(PROOFS);
    expect(self.hideInvoiceDetailsAfterReceiveSuccess).toHaveBeenCalledWith(
      "q"
    );
    expect(notes.notifySuccess).toHaveBeenCalled();
    await self.checkInvoiceBolt11("q", true, false);
    expect(self.hideInvoiceDetailsAfterReceiveSuccess).toHaveBeenCalledTimes(1);
  });

  it("marks an issued invoice paid and refuses an unpaid one", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.invoiceHistory = [stored];
    w.checkMintQuoteBolt11.mockResolvedValueOnce({
      state: MintQuoteState.ISSUED,
    } as any);
    expect(await self.checkInvoiceBolt11("q")).toBeUndefined();
    expect(self.setInvoicePaid).toHaveBeenCalledWith("q");
    w.checkMintQuoteBolt11.mockResolvedValueOnce({
      state: MintQuoteState.UNPAID,
    } as any);
    await expect(self.checkInvoiceBolt11("q")).rejects.toThrow("not paid");
    expect(notes.notify).toHaveBeenCalled();
  });

  it("needs a known invoice and mint", async () => {
    const self = walletThis(fakeWallet());
    await expect(self.checkInvoiceBolt11("nope")).rejects.toThrow(
      "invoice not found"
    );
    self.invoiceHistory = [{ ...stored, mint: "https://gone" }];
    await expect(self.checkInvoiceBolt11("q")).rejects.toThrow(
      "mint not found"
    );
  });
});

describe("paying a bolt11 invoice", () => {
  it("decodes the invoice and quotes it at the active mint", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.payInvoiceData.input.request = INVOICE;
    await self.handleBolt11InvoiceBolt11();
    expect(self.payInvoiceData.show).toBe(true);
    expect(self.payInvoiceData.invoice.sat).toBe(2000);
    expect(self.payInvoiceData.invoice.hash).toMatch(/^f563/);
    expect(self.payInvoiceData.invoice.expireDate).toBeTruthy();
    expect(w.createMeltQuoteBolt11).toHaveBeenCalledWith(INVOICE);
    expect(self.payInvoiceData.meltQuote.response.quote).toBe("mq");
    expect(self.payInvoiceData.blocking).toBe(false);
  });

  it("warns on an invoice it can't read", async () => {
    const self = walletThis(fakeWallet());
    self.payInvoiceData.input.request = "lnbcgarbage";
    await expect(self.handleBolt11InvoiceBolt11()).rejects.toThrow();
    expect(notes.notifyWarning).toHaveBeenCalled();
    expect(self.payInvoiceData.show).toBe(false);
  });

  it("says when no mine can pay Lightning", async () => {
    useMintsStore().mints = [
      { url: MINT, keys: [], keysets: [], info: { nuts: {} } },
    ] as any;
    const w = fakeWallet();
    const self = walletThis(w);
    self.payInvoiceData.input.request = INVOICE;
    await self.handleBolt11InvoiceBolt11();
    expect(self.payInvoiceData.meltQuote.error).toBeTruthy();
    expect(w.createMeltQuoteBolt11).not.toHaveBeenCalled();
  });

  it("refuses to quote twice at once or without a request", async () => {
    const self = walletThis(fakeWallet());
    self.payInvoiceData.blocking = true;
    await expect(self.meltQuoteInvoiceDataBolt11()).rejects.toThrow(
      "already processing"
    );
    self.payInvoiceData.blocking = false;
    await expect(self.meltQuoteInvoiceDataBolt11()).rejects.toThrow(
      "no invoice provided"
    );
    expect(self.payInvoiceData.blocking).toBe(false);
    expect(notes.notifyApiError).toHaveBeenCalled();
  });

  it("asks for a multi-path quote with a partial amount", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    const q = await self.meltQuoteBolt11(w, INVOICE, 500);
    expect(w.createMultiPathMeltQuote).toHaveBeenCalledWith(INVOICE, 500_000);
    expect(q.amount).toBe(500);
  });

  it("melts the active proofs for the quoted invoice", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    await expect(self.meltInvoiceDataBolt11()).rejects.toThrow(
      "no invoice provided"
    );
    self.payInvoiceData.invoice = { request: INVOICE };
    await expect(self.meltInvoiceDataBolt11()).rejects.toThrow("no quote");
    self.payInvoiceData.meltQuote.response = { quote: "mq", amount: 2000 };
    await self.meltInvoiceDataBolt11(true, "foreground");
    const args = self.meltGeneric.mock.calls[0];
    expect(args[3]).toBe(true);
    expect(args[5]).toBe(PaymentMethod.Bolt11);
    expect(args[8]).toBe("foreground");
    await args[4]("mq");
    expect(w.mint.checkMeltQuoteBolt11).toHaveBeenCalledWith("mq");

    self.invoiceHistory = [{ request: INVOICE, amount: -2000, status: "paid" }];
    await expect(self.meltInvoiceDataBolt11()).rejects.toThrow("already paid");
    expect(notes.notifyError).toHaveBeenCalledWith("Invoice already paid.");
  });

  it("checks an outgoing payment with the mint's melt quote state", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    expect(await self.checkOutgoingInvoiceBolt11("mq", false)).toBe("checked");
    const check = self.checkOutgoingInvoiceGeneric.mock.calls[0][2];
    await check(w, "mq");
    expect(w.mint.checkMeltQuoteBolt11).toHaveBeenCalledWith("mq");
  });
});
