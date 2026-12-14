import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutputData } from "@cashu/cashu-ts";
import { AUTO_CLAIM_MS, useEpochsStore } from "src/stores/epochs";
import { useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import type { HashuEpochIndex } from "src/js/hashu-epochs";

// The proofs store is replaced by a plain in-memory one.
const p = vi.hoisted(() => ({
  proofs: [] as any[],
  addProofs: vi.fn(async (ps: any[]) => {
    p.proofs.push(...ps);
  }),
  removeProofs: vi.fn(async (ps: any[]) => {
    p.proofs = p.proofs.filter((x) => !ps.includes(x));
  }),
  setReserved: vi.fn(async (ps: any[], reserved: boolean) => {
    ps.forEach((x) => (x.reserved = reserved));
  }),
  updateActiveProofs: vi.fn(),
}));
vi.mock("src/stores/proofs", () => ({
  useProofsStore: () => ({
    get proofs() {
      return p.proofs;
    },
    addProofs: p.addProofs,
    removeProofs: p.removeProofs,
    setReserved: p.setReserved,
    updateActiveProofs: p.updateActiveProofs,
    sumProofs: (ps: any[]) => ps.reduce((s, x) => s + x.amount, 0),
    serializeProofs: (ps: any[]) => `token(${ps.map((x) => x.amount)})`,
  }),
}));

// Token history: only the pending entry a send adds.
const t = vi.hoisted(() => ({
  addPendingToken: vi.fn(() => "h1"),
  historyTokens: [] as any[],
}));
vi.mock("src/stores/tokens", () => ({
  useTokensStore: () => ({
    addPendingToken: t.addPendingToken,
    get historyTokens() {
      return t.historyTokens;
    },
  }),
}));

// The wallet store: counters, seed and a scripted mint wallet.
const w = vi.hoisted(() => ({
  reserve: vi.fn(async (_id: string, n: number) => ({ start: 7, count: n })),
  syncCounterToStorage: vi.fn(),
  mintWallet: null as any,
  mintWalletArgs: [] as any[],
  send: vi.fn(),
  sendToLock: vi.fn(),
  redeemed: [] as string[],
  redeem: vi.fn(),
}));
vi.mock("src/stores/wallet", () => ({
  useWalletStore: () => ({
    seed: new Uint8Array(64),
    getOrCreateCounterSource: () => ({ reserve: w.reserve }),
    syncCounterToStorage: w.syncCounterToStorage,
    mintWallet: async (...args: any[]) => {
      w.mintWalletArgs.push(args);
      return w.mintWallet;
    },
    send: w.send,
    sendToLock: w.sendToLock,
    redeem: w.redeem,
  }),
}));

// Hashpool ehash swapped back for TiH at the mine (roll forward).
const hp = vi.hoisted(() => ({
  swapForTih: vi.fn(async (..._a: any[]): Promise<number> => 1024),
}));
vi.mock("src/stores/hashpoolMiner", () => ({
  useHashpoolMinerStore: () => ({ swapForTih: hp.swapForTih }),
}));

// The mine's live info: stock and the ehash pools it takes.
const pr = vi.hoisted(() => ({
  reach: true,
  stock: { availableTih: 100000, minBuyTih: 1024 } as any,
  pools: ["https://pool.example"],
  state: { hashuStock: {} as any, hashuEhashMints: {} as any },
}));
vi.mock("src/stores/price", () => ({
  usePriceStore: () => ({
    get hashuStock() {
      return pr.state.hashuStock;
    },
    get hashuEhashMints() {
      return pr.state.hashuEhashMints;
    },
    fetchHashuInfo: vi.fn(async (url: string) => {
      if (!pr.reach) return;
      pr.state.hashuStock = {
        [url]: { ...pr.stock, updated: Date.now() },
      };
      pr.state.hashuEhashMints = { [url]: pr.pools };
    }),
  }),
}));

const MINT = "https://mine.example/";
const NOW = 1_800_000_000;

const index: HashuEpochIndex = {
  tip_height: 470 * 2016 + 1500,
  epoch: 470,
  blocks_left: 516,
  ends_at: NOW + 516 * 600,
  horizon_hours: 336,
  epochs: [
    {
      epoch: 470,
      start_height: 470 * 2016,
      end_height: 471 * 2016,
      starts_at: NOW - 1500 * 600,
      keyset_id: "k470",
      current: true,
      free_tih: 1000,
    },
    {
      epoch: 471,
      start_height: 471 * 2016,
      end_height: 472 * 2016,
      starts_at: NOW + 516 * 600,
      keyset_id: "k471",
      current: false,
      free_tih: 5000,
    },
  ],
  keysets: {
    k470: { epoch: 470, perpetual: false, active: true },
    k469: { epoch: 469, perpetual: false, active: false },
    kperp: { epoch: null, perpetual: true, active: false },
  },
};

const keys = (id: string) => ({ id, unit: "tih", keys: { 1: "02aa" } });

/** Routes fetch by URL suffix; each value is a body or a Response. */
function routes(table: Record<string, any>) {
  const calls: Array<{ url: string; init?: any }> = [];
  const fn = vi.fn(async (url: string, init?: any) => {
    calls.push({ url, init });
    const hit = Object.keys(table).find((k) => url.endsWith(k));
    if (!hit) return new Response("not found", { status: 404 });
    const v = table[hit];
    if (v instanceof Response) return v.clone();
    if (typeof v === "function") return v(url, init);
    return new Response(JSON.stringify(v), { status: 200 });
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

function addMint(extra: Partial<any> = {}) {
  const mints = useMintsStore();
  mints.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [
        { id: "k470", unit: "tih", active: true },
        { id: "k469", unit: "tih", active: false },
        { id: "kperp", unit: "tih", active: false },
        { id: "ksat", unit: "sat", active: true },
      ],
      ...extra,
    } as any,
  ];
  return mints.mints[0];
}

/** Fake outputs: one per set bit, each turning a signature into a proof. */
function fakeOutputs() {
  return vi
    .spyOn(OutputData, "createDeterministicData")
    .mockImplementation((amount: any, _seed: any, counter: number) => {
      const out: any[] = [];
      let a = Number(amount);
      let bit = 1;
      let i = 0;
      while (a > 0) {
        if (a & 1) {
          const n = counter + i++;
          const amt = bit;
          out.push({
            blindedMessage: { amount: amt, id: "x", B_: `B${n}` },
            toProof: (sig: any, k: any) => ({
              id: k.id,
              amount: amt,
              secret: `s${n}`,
              C: sig.C_,
            }),
          });
        }
        a >>= 1;
        bit <<= 1;
      }
      return out as any;
    });
}

const sigsFor = (body: any) => ({
  signatures: body.outputs.map((o: any) => ({
    C_: `C-${o.B_}`,
    amount: o.amount,
  })),
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW * 1000);
  p.proofs = [];
  vi.clearAllMocks();
  localStorage.clear();
  // Refreshing after a purchase or conversion fetches every epoch keyset's
  // keys; tests that don't serve them get a warning, which is expected.
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("epoch index", () => {
  it("locks future-epoch vouchers and lets the rest be spent", () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    epochs.tick();
    expect([...epochs.lockedIds]).toEqual(["k471"]);
    expect(epochs.isLocked("k471")).toBe(true);
    expect(epochs.isLocked("k470")).toBe(false);
    const proofs = [{ id: "k470" }, { id: "k471" }, { id: "kperp" }];
    expect(epochs.spendable(proofs)).toEqual([{ id: "k470" }, { id: "kperp" }]);
  });

  it("leaves ended epochs' vouchers out of what can be spent", () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    epochs.tick();
    expect([...epochs.endedIds]).toEqual(["k469"]);
    // Ended epochs don't count as locked (that is future epochs only).
    expect(epochs.isLocked("k469")).toBe(false);
    const proofs = [{ id: "k469" }, { id: "k470" }, { id: "kperp" }];
    expect(epochs.spendable(proofs)).toEqual([{ id: "k470" }, { id: "kperp" }]);
  });

  it("spends everything when no mint has epochs", () => {
    const epochs = useEpochsStore();
    const proofs = [{ id: "a" }];
    expect(epochs.spendable(proofs)).toBe(proofs);
  });

  it("uses a fresh index without fetching, and refetches when forced", async () => {
    const mint = addMint();
    const epochs = useEpochsStore();
    const calls = routes({
      "/v1/hashu/epochs": index,
      "/v1/keys/k470": { keysets: [keys("k470")] },
      "/v1/keys/k471": { keysets: [keys("k471")] },
    });
    expect(await epochs.refresh(MINT)).toEqual(index);
    expect(calls.map((c) => c.url)).toEqual([
      "https://mine.example/v1/hashu/epochs",
      "https://mine.example/v1/keys/k470",
      "https://mine.example/v1/keys/k471",
    ]);
    // The future keyset is added (inactive) so its vouchers can be read.
    expect(mint.keys.map((k: any) => k.id)).toEqual(["k470", "k471"]);
    expect(mint.keysets.find((k: any) => k.id === "k471")).toMatchObject({
      unit: "tih",
      active: false,
    });
    expect(p.updateActiveProofs).toHaveBeenCalled();

    calls.length = 0;
    await epochs.refresh(MINT);
    expect(calls).toEqual([]);

    await epochs.refresh(MINT, true);
    expect(calls.map((c) => c.url)).toEqual([
      "https://mine.example/v1/hashu/epochs",
    ]);
  });

  it("refetches an index older than ten minutes", async () => {
    addMint();
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 - 11 * 60e3 } };
    const calls = routes({ "/v1/hashu/epochs": index });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await epochs.refresh(MINT);
    expect(calls[0].url).toBe("https://mine.example/v1/hashu/epochs");
  });

  it("keeps the last index when the mint stops answering", async () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: 0 } };
    routes({});
    expect(await epochs.refresh(MINT, true)).toEqual(index);
    expect(epochs.index(MINT)).toEqual(index);
  });

  it("returns nothing for a mint without epochs", async () => {
    const epochs = useEpochsStore();
    routes({});
    expect(await epochs.refresh(MINT)).toBeUndefined();
  });

  it("warns and carries on when a keyset's keys can't be fetched", async () => {
    addMint();
    const epochs = useEpochsStore();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    routes({
      "/v1/hashu/epochs": index,
      "/v1/keys/k470": { keysets: [keys("other")] },
    });
    await epochs.refresh(MINT);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][2])).toMatch("keys for k470: missing");
    expect(String(warn.mock.calls[1][2])).toMatch("keys for k471: 404");
  });
});

