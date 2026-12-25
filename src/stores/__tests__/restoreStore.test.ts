// Restoring ecash from a seed (NUT-09/13): batches of deterministic
// outputs per keyset until two empty batches, the keyset counter moved
// past the last signed output, spent proofs dropped. The mint is a fake
// cashu-ts Mint/Wallet.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notify: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

/** What the fake mint returns per keyset: restore batches and states. */
const mint = vi.hoisted(() => ({
  keysets: [] as any[],
  batches: {} as Record<string, any[]>,
  spent: new Set<string>(),
  pending: new Set<string>(),
  restoreError: false,
}));
vi.mock("@cashu/cashu-ts", async (orig) => {
  const real = await orig<any>();
  class FakeMint {
    constructor(public url: string) {}
    async getKeySets() {
      return { keysets: mint.keysets };
    }
  }
  class FakeWallet {
    unit: string;
    constructor(_m: any, opts: any) {
      this.unit = opts.unit;
    }
    async loadMint() {}
    async restore(start: number, _n: number, { keysetId }: any) {
      if (mint.restoreError && start === 0) throw new Error("mint down");
      const batch = mint.batches[keysetId]?.[start / 200] ?? [];
      return {
        proofs: batch,
        lastCounterWithSignature: batch.length
          ? start + batch.length - 1
          : undefined,
      };
    }
    async checkProofsStates(proofs: any[]) {
      return proofs.map((p) => ({
        state: mint.spent.has(p.secret)
          ? real.CheckStateEnum.SPENT
          : mint.pending.has(p.secret)
          ? real.CheckStateEnum.PENDING
          : real.CheckStateEnum.UNSPENT,
      }));
    }
  }
  return { ...real, Mint: FakeMint, Wallet: FakeWallet };
});

const { useRestoreStore } = await import("src/stores/restore");
const { useMintsStore } = await import("src/stores/mints");
const { useProofsStore } = await import("src/stores/proofs");
const { usePaymentHistoryStore } = await import("src/stores/paymentHistory");
const { useTransactionWorkerStore } = await import(
  "src/stores/transactionWorker"
);

const MINT = "https://mint.example";
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const p = (secret: string, amount = 8, id = "ks1") => ({
  id,
  amount,
  secret,
  C: "c",
});

let added: any[] = [];
let lookups: { url: string; secrets: string[] }[] = [];
let answer: { status: number; body: any } = { status: 404, body: {} };
let payments: any[] = [];
const checker = vi.fn();
const advance = vi.fn(async () => undefined);

beforeEach(() => {
  wallet.store = reactive({
    mnemonicToSeedSync: vi.fn(() => new Uint8Array(64)),
    keysetCounter: vi.fn(() => 0),
    getOrCreateCounterSource: vi.fn(() => ({ advanceToAtLeast: advance })),
    syncCounterToStorage: vi.fn(),
    invoiceHistory: [],
    syncPaymentHistoryCache: vi.fn(),
  });
  lookups = [];
  answer = { status: 404, body: {} };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: any) => {
      lookups.push({ url, secrets: JSON.parse(init.body).secrets });
      return {
        ok: answer.status < 300,
        status: answer.status,
        json: async () => answer.body,
      };
    })
  );
  payments = [];
  usePaymentHistoryStore().addPayment = vi.fn(async (i: any) => {
    payments.push(i);
  }) as any;
  checker.mockClear();
  (useTransactionWorkerStore() as any).addOutgoingInvoiceToChecker = checker;
  Object.values(notes).forEach((n) => n.mockClear());
  advance.mockClear();
  mint.keysets = [{ id: "ks1", unit: "sat" }];
  mint.batches = {};
  mint.spent = new Set();
  mint.pending = new Set();
  mint.restoreError = false;
  useMintsStore().activateMintUrl = vi.fn(async () => undefined) as any;
  const proofs = useProofsStore();
  proofs.proofs = [p("have")] as any;
  added = [];
  proofs.addProofs = vi.fn(async (ps: any[]) => {
    added.push(...ps);
  }) as any;
  useRestoreStore().mnemonicToRestore = MNEMONIC;
});

