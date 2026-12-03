// The wallet's on-chain actions with the wallet store as `this` and a fake
// cashu-ts wallet: quoting and paying an address with a fee option,
// checking an outgoing payment, and minting a paid (or topped-up) deposit.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeltQuoteState } from "@cashu/cashu-ts";
import * as oc from "src/stores/walletOnchain";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { useUiStore } from "src/stores/ui";
import { PaymentMethod } from "src/stores/walletTypes";

const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyApiError: vi.fn(),
  notifySuccess: vi.fn(),
  notifyWarning: vi.fn(),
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
      checkMeltQuoteOnchain: vi.fn(async () => ({
        quote: "mq",
        amount: 1000,
        fee_reserve: 10,
        state: MeltQuoteState.PAID,
      })),
    },
    createMintQuoteOnchain: vi.fn(async () => ({
      quote: "oq",
      request: "bc1qdeposit",
      amount_paid: 0,
      amount_issued: 0,
    })),
    checkMintQuoteOnchain: vi.fn(async () => ({
      quote: "oq",
      request: "bc1qdeposit",
      amount_paid: 5000,
      amount_issued: 0,
    })),
    createMeltQuoteOnchain: vi.fn(async (address: string, amount: number) => ({
      quote: "mq",
      request: address,
      amount,
      fee_reserve: 0,
      fee_options: [
        { fee_index: 0, fee_reserve: 300 },
        { fee_index: 1, fee_reserve: 100 },
      ],
    })),
    ops: { mintOnchain: vi.fn(() => builder) },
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
    updateOutgoingInvoiceInHistory: vi.fn(async () => undefined),
    removeOutgoingInvoiceFromHistory: vi.fn(async () => undefined),
    finalizePaidMeltInvoice: vi.fn(async () => ({ amountPaid: 1000 })),
  };
  for (const [name, fn] of Object.entries(oc)) {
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
    },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
  ms.activeProofs = [] as any;
  const proofs = useProofsStore();
  proofs.addProofs = vi.fn(async () => undefined) as any;
  proofs.getProofsForQuote = vi.fn(async () => PROOFS) as any;
  proofs.setReserved = vi.fn(async () => undefined) as any;
  const tw = useTransactionWorkerStore();
  tw.waitForMintQuoteRelease = vi.fn(async () => undefined) as any;
  tw.mintQuoteIsClaimed = vi.fn(() => false) as any;
  tw.removeOutgoingInvoiceFromChecker = vi.fn() as any;
  const ph = usePaymentHistoryStore();
  ph.upsertMintQuote = vi.fn(async () => undefined) as any;
  ph.updatePayment = vi.fn(async () => true) as any;
  ph.paymentHistory = [{ quote: "oq" }] as any;
  useUiStore().vibrate = vi.fn() as any;
  Object.values(notes).forEach((n) => n.mockClear());
});

describe("on-chain deposits", () => {
  it("asks for a deposit address and records it", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    await self.requestMintOnchain(w, 5000);
    expect(self.invoiceData.request).toBe("bc1qdeposit");
    expect(self.invoiceData.requestedAmount).toBe(5000);
    expect(self.addPaymentHistory).toHaveBeenCalled();
    w.createMintQuoteOnchain.mockRejectedValueOnce(new Error("down"));
    await expect(self.requestMintOnchain(w)).rejects.toThrow("down");
    expect(notes.notifyApiError).toHaveBeenCalled();
  });

  it("mints what arrived and records a top-up as a subpayment", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    const invoice = {
      quote: "oq",
      mint: MINT,
      unit: "sat",
      request: "bc1qdeposit",
      privKey: "k",
      status: "pending",
    };
    self.invoiceHistory = [invoice];
    self.invoiceData = { quote: "oq" };
    expect(await self.checkOnchainAndMint("oq")).toEqual(PROOFS);
    expect(usePaymentHistoryStore().updatePayment).toHaveBeenCalled();
    expect(self.setInvoicePaid).toHaveBeenCalledWith("oq", expect.anything());
    expect(self.hideInvoiceDetailsAfterReceiveSuccess).toHaveBeenCalled();
    expect(notes.notifySuccess).toHaveBeenCalled();

    // Paid once already: a second deposit to it is a subpayment.
    invoice.status = "paid";
    await self.checkOnchainAndMint("oq", false, false);
    expect(self.addPaymentHistory).toHaveBeenCalledWith(
      expect.objectContaining({ type: PaymentMethod.OnchainSubpayment })
    );
  });

  it("says when the address isn't paid yet", async () => {
    const w = fakeWallet();
    w.checkMintQuoteOnchain.mockResolvedValueOnce({
      quote: "oq",
      request: "bc1q",
      amount_paid: 10,
      amount_issued: 10,
    });
    const self = walletThis(w);
    self.invoiceHistory = [
      { quote: "oq", mint: MINT, unit: "sat", network: "bitcoin" },
    ];
    await expect(self.checkOnchainAndMint("oq")).rejects.toThrow(
      "Address not paid"
    );
    expect(notes.notify).toHaveBeenCalledWith("Address not paid");
    w.checkMintQuoteOnchain.mockRejectedValueOnce(new Error("mint down"));
    await expect(self.checkOnchainAndMint("oq")).rejects.toThrow("mint down");
    expect(notes.notifyApiError).toHaveBeenCalled();
    await expect(self.checkOnchainAndMint("nope")).rejects.toThrow("not found");
    self.invoiceHistory = [{ quote: "x", mint: "https://gone", unit: "sat" }];
    await expect(self.checkOnchainAndMint("x")).rejects.toThrow(
      "mint not found"
    );
  });
});

