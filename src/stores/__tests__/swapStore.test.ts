// Swaps between mines (Lightning: mint at one, melt at the other). Off on
// Hashu, where mines never melt to Lightning; with the switch on, the
// upstream flow, its guards and its fee estimate.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const flags = vi.hoisted(() => ({ swaps: false }));
vi.mock("src/js/hashu", async (orig) => {
  const real = await orig<any>();
  return {
    ...real,
    get MULTI_MINT_SWAPS_ENABLED() {
      return flags.swaps;
    },
  };
});
const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notifyError: vi.fn(),
  notifyWarning: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const { useSwapStore } = await import("src/stores/swap");
const { useMintsStore } = await import("src/stores/mints");

const A = "https://a.example";
const B = "https://b.example";
const PROOFS = [
  { id: "ka", amount: 64, secret: "1", C: "c" },
  { id: "ka", amount: 36, secret: "2", C: "c" },
];
const TOKEN = { mint: A, unit: "sat", proofs: PROOFS } as any;

function fakeWallet(url: string) {
  return {
    mint: { mintUrl: url },
    unit: "sat",
    getFeesForProofs: vi.fn(() => ({ toNumber: () => 1 })),
  };
}

beforeEach(() => {
  flags.swaps = false;
  Object.values(notes).forEach((n) => n.mockClear());
  wallet.store = reactive({
    mintWallet: vi.fn(async (url: string) => fakeWallet(url)),
    requestMintBolt11: vi.fn(async () => ({ quote: "mq", request: "lnbc1" })),
    meltQuote: vi.fn(async () => ({ quote: "meltq" })),
    melt: vi.fn(async () => undefined),
    checkInvoiceBolt11: vi.fn(async () => undefined),
  });
  const ms = useMintsStore();
  ms.mints = [
    { url: A, keys: [], keysets: [{ id: "ka", unit: "sat", active: true }] },
    { url: B, keys: [], keysets: [{ id: "kb", unit: "sat", active: true }] },
  ] as any;
  ms.activeUnit = "sat";
  ms.mintUnitProofs = vi.fn(() => PROOFS) as any;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("swaps between mines", () => {
  it("are refused on Hashu", async () => {
    const swap = useSwapStore();
    await expect(
      swap.mintAmountSwap({ fromUrl: A, toUrl: B, amount: 10 })
    ).rejects.toThrow("not supported on Hashu");
    await expect(
      swap.meltProofsToMint(TOKEN, { url: B } as any)
    ).rejects.toThrow("not supported on Hashu");
    expect(wallet.store.melt).not.toHaveBeenCalled();
  });

  it("mint at the target, melt from the source, then settle", async () => {
    flags.swaps = true;
    const swap = useSwapStore();
    await swap.mintAmountSwap({ fromUrl: A, toUrl: B, amount: 10 });
    expect(wallet.store.requestMintBolt11).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ mint: { mintUrl: B } })
    );
    expect(wallet.store.meltQuote.mock.calls[0][1]).toBe("lnbc1");
    expect(wallet.store.melt).toHaveBeenCalledWith(
      PROOFS,
      { quote: "meltq" },
      expect.objectContaining({ mint: { mintUrl: A } })
    );
    expect(wallet.store.checkInvoiceBolt11).toHaveBeenCalledWith("mq");
    expect(swap.swapBlocking).toBe(false);
  });

  it("guards against bad data, a busy swap and failures", async () => {
    flags.swaps = true;
    const swap = useSwapStore();
    await swap.mintAmountSwap({ fromUrl: A, toUrl: undefined, amount: 1 });
    expect(notes.notifyError).toHaveBeenCalledTimes(1);
    swap.swapBlocking = true;
    await swap.mintAmountSwap({ fromUrl: A, toUrl: B, amount: 1 });
    await swap.meltProofsToMint(TOKEN, { url: B } as any);
    expect(notes.notifyWarning).toHaveBeenCalledTimes(2);
    swap.swapBlocking = false;

    await swap.mintAmountSwap({ fromUrl: "https://gone", toUrl: B, amount: 1 });
    expect(notes.notifyError).toHaveBeenCalledTimes(2);
    expect(wallet.store.melt).not.toHaveBeenCalled();
    expect(swap.swapBlocking).toBe(false);

    wallet.store.melt.mockRejectedValueOnce(new Error("route"));
    await swap.meltProofsToMint(TOKEN, { url: B } as any);
    expect(notes.notifyError).toHaveBeenCalledTimes(3);
    expect(swap.swapBlocking).toBe(false);
  });

  it("melts a received voucher into another mine, net of fees", async () => {
    flags.swaps = true;
    const swap = useSwapStore();
    await swap.meltProofsToMint(TOKEN, { url: B } as any);
    // 100 sats, minus the 2% Lightning reserve (2), minus 1 input fee.
    expect(wallet.store.requestMintBolt11.mock.calls[0][0]).toBe(97);
    expect(
      wallet.store.melt.mock.calls[0][0].map((p: any) => p.secret)
    ).toEqual(["1", "2"]);
    expect(await swap.meltToMintFees(TOKEN)).toBe(3);
    wallet.store.mintWallet.mockRejectedValueOnce(new Error("unknown mint"));
    expect(await swap.meltToMintFees(TOKEN)).toBe(2);
  });
});
