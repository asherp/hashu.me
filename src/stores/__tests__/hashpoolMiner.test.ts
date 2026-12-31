import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const WORDS =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const MINT = "https://mint.hashpool.dev";
const PAID = "hash_ab_1883183636917218";
const OPEN = "hash_ab_1883276439067173";

const minted: any[] = [];
const msatWallet = {
  loadMint: vi.fn(async () => {}),
  keysetId: "msat1",
  keyChain: {
    getKeyset: () => ({
      toMintKeys: () => ({ id: "msat1", unit: "msat", keys: {} }),
    }),
  },
};
const shareWallet = {
  checkProofsStates: vi.fn(async (ps: any[]) =>
    ps.map((p) => ({ state: p.secret === "spent" ? "SPENT" : "UNSPENT" }))
  ),
  receive: vi.fn(async (ps: any[], _c: any) =>
    ps.map((p) => ({ ...p, secret: `mine-${p.secret}` }))
  ),
  mintProofs: vi.fn(async (_m: string, amount: number, q: any) => {
    const p = { id: "ks-open", amount, secret: `s-${q.quote}`, C: "c" };
    minted.push(p);
    return [p];
  }),
};
const wallet = {
  words: WORDS,
  get mnemonic() {
    return this.words;
  },
  set mnemonic(w: string) {
    this.words = w;
  },
  send: vi.fn(async (_p: any[], _w: any, amount: number) => ({
    keepProofs: [],
    sendProofs: [{ unit: OPEN, id: "ks-open", amount, secret: "s", C: "c" }],
  })),
  mintWallet: vi.fn(async (_u: string, unit: string) =>
    unit === "msat" ? msatWallet : shareWallet
  ),
};
let held: any[] = [];
const proofs = {
  addProofs: vi.fn(async () => {}),
  removeProofs: vi.fn(async () => {}),
  setReserved: vi.fn(async () => {}),
  serializeProofs: vi.fn((ps: any[]) => `cashuB${ps.length}`),
};
const epochs = [
  {
    unit: PAID,
    number: 12,
    issued_total: 73562,
    spent_total: 2782,
    pot_sats: 1082,
    paid_msat: 40919,
    settled_at: 1796032370,
  },
  {
    unit: OPEN,
    number: 13,
    share_scale: 13,
    issued_total: null,
    spent_total: null,
    pot_sats: null,
    paid_msat: null,
    settled_at: null,
  },
];

vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
const price = vi.hoisted(() => ({
  hashuStock: {} as Record<string, any>,
  fetchHashuInfo: vi.fn(async (_u: string) => {}),
}));
vi.mock("src/stores/price", () => ({ usePriceStore: () => price }));
const receive = vi.hoisted(() => ({
  receiveData: { tokensBase64: "" },
  showReceiveTokens: false,
  receiveToken: vi.fn(async (_t: string) => {}),
}));
vi.mock("src/stores/receiveTokensStore", () => ({
  useReceiveTokensStore: () => receive,
}));
vi.mock("src/stores/proofs", () => ({ useProofsStore: () => proofs }));
vi.mock("src/stores/mints", () => ({
  useMintsStore: () => ({
    mints: [
      {
        url: MINT,
        info: {
          pubkey:
            "02c59d8f6bef159d6fc2efa6a75249d267fb5135162e2727db973cfc818e6ca60d",
          nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } },
        },
        keysets: [
          { id: "ks-paid", unit: PAID, active: true },
          { id: "ks-open", unit: OPEN, active: true },
          { id: "msat1", unit: "msat", active: true },
        ],
      },
    ],
    mintUnitProofs: (_m: any, unit: string) =>
      held.filter((p) => p.unit === unit),
  }),
}));
vi.mock("src/stores/hashpool", () => ({
  useHashpoolStore: () => ({
    refresh: vi.fn(async () => {}),
    isHashpoolMint: () => true,
    epoch: (_u: string, unit: string) => epochs.find((e) => e.unit === unit),
    pendingShares: () => pending,
  }),
}));
let pending: { unit: string; amount: number }[] = [];
vi.mock("src/stores/epochs", () => ({
  useEpochsStore: () => ({
    outputsFor: vi.fn(async (_k: any, amount: number) => ({
      outputs: [
        {
          blindedMessage: { id: "msat1", amount, B_: "b" },
          toProof: (s: any) => ({ id: "msat1", amount, secret: "o", C: s.C_ }),
        },
      ],
    })),
    toProofs: (outputs: any[], sigs: any[]) =>
      outputs.map((o, i) => o.toProof(sigs[i])),
  }),
}));