describe("keys", () => {
  it("needs the mint, and reuses keys it already has", async () => {
    const epochs = useEpochsStore();
    await expect(epochs.keysFor(MINT, "k1")).rejects.toThrow("mint not found");
    addMint({ keys: [keys("k470")] });
    routes({});
    expect(await epochs.keysFor(MINT, "k470")).toEqual(keys("k470"));
  });
});

describe("balances and expired vouchers", () => {
  it("groups the mint's unreserved TiH by epoch", () => {
    const epochs = useEpochsStore();
    expect(epochs.balances(MINT)).toEqual([]);
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    expect(epochs.balances(MINT)).toEqual([]);
    addMint();
    epochs.tick();
    p.proofs = [
      { id: "k470", amount: 4 },
      { id: "k469", amount: 8 },
      { id: "k469", amount: 2, reserved: true },
      { id: "ksat", amount: 100 },
    ];
    const rows = epochs.balances(MINT);
    expect(rows.map((r) => [r.status, r.epoch, r.amount])).toEqual([
      ["current", 470, 4],
      ["expired", 469, 8],
    ]);
  });

  it("lists expired vouchers, all or for one epoch", () => {
    const epochs = useEpochsStore();
    expect(epochs.expiredProofs(MINT)).toEqual([]);
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    epochs.tick();
    const old = { id: "k469", amount: 8 };
    p.proofs = [
      old,
      { id: "k469", amount: 1, reserved: true },
      { id: "k470", amount: 4 },
    ];
    expect(epochs.expiredProofs(MINT)).toEqual([old]);
    expect(epochs.expiredProofs(MINT, 469)).toEqual([old]);
    expect(epochs.expiredProofs(MINT, 468)).toEqual([]);
  });
});