describe("paying to an address", () => {
  it("quotes the address for the typed amount", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.payInvoiceData.invoice = { onchain: "bc1qdest" };
    self.payInvoiceData.input.amount = 2000;
    const q = await self.meltQuoteInvoiceDataOnchain();
    expect(w.createMeltQuoteOnchain).toHaveBeenCalledWith("bc1qdest", 2000);
    expect(q.fee_options).toHaveLength(2);
    expect(self.payInvoiceData.blocking).toBe(false);
  });

  it("refuses without an address or amount, or while busy", async () => {
    const self = walletThis(fakeWallet());
    await expect(self.meltQuoteInvoiceDataOnchain()).rejects.toThrow(
      "no on-chain address"
    );
    self.payInvoiceData.invoice = { onchain: "bc1q" };
    await expect(self.meltQuoteInvoiceDataOnchain()).rejects.toThrow(
      "no amount"
    );
    expect(self.payInvoiceData.meltQuote.error).toBe("no amount provided");
    self.payInvoiceData.blocking = true;
    await expect(self.meltQuoteInvoiceDataOnchain()).rejects.toThrow(
      "already processing"
    );
  });

  it("melts with the chosen fee option", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    await expect(self.meltInvoiceDataOnchain()).rejects.toThrow("no address");
    self.payInvoiceData.invoice = { onchain: "bc1q" };
    await expect(self.meltInvoiceDataOnchain()).rejects.toThrow("no quote");
    self.payInvoiceData.meltQuote.response = {
      quote: "mq",
      amount: 2000,
      selected_fee_index: 1,
    };
    await self.meltInvoiceDataOnchain(true, "foreground");
    const args = self.meltGeneric.mock.calls[0];
    expect(args[5]).toBe(PaymentMethod.Onchain);
    expect(args[6]).toEqual({ extraPayload: { fee_index: 1 } });
    await args[4]("mq");
    expect(w.mint.checkMeltQuoteOnchain).toHaveBeenCalledWith("mq");

    await self.meltOnchain([], { fee_options: [{ fee_index: 0 }] }, w);
    expect(self.meltGeneric.mock.calls[1][6]).toEqual({
      extraPayload: { fee_index: 0 },
    });
    await expect(self.meltOnchain([], {}, w)).rejects.toThrow(
      "no on-chain fee option"
    );
  });
});

describe("checking an outgoing on-chain payment", () => {
  const stored = { quote: "mq", mint: MINT, unit: "sat" };

  it("finalizes a paid payment", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.invoiceHistory = [stored];
    await self.checkOutgoingOnchain("mq");
    expect(self.finalizePaidMeltInvoice).toHaveBeenCalled();
    expect(notes.notifySuccess).toHaveBeenCalled();
  });

  it("frees the proofs of a failed payment and waits on a pending one", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.invoiceHistory = [stored];
    w.mint.checkMeltQuoteOnchain.mockResolvedValueOnce({
      quote: "mq",
      amount: 1,
      fee_reserve: 0,
      state: MeltQuoteState.UNPAID,
    });
    await self.checkOutgoingOnchain("mq");
    expect(useProofsStore().setReserved).toHaveBeenCalledWith(PROOFS, false);
    expect(self.removeOutgoingInvoiceFromHistory).toHaveBeenCalledWith("mq");
    expect(notes.notifyWarning).toHaveBeenCalled();

    w.mint.checkMeltQuoteOnchain.mockResolvedValueOnce({
      quote: "mq",
      amount: 1,
      fee_reserve: 0,
      state: MeltQuoteState.PENDING,
    });
    await expect(self.checkOutgoingOnchain("mq")).rejects.toThrow(
      "Payment pending"
    );
    expect(notes.notify).toHaveBeenCalledWith("Payment pending");
    expect(notes.notifyApiError).not.toHaveBeenCalled();

    w.mint.checkMeltQuoteOnchain.mockRejectedValueOnce(new Error("down"));
    await expect(self.checkOutgoingOnchain("mq")).rejects.toThrow("down");
    expect(notes.notifyApiError).toHaveBeenCalled();
    await expect(self.checkOutgoingOnchain("nope")).rejects.toThrow(
      "invoice not found"
    );
  });
});
