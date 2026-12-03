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
          : real.CheckStateEnum.UNSPENT,
      }));
    }
  }
  return { ...real, Mint: FakeMint, Wallet: FakeWallet };
});

const { useRestoreStore } = await import("src/stores/restore");
const { useMintsStore } = await import("src/stores/mints");
const { useProofsStore } = await import("src/stores/proofs");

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
const advance = vi.fn(async () => undefined);

beforeEach(() => {
  wallet.store = reactive({
    mnemonicToSeedSync: vi.fn(() => new Uint8Array(64)),
    keysetCounter: vi.fn(() => 0),
    getOrCreateCounterSource: vi.fn(() => ({ advanceToAtLeast: advance })),
    syncCounterToStorage: vi.fn(),
  });
  Object.values(notes).forEach((n) => n.mockClear());
  advance.mockClear();
  mint.keysets = [{ id: "ks1", unit: "sat" }];
  mint.batches = {};
  mint.spent = new Set();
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
