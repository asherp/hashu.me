import { describe, expect, it, vi } from "vitest";
import { MeltQuoteState } from "@cashu/cashu-ts";
import { setActivePinia, createPinia } from "pinia";
import {
  meltQuoteHashrate,
  quoteRefusal,
  redeemToPool,
  rememberBackup,
} from "src/stores/walletHashrate";
import { usePriceStore } from "src/stores/price";

const updatePayment = vi.fn(async (..._a: any[]) => {});
vi.mock("src/stores/paymentHistory", () => ({
  usePaymentHistoryStore: () => ({ updatePayment }),
}));
import { PaymentMethod } from "src/stores/walletTypes";
import { sweepFor } from "src/stores/walletHashrate";

const KEY = "02" + "ab".repeat(32);
const HP = "https://mint.hashpool.dev";
const own = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("src/stores/poolAccounts", () => ({
  usePoolAccountsStore: () => ({
    hashpoolStratums: [
      { mintUrl: "https://mint.hashpool.dev", host: "stratum.hashpool.dev" },
    ],
  }),
}));
vi.mock("src/stores/hashpoolMiner", () => ({
  useHashpoolMinerStore: () => ({ ownKey: (...a: any[]) => own.fn(...a) }),
}));

describe("sweepFor", () => {
  const POOL = "stratum+tcp://stratum.hashpool.dev:34256";
  const seed = new Uint8Array(64).fill(3);
  it("sweeps this wallet's key at a Hashpool pool the mine lists", async () => {
    setActivePinia(createPinia());
    own.fn.mockResolvedValue({ pubHex: KEY });
    const price = usePriceStore();
    expect(await sweepFor("https://mine", POOL, `${KEY}.rig`, seed, "n")).toBe(
      undefined
    );
    price.hashuEhashSweep = { "https://mine": [HP + "/"] };
    const sw = await sweepFor("https://mine", POOL, `${KEY}.rig`, seed, "n");
    expect(sw?.mint).toBe(HP + "/");
    expect(sw?.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(own.fn).toHaveBeenCalledWith(HP, KEY);
    // Another pool, a worker without a key, or a key not this wallet's.
    expect(
      await sweepFor(
        "https://mine",
        "stratum+tcp://o.pool:1",
        `${KEY}.r`,
        seed,
        "n"
      )
    ).toBe(undefined);
    expect(await sweepFor("https://mine", POOL, "rig", seed, "n")).toBe(
      undefined
    );
    own.fn.mockResolvedValue(null);
    expect(await sweepFor("https://mine", POOL, `${KEY}.rig`, seed, "n")).toBe(
      undefined
    );
    own.fn.mockRejectedValue(new Error("no seed"));
    expect(await sweepFor("https://mine", POOL, `${KEY}.rig`, seed, "n")).toBe(
      undefined
    );
    price.hashuEhashSweep = { "https://mine": ["https://other.pool"] };
    expect(await sweepFor("https://mine", POOL, `${KEY}.rig`, seed, "n")).toBe(
      undefined
    );
  });

  it("puts the sweep in the melt request", async () => {
    setActivePinia(createPinia());
    own.fn.mockResolvedValue({ pubHex: KEY });
    usePriceStore().hashuEhashSweep = { "https://m": [HP] };
    const createMeltQuote = vi.fn(async (_m: string, body: any) => ({
      quote: "q9",
      amount: 1024,
      fee_reserve: 0,
      state: "UNPAID",
      request: body.request,
      unit: "tih",
    }));
    const self: any = {
      seed,
      mintWallet: vi.fn(async () => ({ createMeltQuote })),
    };
    const { request } = await meltQuoteHashrate.call(self, {
      poolUrl: POOL,
      workerName: `${KEY}.rig`,
      amountTih: 1024,
      mintUrl: "https://m",
    });
    const r = JSON.parse(request);
    expect(r.ehash_sweep.mint).toBe(HP);
    expect(r.ehash_sweep.secret).toMatch(/^[0-9a-f]{64}$/);
  });
});

function fakeWallet(state: MeltQuoteState, meltError?: Error) {
  const quote = { quote: "q1", amount: 1024, fee_reserve: 3072, state };
  const checkMeltQuote = vi.fn(async () => ({ ...quote, state }));
  const self: any = {
    payInvoiceData: { input: { request: "" } },
    meltQuoteHashrate: vi.fn(async () => ({
      quote: { ...quote, state: MeltQuoteState.UNPAID },
      request: '{"pool_url":"stratum+tcp://h:1"}',
      mintWallet: { mint: { checkMeltQuote } },
    })),
    meltGeneric: vi.fn(async () => {
      if (meltError) throw meltError;
    }),
  };
  return { self, checkMeltQuote };
}

const input = {
  poolUrl: "stratum+tcp://h:1",
  workerName: "w",
  amountTih: 4096,
};

describe("redeemToPool", () => {
  it("melts with method hashrate, async, and blank outputs via meltGeneric", async () => {
    const { self } = fakeWallet(MeltQuoteState.PAID);
    const res = await redeemToPool.call(self, input);
    expect(res.state).toBe(MeltQuoteState.PAID);
    const args = self.meltGeneric.mock.calls[0];
    expect(args[5]).toBe(PaymentMethod.Hashrate);
    expect(args[6]).toEqual({ preferAsync: true });
    expect(self.payInvoiceData.input.request).toBe("");
  });

  it("treats a pending melt as an open redemption", async () => {
    const { self, checkMeltQuote } = fakeWallet(
      MeltQuoteState.PENDING,
      new Error("Invoice not paid.")
    );
    const res = await redeemToPool.call(self, input);
    expect(res.state).toBe(MeltQuoteState.PENDING);
    expect(checkMeltQuote).toHaveBeenCalledWith("hashrate", "q1");
  });

  it("spends the given vouchers at another mine", async () => {
    const { self } = fakeWallet(MeltQuoteState.PAID);
    const proofs = [{ id: "k", amount: 4096, secret: "s" }] as any;
    await redeemToPool.call(self, { ...input, mintUrl: "https://m", proofs });
    expect(self.meltGeneric.mock.calls[0][0]).toBe(proofs);
  });

  it("rethrows when the melt failed", async () => {
    const { self } = fakeWallet(MeltQuoteState.UNPAID, new Error("boom"));
    await expect(redeemToPool.call(self, input)).rejects.toThrow("boom");
  });
});

describe("meltQuoteHashrate", () => {
  it("asks for a hashrate quote with the request and method in the body", async () => {
    const createMeltQuote = vi.fn(async (_m: string, body: any) => ({
      quote: "q2",
      amount: 1024,
      fee_reserve: 1024,
      state: "UNPAID",
      request: body.request,
      unit: "tih",
    }));
    const self: any = { mintWallet: vi.fn(async () => ({ createMeltQuote })) };
    const { quote, request } = await meltQuoteHashrate.call(self, {
      poolUrl: "stratum+tcp://h:1",
      workerName: "w",
      amountTih: 2048,
    });
    expect(self.mintWallet.mock.calls[0][1]).toBe("tih");
    const [method, body] = createMeltQuote.mock.calls[0];
    expect(method).toBe("hashrate");
    expect(body).toEqual({ request, method: "hashrate" });
    expect(JSON.parse(request).amount_tih).toBe(2048);
    expect(quote.amount + quote.fee_reserve).toBe(2048);
  });

  it("asks the given mine instead of the active one", async () => {
    const createMeltQuote = vi.fn(async (_m: string, body: any) => ({
      quote: "q3",
      amount: 1024,
      fee_reserve: 0,
      state: "UNPAID",
      request: body.request,
      unit: "tih",
    }));
    const self: any = { mintWallet: vi.fn(async () => ({ createMeltQuote })) };
    await meltQuoteHashrate.call(self, {
      poolUrl: "stratum+tcp://h:1",
      workerName: "w",
      amountTih: 1024,
      mintUrl: "https://other.example",
    });
    expect(self.mintWallet.mock.calls[0][0]).toBe("https://other.example");
  });
});

describe("quoteRefusal", () => {
  const refused = Object.assign(new Error("Unit unsupported"), {
    code: 11013,
  });
  function price(rigs: number | null) {
    setActivePinia(createPinia());
    const p = usePriceStore();
    p.fetchHashuInfo = vi.fn(async (url: string) => {
      p.hashuDelivery = { [url]: { rigs } as any };
    }) as any;
    return p;
  }

  it("asks the mine and says its miners are offline", async () => {
    const p = price(0);
    const e = await quoteRefusal(refused, "https://m");
    expect(p.fetchHashuInfo).toHaveBeenCalledWith("https://m");
    expect(e.message).toBe("Miners offline");
  });

  it("says only that the mine refused when its miners are up", async () => {
    price(2);
    expect((await quoteRefusal(refused, "https://m")).message).toBe(
      "Mine refused it"
    );
  });

  it("keeps what it last heard when the mine can't be asked", async () => {
    const p = price(0);
    p.hashuDelivery = { "https://m": { rigs: 0 } as any };
    p.fetchHashuInfo = vi.fn(async () => {
      throw new Error("down");
    }) as any;
    expect((await quoteRefusal(refused, "https://m")).message).toBe(
      "Miners offline"
    );
  });

  it("reads the mine's own reason and leaves other errors alone", async () => {
    price(2);
    const own = new Error(
      "this mint's rigs have been offline since 02:00 UTC, so it is not taking redemptions"
    );
    expect((await quoteRefusal(own, "https://m")).message).toBe(
      "Miners offline"
    );
    const other = new Error("boom");
    expect(await quoteRefusal(other, "https://m")).toBe(other);
  });

  it("shows the refusal when a hashrate quote fails", async () => {
    price(0);
    const createMeltQuote = vi.fn(async () => {
      throw refused;
    });
    const self: any = { mintWallet: vi.fn(async () => ({ createMeltQuote })) };
    await expect(
      meltQuoteHashrate.call(self, {
        poolUrl: "stratum+tcp://h:1",
        workerName: "w",
        amountTih: 1024,
        mintUrl: "https://m",
      })
    ).rejects.toBe(refused);
  });
});

describe("rememberBackup", () => {
  const p = (serving: number | null, url?: string) =>
    ({
      serving_pool: serving,
      serving_pool_url: url,
      fallback_pools: [{ pool_url: "stratum+ssl://bk:1", worker_name: "w" }],
    } as any);
  it("saves the backup on a change, and the main pool as empty", async () => {
    updatePayment.mockClear();
    await rememberBackup("q", "", p(1, "stratum+ssl://bk:1"));
    expect(updatePayment).toHaveBeenLastCalledWith("q", {
      backupUrl: "stratum+ssl://bk:1",
    });
    await rememberBackup("q", "stratum+ssl://bk:1", p(0, "stratum+tcp://m:1"));
    expect(updatePayment).toHaveBeenLastCalledWith("q", { backupUrl: "" });
    expect(updatePayment).toHaveBeenCalledTimes(2);
  });
  it("skips no-rig reports and unchanged ones", async () => {
    updatePayment.mockClear();
    await rememberBackup("q", "x", p(null));
    await rememberBackup("q", "x", undefined);
    await rememberBackup("q", "stratum+ssl://bk:1", p(1, "stratum+ssl://bk:1"));
    await rememberBackup("q", "", p(0, "stratum+tcp://m:1"));
    expect(updatePayment).not.toHaveBeenCalled();
  });
  it("only warns when saving fails", async () => {
    updatePayment.mockRejectedValueOnce(new Error("db"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await rememberBackup("q", "", p(1, "stratum+ssl://bk:1"));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