describe("sending future vouchers", () => {
  it("sends from the epoch's keyset and keeps the change in it", async () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    epochs.tick();
    const mint = addMint({ keys: [keys("k471")] });
    mint.keysets.push({ id: "k471", unit: "tih", active: false });
    const future = [
      { id: "k471", amount: 16 },
      { id: "k471", amount: 4 },
    ];
    p.proofs = [
      ...future,
      { id: "k471", amount: 1, reserved: true },
      { id: "k470", amount: 8 },
    ];
    expect(epochs.futureProofs(MINT, 471)).toEqual(future);
    // Not a future epoch, or not one the index lists.
    expect(epochs.futureProofs(MINT, 470)).toEqual([]);
    expect(epochs.futureProofs(MINT, 480)).toEqual([]);
    w.mintWallet = { mint: { mintUrl: MINT } };
    w.mintWalletArgs = [];
    w.send.mockResolvedValue({
      keepProofs: [{ id: "k471", amount: 4 }],
      sendProofs: [{ id: "k471", amount: 16 }],
    });
    const res = await epochs.sendFuture(MINT, 471, 16);
    expect(w.mintWalletArgs[0]).toEqual([MINT, "tih", true, "k471"]);
    expect(w.send).toHaveBeenCalledWith(
      future,
      w.mintWallet,
      16,
      true,
      false,
      "normal",
      "k471"
    );
    expect(res.token).toBe("token(16)");
    expect(res.proofs).toEqual([{ id: "k471", amount: 16 }]);
    expect(t.addPendingToken).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: -16,
        token: "token(16)",
        unit: "tih",
        mint: MINT,
        status: "pending",
      })
    );
    expect(res.historyToken.id).toBe("h1");
  });

  it("locks the token to the receiver's key when asked", async () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    epochs.tick();
    const mint = addMint({ keys: [keys("k471")] });
    mint.keysets.push({ id: "k471", unit: "tih", active: false });
    const future = [{ id: "k471", amount: 16 }];
    p.proofs = [...future];
    w.mintWallet = { mint: { mintUrl: MINT }, keysetId: "k470" };
    w.mintWalletArgs = [];
    w.send.mockClear();
    w.sendToLock.mockResolvedValue({
      keepProofs: [],
      sendProofs: [{ id: "k471", amount: 16, secret: '["P2PK",{}]' }],
    });
    const key = "02" + "ab".repeat(32);
    const res = await epochs.sendFuture(MINT, 471, 16, key);
    // The lock swap's outputs stay in the epoch: the wallet is bound to
    // its keyset.
    expect(w.mintWalletArgs[0]).toEqual([MINT, "tih", true, "k471"]);
    // The lock swap's outputs name the epoch's keyset, not the wallet's
    // default (which can be the current epoch's).
    expect(w.sendToLock).toHaveBeenCalledWith(
      future,
      w.mintWallet,
      16,
      key,
      "normal",
      "k471"
    );
    expect(w.send).not.toHaveBeenCalled();
    expect(res.proofs[0].secret).toContain("P2PK");
  });

  it("refuses when there is nothing of that epoch", async () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index, fetchedAt: NOW * 1000 } };
    addMint();
    p.proofs = [];
    await expect(epochs.sendFuture(MINT, 471, 1)).rejects.toThrow(
      "no vouchers of epoch 471"
    );
  });
});

describe("outputs", () => {
  it("reserves one counter per output and records the next one", async () => {
    const spy = fakeOutputs();
    const epochs = useEpochsStore();
    const { outputs, counter } = await epochs.outputsFor(keys("k") as any, 5);
    expect(outputs).toHaveLength(2);
    expect(counter).toBe(7);
    expect(w.reserve).toHaveBeenCalledWith("k", 2);
    expect(w.syncCounterToStorage).toHaveBeenCalledWith("k", 9);
    expect(spy.mock.calls[0][2]).toBe(7);
  });

  it("reuses a given counter without reserving", async () => {
    fakeOutputs();
    const epochs = useEpochsStore();
    const { counter } = await epochs.outputsFor(keys("k") as any, 3, 40);
    expect(counter).toBe(40);
    expect(w.reserve).not.toHaveBeenCalled();
  });

  it("refuses a signature count that doesn't match the outputs", () => {
    const epochs = useEpochsStore();
    expect(() => epochs.toProofs([{} as any], [], keys("k") as any)).toThrow(
      "mint returned 0 signatures for 1 outputs"
    );
  });
});

