// What happens to a payment's vouchers when a melt goes wrong: which mint
// answers count as a refusal, giving back vouchers the mint holds for a
// melt the wallet lost track of, and meltGeneric's failure paths (no
// split, unpaid quote, a pending or paid quote after an error, an unknown
// error, and a mint that can't be asked).
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CheckStateEnum,
  HttpResponseError,
  MeltQuoteState,
  MintOperationError,
  OutputData,
} from "@cashu/cashu-ts";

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

// The module keeps the proofs store it got at load time, so fake it.
const proofs = vi.hoisted(() => ({
  proofs: [] as any[],
  setReserved: vi.fn(async () => undefined),
  removeProofs: vi.fn(async () => undefined),
  addMissingProofs: vi.fn(async () => undefined),
  getProofsForQuote: vi.fn(async () => [] as any[]),
  sumProofs: (ps: any[]) => ps.reduce((s, p) => s + Number(p.amount), 0),
}));
vi.mock("src/stores/proofs", () => ({ useProofsStore: () => proofs }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const melt = await import("src/stores/walletMelt");
const { useMintsStore } = await import("src/stores/mints");
const { useUiStore } = await import("src/stores/ui");
const { useTransactionWorkerStore } = await import(
  "src/stores/transactionWorker"
);

const MINT = "https://mint.example";
const OTHER = "https://other.example";
const p = (secret: string, amount = 8, id = "ks", extra: any = {}) => ({
  id,
  amount,
  secret,
  C: "c",
  reserved: false,
  ...extra,
});

function fakeWallet(states: Record<string, CheckStateEnum> = {}) {
  return {
    unit: "sat",
    keysetId: "ks",
    mint: { mintUrl: MINT },
    checkProofsStates: vi.fn(async (ps: any[]) =>
      ps.map((x) => ({ state: states[x.secret] ?? CheckStateEnum.UNSPENT }))
    ),
    prepareMelt: vi.fn(async () => ({ outputData: [] })),
    completeMelt: vi.fn(async () => ({
      quote: { quote: "mq", amount: 100, fee_reserve: 2, state: "PAID" },
      change: [],
    })),
  };
}

function walletThis(w: any) {
  return {
    t: (k: string) => k,
    payInvoiceData: { show: true, paying: false, invoice: null },
    invoiceHistory: [] as any[],
    send: vi.fn(async (ps: any[]) => ({ sendProofs: ps })),
    mintWallet: vi.fn(async () => w),
    addOutgoingPendingInvoiceToHistory: vi.fn(async () => undefined),
    updateOutgoingInvoiceInHistory: vi.fn(async () => undefined),
    removeOutgoingInvoiceFromHistory: vi.fn(async () => undefined),
    setMeltChangeOutputData: vi.fn(async () => undefined),
    clearMeltChangeOutputData: vi.fn(async () => undefined),
    retryOnceOnRecoverableError: vi.fn(async (_k: string, fn: any) => fn()),
    finalizePaidMeltInvoice: vi.fn(async () => ({
      spentProofs: [],
      amountPaid: 0,
    })),
  } as any;
}

const QUOTE = { quote: "mq", amount: 100, fee_reserve: 2 } as any;
const quoteState = (state: MeltQuoteState) =>
  vi.fn(async () => ({ ...QUOTE, state } as any));

beforeEach(() => {
  Object.values(notes).forEach((n) => n.mockClear());
  proofs.proofs = [];
  proofs.setReserved.mockClear();
  proofs.removeProofs.mockClear();
  proofs.addMissingProofs.mockClear();
  useMintsStore().mints = [
    {
      url: MINT,
      keys: [],
      keysets: [
        { id: "ks", unit: "sat", active: true },
        { id: "kt", unit: "tih", active: true },
      ],
    },
    { url: OTHER, keys: [], keysets: [{ id: "ko", unit: "sat" }] },
  ] as any;
  const ui = useUiStore();
  ui.vibrate = vi.fn() as any;
  ui.lockMutex = vi.fn(async () => undefined) as any;
  ui.unlockMutex = vi.fn() as any;
  const tw = useTransactionWorkerStore();
  tw.addOutgoingInvoiceToChecker = vi.fn() as any;
  tw.removeOutgoingInvoiceFromChecker = vi.fn() as any;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("reading the mint's answer", () => {
  it("counts only clear refusals as 'the mint did not take the inputs'", () => {
    expect(melt.meltRefused(new MintOperationError(11001, "spent"))).toBe(true);
    expect(melt.meltRefused(new HttpResponseError("bad", 400))).toBe(true);
    for (const status of [408, 429, 500, 502]) {
      expect(melt.meltRefused(new HttpResponseError("?", status))).toBe(false);
    }
    expect(melt.meltRefused(new Error("network down"))).toBe(false);
    expect(melt.meltRefused(undefined)).toBe(false);
  });

  it("recognizes 'Token Pending' by code or message", () => {
    expect(melt.isTokenPendingError(new MintOperationError(11002, "x"))).toBe(
      true
    );
    expect(melt.isTokenPendingError(new Error("Token is pending"))).toBe(true);
    expect(melt.isTokenPendingError(new Error("other"))).toBe(false);
  });
});

describe("vouchers held by the mint for a lost melt", () => {
  it("checks each mine and unit, frees, keeps or drops them by state", async () => {
    const locked = { reserved: true, quote: melt.MINT_LOCKED };
    proofs.proofs = [
      p("free", 8, "ks", locked),
      p("spent", 4, "ks", locked),
      p("held", 2, "kt", locked),
      p("other", 1, "ko", locked),
      p("unknown", 1, "kx", locked),
      p("mine", 16, "ks"),
    ];
    const sat = fakeWallet({ spent: CheckStateEnum.SPENT });
    const tih = fakeWallet({ held: CheckStateEnum.PENDING });
    const self = walletThis(sat);
    self.mintWallet = vi.fn(async (url: string, unit: string) => {
      if (url === OTHER) throw new Error("offline");
      return unit === "tih" ? tih : sat;
    });
    await melt.releaseMintLockedProofs.call(self);

    // One wallet per mine and unit; the unknown keyset is skipped.
    expect(self.mintWallet.mock.calls.map((c: any[]) => c.join(" "))).toEqual([
      `${MINT} sat`,
      `${MINT} tih`,
      `${OTHER} sat`,
    ]);
    const reserved = proofs.setReserved.mock.calls as any[];
    expect(reserved).toContainEqual([
      [expect.objectContaining({ secret: "free" })],
      false,
    ]);
    expect(reserved).toContainEqual([
      [expect.objectContaining({ secret: "held" })],
      true,
      melt.MINT_LOCKED,
    ]);
    expect(proofs.removeProofs).toHaveBeenCalledWith([
      expect.objectContaining({ secret: "spent" }),
    ]);
    // The offline mine is tried again later, untouched now.
    expect(reserved.flat(2).some((x: any) => x?.secret === "other")).toBe(
      false
    );
    expect(console.warn).toHaveBeenCalled();
  });

  it("does nothing when no vouchers are held", async () => {
    proofs.proofs = [p("a")];
    const self = walletThis(fakeWallet());
    await melt.releaseMintLockedProofs.call(self);
    expect(self.mintWallet).not.toHaveBeenCalled();
    expect(await melt.syncProofStates(fakeWallet() as any, [])).toEqual({
      unspent: 0,
      pending: 0,
      spent: 0,
    });
  });

  it("tells the user the mint holds vouchers, once", () => {
    const e: any = melt.heldByMintError("held");
    expect(e.notified).toBe(true);
    expect(notes.notifyWarning).toHaveBeenCalledWith("held");
  });
});

describe("meltGeneric when the payment fails", () => {
  const run = (self: any, w: any, check: any, silent = false) =>
    melt.meltGeneric.call(
      self,
      [p("a", 64), p("b", 64)] as any,
      QUOTE,
      w,
      silent,
      check
    );

  it("stops before reserving when the vouchers can't be split", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.send = vi.fn(async () => ({ sendProofs: [] }));
    await expect(
      run(self, w, quoteState(MeltQuoteState.UNPAID))
    ).rejects.toThrow("could not split");
    expect(notes.notifyApiError).toHaveBeenCalled();
    expect(proofs.setReserved).not.toHaveBeenCalled();

    notes.notifyApiError.mockClear();
    self.send = vi.fn(async () => {
      throw new Error("no balance");
    });
    await expect(
      run(self, w, quoteState(MeltQuoteState.UNPAID), true)
    ).rejects.toThrow("no balance");
    expect(notes.notifyApiError).not.toHaveBeenCalled();
  });

  it("succeeds, keeps change and clears the pending payment", async () => {
    const w = fakeWallet();
    w.completeMelt.mockResolvedValueOnce({
      quote: { ...QUOTE, state: MeltQuoteState.PAID },
      change: [p("c", 2)],
      outputData: [{ x: 1 }],
    } as any);
    const self = walletThis(w);
    await run(self, w, quoteState(MeltQuoteState.PAID));
    expect(proofs.addMissingProofs).toHaveBeenCalledWith([p("c", 2)]);
    expect(self.setMeltChangeOutputData).toHaveBeenCalledWith("mq", [{ x: 1 }]);
    expect(self.updateOutgoingInvoiceInHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({ fee_paid: 0 }),
      { status: "paid", amount: -100 }
    );
    expect(notes.notifySuccess).toHaveBeenCalled();
    expect(self.payInvoiceData.show).toBe(false);
  });

  it("keeps the payment open when the mint says it's pending or paid", async () => {
    const w = fakeWallet();
    w.completeMelt.mockResolvedValueOnce({
      quote: { ...QUOTE, state: MeltQuoteState.UNPAID },
    } as any);
    const self = walletThis(w);
    await expect(
      run(self, w, quoteState(MeltQuoteState.PENDING))
    ).rejects.toThrow("Invoice not paid.");
    expect(self.removeOutgoingInvoiceFromHistory).not.toHaveBeenCalled();
    expect(self.payInvoiceData.show).toBe(false);
    expect(self.payInvoiceData.paying).toBe(false);
  });

  it("leaves an unanswered melt to the background checker", async () => {
    const w = fakeWallet();
    w.completeMelt.mockRejectedValueOnce(new Error("socket hang up"));
    const self = walletThis(w);
    await expect(
      run(self, w, quoteState(MeltQuoteState.UNPAID))
    ).rejects.toThrow("socket hang up");
    expect(
      useTransactionWorkerStore().addOutgoingInvoiceToChecker
    ).toHaveBeenCalledWith("mq");
    // Vouchers stay reserved: nothing freed or removed.
    expect(proofs.setReserved).toHaveBeenCalledTimes(1);
    expect(self.removeOutgoingInvoiceFromHistory).not.toHaveBeenCalled();
  });

  it("frees refused inputs but keeps ones another melt holds", async () => {
    const w = fakeWallet({ b: CheckStateEnum.PENDING });
    w.completeMelt.mockRejectedValueOnce(
      new MintOperationError(11002, "Token pending")
    );
    const self = walletThis(w);
    await expect(
      run(self, w, quoteState(MeltQuoteState.UNPAID))
    ).rejects.toThrow("wallet.notifications.vouchers_held_by_mint");
    expect(proofs.setReserved).toHaveBeenCalledWith(
      [expect.objectContaining({ secret: "a" })],
      false
    );
    expect(proofs.setReserved).toHaveBeenCalledWith(
      [expect.objectContaining({ secret: "b" })],
      true,
      melt.MINT_LOCKED
    );
    expect(self.removeOutgoingInvoiceFromHistory).toHaveBeenCalledWith("mq");
    expect(notes.notifyWarning).toHaveBeenCalled();
    expect(notes.notifyApiError).not.toHaveBeenCalled();
  });

  it("frees the inputs anyway when the mint can't be asked", async () => {
    const w = fakeWallet();
    w.prepareMelt.mockRejectedValueOnce(new Error("bad quote"));
    w.checkProofsStates.mockRejectedValueOnce(new Error("offline"));
    const self = walletThis(w);
    await expect(
      run(self, w, quoteState(MeltQuoteState.UNPAID))
    ).rejects.toThrow("bad quote");
    expect(proofs.setReserved).toHaveBeenLastCalledWith(
      [
        expect.objectContaining({ secret: "a" }),
        expect.objectContaining({ secret: "b" }),
      ],
      false
    );
    expect(notes.notifyApiError).toHaveBeenCalled();
  });
});

describe("checking an outgoing payment later", () => {
  const check = (self: any, state: MeltQuoteState, verbose = true) =>
    melt.checkOutgoingInvoiceGeneric.call(
      self,
      "mq",
      verbose,
      vi.fn(async () => ({ ...QUOTE, state } as any))
    );

  it("waits out the grace period before calling a melt failed", async () => {
    const w = fakeWallet();
    const self = walletThis(w);
    self.invoiceHistory = [
      { quote: "mq", mint: MINT, unit: "sat", date: new Date().toISOString() },
    ];
    await expect(check(self, MeltQuoteState.UNPAID, false)).rejects.toThrow(
      "Not at the mine yet"
    );
    expect(self.removeOutgoingInvoiceFromHistory).not.toHaveBeenCalled();

    self.invoiceHistory[0].date = new Date(
      Date.now() - melt.MELT_GRACE_MS - 1000
    ).toISOString();
    await check(self, MeltQuoteState.UNPAID);
    expect(self.removeOutgoingInvoiceFromHistory).toHaveBeenCalledWith("mq");
    expect(notes.notifyWarning).toHaveBeenCalled();
  });

  it("says a pending payment is still pending", async () => {
    const self = walletThis(fakeWallet());
    self.invoiceHistory = [{ quote: "mq", mint: MINT, unit: "sat" }];
    await expect(check(self, MeltQuoteState.PENDING)).rejects.toThrow(
      "not paid yet"
    );
    expect(notes.notify).toHaveBeenCalled();
    expect(notes.notifyApiError).toHaveBeenCalled();
  });

  it("refuses unknown payments and mines", async () => {
    const self = walletThis(fakeWallet());
    await expect(check(self, MeltQuoteState.PAID)).rejects.toThrow(
      "invoice not found"
    );
    self.invoiceHistory = [{ quote: "mq", mint: "https://gone", unit: "sat" }];
    await expect(check(self, MeltQuoteState.PAID)).rejects.toThrow(
      "mint not found"
    );
  });

  it("names the pool when a redemption finishes", async () => {
    const { useWalletNotificationsStore } = await import(
      "src/stores/walletNotifications"
    );
    const notifier = useWalletNotificationsStore();
    const done = vi
      .spyOn(notifier, "notifyRedemptionFinished")
      .mockResolvedValue(true);
    const { useHashpoolMinerStore } = await import("src/stores/hashpoolMiner");
    const after = vi
      .spyOn(useHashpoolMinerStore(), "afterRedemption")
      .mockRejectedValue(new Error("offline"));
    const self = walletThis(fakeWallet());
    self.t = (k: string, p?: any) => (p ? `${k} ${JSON.stringify(p)}` : k);
    vi.spyOn(useUiStore(), "formatAmountFit").mockReturnValue("5.78 PiH");
    vi.spyOn(useUiStore(), "formatCurrency").mockReturnValue("5,919 TiH");
    self.finalizePaidMeltInvoice = vi.fn(async () => ({
      spentProofs: [],
      amountPaid: 5919,
    }));
    const redemption = (pool_url: string) => ({
      quote: "mq",
      mint: MINT,
      unit: "tih",
      type: "hashrate",
      request: JSON.stringify({ pool_url, worker_name: "w" }),
    });
    self.invoiceHistory = [
      redemption("stratum+ssl://stratum.braiins.com:3443"),
    ];
    await check(self, MeltQuoteState.PAID);
    expect(done).toHaveBeenCalledWith(5919, "tih", "Braiins Pool", "mq");
    // A Hashpool key gets its count re-read (a failure stays quiet).
    expect(after).toHaveBeenCalledWith(
      "stratum+ssl://stratum.braiins.com:3443",
      "w",
      expect.any(Array)
    );
    expect(notes.notifySuccess).toHaveBeenLastCalledWith(
      'wallet.notifications.mined_at {"amount":"5.78 PiH","pool":"Braiins Pool"}'
    );
    // An unknown pool goes by its host.
    self.invoiceHistory = [redemption("stratum+tcp://pool.example:3333")];
    await check(self, MeltQuoteState.PAID);
    expect(done).toHaveBeenLastCalledWith(5919, "tih", "pool.example", "mq");
    // No readable request: no pool to name.
    self.invoiceHistory = [{ ...redemption(""), request: "" }];
    await check(self, MeltQuoteState.PAID);
    expect(done).toHaveBeenLastCalledWith(5919, "tih", "", "mq");
    expect(notes.notifySuccess).toHaveBeenLastCalledWith(
      'wallet.notifications.mined {"amount":"5.78 PiH"}'
    );
    // A Lightning payment isn't a redemption.
    done.mockClear();
    self.invoiceHistory = [{ ...redemption(""), type: "bolt11" }];
    await check(self, MeltQuoteState.PAID);
    expect(done).not.toHaveBeenCalled();
    expect(notes.notifySuccess).toHaveBeenLastCalledWith(
      'wallet.notifications.sent {"amount":"5,919 TiH"}'
    );
  });

  it("can't rebuild change without the saved outputs", async () => {
    const self = walletThis(fakeWallet());
    self.invoiceHistory = [{ quote: "mq", mint: MINT, unit: "sat" }];
    await expect(
      melt.finalizePaidMeltInvoice.call(
        self,
        "mq",
        fakeWallet() as any,
        { ...QUOTE, change: [{ id: "ks", amount: 1, C_: "c" }] },
        []
      )
    ).rejects.toThrow("missing melt change recovery data");
  });
});

describe("a paid melt whose answer left out its change", () => {
  const KS = "009a1f293253e41e";
  const blanks = [1, 2, 4].map((a) => OutputData.createSingleRandomData(a, KS));
  const saved = blanks.map((o) => OutputData.serialize(o));
  const sig = (amount: number, C_: string) => ({ id: KS, amount, C_ });

  function setup(restore: any) {
    const w = {
      ...fakeWallet(),
      mint: { mintUrl: MINT, restore },
      createMeltChangeProofs: vi.fn((od: any[], sigs: any[]) =>
        sigs.map((s, i) => ({
          id: s.id,
          amount: Number(s.amount),
          secret: `change-${od[i].blindedMessage.B_}`,
          C: s.C_,
        }))
      ),
    };
    const self = walletThis(w);
    self.checkProofsSpendable = vi.fn(async (ps: any[]) => ps);
    self.invoiceHistory = [
      { quote: "mq", mint: MINT, unit: "tih", meltChangeOutputData: saved },
    ];
    const quote = { ...QUOTE, amount: 1, fee_reserve: 9, state: "PAID" };
    const run = () =>
      melt.finalizePaidMeltInvoice.call(self, "mq", w as any, quote, [
        p("in", 10),
      ]);
    return { w, self, run };
  }

  it("gets it back by restore and pairs each signature with its blank", async () => {
    // The mint signed the 4 and the 1, and answers in its own order.
    const restore = vi.fn(async () => ({
      outputs: [blanks[2].blindedMessage, blanks[0].blindedMessage],
      signatures: [sig(4, "c4"), sig(1, "c1")],
    }));
    const { w, self, run } = setup(restore);
    const out = await run();
    expect(restore).toHaveBeenCalledWith({
      outputs: blanks.map((b) => b.blindedMessage),
    });
    const [od, sigs] = w.createMeltChangeProofs.mock.calls[0];
    expect(od.map((o: any) => o.blindedMessage.B_)).toEqual([
      blanks[2].blindedMessage.B_,
      blanks[0].blindedMessage.B_,
    ]);
    expect(sigs.map((x: any) => x.C_)).toEqual(["c4", "c1"]);
    expect(proofs.addMissingProofs).toHaveBeenCalledTimes(1);
    expect(out.returnedChange).toBe(5);
    // 10 sent, 5 back: 5 spent.
    expect(out.amountPaid).toBe(5);
    expect(self.updateOutgoingInvoiceInHistory).toHaveBeenCalledWith(
      expect.anything(),
      { status: "paid", amount: -5 }
    );
    expect(self.clearMeltChangeOutputData).toHaveBeenCalledWith("mq");
  });

  it("finishes without change when the mint signed none", async () => {
    const { w, run } = setup(
      vi.fn(async () => ({ outputs: [], signatures: [] }))
    );
    const out = await run();
    expect(w.createMeltChangeProofs).not.toHaveBeenCalled();
    expect(out.amountPaid).toBe(10);
  });

  it("finishes without change when the mint refuses to restore", async () => {
    const { self, run } = setup(
      vi.fn(async () => {
        throw new HttpResponseError("no NUT-09", 404);
      })
    );
    const out = await run();
    expect(out.returnedChange).toBe(0);
    expect(self.clearMeltChangeOutputData).toHaveBeenCalled();
  });

  it("keeps the blanks to try again when the mint doesn't answer", async () => {
    const { self, run } = setup(
      vi.fn(async () => {
        throw new Error("network down");
      })
    );
    await expect(run()).rejects.toThrow("network down");
    expect(self.clearMeltChangeOutputData).not.toHaveBeenCalled();
    expect(self.updateOutgoingInvoiceInHistory).not.toHaveBeenCalled();
  });

  it("doesn't restore when the answer has the change", async () => {
    const restore = vi.fn();
    const { w, self } = setup(restore);
    const out = await melt.finalizePaidMeltInvoice.call(
      self,
      "mq",
      w as any,
      { ...QUOTE, amount: 1, fee_reserve: 9, change: [sig(2, "c2")] },
      [p("in", 10)]
    );
    expect(restore).not.toHaveBeenCalled();
    expect(out.returnedChange).toBe(2);
  });
});