describe("restoring a mint from the seed", () => {
  it("restores unspent proofs we don't already have", async () => {
    mint.batches.ks1 = [[p("a"), p("b"), p("spent"), p("have")]];
    mint.spent.add("spent");
    const restore = useRestoreStore();
    await restore.restoreMint(MINT);
    expect(added.map((x) => x.secret)).toEqual(["a", "b"]);
    expect(advance).toHaveBeenCalledWith("ks1", 4);
    expect(wallet.store.syncCounterToStorage).toHaveBeenCalledWith("ks1", 4);
    expect(notes.notifySuccess).toHaveBeenCalled();
    expect(restore.restoreCounter).toBe(4);
    expect(restore.restoringState).toBe(false);
    expect(restore.restoringMint).toBe("");
  });

  it("keeps the counter when it is already past the restored outputs", async () => {
    mint.batches.ks1 = [[p("a")]];
    wallet.store.keysetCounter = vi.fn(() => 50);
    await useRestoreStore().restoreMint(MINT);
    expect(advance).not.toHaveBeenCalled();
  });

  it("says when there was nothing to restore", async () => {
    mint.keysets = [
      { id: "ks1", unit: "sat" },
      { id: "ks2", unit: "usd" },
    ];
    mint.restoreError = true;
    await useRestoreStore().restoreMint(MINT);
    expect(added).toEqual([]);
    expect(notes.notify).toHaveBeenCalled();
  });

  it("needs a seed and reports a mint that fails", async () => {
    const restore = useRestoreStore();
    restore.mnemonicToRestore = "";
    await restore.restoreMint(MINT);
    expect(notes.notifyError).toHaveBeenCalledTimes(1);

    restore.mnemonicToRestore = MNEMONIC;
    useMintsStore().activateMintUrl = vi.fn(async () => {
      throw new Error("unreachable");
    }) as any;
    await restore.restoreMint(MINT);
    expect(notes.notifyError).toHaveBeenCalledTimes(2);
    expect(restore.restoringState).toBe(false);
  });
});

describe("restoring redemptions from the seed", () => {
  const found = (quote: string, state: string, extra: any = {}) => ({
    redemption: "r-" + quote,
    quote,
    request: '{"pool_url":"stratum+ssl://pool:3333","worker_name":"me"}',
    unit: "tih",
    amount: 1024,
    fee_reserve: 976,
    state,
    created_time: 1766000000,
    paid_time: state === "PAID" ? 1766003600 : null,
    spent_tih: state === "PAID" ? 1500 : null,
    ...extra,
  });

  it("asks the mine with spent and pending secrets and adds what History lacks", async () => {
    mint.batches.ks1 = [[p("a"), p("spent"), p("held")]];
    mint.spent.add("spent");
    mint.pending.add("held");
    wallet.store.invoiceHistory = [{ quote: "known" }];
    answer = {
      status: 200,
      body: {
        redemptions: [
          found("q1", "PAID"),
          found("q2", "PENDING"),
          found("known", "PAID"),
        ],
      },
    };
    await useRestoreStore().restoreMint(MINT);
    // A voucher held by an open redemption is not spendable.
    expect(added.map((x) => x.secret)).toEqual(["a"]);
    expect(lookups).toEqual([
      {
        url: MINT + "/v1/hashu/redemptions/restore",
        secrets: ["spent", "held"],
      },
    ]);
    expect(payments.map((x) => [x.quote, x.status, x.amount])).toEqual([
      ["q1", "paid", -1500],
      ["q2", "pending", -2000],
    ]);
    expect(checker).toHaveBeenCalledWith("q2", true);
    expect(checker).toHaveBeenCalledTimes(1);
    expect(wallet.store.syncPaymentHistoryCache).toHaveBeenCalled();
    expect(notes.notifySuccess).toHaveBeenCalledTimes(2);
  });

  it("counts found redemptions as something restored", async () => {
    mint.batches.ks1 = [[p("spent")]];
    mint.spent.add("spent");
    answer = { status: 200, body: { redemptions: [found("q1", "PAID")] } };
    await useRestoreStore().restoreMint(MINT);
    expect(payments).toHaveLength(1);
    expect(notes.notify).not.toHaveBeenCalled();
  });

  it("skips the lookup with nothing spent and survives a failing mine", async () => {
    mint.batches.ks1 = [[p("a")]];
    await useRestoreStore().restoreMint(MINT);
    expect(lookups).toEqual([]);

    mint.spent.add("a");
    answer = { status: 500, body: {} };
    await useRestoreStore().restoreMint(MINT);
    expect(lookups).toHaveLength(1);
    expect(payments).toEqual([]);
    expect(notes.notifyError).not.toHaveBeenCalled();
  });
});