describe("buying a future epoch", () => {
  it("quotes, issues with the epoch's keyset and forgets the quote", async () => {
    addMint();
    fakeOutputs();
    const epochs = useEpochsStore();
    const calls = routes({
      "/v1/hashu/epochs/471/mint/quote/bolt11": {
        quote: "fq",
        request: "lnbc1",
        keyset_id: "k471",
      },
      "/v1/keys/k471": { keysets: [keys("k471")] },
      "/v1/hashu/epochs/mint/fq": (_u: string, init: any) =>
        new Response(JSON.stringify(sigsFor(JSON.parse(init.body)))),
      "/v1/hashu/epochs": index,
    });
    const q = await epochs.requestFutureQuote(MINT, 471, 3);
    expect(q.quote).toBe("fq");
    expect(JSON.parse(calls[0].init.body)).toEqual({ amount: 3, unit: "tih" });
    expect(epochs.futureQuote("fq")).toEqual({
      mint: MINT,
      epoch: 471,
      keysetId: "k471",
      amount: 3,
    });

    const proofs = await epochs.mintFutureQuote("fq");
    expect(proofs.map((x: any) => [x.id, x.amount])).toEqual([
      ["k471", 1],
      ["k471", 2],
    ]);
    expect(p.addProofs).toHaveBeenCalledWith(proofs);
    expect(epochs.futureQuote("fq")).toBeUndefined();
    const body = JSON.parse(
      calls.find((c) => c.url.endsWith("/mint/fq"))!.init.body
    );
    expect(body.outputs.map((o: any) => o.amount)).toEqual([1, 2]);
  });

  it("refuses a quote it doesn't know", async () => {
    const epochs = useEpochsStore();
    await expect(epochs.mintFutureQuote("nope")).rejects.toThrow(
      "not a future-epoch quote"
    );
  });

  it("shows the mint's reason when it refuses", async () => {
    const epochs = useEpochsStore();
    routes({
      "/quote/bolt11": new Response(JSON.stringify({ detail: "sold out" }), {
        status: 400,
      }),
    });
    await expect(epochs.requestFutureQuote(MINT, 471, 3)).rejects.toThrow(
      "sold out"
    );
    routes({
      "/quote/bolt11": new Response("bad gateway", { status: 502 }),
    });
    await expect(epochs.requestFutureQuote(MINT, 471, 3)).rejects.toThrow(
      "bad gateway"
    );
    routes({ "/quote/bolt11": new Response("", { status: 503 }) });
    await expect(epochs.requestFutureQuote(MINT, 471, 3)).rejects.toThrow(
      "503"
    );
  });
});

describe("converting expired vouchers", () => {
  function scriptedMint(opts: {
    completeMelt?: () => Promise<any>;
    checkState?: string;
  }) {
    w.mintWallet = {
      keysetId: "k470",
      createMeltQuote: vi.fn(async () => ({
        quote: "mq",
        amount: 8,
        fee_reserve: 0,
      })),
      prepareMelt: vi.fn(async () => ({ prepared: true })),
      completeMelt: vi.fn(
        opts.completeMelt ?? (async () => ({ quote: { state: "PAID" } }))
      ),
      mint: {
        checkMeltQuote: vi.fn(async () => ({
          state: opts.checkState ?? "UNPAID",
        })),
      },
    };
    return w.mintWallet;
  }

  function convertRoutes() {
    return routes({
      "/v1/hashu/epochs/convert/mq": (_u: string, init: any) =>
        init?.method === "POST"
          ? new Response(JSON.stringify(sigsFor(JSON.parse(init.body))))
          : new Response(JSON.stringify({ epoch: 470, keyset_id: "k470" })),
      "/v1/keys/k470": { keysets: [keys("k470")] },
      "/v1/hashu/epochs": index,
    });
  }

  it("melts the old vouchers and stores new ones in the current epoch", async () => {
    addMint();
    fakeOutputs();
    const mint = scriptedMint({});
    convertRoutes();
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8, secret: "old" }];
    p.proofs = [...old];

    expect(await epochs.convert(MINT, old as any)).toEqual({
      epoch: 470,
      amount: 8,
    });
    const request = JSON.parse(
      mint.createMeltQuote.mock.calls[0][1].request as string
    );
    expect(request).toMatchObject({ epoch: "auto", amount_tih: 8 });
    expect(request.nonce).toMatch(/^[0-9a-f]{16}$/);
    expect(p.proofs.map((x) => [x.id, x.amount])).toEqual([["k470", 8]]);
    expect(epochs.pendingConversions).toEqual([]);
  });

  it("refuses to convert nothing", async () => {
    const epochs = useEpochsStore();
    await expect(epochs.convert(MINT, [])).rejects.toThrow(
      "nothing to convert"
    );
  });

  it("finishes when the melt errors but the mint did take the inputs", async () => {
    addMint();
    fakeOutputs();
    scriptedMint({
      completeMelt: async () => {
        throw new Error("connection dropped");
      },
      checkState: "PAID",
    });
    convertRoutes();
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8 }];
    expect(await epochs.convert(MINT, old as any, 470)).toEqual({
      epoch: 470,
      amount: 8,
    });
  });

  it("gives the vouchers back when the mint didn't take them", async () => {
    scriptedMint({
      completeMelt: async () => {
        throw new Error("rejected");
      },
    });
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8, reserved: false }];
    await expect(epochs.convert(MINT, old as any)).rejects.toThrow("rejected");
    expect(old[0].reserved).toBe(false);
    expect(epochs.pendingConversions).toEqual([]);
  });

  it("gives the vouchers back when the melt isn't settled", async () => {
    scriptedMint({
      completeMelt: async () => ({ quote: { state: "PENDING" } }),
    });
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8 }];
    await expect(epochs.convert(MINT, old as any)).rejects.toThrow(
      "conversion not settled (PENDING)"
    );
    expect(p.setReserved).toHaveBeenLastCalledWith(old, false);
  });

  it("resumes a conversion with the same counter after a reload", async () => {
    addMint();
    const spy = fakeOutputs();
    const epochs = useEpochsStore();
    epochs.pendingConversions = [
      {
        mint: MINT,
        quote: "mq",
        amount: 8,
        epoch: 470,
        keysetId: "k470",
        counter: 30,
      },
    ];
    const calls = convertRoutes();
    await epochs.resumePending();
    expect(spy.mock.calls[0][2]).toBe(30);
    expect(w.reserve).not.toHaveBeenCalled();
    // Epoch and keyset were already known: no GET of the conversion.
    expect(
      calls.filter((c) => !c.init?.method && c.url.endsWith("/mq"))
    ).toEqual([]);
    expect(epochs.pendingConversions).toEqual([]);
  });

  it("keeps an unfinished conversion when the mint still fails", async () => {
    const epochs = useEpochsStore();
    epochs.pendingConversions = [{ mint: MINT, quote: "mq", amount: 8 }];
    routes({});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await epochs.resumePending();
    expect(String(warn.mock.calls[0][2])).toMatch("conversion mq: 404");
    expect(epochs.pendingConversions).toHaveLength(1);
    await expect(epochs.finishConversion("other")).rejects.toThrow(
      "unknown conversion"
    );
  });
});

