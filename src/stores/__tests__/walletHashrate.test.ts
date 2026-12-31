import { describe, expect, it, vi } from "vitest";
import { MeltQuoteState } from "@cashu/cashu-ts";
import { setActivePinia, createPinia } from "pinia";
import {
  meltQuoteHashrate,
  poolKeySignatureFor,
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
const keySig = vi.hoisted(() =>
  vi.fn(async (..._a: any[]) => "ab".repeat(64) as string | null)
);
vi.mock("src/stores/hashpoolMiner", () => ({
  useHashpoolMinerStore: () => ({ poolKeySignature: keySig }),
}));
vi.mock("src/stores/poolAccounts", () => ({
  usePoolAccountsStore: () => ({
    hashpoolStratums: [{ mintUrl: "https://mint.hp", host: "stratum.hp" }],
  }),
}));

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

describe("pool key signatures", () => {
  const HP = "stratum+tcp://stratum.hp:34256";
  const MINE = "https://mine.example";
  function primes(pools: string[] | null) {
    setActivePinia(createPinia());
    const p = usePriceStore();
    p.hashuPrimePoolKeys = pools
      ? { [MINE]: { pools, gateS: 300, maxHs: 1, capFactor: 3, minTih: 1024 } }
      : {};
  }

  it("are sent only to a mine that primes keys at that pool", async () => {
    keySig.mockClear();
    primes(null);
    expect(await poolKeySignatureFor(MINE, HP, "02aa.w", 1024)).toBeUndefined();
    primes(["other.pool"]);
    expect(await poolKeySignatureFor(MINE, HP, "02aa.w", 1024)).toBeUndefined();
    expect(keySig).not.toHaveBeenCalled();
    primes(["stratum.hp"]);
    expect(await poolKeySignatureFor(MINE, HP, "02aa.w", 1024)).toBe(
      "ab".repeat(64)
    );
    expect(keySig).toHaveBeenCalledWith(HP, "02aa.w", [
      { mintUrl: "https://mint.hp", host: "stratum.hp" },
    ]);
    expect(await poolKeySignatureFor(MINE, HP, "02aa.w", 1023)).toBeUndefined();
    keySig.mockResolvedValueOnce(null);
    expect(await poolKeySignatureFor(MINE, HP, "02aa.w", 1024)).toBeUndefined();
    keySig.mockRejectedValueOnce(new Error("no seed"));
    expect(await poolKeySignatureFor(MINE, HP, "02aa.w", 1024)).toBeUndefined();
  });

  it("go in the hashrate request", async () => {
    primes(["stratum.hp"]);
    const createMeltQuote = vi.fn(async (_m: string, body: any) => ({
      quote: "q4",
      amount: 1024,
      fee_reserve: 0,
      state: "UNPAID",
      request: body.request,
      unit: "tih",
    }));
    const self: any = { mintWallet: vi.fn(async () => ({ createMeltQuote })) };
    const { request } = await meltQuoteHashrate.call(self, {
      poolUrl: HP,
      workerName: "02aa.w",
      amountTih: 1024,
      mintUrl: MINE,
    });
    expect(JSON.parse(request).pool_key_signature).toBe("ab".repeat(64));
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
