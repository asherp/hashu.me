import { describe, expect, it, vi } from "vitest";
import { MeltQuoteState } from "@cashu/cashu-ts";
import { meltQuoteHashrate, redeemToPool } from "src/stores/walletHashrate";
import { PaymentMethod } from "src/stores/walletTypes";
import { createPinia, setActivePinia } from "pinia";
import { useMintsStore } from "src/stores/mints";
import { useEpochsStore } from "src/stores/epochs";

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

  it("leaves ended epochs' vouchers out of the active mine's", async () => {
    setActivePinia(createPinia());
    const mints = useMintsStore();
    mints.activeMintUrl = "https://m";
    const now = Math.floor(Date.now() / 1000);
    const epochs = useEpochsStore();
    epochs.clock = now * 1000;
    epochs.indexes = {
      "https://m": {
        fetchedAt: Date.now(),
        index: {
          tip_height: 0,
          epoch: 486,
          blocks_left: 100,
          ends_at: now + 60_000,
          epochs: [],
          keysets: {
            k485: { epoch: 485, perpetual: false, active: false },
            k486: { epoch: 486, perpetual: false, active: true },
          },
        },
      },
    };
    const current = { id: "k486", amount: 4096, secret: "a" };
    const ended = { id: "k485", amount: 8192, secret: "b" };
    // Let the proofs store's watchers settle before setting the vouchers.
    await new Promise((r) => setTimeout(r, 0));
    mints.activeProofs = [ended, current] as any;
    const { self } = fakeWallet(MeltQuoteState.PAID);
    await redeemToPool.call(self, input);
    expect(self.meltGeneric.mock.calls[0][0]).toEqual([current]);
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