describe("claiming sealed epochs", () => {
  const POOL = "https://pool.example";
  const sealedIndex: HashuEpochIndex = {
    ...index,
    expired_pool: {
      mint: POOL,
      stratum: "stratum+tcp://pool.example:3333",
      sealed: {
        k469: {
          epoch: 469,
          owed_tih: 24,
          claimed_tih: 0,
          mining_tih: 24,
          mined: true,
          settled: true,
          ehash: { hash_u_1: 96 },
        },
      },
    },
  };

  function scriptedMint(
    completeMelt?: () => Promise<any>,
    checkState = "UNPAID"
  ) {
    w.mintWallet = {
      keysetId: "k470",
      createMeltQuote: vi.fn(async () => ({
        quote: "cq",
        amount: 8,
        fee_reserve: 0,
      })),
      prepareMelt: vi.fn(async () => ({ prepared: true })),
      completeMelt: vi.fn(
        completeMelt ?? (async () => ({ quote: { state: "PAID" } }))
      ),
      mint: { checkMeltQuote: vi.fn(async () => ({ state: checkState })) },
    };
    return w.mintWallet;
  }

  function claimRoutes(body: any = {}) {
    return routes({
      "/v1/hashu/epochs/claim/cq": {
        mint: POOL,
        amount_tih: 8,
        share: { hash_u_1: 32 },
        tokens: { hash_u_1: "cashuBtoken" },
        done: true,
        ...body,
      },
      "/v1/hashu/epochs": sealedIndex,
    });
  }

  beforeEach(() => {
    t.historyTokens = [];
    w.redeem.mockImplementation(async () => {
      const { useReceiveTokensStore } = await import(
        "src/stores/receiveTokensStore"
      );
      w.redeemed.push(useReceiveTokensStore().receiveData.tokensBase64);
    });
    w.redeemed = [];
  });

  it("lists a sealed epoch's vouchers", () => {
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index: sealedIndex, fetchedAt: NOW * 1000 } };
    p.proofs = [
      { id: "k469", amount: 8 },
      { id: "k469", amount: 4, reserved: true },
      { id: "k470", amount: 2 },
    ];
    expect(epochs.sealedProofs(MINT, 469)).toEqual([{ id: "k469", amount: 8 }]);
    expect(epochs.sealedProofs(MINT, 468)).toEqual([]);
  });

  it("melts every voucher of the epoch and receives the pool's tokens", async () => {
    const mints = addMint();
    useMintsStore().mints = [
      mints,
      { url: POOL, keys: [], keysets: [] } as any,
    ];
    const mint = scriptedMint();
    claimRoutes();
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8, secret: "old" }];
    p.proofs = [...old];
    expect(await epochs.claim(MINT, old as any, 469)).toEqual({ hash_u_1: 32 });
    const req = mint.createMeltQuote.mock.calls[0];
    expect(req[0]).toBe("expired");
    expect(JSON.parse(req[1].request)).toMatchObject({
      epoch: 469,
      amount_tih: 8,
    });
    // No change: every input is spent for the claim.
    expect(mint.prepareMelt.mock.calls[0][3]).toMatchObject({
      nut08Change: false,
    });
    expect(w.redeemed).toEqual(["cashuBtoken"]);
    expect(p.proofs).toEqual([]);
    expect(epochs.pendingClaims).toEqual([]);
  });

  it("adds the pool's mint and skips a token already received", async () => {
    addMint();
    const add = vi
      .spyOn(useMintsStore(), "addMint")
      .mockImplementation(async () => ({} as any));
    t.historyTokens = [{ token: "cashuBtoken", amount: 32 }];
    const epochs = useEpochsStore();
    epochs.pendingClaims = [{ mint: MINT, quote: "cq", epoch: 469, amount: 8 }];
    claimRoutes();
    await epochs.resumePending();
    expect(add).toHaveBeenCalledWith({ url: POOL });
    expect(w.redeemed).toEqual([]);
    expect(epochs.pendingClaims).toEqual([]);
  });

  it("keeps the claim while the mine hasn't handed everything over", async () => {
    addMint();
    useMintsStore().mints.push({ url: POOL, keys: [], keysets: [] } as any);
    const epochs = useEpochsStore();
    epochs.pendingClaims = [{ mint: MINT, quote: "cq", epoch: 469, amount: 8 }];
    claimRoutes({ done: false });
    await expect(epochs.finishClaim("cq")).rejects.toThrow(
      "hasn't handed over"
    );
    expect(epochs.pendingClaims).toHaveLength(1);
    await expect(epochs.finishClaim("nope")).rejects.toThrow("unknown claim");
  });

  it("finishes when the melt errors but the mine took the inputs", async () => {
    addMint();
    useMintsStore().mints.push({ url: POOL, keys: [], keysets: [] } as any);
    scriptedMint(async () => {
      throw new Error("connection dropped");
    }, "PAID");
    claimRoutes();
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8 }];
    expect(await epochs.claim(MINT, old as any, 469)).toEqual({ hash_u_1: 32 });
  });

  it("gives the vouchers back when the mine refuses or doesn't settle", async () => {
    scriptedMint(async () => {
      throw new Error("still being mined");
    });
    const epochs = useEpochsStore();
    const old = [{ id: "k469", amount: 8, reserved: false }];
    await expect(epochs.claim(MINT, old as any, 469)).rejects.toThrow(
      "still being mined"
    );
    expect(old[0].reserved).toBe(false);
    scriptedMint(async () => ({ quote: { state: "PENDING" } }));
    await expect(epochs.claim(MINT, old as any, 469)).rejects.toThrow(
      "claim not settled (PENDING)"
    );
    await expect(epochs.claim(MINT, [], 469)).rejects.toThrow(
      "nothing to claim"
    );
    expect(epochs.pendingClaims).toEqual([]);
  });

  describe("a short pot", () => {
    const shortIndex = (claimable: number): HashuEpochIndex => ({
      ...sealedIndex,
      expired_pool: {
        ...sealedIndex.expired_pool!,
        sealed: {
          k469: {
            ...sealedIndex.expired_pool!.sealed.k469,
            short: true,
            claimable_tih: claimable,
            tih_per: { hash_u_1: 1 },
          },
        },
      },
    });

    it("claims the last of its ehash and keeps the rest as change", async () => {
      addMint();
      useMintsStore().mints.push({ url: POOL, keys: [], keysets: [] } as any);
      const mint = scriptedMint(async () => ({
        quote: { state: "PAID" },
        change: [{ id: "k470", amount: 4, secret: "chg" }],
      }));
      claimRoutes();
      const epochs = useEpochsStore();
      epochs.indexes = {
        [MINT]: { index: shortIndex(8), fetchedAt: NOW * 1000 },
      };
      const old = [
        { id: "k469", amount: 8, secret: "a" },
        { id: "k469", amount: 4, secret: "b" },
      ];
      p.proofs = [...old];
      await epochs.claim(MINT, old as any, 469);
      expect(
        JSON.parse(mint.createMeltQuote.mock.calls[0][1].request)
      ).toMatchObject({ amount_tih: 8 });
      expect(mint.prepareMelt.mock.calls[0][3]).toMatchObject({
        keysetId: "k470",
        nut08Change: true,
      });
      expect(p.proofs).toEqual([{ id: "k470", amount: 4, secret: "chg" }]);
    });

    it("rebuilds the change when the answer is lost", async () => {
      addMint();
      useMintsStore().mints.push({ url: POOL, keys: [], keysets: [] } as any);
      const mint = scriptedMint(async () => {
        throw new Error("connection dropped");
      }, "PAID");
      const outputData = [{ o: 1 }, { o: 2 }];
      mint.prepareMelt = vi.fn(async () => ({ outputData }));
      mint.mint.checkMeltQuote = vi.fn(async () => ({
        state: "PAID",
        change: [{ id: "k470", amount: 4 }],
      }));
      claimRoutes();
      const epochs = useEpochsStore();
      epochs.indexes = {
        [MINT]: { index: shortIndex(8), fetchedAt: NOW * 1000 },
      };
      const keys = { id: "k470", keys: {} };
      vi.spyOn(epochs, "keysFor").mockResolvedValue(keys as any);
      const toProofs = vi
        .spyOn(epochs, "toProofs")
        .mockReturnValue([{ id: "k470", amount: 4, secret: "r" }] as any);
      const old = [{ id: "k469", amount: 12, secret: "a" }];
      p.proofs = [...old];
      await epochs.claim(MINT, old as any, 469);
      expect(toProofs).toHaveBeenCalledWith(
        [{ o: 1 }],
        expect.any(Array),
        keys
      );
      expect(p.proofs).toEqual([{ id: "k470", amount: 4, secret: "r" }]);
    });

    it("refuses once its ehash is used up", async () => {
      const epochs = useEpochsStore();
      epochs.indexes = {
        [MINT]: { index: shortIndex(0), fetchedAt: NOW * 1000 },
      };
      await expect(
        epochs.claim(MINT, [{ id: "k469", amount: 4 }] as any, 469)
      ).rejects.toThrow("used up");
    });
  });
});