const restore = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("src/js/ehash-sweep", async (orig) => ({
  ...(await orig<any>()),
  restoreSwept: (...a: any[]) => restore.fn(...a),
}));

import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { useSettingsStore } from "src/stores/settings";
import { useTokensStore } from "src/stores/tokens";
import {
  deriveMinerKey,
  hashpoolPoolId,
  payoutMsat,
} from "src/js/hashpool-miner";

describe("hashpool miner store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    minted.length = 0;
    held = [];
  });

  it("counts each key's ehash per day; held days only when asked", async () => {
    const k0 = deriveMinerKey(WORDS, MINT, 0).pubHex;
    const k1 = deriveMinerKey(WORDS, MINT, 1).pubHex;
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: any) => {
        const body = JSON.parse(init.body);
        asked.push(body.pubkeys[0]);
        expect(body.summary).toBe(true);
        expect(body.only_mintable).toBeUndefined();
        if (body.pubkeys[0] === k1) return new Response("{}", { status: 500 });
        return new Response(
          JSON.stringify({
            quotes: [],
            summary: [
              { unit: PAID, quotes: 3, amount_issued: 30, amount_unissued: 0 },
              { unit: OPEN, quotes: 1, amount_issued: 4, amount_unissued: 2 },
              { unit: "sat", quotes: 1, amount_issued: 9, amount_unissued: 0 },
            ],
          })
        );
      })
    );
    const s = useHashpoolMinerStore();
    expect(s.keyRead(MINT, k0)).toBe(false);
    expect(s.keyEhash(MINT, k0, false)).toEqual([]);
    await s.refreshEarned(MINT, [k0.toUpperCase(), k1, "02notmine"]);
    // Only this wallet's keys are asked; a failed key stays unread.
    expect(asked).toEqual([k0, k1]);
    expect(s.keyRead(MINT, k0)).toBe(true);
    expect(s.keyRead(MINT, k1)).toBe(false);
    expect(s.keyEhash(MINT, k0, false)).toEqual([
      { unit: PAID, amount: 30 },
      { unit: OPEN, amount: 6 },
    ]);
    // The paid day was converted: only the open day is still held.
    pending = [{ unit: OPEN, amount: 6 }];
    expect(s.keyEhash(MINT, k0, true)).toEqual([{ unit: OPEN, amount: 6 }]);
    pending = [];
    await s.refreshEarned(MINT, []);
    expect(asked).toHaveLength(2);
    vi.unstubAllGlobals();
  });

  it("re-reads and collects a Hashpool key when a redemption to it ends", async () => {
    const s = useHashpoolMinerStore();
    const settings = useSettingsStore();
    const read = vi.spyOn(s, "refreshEarned").mockResolvedValue(undefined);
    const sync = vi.spyOn(s, "sync").mockResolvedValue(undefined);
    const pools = [{ mintUrl: MINT, host: "stratum.hashpool.dev" }];
    await s.afterRedemption(
      "stratum+tcp://stratum.hashpool.dev:34256",
      "02abc.hashu",
      pools
    );
    expect(read).toHaveBeenCalledWith(MINT, ["02abc"]);
    expect(sync).toHaveBeenCalledWith(MINT, { collect: true });
    // Another pool, or no worker: nothing.
    read.mockClear();
    sync.mockClear();
    await s.afterRedemption("stratum+tcp://other.pool:3333", "a.b", pools);
    await s.afterRedemption("stratum+tcp://stratum.hashpool.dev:1", "", pools);
    await s.afterRedemption("", "a.b", pools);
    expect(read).not.toHaveBeenCalled();
    // Auto collect off: re-read only.
    settings.hashpoolAutoCollect = false;
    await s.afterRedemption(
      "stratum+tcp://stratum.hashpool.dev:34256",
      "02abc.hashu",
      pools
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(sync).not.toHaveBeenCalled();
    settings.hashpoolAutoCollect = true;
  });

  describe("ehash a mine passed on", () => {
    const MINE = "https://mine.hashu.test";
    const key = () => deriveMinerKey(WORDS, MINT, 0);
    const row = (sweep: any, worker = `${key().pubHex}.rig`) => ({
      direction: "melt",
      mint: MINE,
      quote: "q",
      request: JSON.stringify({
        pool_url: "stratum+tcp://stratum.hashpool.dev:34256",
        worker_name: worker,
        amount_tih: 2048,
        nonce: "n1",
        ...(sweep ? { ehash_sweep: sweep } : {}),
      }),
    });
    let progress: any;
    beforeEach(() => {
      localStorage.clear();
      progress = { outputs: 3, state: "open" };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          json: async () => ({ ehash_sweep: progress }),
        }))
      );
      restore.fn.mockReset();
      restore.fn.mockImplementation(
        async (_m: string, _s: string, _h: string, from: number, to: number) =>
          Array.from({ length: to - from }, (_, i) => ({
            unit: OPEN,
            proof: {
              id: "ks-open",
              amount: 2,
              secret: i === 0 && from === 0 ? "spent" : `p${from + i}`,
              C: "c",
            },
          }))
      );
    });

    it("fetches what the mine reports, takes it in once, until it's done", async () => {
      const s = useHashpoolMinerStore();
      usePaymentHistoryStore().paymentHistory = [
        row({ mint: MINT + "/", secret: "ab".repeat(32) }),
        row(null),
      ] as any;
      // The first output was taken in before: only the other two.
      expect(await s.claimSwept()).toBe(4);
      expect(restore.fn).toHaveBeenCalledWith(
        MINT,
        "ab".repeat(32),
        key().pubHex,
        0,
        3
      );
      expect(shareWallet.receive.mock.calls[0][1].privkey).toBe(key().privHex);
      expect(proofs.addProofs).toHaveBeenCalledTimes(1);
      // Nothing new: nothing fetched.
      restore.fn.mockClear();
      expect(await s.claimSwept()).toBe(0);
      expect(restore.fn).not.toHaveBeenCalled();
      // Two more, and the mine is done: fetched, then never asked again.
      progress = { outputs: 5, state: "done" };
      expect(await s.claimSwept()).toBe(4);
      expect(restore.fn).toHaveBeenLastCalledWith(
        MINT,
        "ab".repeat(32),
        key().pubHex,
        3,
        5
      );
      (fetch as any).mockClear();
      await s.claimSwept();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("leaves the wallet alone with no sweep to fetch", async () => {
      const s = useHashpoolMinerStore();
      usePaymentHistoryStore().paymentHistory = [row(null)] as any;
      const read = vi.spyOn(wallet, "mnemonic", "get");
      expect(await s.claimSwept()).toBe(0);
      expect(read).not.toHaveBeenCalled();
      read.mockRestore();
    });

    it("skips sweeps to a key or pool this wallet doesn't have", async () => {
      const s = useHashpoolMinerStore();
      usePaymentHistoryStore().paymentHistory = [
        row(
          { mint: MINT, secret: "ab".repeat(32) },
          "02" + "cd".repeat(32) + ".x"
        ),
        row({ mint: "https://other.pool", secret: "ab".repeat(32) }),
      ] as any;
      expect(await s.claimSwept()).toBe(0);
      expect(restore.fn).not.toHaveBeenCalled();
      expect(s.poolMintOf("not a url")).toBeUndefined();
    });

    it("keeps a sweep to fetch again when the mine can't be read", async () => {
      const s = useHashpoolMinerStore();
      usePaymentHistoryStore().paymentHistory = [
        row({ mint: MINT, secret: "ab".repeat(32) }),
      ] as any;
      (fetch as any).mockImplementation(async () => ({ ok: false }));
      expect(await s.claimSwept()).toBe(0);
      (fetch as any).mockImplementation(async () => {
        throw new Error("offline");
      });
      expect(await s.claimSwept()).toBe(0);
      expect(s.swept).toEqual({});
    });
  });

  it("collects every credited quote with the wallet's key", async () => {
    const first = deriveMinerKey(WORDS, MINT, 0).pubHex;
    const asked: string[] = [];
    const fetchMock = vi.fn(async (_u: string, init: any) => {
      const pk = JSON.parse(init.body).pubkeys[0];
      asked.push(pk);
      return new Response(
        JSON.stringify({
          quotes:
            pk === first
              ? [
                  { quote: "q1", unit: OPEN, state: "PAID", amount: 4 },
                  { quote: "q2", unit: OPEN, state: "PAID", amount: 8 },
                ]
              : [],
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const s = useHashpoolMinerStore();
    const r = await s.collect(MINT);
    expect(r).toEqual({ minted: 12, quotes: 2, failed: 0 });
    // Key 0, then KEY_GAP unused keys past it.
    expect(asked).toEqual(
      [0, 1, 2].map((i) => deriveMinerKey(WORDS, MINT, i).pubHex)
    );
    expect(s.minerSettings(MINT).keyIndex).toBe(0);
    const [method, amount, quote, config, output] =
      shareWallet.mintProofs.mock.calls[0];
    expect(method).toBe("ehash");
    expect(amount).toBe(4);
    expect(quote).toEqual({ quote: "q1" });
    expect(config.privkey).toMatch(/^[0-9a-f]{64}$/);
    expect(output).toEqual({ type: "deterministic", counter: 0 });
    expect(proofs.addProofs).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("swaps a paid epoch's shares for msat at the formula's amount", async () => {
    held = [
      { unit: PAID, id: "ks-paid", amount: 4096, secret: "a", C: "c" },
      { unit: PAID, id: "ks-paid", amount: 3268, secret: "b", C: "c" },
      { unit: OPEN, id: "ks-open", amount: 1800, secret: "o", C: "c" },
    ];
    let sent: any;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: any) => {
        sent = JSON.parse(init.body);
        return new Response(JSON.stringify({ signatures: [{ C_: "sig" }] }));
      })
    );
    const s = useHashpoolMinerStore();
    const r = await s.convertEpoch(MINT, PAID);
    const want = payoutMsat(epochs[0] as any, 7364);
    expect(r).toBe(want);
    expect(s.lastConvert).toEqual({ msat: want, epochs: 1, failed: 0 });
    expect(s.conversions[MINT]).toEqual([
      {
        unit: PAID,
        ehash: 7364,
        msat: want,
        ts: expect.any(Number),
        start: Math.floor(Number(PAID.split("_")[2]) / 2 ** 20),
        end: 1796032370,
      },
    ]);
    expect(sent.inputs.map((p: any) => p.secret)).toEqual(["a", "b"]);
    expect(sent.outputs[0].amount).toBe(want);
    // History shows it as a swap: msat in, the day's ehash out.
    const row = useTokensStore().historyTokens.at(-1)!;
    expect(row).toMatchObject({
      status: "paid",
      amount: want,
      unit: "msat",
      mint: MINT,
      token: "cashuB1",
      swap: { amount: 7364, unit: PAID, mint: MINT },
    });
    expect(proofs.removeProofs).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("retries once with the counters a lost race reports", async () => {
    held = [{ unit: PAID, id: "ks-paid", amount: 100, secret: "a", C: "c" }];
    const bodies: any[] = [];
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: any) => {
        bodies.push(JSON.parse(init.body));
        if (n++ === 0) {
          return new Response(
            JSON.stringify({
              code: 11020,
              detail: "moved",
              spent_total: "3000",
              paid_sats: "44000",
            }),
            { status: 400 }
          );
        }
        return new Response(JSON.stringify({ signatures: [{ C_: "sig" }] }));
      })
    );
    const s = useHashpoolMinerStore();
    await s.convertEpoch(MINT, PAID);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].outputs[0].amount).toBe(
      payoutMsat(
        { ...(epochs[0] as any), spent_total: 3000, paid_msat: 44000 },
        100
      )
    );
    expect(proofs.setReserved).toHaveBeenCalledWith(held, false);
    vi.unstubAllGlobals();
  });

  it("won't convert an epoch that isn't paid", async () => {
    held = [{ unit: OPEN, id: "ks-open", amount: 1800, secret: "o", C: "c" }];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const s = useHashpoolMinerStore();
    await expect(s.convertEpoch(MINT, OPEN)).rejects.toThrow(/paid/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("syncing collects shares but never converts them", async () => {
    held = [{ unit: PAID, id: "ks-paid", amount: 100, secret: "a", C: "c" }];
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        urls.push(u);
        return new Response(JSON.stringify({ quotes: [] }));
      })
    );
    const s = useHashpoolMinerStore();
    await s.sync(MINT);
    expect(s.error).toBe("");
    expect(urls.some((u) => u.endsWith("/v1/swap"))).toBe(false);
    expect(proofs.removeProofs).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("auto collects and converts every Hashpool mine while the app is open", async () => {
    held = [{ unit: PAID, id: "ks-paid", amount: 100, secret: "a", C: "c" }];
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        urls.push(u);
        return new Response(
          u.endsWith("/v1/swap")
            ? JSON.stringify({ signatures: [{ C_: "sig" }] })
            : JSON.stringify({ quotes: [] })
        );
      })
    );
    const settings = useSettingsStore();
    const s = useHashpoolMinerStore();

    settings.hashpoolAutoConvert = false;
    settings.hashpoolAutoCollect = false;
    await s.autoSyncAll();
    expect(urls).toHaveLength(0);

    // Auto collect off: converts paid days without collecting new shares.
    settings.hashpoolAutoConvert = true;
    await s.autoSyncAll();
    expect(urls.some((u) => u.endsWith("/v1/swap"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/v1/mint/quote/pubkey"))).toBe(false);

    // Auto collect on: collects too, whichever mine is active.
    urls.length = 0;
    settings.hashpoolAutoCollect = true;
    await s.autoSyncAll(true);
    expect(urls.some((u) => u.endsWith("/v1/mint/quote/pubkey"))).toBe(true);

    // Not again within 10 minutes, unless the toggle was just turned on.
    urls.length = 0;
    await s.autoSyncAll();
    expect(urls).toHaveLength(0);
    await s.autoSyncAll(true);
    expect(urls.length).toBeGreaterThan(0);

    // No seed words yet: nothing.
    urls.length = 0;
    const words = wallet.mnemonic;
    wallet.mnemonic = "";
    await s.autoSyncAll(true);
    expect(urls).toHaveLength(0);
    wallet.mnemonic = words;
    vi.unstubAllGlobals();
  });

  it("auto sync follows the auto collect and auto convert settings", async () => {
    held = [{ unit: PAID, id: "ks-paid", amount: 100, secret: "a", C: "c" }];
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        urls.push(u);
        return new Response(
          u.endsWith("/v1/swap")
            ? JSON.stringify({ signatures: [{ C_: "sig" }] })
            : JSON.stringify({ quotes: [] })
        );
      })
    );
    const settings = useSettingsStore();
    const s = useHashpoolMinerStore();

    settings.hashpoolAutoCollect = false;
    settings.hashpoolAutoConvert = false;
    await s.autoSync(MINT);
    expect(urls).toHaveLength(0);

    settings.hashpoolAutoCollect = true;
    await s.autoSync(MINT);
    expect(urls.some((u) => u.endsWith("/v1/mint/quote/pubkey"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/v1/swap"))).toBe(false);

    s.lastAutoSync = {};
    settings.hashpoolAutoConvert = true;
    await s.autoSync(MINT);
    expect(urls.some((u) => u.endsWith("/v1/swap"))).toBe(true);
    vi.unstubAllGlobals();
  });

  it("becomes the main pool only while no worker is set", async () => {
    const s = useHashpoolMinerStore();
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuPoolUrl = "";
    settings.hashuWorkerName = "";
    settings.hashuFallbackPools = [];
    expect(await s.useAsMainPool(MINT)).toBe(true);
    const login = await s.stratum(MINT);
    expect(settings.hashuPoolId).toBe(hashpoolPoolId(MINT));
    expect(settings.hashuPoolUrl).toBe(
      `stratum+tcp://${login.host}:${login.port}`
    );
    expect(settings.hashuWorkerName).toBe(login.user);
    expect(settings.hashuWorkerPassword).toBe("x");
    expect(settings.hashuFallbackPools).toEqual([]);
    // A pool the user set stays.
    settings.hashuPoolId = "braiins";
    settings.hashuWorkerName = "me.rig";
    expect(await s.useAsMainPool(MINT)).toBe(false);
    expect(settings.hashuPoolId).toBe("braiins");
    expect(settings.hashuWorkerName).toBe("me.rig");
  });

  it("rotates to a fresh key and still collects from the old ones", async () => {
    const s = useHashpoolMinerStore();
    const settings = useSettingsStore();
    const before = await s.stratum(MINT);
    expect(before.user).toBe(`${deriveMinerKey(WORDS, MINT, 0).pubHex}.hashu`);
    // Redeeming to this mine follows the new key; another pool doesn't.
    settings.hashuPoolId = hashpoolPoolId(MINT);
    settings.hashuWorkerName = before.user;
    expect(await s.rotateKey(MINT)).toBe(1);
    const after = await s.stratum(MINT);
    expect(after.user).toBe(`${deriveMinerKey(WORDS, MINT, 1).pubHex}.hashu`);
    expect(settings.hashuWorkerName).toBe(after.user);
    settings.hashuPoolId = "braiins";
    settings.hashuWorkerName = "me.rig";
    expect(await s.rotateKey(MINT)).toBe(2);
    expect(settings.hashuWorkerName).toBe("me.rig");

    const keys = [0, 1, 2, 3, 4].map((i) => deriveMinerKey(WORDS, MINT, i));
    const used: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: any) => {
        const pk = JSON.parse(init.body).pubkeys[0];
        const i = keys.findIndex((k) => k.pubHex === pk);
        return new Response(
          JSON.stringify({
            quotes:
              i === 0
                ? [{ quote: "old", unit: OPEN, state: "PAID", amount: 2 }]
                : [],
          })
        );
      })
    );
    shareWallet.mintProofs.mockImplementation(
      async (_m: any, amount: number, q: any, cfg: any) => {
        used.push(cfg.privkey);
        return [{ id: "ks-open", amount, secret: `s-${q.quote}`, C: "c" }];
      }
    );
    const r = await s.collect(MINT);
    expect(r.minted).toBe(2);
    // The old quote is minted with the old key's signature.
    expect(used).toEqual([keys[0].privHex]);
    expect(s.minerSettings(MINT).keyIndex).toBe(2);
    vi.unstubAllGlobals();
  });

  it("resumes a newer key that holds ehash after settings were lost", async () => {
    const s = useHashpoolMinerStore();
    const k2 = deriveMinerKey(WORDS, MINT, 2).pubHex;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: any) => {
        const pk = JSON.parse(init.body).pubkeys[0];
        return new Response(
          JSON.stringify({
            quotes:
              pk === k2
                ? [{ quote: "k2", unit: OPEN, state: "PAID", amount: 1 }]
                : [],
          })
        );
      })
    );
    const r = await s.collect(MINT);
    expect(r.quotes).toBe(1);
    expect(s.minerSettings(MINT).keyIndex).toBe(2);
    vi.unstubAllGlobals();
  });

  it("refuses a key index past the BIP-32 range", async () => {
    const s = useHashpoolMinerStore();
    s.saveSettings(MINT, { keyIndex: 2 ** 31 - 1 });
    await expect(s.rotateKey(MINT)).rejects.toThrow("no more mining keys");
    expect(() => deriveMinerKey(WORDS, MINT, -1)).toThrow(
      "bad mining key index"
    );
    expect(() => deriveMinerKey(WORDS, MINT, 1.5)).toThrow();
    s.saveSettings(MINT, { keyIndex: -3 as any });
    expect(s.minerSettings(MINT).keyIndex).toBe(0);
  });

  describe("swapping ehash for TiH at a Hashu mine", () => {
    const MINE = "https://mint.hashu.io";
    const answer = (status: number, body: any) =>
      vi.fn(
        async (_u: string, _init: any) =>
          new Response(JSON.stringify(body), { status })
      );

    beforeEach(() => {
      held = [
        { unit: OPEN, id: "ks-open", amount: 32, secret: "a", C: "c" },
        { unit: OPEN, id: "ks-open", amount: 32, secret: "b", C: "c" },
      ];
      receive.showReceiveTokens = false;
      receive.receiveToken.mockImplementation(async () => {});
    });

    it("posts the day's ehash with the TiH it expects and receives the token", async () => {
      const f = answer(200, { token: "cashuBtih", amount_tih: 2048 });
      vi.stubGlobal("fetch", f);
      useTokensStore().addPaidToken({
        amount: 2048,
        token: "cashuBtih",
        mint: MINE,
        unit: "tih",
      });
      const tih = await useHashpoolMinerStore().swapForTih(MINT, OPEN, MINE);
      expect(tih).toBe(2048);
      // The received row becomes a swap for the ehash given up.
      expect(
        useTokensStore().historyTokens.find((t) => t.token === "cashuBtih")
          ?.swap
      ).toEqual({ amount: 64, unit: OPEN, mint: MINT });
      const [url, init] = f.mock.calls[0];
      expect(url).toBe(`${MINE}/checkout/api/ehash/swap`);
      const sent = JSON.parse(init.body);
      expect(sent).toMatchObject({ mint: MINT, unit: OPEN, expect_tih: 2048 });
      expect(sent.proofs).toHaveLength(2);
      expect(sent.proofs[0]).toEqual({
        id: "ks-open",
        amount: 32,
        secret: "a",
        C: "c",
      });
      expect(proofs.setReserved).toHaveBeenCalledWith(held, true);
      expect(proofs.removeProofs).toHaveBeenCalledWith(held);
      expect(receive.receiveToken).toHaveBeenCalledWith("cashuBtih");
      vi.unstubAllGlobals();
    });

    it("frees the ehash when the mine spent nothing", async () => {
      vi.stubGlobal(
        "fetch",
        answer(409, { error: "is 1024 TiH now. Nothing was spent" })
      );
      await expect(
        useHashpoolMinerStore().swapForTih(MINT, OPEN, MINE)
      ).rejects.toThrow(/Nothing was spent/);
      expect(proofs.setReserved).toHaveBeenLastCalledWith(held, false);
      expect(proofs.removeProofs).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("keeps the ehash reserved when the mine may have taken it", async () => {
      vi.stubGlobal("fetch", answer(502, { error: "answer was lost" }));
      await expect(
        useHashpoolMinerStore().swapForTih(MINT, OPEN, MINE)
      ).rejects.toThrow(/answer was lost/);
      expect(proofs.setReserved).toHaveBeenCalledTimes(1);
      vi.stubGlobal("fetch", answer(500, "not json"));
      await expect(
        useHashpoolMinerStore().swapForTih(MINT, OPEN, MINE)
      ).rejects.toThrow(/HTTP 500/);
      vi.unstubAllGlobals();
    });

    it("frees the ehash when the mine can't be reached", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new Error("offline");
        })
      );
      await expect(
        useHashpoolMinerStore().swapForTih(MINT, OPEN, MINE)
      ).rejects.toThrow("offline");
      expect(proofs.setReserved).toHaveBeenLastCalledWith(held, false);
      vi.unstubAllGlobals();
    });

    it("leaves the TiH token to claim by hand if receiving fails", async () => {
      vi.stubGlobal("fetch", answer(200, { token: "cashuBtih" }));
      receive.receiveToken.mockRejectedValueOnce(new Error("mint down"));
      await expect(
        useHashpoolMinerStore().swapForTih(MINT, OPEN, MINE)
      ).rejects.toThrow("mint down");
      expect(receive.showReceiveTokens).toBe(true);
      expect(receive.receiveData.tokensBase64).toBe("cashuBtih");
      vi.unstubAllGlobals();
    });

    it("swaps no more than asked for, the rest stays held", async () => {
      const s = useHashpoolMinerStore();
      price.hashuStock[MINE] = { availableTih: 100000, minBuyTih: 1024 };
      const f = answer(200, { token: "cashuBtih", amount_tih: 1024 });
      vi.stubGlobal("fetch", f);
      expect(await s.swapForTih(MINT, OPEN, MINE, 32)).toBe(1024);
      expect(wallet.send).toHaveBeenCalledWith(held, shareWallet, 32);
      expect(JSON.parse(f.mock.calls[0][1].body).expect_tih).toBe(1024);
      vi.unstubAllGlobals();
    });

    it("swaps no more than the mine has for sale", async () => {
      const s = useHashpoolMinerStore();
      // 1024 TiH in stock: 32 of the 64 ehash, split off at the pool.
      price.hashuStock[MINE] = { availableTih: 1050, minBuyTih: 1024 };
      const f = answer(200, { token: "cashuBtih", amount_tih: 1024 });
      vi.stubGlobal("fetch", f);
      expect(await s.swapForTih(MINT, OPEN, MINE)).toBe(1024);
      expect(price.fetchHashuInfo).toHaveBeenCalledWith(MINE);
      expect(wallet.send).toHaveBeenCalledWith(held, shareWallet, 32);
      const sent = JSON.parse(f.mock.calls[0][1].body);
      expect(sent.expect_tih).toBe(1024);
      expect(sent.proofs).toEqual([
        { id: "ks-open", amount: 32, secret: "s", C: "c" },
      ]);
      // Too little in stock for the smallest swap: nothing is sent.
      f.mockClear();
      price.hashuStock[MINE] = { availableTih: 500, minBuyTih: 1024 };
      await expect(s.swapForTih(MINT, OPEN, MINE)).rejects.toThrow(
        /has only 500 TiH for sale now.*Nothing was spent/
      );
      price.hashuStock[MINE] = { availableTih: 0 };
      await expect(s.swapForTih(MINT, OPEN, MINE)).rejects.toThrow(
        /has only 0 TiH/
      );
      // Enough stock, but the day's ehash is under the smallest swap.
      price.hashuStock[MINE] = { availableTih: null, minBuyTih: 4096 };
      await expect(s.swapForTih(MINT, OPEN, MINE)).rejects.toThrow(
        /swaps at least 4,096 TiH/
      );
      expect(f).not.toHaveBeenCalled();
      price.hashuStock = {};
      vi.unstubAllGlobals();
    });

    it("refuses flat days, missing ehash and unknown pools", async () => {
      const s = useHashpoolMinerStore();
      await expect(s.swapForTih(MINT, PAID, MINE)).rejects.toThrow(
        /no ehash to swap/
      );
      held = [{ unit: PAID, id: "ks-paid", amount: 64, secret: "p", C: "c" }];
      await expect(s.swapForTih(MINT, PAID, MINE)).rejects.toThrow(
        /no share scale/
      );
      await expect(
        s.swapForTih("https://nope.example", OPEN, MINE)
      ).rejects.toThrow(/pool not found/);
    });
  });
});
