// Waiting for incoming payments over the mine's websocket (NUT-17): the
// settings and capability checks, the fallback checkers, one subscription
// per quote, and what happens on paid, on error and on a dead socket.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const h = vi.hoisted(() => ({
  worker: {
    addInvoiceToChecker: vi.fn(),
    addBolt12OfferToChecker: vi.fn(),
    addOnchainQuoteToChecker: vi.fn(),
  },
  legacy: { invoiceCheckWorker: vi.fn() },
  ui: { vibrate: vi.fn(), formatCurrency: vi.fn(() => "21 sat") },
  notifySuccess: vi.fn(),
  notifyApiError: vi.fn(),
}));
vi.mock("src/stores/transactionWorker", () => ({
  useTransactionWorkerStore: () => h.worker,
}));
vi.mock("src/stores/workers", () => ({ useWorkersStore: () => h.legacy }));
vi.mock("src/stores/ui", () => ({ useUiStore: () => h.ui }));
vi.mock("src/js/notify", () => ({
  notifySuccess: h.notifySuccess,
  notifyApiError: h.notifyApiError,
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const { mintOnPaidGeneric } = await import("src/stores/walletWebsocket");
const { useSettingsStore } = await import("src/stores/settings");
const { useMintsStore } = await import("src/stores/mints");

const MINT = "https://mint.example";
let n = 0;

function nut17(...commands: [string, string][]) {
  return {
    nuts: {
      17: {
        supported: commands.map(([method, command]) => ({
          method,
          unit: "sat",
          commands: [command],
        })),
      },
    },
  };
}

function setup(info: any = nut17(["bolt11", "bolt11_mint_quote"])) {
  const quote = `q${++n}`;
  const subs: any[] = [];
  const connection = {
    createSubscription: vi.fn((req, onUpdate, onError) => {
      subs.push({ req, onUpdate, onError });
      return "sub" + subs.length;
    }),
    cancelSubscription: vi.fn(),
  };
  const ctx: any = {
    invoiceHistory: [{ quote, mint: MINT, unit: "sat", amount: 21 }],
    activeWebsocketConnections: 0,
    mintWallet: vi.fn(async () => ({
      mint: {
        connectWebSocket: vi.fn(async () => {}),
        webSocketConnection: connection,
      },
    })),
    mintBolt11: vi.fn(async () => [{ amount: 21 }]),
    checkOfferAndMintBolt12: vi.fn(async () => []),
    checkOnchainAndMint: vi.fn(async () => []),
    hideInvoiceDetailsAfterReceiveSuccess: vi.fn(),
    t: (k: string) => k,
  };
  useMintsStore().mints = [{ url: MINT, keys: [], keysets: [], info }] as any;
  return { quote, ctx, subs, connection };
}

beforeEach(() => {
  setActivePinia(createPinia());
  const s = useSettingsStore();
  s.checkIncomingInvoices = true;
  s.periodicallyCheckIncomingInvoices = true;
  s.useWebsockets = true;
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("incoming payments over websockets", () => {
  it("skips when checking is off, and refuses unknown quotes or mines", async () => {
    const { quote, ctx } = setup();
    useSettingsStore().checkIncomingInvoices = false;
    await mintOnPaidGeneric.call(ctx, quote, { type: "bolt11" as any });
    expect(h.worker.addInvoiceToChecker).not.toHaveBeenCalled();
    useSettingsStore().checkIncomingInvoices = true;
    await expect(
      mintOnPaidGeneric.call(ctx, "nope", { type: "bolt11" as any })
    ).rejects.toThrow("invoice not found");
    ctx.invoiceHistory[0].mint = "https://gone";
    await expect(
      mintOnPaidGeneric.call(ctx, quote, { type: "bolt11" as any })
    ).rejects.toThrow("mint not found");
  });

  it("hands quotes to the right checker, old or new", async () => {
    for (const [type, fn] of [
      ["bolt11", h.worker.addInvoiceToChecker],
      ["bolt12", h.worker.addBolt12OfferToChecker],
      ["onchain", h.worker.addOnchainQuoteToChecker],
    ] as const) {
      const { quote, ctx } = setup({});
      await mintOnPaidGeneric.call(ctx, quote, { type: type as any });
      expect(fn).toHaveBeenCalledWith(
        quote,
        ...(type === "onchain" ? [true] : [])
      );
      expect(ctx.mintWallet).not.toHaveBeenCalled(); // no NUT-17
    }
    useSettingsStore().periodicallyCheckIncomingInvoices = false;
    const { quote, ctx } = setup({});
    await mintOnPaidGeneric.call(ctx, quote, { type: "bolt11" as any });
    expect(h.legacy.invoiceCheckWorker).toHaveBeenCalledWith(quote);
    const b12 = setup({});
    // Offers have no old-style checker.
    await mintOnPaidGeneric.call(b12.ctx, b12.quote, { type: "bolt12" as any });
    expect(h.legacy.invoiceCheckWorker).toHaveBeenCalledTimes(1);
  });

  it("mints once paid, then unsubscribes a one-shot invoice", async () => {
    const { quote, ctx, subs, connection } = setup();
    await mintOnPaidGeneric.call(ctx, quote, { type: "bolt11" as any });
    expect(subs[0].req).toEqual({
      kind: "bolt11_mint_quote",
      filters: [quote],
    });
    // A second call while listening does nothing.
    await mintOnPaidGeneric.call(ctx, quote, { type: "bolt11" as any });
    expect(subs).toHaveLength(1);
    await subs[0].onUpdate({ state: "UNPAID" });
    expect(ctx.mintBolt11).not.toHaveBeenCalled();
    await subs[0].onUpdate({ state: "PAID" });
    expect(ctx.mintBolt11).toHaveBeenCalled();
    expect(ctx.hideInvoiceDetailsAfterReceiveSuccess).toHaveBeenCalledWith(
      quote
    );
    expect(h.ui.vibrate).toHaveBeenCalled();
    expect(h.notifySuccess).toHaveBeenCalledWith(
      "wallet.notifications.received_lightning"
    );
    expect(connection.cancelSubscription).toHaveBeenCalled();
    expect(ctx.activeWebsocketConnections).toBe(0);
  });

  it("keeps listening to offers, and survives a failed mint", async () => {
    const { quote, ctx, subs, connection } = setup(
      nut17(["bolt12", "bolt12_mint_quote"])
    );
    await mintOnPaidGeneric.call(ctx, quote, {
      type: "bolt12" as any,
      kickOffInvoiceChecker: false,
    });
    ctx.checkOfferAndMintBolt12.mockRejectedValueOnce(new Error("busy"));
    await expect(subs[0].onUpdate({ state: "PAID" })).rejects.toThrow("busy");
    await subs[0].onUpdate({ state: "PAID" });
    expect(ctx.checkOfferAndMintBolt12).toHaveBeenCalledTimes(2);
    expect(connection.cancelSubscription).not.toHaveBeenCalled();
    // An error on the socket tells the user and ends the subscription.
    await expect(subs[0].onError(new Error("closed"))).rejects.toThrow(
      "closed"
    );
    expect(h.notifyApiError).toHaveBeenCalled();
    expect(connection.cancelSubscription).toHaveBeenCalled();
  });

  it("gives up quietly without a socket, and releases a failed wallet", async () => {
    const dead = setup(nut17(["onchain", "onchain_mint_quote"]));
    dead.ctx.mintWallet = vi.fn(async () => ({
      mint: {
        connectWebSocket: vi.fn(async () => {}),
        webSocketConnection: null,
      },
    }));
    await mintOnPaidGeneric.call(dead.ctx, dead.quote, {
      type: "onchain" as any,
    });
    expect(console.log).toHaveBeenCalledWith(
      "Error in websocket subscription",
      expect.any(Error)
    );
    const broken = setup();
    broken.ctx.mintWallet = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(
      mintOnPaidGeneric.call(broken.ctx, broken.quote, {
        type: "bolt11" as any,
      })
    ).rejects.toThrow("offline");
    // The reservation was released, so a retry subscribes.
    broken.ctx.mintWallet = setup().ctx.mintWallet;
    await mintOnPaidGeneric.call(broken.ctx, broken.quote, {
      type: "bolt11" as any,
    });
    expect(broken.ctx.mintWallet).toHaveBeenCalled();
  });
});