describe("auto-claim", () => {
  const POOL = "https://pool.example";
  const sealedAt = (extra: Record<string, unknown>): HashuEpochIndex => ({
    ...index,
    expired_pool: {
      mint: POOL,
      stratum: "stratum+tcp://pool.example:3333",
      sealed: {
        k469: {
          epoch: 469,
          owed_tih: 24,
          claimed_tih: 0,
          mining_tih: 24,
          mined: true,
          settled: true,
          ehash: { hash_u_1: 96 },
          ...extra,
        },
      },
    },
  });

  function setup(
    idx: HashuEpochIndex = index,
    mode: "later" | "ehash" | "roll" = "roll"
  ) {
    addMint();
    const epochs = useEpochsStore();
    epochs.indexes = { [MINT]: { index: idx, fetchedAt: Date.now() } };
    epochs.lastAutoClaim = {};
    epochs.autoClaimFailed = [];
    useSettingsStore().hashuExpiredMode = mode;
    const refresh = vi.spyOn(epochs, "refresh").mockResolvedValue(idx);
    const claim = vi
      .spyOn(epochs, "claim")
      .mockResolvedValue({ hash_u_1: 32 } as any);
    const convert = vi
      .spyOn(epochs, "convert")
      .mockResolvedValue({ epoch: 470, amount: 16 });
    p.proofs = [
      { id: "k469", amount: 16, secret: "a" },
      { id: "k470", amount: 4, secret: "b" },
    ];
    return { epochs, refresh, claim, convert };
  }

  afterEach(() => {
    useSettingsStore().hashuExpiredMode = "later";
    useSettingsStore().hashuExpiredModes = {};
  });

  it("does nothing with Decide later", async () => {
    const { epochs, refresh } = setup(index, "later");
    expect(await epochs.autoClaimAll()).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("follows each mine's own choice over the old app-wide one", async () => {
    const { epochs, refresh, convert } = setup(index, "later");
    const settings = useSettingsStore();
    settings.setExpiredMode(MINT, "roll");
    expect(settings.expiredModeFor(MINT)).toBe("roll");
    expect(settings.expiredModeFor("https://other.example")).toBe("later");
    const done = await epochs.autoClaimAll();
    expect(refresh).toHaveBeenCalled();
    expect(convert).toHaveBeenCalled();
    expect(done.map((r) => r.kind)).toEqual(["convert"]);
    // this mine's Decide later wins over an app-wide automatic choice
    refresh.mockClear();
    settings.hashuExpiredMode = "ehash";
    settings.setExpiredMode(MINT, "later");
    epochs.lastAutoClaim = {};
    expect(await epochs.autoClaimAll()).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
    // an unknown stored value falls back to the app-wide choice
    settings.hashuExpiredModes = { [MINT]: "bogus" as any };
    expect(settings.expiredModeFor(MINT)).toBe("ehash");
    settings.hashuExpiredMode = "bogus" as any;
    expect(settings.expiredModeFor(MINT)).toBe("later");
  });

  it("rolls an expired epoch forward 1:1", async () => {
    const { epochs, refresh, convert, claim } = setup();
    const done = await epochs.autoClaimAll();
    expect(refresh).toHaveBeenCalledWith(MINT, true);
    expect(convert).toHaveBeenCalledWith(
      MINT,
      [expect.objectContaining({ id: "k469" })],
      "auto"
    );
    expect(claim).not.toHaveBeenCalled();
    expect(done).toEqual([
      {
        mint: MINT,
        epoch: 469,
        kind: "convert",
        amount: 16,
        to: 470,
        current: 470,
      },
    ]);
  });

  it("claims a mined epoch's ehash with Claim ehash", async () => {
    const { epochs, claim, convert } = setup(sealedAt({}), "ehash");
    const done = await epochs.autoClaimAll();
    expect(claim).toHaveBeenCalledWith(
      MINT,
      [expect.objectContaining({ id: "k469" })],
      469
    );
    expect(convert).not.toHaveBeenCalled();
    expect(done[0]).toMatchObject({ kind: "claim", ehash: { hash_u_1: 32 } });
  });

  describe("refreshing through ehash", () => {
    const pot = () => sealedAt({ ehash: { hash_u_1: 96, hash_u_2: 0 } });
    beforeEach(() => {
      hp.swapForTih.mockClear();
      hp.swapForTih.mockResolvedValue(1024);
      pr.reach = true;
      pr.stock = { availableTih: 100000, minBuyTih: 1024 };
      pr.pools = [POOL];
      pr.state = { hashuStock: {}, hashuEhashMints: {} };
    });

    it("claims the pot's ehash and swaps exactly that back", async () => {
      const { epochs, claim, convert } = setup(pot(), "roll");
      p.proofs = [{ id: "k469", amount: 2048, secret: "a" }];
      claim.mockResolvedValueOnce({ hash_u_1: 32, hash_u_2: 0 } as any);
      const done = await epochs.autoClaimAll();
      expect(claim).toHaveBeenCalledWith(
        MINT,
        [expect.objectContaining({ id: "k469" })],
        469
      );
      expect(convert).not.toHaveBeenCalled();
      expect(hp.swapForTih).toHaveBeenCalledTimes(1);
      expect(hp.swapForTih).toHaveBeenCalledWith(POOL, "hash_u_1", MINT, 32);
      expect(done).toEqual([
        {
          mint: MINT,
          epoch: 469,
          kind: "convert",
          amount: 1024,
          to: 470,
          current: 470,
        },
      ]);
      expect(epochs.pendingRefreshes).toEqual([]);
    });

    it("claims only what the mine's stock can swap back", async () => {
      const { epochs, claim } = setup(pot(), "roll");
      pr.stock = { availableTih: 3000, maxTih: 2500, minBuyTih: 1024 };
      p.proofs = [
        { id: "k469", amount: 2048, secret: "a" },
        { id: "k469", amount: 1024, secret: "b" },
        { id: "k469", amount: 256, secret: "c" },
      ];
      await epochs.refreshExpired(MINT, 469);
      expect(claim).toHaveBeenCalledWith(
        MINT,
        [
          expect.objectContaining({ amount: 2048 }),
          expect.objectContaining({ amount: 256 }),
        ],
        469
      );
    });

    it("claims nothing the mine can't take back", async () => {
      const { epochs, claim } = setup(pot(), "roll");
      p.proofs = [{ id: "k469", amount: 512, secret: "a" }];
      // Under its minimum.
      await expect(epochs.refreshExpired(MINT, 469)).rejects.toThrow(
        "mine.example swaps at least 1,024 TiH. Nothing was claimed."
      );
      // Sold out.
      p.proofs = [{ id: "k469", amount: 2048, secret: "a" }];
      pr.stock = { availableTih: 100, minBuyTih: 1024 };
      await expect(epochs.refreshExpired(MINT, 469)).rejects.toThrow(
        "mine.example has only 100 TiH for sale now. Nothing was claimed."
      );
      // That pool's ehash switched off at the mine.
      pr.stock = { availableTih: 100000 };
      pr.pools = ["https://other.example"];
      await expect(epochs.refreshExpired(MINT, 469)).rejects.toThrow(
        "doesn't take ehash from pool.example now"
      );
      // Unreachable.
      pr.reach = false;
      await expect(epochs.refreshExpired(MINT, 469)).rejects.toThrow(
        "Could not reach mine.example. Nothing was claimed."
      );
      expect(claim).not.toHaveBeenCalled();
    });

    it("keeps refused ehash, away from auto-convert, and retries it", async () => {
      const { epochs, claim } = setup(pot(), "roll");
      p.proofs = [{ id: "k469", amount: 2048, secret: "a" }];
      claim.mockResolvedValueOnce({ hash_u_1: 64 } as any);
      hp.swapForTih.mockRejectedValueOnce(
        new Error("mine.example has only 0 TiH for sale now")
      );
      await expect(epochs.refreshExpired(MINT, 469)).rejects.toThrow(
        "for sale now"
      );
      expect(epochs.pendingRefreshes).toEqual([
        { mine: MINT, pool: POOL, unit: "hash_u_1", ehash: 64, epoch: 469 },
      ]);
      expect(epochs.refreshPending("https://pool.example/", "hash_u_1")).toBe(
        true
      );
      expect(epochs.refreshPending(POOL, "hash_u_2")).toBe(false);
      // Still refused on the next run: kept.
      useSettingsStore().hashuExpiredMode = "later";
      hp.swapForTih.mockRejectedValueOnce(new Error("offline"));
      expect(await epochs.autoClaimAll(true)).toEqual([]);
      expect(epochs.pendingRefreshes).toHaveLength(1);
      // Goes through even with Decide later; nothing else is settled.
      hp.swapForTih.mockResolvedValueOnce(2048);
      const done = await epochs.autoClaimAll(true);
      expect(done).toEqual([
        {
          mint: MINT,
          epoch: 469,
          kind: "convert",
          amount: 2048,
          to: 470,
          current: 470,
        },
      ]);
      expect(epochs.pendingRefreshes).toEqual([]);
      expect(claim).toHaveBeenCalledTimes(1);
      // Nothing waiting and nothing chosen: no run at all.
      expect(await epochs.autoClaimAll(true)).toEqual([]);
    });

    it("hands ehash under the swap minimum back as plain ehash", async () => {
      const { epochs, claim } = setup(pot(), "roll");
      p.proofs = [{ id: "k469", amount: 1024, secret: "a" }];
      claim.mockResolvedValueOnce({ hash_u_1: 31 } as any);
      hp.swapForTih.mockRejectedValueOnce(
        new Error("mine.example swaps at least 1,024 TiH. Nothing was spent.")
      );
      await expect(epochs.refreshExpired(MINT, 469)).rejects.toThrow(
        "swaps at least"
      );
      expect(epochs.pendingRefreshes).toEqual([]);
    });

    it("lands in the current epoch, like a purchase", async () => {
      const { epochs, claim } = setup(pot(), "roll");
      p.proofs = [{ id: "k469", amount: 2048, secret: "a" }];
      claim.mockResolvedValueOnce({ hash_u_1: 64 } as any);
      hp.swapForTih.mockResolvedValueOnce(2048);
      expect(await epochs.refreshExpired(MINT, 469)).toEqual({
        amount: 2048,
        to: 470,
        current: 470,
      });
    });
  });

  it("never rolls forward when claiming ehash", async () => {
    let s = setup(index, "ehash");
    expect(await s.epochs.autoClaimAll()).toEqual([]);
    vi.restoreAllMocks();
    s = setup(sealedAt({ rolls_forward: true }), "ehash");
    expect(await s.epochs.autoClaimAll()).toEqual([]);
    expect(s.convert).not.toHaveBeenCalled();
  });

  it("waits while a sealed epoch is still being mined", async () => {
    for (const mode of ["ehash", "roll"] as const) {
      const { epochs, claim, convert } = setup(
        sealedAt({ settled: false, mined: false }),
        mode
      );
      expect(await epochs.autoClaimAll()).toEqual([]);
      expect(claim).not.toHaveBeenCalled();
      expect(convert).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });

  it("settles nothing when no vouchers are held", async () => {
    const { epochs } = setup(sealedAt({}));
    expect(await epochs.settleExpired(MINT, 400, "roll")).toBeNull();
    p.proofs = [];
    expect(await epochs.settleExpired(MINT, 469, "ehash")).toBeNull();
    epochs.indexes = { [MINT]: { index, fetchedAt: Date.now() } };
    expect(await epochs.settleExpired(MINT, 469, "roll")).toBeNull();
    // Sealed with ehash, but nothing held of it.
    epochs.indexes = { [MINT]: { index: sealedAt({}), fetchedAt: Date.now() } };
    expect(await epochs.refreshExpired(MINT, 469)).toBeNull();
    // Still being mined: neither way.
    p.proofs = [{ id: "k469", amount: 16, secret: "a" }];
    epochs.indexes = {
      [MINT]: { index: sealedAt({ settled: false }), fetchedAt: Date.now() },
    };
    expect(await epochs.refreshExpired(MINT, 469)).toBeNull();
  });

  it("looks at a mine at most every 10 minutes unless forced", async () => {
    const { epochs, refresh } = setup();
    await epochs.autoClaimAll();
    await epochs.autoClaimAll();
    expect(refresh).toHaveBeenCalledTimes(1);
    await epochs.autoClaimAll(true);
    expect(refresh).toHaveBeenCalledTimes(2);
    epochs.lastAutoClaim = { [MINT]: Date.now() - AUTO_CLAIM_MS - 1 };
    await epochs.autoClaimAll();
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("remembers a failed epoch until a later run works", async () => {
    const { epochs, convert } = setup();
    convert.mockRejectedValueOnce(new Error("mine down"));
    expect(await epochs.autoClaimAll()).toEqual([]);
    expect(epochs.autoClaimFailedFor(MINT, 469)).toBe(true);
    convert.mockRejectedValueOnce(new Error("still down"));
    await epochs.autoClaimAll(true);
    expect(epochs.autoClaimFailed).toEqual([`${MINT}#469`]);
    await epochs.autoClaimAll(true);
    expect(epochs.autoClaimFailedFor(MINT, 469)).toBe(false);
  });

  it("skips a mine it can't refresh", async () => {
    const { epochs, refresh, convert } = setup();
    refresh.mockRejectedValueOnce(new Error("offline"));
    expect(await epochs.autoClaimAll()).toEqual([]);
    expect(convert).not.toHaveBeenCalled();
  });
});
