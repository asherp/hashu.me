import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const notify = vi.fn();
  const notifyApiError = vi.fn();
  const notifyError = vi.fn();
  const notifySuccess = vi.fn();
  const notifyWarning = vi.fn();
  const bolt12Decode = vi.fn(() => ({ amount: "0", description: "" }));

  const receiveTokensStore = {
    showReceiveTokens: false,
    receiveData: { tokensBase64: "", p2pkPrivateKey: "" },
  };
  const sendTokensStore = {
    showSendTokens: false,
    sendData: { p2pkPubkey: "" },
  };
  const tokensStore = {
    historyTokens: [],
    addPaidToken: vi.fn(),
    setTokenPaid: vi.fn(),
  };
  const proofsStore = {
    proofs: [],
    getUnreservedProofs: vi.fn((proofs) => proofs.filter((p) => !p.reserved)),
    sumProofs: vi.fn((proofs) => proofs.reduce((sum, p) => sum + p.amount, 0)),
    removeProofs: vi.fn(),
    addProofs: vi.fn(),
    addMissingProofs: vi.fn(),
    setReserved: vi.fn(),
    getProofsForQuote: vi.fn(),
  };
  const uiStore = {
    lockMutex: vi.fn(async () => {}),
    unlockMutex: vi.fn(),
    closeDialogs: vi.fn(),
    setTab: vi.fn(),
    formatCurrency: vi.fn((amount, unit) => `${amount} ${unit}`),
    vibrate: vi.fn(),
  };
  const p2pkStore = {
    isValidPubkey: vi.fn(() => false),
    setPrivateKeyUsed: vi.fn(),
  };
  const prStore = {
    decodePaymentRequest: vi.fn(async () => {}),
  };
  const settingsStore = {
    checkSentTokens: true,
    checkIncomingInvoices: true,
    periodicallyCheckIncomingInvoices: true,
    useWebsockets: true,
  };
  const transactionWorkerStore = {
    addInvoice: vi.fn(),
    removeInvoice: vi.fn(),
    addInvoiceToChecker: vi.fn(),
    removeInvoiceFromChecker: vi.fn(),
    addBolt12OfferToChecker: vi.fn(),
    addOnchainQuoteToChecker: vi.fn(),
    addOutgoingTokenToChecker: vi.fn(),
    removeOutgoingInvoiceFromChecker: vi.fn(),
    addOutgoingInvoiceToChecker: vi.fn(),
    mintQuoteIsClaimed: vi.fn(() => false),
    waitForMintQuoteRelease: vi.fn(async () => {}),
  };
  const workersStore = {
    invoiceCheckWorker: vi.fn(),
  };
  const mintsStore = {
    activeMintUrl: "https://mint-a.example",
    activeUnit: "sat",
    assertMintError: vi.fn(),
    activateMintUrl: vi.fn(async (url) => {
      h.mintsStore.activeMintUrl = url;
    }),
    selectMintUrl: vi.fn((url) => {
      h.mintsStore.activeMintUrl = url;
    }),
    addMintData: { url: "", nickname: "" },
    showAddMintDialog: false,
    mints: [],
    mintUnitKeysets: vi.fn((mint, unit) =>
      mint.keysets.filter((k) => k.unit === unit)
    ),
    mintUnitProofs: vi.fn(() => []),
    updateMintInfoAndKeys: vi.fn(async () => {}),
  };
  const priceStore = {
    bitcoinPrice: 100_000,
    bitcoinPrices: { usd: 100_000 },
  };

  const walletLoadMintFromCache = vi.fn();
  const walletGetFeesForProofs = vi.fn(() => 7);
  const keychainMintToCacheDTO = vi.fn(() => ({ cache: "dto" }));
  const keychainCacheToMintDTO = vi.fn(() => ({ keysets: [], keys: [] }));
  const walletKeychainUpdated = vi.fn(() => () => {});
  class HttpResponseErrorMock extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  class StaleKeysetErrorMock extends Error {
    constructor(repaired) {
      super("stale keyset");
      this.repaired = repaired;
    }
  }
  const outputDataSerialize = vi.fn((output) => ({ serialized: output.id }));
  const outputDataDeserialize = vi.fn((output) => ({ deserialized: output }));
  const tokenModule = {
    decodeFull: vi.fn(),
    getProofs: vi.fn(),
    getMint: vi.fn(),
    getUnit: vi.fn(),
  };

  class WalletMock {
    constructor(url, options) {
      this.mint = { mintUrl: url };
      this.unit = options.unit;
      this.options = options;
      this.loadMintFromCache = walletLoadMintFromCache;
      this.getFeesForProofs = walletGetFeesForProofs;
      this.on = {
        countersReserved: vi.fn(() => () => {}),
        keychainUpdated: walletKeychainUpdated,
      };
    }

    selectProofsToSend(proofs, amount) {
      let running = 0;
      const send = [];
      for (const proof of proofs) {
        if (running >= amount) break;
        send.push(proof);
        running += proof.amount;
      }
      const sendSecrets = new Set(send.map((p) => p.secret));
      return {
        send,
        keep: proofs.filter((p) => !sendSecrets.has(p.secret)),
      };
    }
  }

  return {
    HttpResponseErrorMock,
    notify,
    notifyApiError,
    notifyError,
    notifySuccess,
    notifyWarning,
    receiveTokensStore,
    sendTokensStore,
    tokensStore,
    proofsStore,
    uiStore,
    p2pkStore,
    prStore,
    settingsStore,
    transactionWorkerStore,
    workersStore,
    mintsStore,
    priceStore,
    walletLoadMintFromCache,
    walletGetFeesForProofs,
    keychainMintToCacheDTO,
    keychainCacheToMintDTO,
    walletKeychainUpdated,
    StaleKeysetErrorMock,
    outputDataSerialize,
    outputDataDeserialize,
    bolt12Decode,
    tokenModule,
    WalletMock,
  };
});

vi.mock("src/js/utils", () => ({
  currentDateStr: () => "2026-03-10T12:00:00.000Z",
}));

vi.mock("src/js/notify", () => ({
  notify: (...args) => h.notify(...args),
  notifyApiError: (...args) => h.notifyApiError(...args),
  notifyError: (...args) => h.notifyError(...args),
  notifySuccess: (...args) => h.notifySuccess(...args),
  notifyWarning: (...args) => h.notifyWarning(...args),
}));

vi.mock("@vueuse/core", () => ({
  useLocalStorage: (_key, value) => value,
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key) => key }),
  createI18n: () => ({
    global: {
      t: (key) => key,
    },
  }),
}));

vi.mock("light-bolt11-decoder", () => ({
  decode: vi.fn(() => ({ paymentRequest: "lnbc123", sections: [] })),
}));

vi.mock("src/js/bolt12", () => ({
  decodeBolt12Offer: (...args) => h.bolt12Decode(...args),
}));

vi.mock("@cashu/cashu-ts", () => ({
  Amount: {
    from: (value) => ({
      toNumber: () => Number(value),
    }),
  },
  sumProofs: (proofs) => ({
    toNumber: () =>
      proofs.reduce((sum, proof) => sum + Number(proof.amount), 0),
  }),
  Wallet: h.WalletMock,
  OutputData: {
    serialize: (...args) => h.outputDataSerialize(...args),
    deserialize: (...args) => h.outputDataDeserialize(...args),
  },
  KeyChain: {
    mintToCacheDTO: (...args) => h.keychainMintToCacheDTO(...args),
    cacheToMintDTO: (...args) => h.keychainCacheToMintDTO(...args),
  },
  StaleKeysetError: h.StaleKeysetErrorMock,
  CheckStateEnum: { SPENT: "SPENT", PENDING: "PENDING", UNSPENT: "UNSPENT" },
  HttpResponseError: h.HttpResponseErrorMock,
  isMintOperationError: (e) => e?.name === "MintOperationError",
  MeltQuoteState: { PAID: "PAID", PENDING: "PENDING", UNPAID: "UNPAID" },
  MintQuoteState: { PAID: "PAID", ISSUED: "ISSUED", PENDING: "PENDING" },
  createEphemeralCounterSource: (initial) => {
    const counters = new Map(Object.entries(initial ?? {}));
    return {
      reserve: async (id, n) => {
        if (n < 0) throw new Error("reserve called with negative count");
        const cur = counters.get(id) ?? 0;
        if (n === 0) return { start: cur, count: 0 };
        counters.set(id, cur + n);
        return { start: cur, count: n };
      },
      advanceToAtLeast: async (id, min) => {
        const cur = counters.get(id) ?? 0;
        if (min > cur) counters.set(id, min);
      },
      snapshot: async () => Object.fromEntries(counters),
      setNext: async (id, next) => {
        if (next < 0) throw new Error("setNext: negative next not allowed");
        counters.set(id, next);
      },
    };
  },
}));

vi.mock("src/stores/receiveTokensStore", () => ({
  useReceiveTokensStore: () => h.receiveTokensStore,
}));

vi.mock("src/stores/sendTokensStore", () => ({
  useSendTokensStore: () => h.sendTokensStore,
}));

vi.mock("src/stores/p2pk", () => ({
  useP2PKStore: () => h.p2pkStore,
}));

vi.mock("src/stores/payment-request", () => ({
  usePRStore: () => h.prStore,
}));

vi.mock("src/stores/workers", () => ({
  useWorkersStore: () => h.workersStore,
}));

vi.mock("src/stores/transactionWorker", () => ({
  useTransactionWorkerStore: () => h.transactionWorkerStore,
}));

vi.mock("src/stores/settings", () => ({
  useSettingsStore: () => h.settingsStore,
}));

vi.mock("src/stores/ui", () => ({
  useUiStore: () => h.uiStore,
}));

vi.mock("src/stores/proofs", () => ({
  useProofsStore: () => h.proofsStore,
}));

vi.mock("src/stores/tokens", () => ({
  useTokensStore: () => h.tokensStore,
}));

const epochsStore = vi.hoisted(() => ({
  refresh: vi.fn(async () => undefined),
  isLocked: vi.fn(() => false),
  keysFor: vi.fn(async () => ({})),
}));
vi.mock("src/stores/epochs", () => ({
  useEpochsStore: () => epochsStore,
}));

vi.mock("src/stores/mints", async () => {
  const actual = await vi.importActual("src/stores/mints");
  return {
    ...actual,
    useMintsStore: () => h.mintsStore,
  };
});

vi.mock("src/stores/price", () => ({
  usePriceStore: () => h.priceStore,
}));

vi.mock("src/js/token", () => ({
  default: h.tokenModule,
}));

const words = vi.hoisted(() => ({
  tokenFromWords: vi.fn(async () => null),
  requestFromWords: vi.fn(async () => null),
}));
vi.mock("src/js/glossia", async (orig) => ({
  ...(await orig()),
  tokenFromWords: (...a) => words.tokenFromWords(...a),
  requestFromWords: (...a) => words.requestFromWords(...a),
}));

import axios from "axios";
import * as bolt11Decoder from "light-bolt11-decoder";
import { useWalletStore } from "src/stores/wallet";
import { cashuDb } from "src/stores/dexie";
import { PaymentMethod } from "src/stores/walletTypes";

function mockMintWebsocket(unit = "sat") {
  let onUpdate;
  let onError;
  const connection = {
    createSubscription: vi.fn((params, callback, errorCallback) => {
      onUpdate = callback;
      onError = errorCallback;
      return "sub-1";
    }),
    cancelSubscription: vi.fn(),
  };
  const mintWallet = {
    mint: {
      mintUrl: "https://mint-a.example",
      connectWebSocket: vi.fn(async () => {}),
      webSocketConnection: connection,
    },
    unit,
    checkMintQuoteBatchBolt11: vi.fn(),
    prepareBatchMint: vi.fn(),
    completeBatchMint: vi.fn(),
  };
  return {
    connection,
    mintWallet,
    onUpdate: () => onUpdate,
    onError: () => onError,
  };
}

describe("wallet store", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await cashuDb.paymentHistory.clear();
    await cashuDb.mintQuotes.clear();
    await cashuDb.meltQuotes.clear();

    h.receiveTokensStore.showReceiveTokens = false;
    h.receiveTokensStore.receiveData.tokensBase64 = "";
    h.sendTokensStore.sendData.p2pkPubkey = "";
    h.sendTokensStore.showSendTokens = false;

    h.mintsStore.activeMintUrl = "https://mint-a.example";
    h.mintsStore.activeUnit = "sat";
    h.mintsStore.addMintData = { url: "", nickname: "" };
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [
          { id: "base64-a", unit: "sat", active: true },
          { id: "00aa", unit: "sat", active: true },
        ],
        info: { name: "mint-a" },
      },
    ];

    h.proofsStore.getUnreservedProofs.mockImplementation((proofs) =>
      proofs.filter((p) => !p.reserved)
    );
    h.proofsStore.sumProofs.mockImplementation((proofs) =>
      proofs.reduce((sum, p) => sum + p.amount, 0)
    );
    h.proofsStore.getProofsForQuote.mockResolvedValue([]);
    h.p2pkStore.isValidPubkey.mockReturnValue(false);
    h.bolt12Decode.mockReturnValue({ amount: "0", description: "" });
    h.tokenModule.decodeFull.mockReset();
    h.tokenModule.getProofs.mockReset();
    h.tokenModule.getMint.mockReset();
    h.tokenModule.getUnit.mockReset();
    h.settingsStore.checkIncomingInvoices = true;
    h.settingsStore.checkSentTokens = true;
    h.settingsStore.periodicallyCheckIncomingInvoices = true;
    h.settingsStore.useWebsockets = true;
  });

  it("manages keyset counters", async () => {
    const wallet = useWalletStore();
    expect(wallet.keysetCounter("k1")).toBe(0);
    await wallet.increaseKeysetCounter("k1", 4);
    expect(wallet.keysetCounter("k1")).toBe(4);
    await wallet.increaseKeysetCounter("k2", 3);
    expect(wallet.keysetCounter("k2")).toBe(3);
  });

  it("creates a new mnemonic and archives previous counters", () => {
    const wallet = useWalletStore();
    wallet.mnemonic = "old mnemonic";
    wallet.keysetCounters = [{ id: "00aa", counter: 11 }];

    wallet.newMnemonic();

    expect(wallet.oldMnemonicCounters[0]).toEqual({
      mnemonic: "old mnemonic",
      keysetCounters: [{ id: "00aa", counter: 11 }],
    });
    expect(wallet.keysetCounters).toEqual([]);
    expect(wallet.mnemonic).not.toBe("old mnemonic");
  });

  it("splits amounts into binary chunks", () => {
    const wallet = useWalletStore();
    expect(wallet.splitAmount(0)).toEqual([]);
    expect(wallet.splitAmount(13)).toEqual([1, 4, 8]);
  });

  it("returns spendable proofs and throws on insufficient amount", () => {
    const wallet = useWalletStore();
    const proofs = [
      { id: "00aa", amount: 5, reserved: false },
      { id: "00aa", amount: 4, reserved: true },
      { id: "00aa", amount: 6, reserved: false },
    ];

    expect(wallet.spendableProofs(proofs, 10)).toHaveLength(2);
    expect(() => wallet.spendableProofs(proofs, 20)).toThrow(
      "wallet.notifications.balance_too_low"
    );
  });

  it("chooses active hex keyset first", () => {
    const wallet = useWalletStore();
    expect(wallet.getKeyset("https://mint-a.example", "sat")).toBe("00aa");
  });

  it("updates invoice status to paid", () => {
    const wallet = useWalletStore();
    wallet.invoiceHistory = [
      {
        quote: "q-1",
        amount: 1,
        request: "lnbc",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
      },
    ];

    wallet.setInvoicePaid("q-1");
    expect(wallet.invoiceHistory[0].status).toBe("paid");
    expect(wallet.invoiceHistory[0].paidDate).toBe("2026-03-10T12:00:00.000Z");
  });

  it("allows paid invoice amount updates to zero", () => {
    const wallet = useWalletStore();
    wallet.invoiceData = {
      quote: "q-zero",
      amount: 10,
      request: "lnbc",
      memo: "memo",
      date: "old",
      status: "pending",
      mint: "https://mint-a.example",
      unit: "sat",
    };
    wallet.invoiceHistory = [
      {
        quote: "q-zero",
        amount: 10,
        request: "lnbc",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
      },
    ];

    wallet.setInvoicePaid("q-zero", { amount: 0 });

    expect(wallet.invoiceHistory[0].amount).toBe(0);
    expect(wallet.invoiceData.amount).toBe(0);
  });

  it("keeps manual Bolt11 checks on the single-quote path", async () => {
    const wallet = useWalletStore();
    const invoice = {
      quote: "manual-q",
      amount: 10,
      request: "lnbc-manual",
      memo: "manual",
      date: "old",
      status: "pending",
      mint: "https://mint-a.example",
      unit: "sat",
      type: PaymentMethod.Bolt11,
    };
    wallet.invoiceHistory = [invoice];
    const checkMintQuoteBolt11 = vi.fn(async () => ({ state: "PAID" }));
    const checkMintQuoteBatchBolt11 = vi.fn();
    const prepareBatchMint = vi.fn();
    const completeBatchMint = vi.fn();
    vi.spyOn(wallet, "mintWallet").mockResolvedValue({
      checkMintQuoteBolt11,
      checkMintQuoteBatchBolt11,
      prepareBatchMint,
      completeBatchMint,
    });
    vi.spyOn(wallet, "mintBolt11").mockResolvedValue([
      { id: "00aa", amount: 10, secret: "manual-proof" },
    ]);

    await wallet.checkInvoiceBolt11("manual-q");

    expect(checkMintQuoteBolt11).toHaveBeenCalledWith("manual-q");
    expect(checkMintQuoteBatchBolt11).not.toHaveBeenCalled();
    expect(prepareBatchMint).not.toHaveBeenCalled();
    expect(completeBatchMint).not.toHaveBeenCalled();
    expect(wallet.mintBolt11).toHaveBeenCalledWith(invoice, true);
    expect(h.notifySuccess).toHaveBeenCalledOnce();
  });

  it("keeps background single-quote checks silent after successful minting", async () => {
    const wallet = useWalletStore();
    wallet.invoiceHistory = [
      {
        quote: "background-q",
        amount: 10,
        request: "lnbc-background",
        memo: "background",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt11,
      },
    ];
    vi.spyOn(wallet, "mintWallet").mockResolvedValue({
      checkMintQuoteBolt11: vi.fn(async () => ({ state: "PAID" })),
    });
    vi.spyOn(wallet, "mintBolt11").mockResolvedValue([
      { id: "00aa", amount: 10, secret: "background-proof" },
    ]);
    const hideInvoiceDetails = vi.spyOn(
      wallet,
      "hideInvoiceDetailsAfterReceiveSuccess"
    );

    await wallet.checkInvoiceBolt11("background-q", false);

    expect(h.notifySuccess).not.toHaveBeenCalled();
    expect(h.uiStore.vibrate).not.toHaveBeenCalled();
    expect(hideInvoiceDetails).not.toHaveBeenCalled();
  });

  it("adds, updates and removes outgoing invoices", async () => {
    const wallet = useWalletStore();
    wallet.payInvoiceData.input.request = "lnbc123";
    const quote = { quote: "melt-q-1", amount: 101, fee_reserve: 4 };

    await wallet.addOutgoingPendingInvoiceToHistory(
      quote,
      "https://mint-a.example",
      "sat"
    );
    wallet.updateOutgoingInvoiceInHistory(quote, {
      status: "paid",
      amount: -99,
    });
    wallet.removeOutgoingInvoiceFromHistory("melt-q-1");

    expect(wallet.invoiceHistory).toEqual([]);
  });

  it("records Bolt12 outgoing invoice type for recovery", async () => {
    const wallet = useWalletStore();
    wallet.payInvoiceData.input.request = "lno1offer";
    const quote = { quote: "bolt12-melt-q", amount: 101, fee_reserve: 4 };

    await wallet.addOutgoingPendingInvoiceToHistory(
      quote,
      "https://mint-a.example",
      "sat",
      PaymentMethod.Bolt12
    );

    expect(wallet.invoiceHistory[0]).toMatchObject({
      quote: "bolt12-melt-q",
      request: "lno1offer",
      type: PaymentMethod.Bolt12,
      amount: -105,
      status: "pending",
    });
  });

  it("creates active wallet and loads cache", async () => {
    const wallet = useWalletStore();
    wallet.mnemonic = "";
    wallet.keysetCounters = [{ id: "00aa", counter: 13 }];

    const activeWallet = await wallet.activeWallet();

    expect(activeWallet.mint.mintUrl).toBe("https://mint-a.example");
    expect(h.keychainMintToCacheDTO).toHaveBeenCalled();
    expect(h.walletLoadMintFromCache).toHaveBeenCalledWith(
      { name: "mint-a" },
      { cache: "dto" }
    );
  });

  it("persists Cashu TS keychain repairs in the mint cache", () => {
    const wallet = useWalletStore();
    const mint = h.mintsStore.mints[0];
    h.keychainCacheToMintDTO.mockReturnValue({
      keysets: [
        { id: "00aa", unit: "sat", active: false },
        { id: "00bb", unit: "sat", active: true },
      ],
      keys: [{ id: "00bb" }],
    });

    wallet.createWalletInstance(mint, mint.url, "sat");
    const onKeychainUpdated = h.walletKeychainUpdated.mock.calls[0][0];
    onKeychainUpdated({ cache: {} });

    expect(mint.keysets).toEqual([
      { id: "base64-a", unit: "sat", active: true },
      { id: "00aa", unit: "sat", active: false },
      { id: "00bb", unit: "sat", active: true },
    ]);
    expect(mint.keys).toEqual([{ id: "00aa" }, { id: "00bb" }]);
  });

  it("makes a wallet that sees a future-epoch keyset as active, without storing that", () => {
    const wallet = useWalletStore();
    const mint = h.mintsStore.mints[0];
    mint.keysets.push({ id: "00ff", unit: "sat", active: false });

    wallet.createWalletInstance(mint, mint.url, "sat", "00ff");

    expect(h.keychainMintToCacheDTO).toHaveBeenLastCalledWith(
      mint.url,
      expect.arrayContaining([{ id: "00ff", unit: "sat", active: true }]),
      mint.keys
    );
    // The stored mint still lists it inactive, and a keychain update from
    // this wallet isn't stored.
    expect(mint.keysets.find((k) => k.id === "00ff").active).toBe(false);
    h.keychainCacheToMintDTO.mockReturnValue({
      keysets: [{ id: "00ff", unit: "sat", active: true }],
      keys: [],
    });
    h.walletKeychainUpdated.mock.calls.at(-1)[0]({ cache: {} });
    expect(mint.keysets.find((k) => k.id === "00ff").active).toBe(false);
  });

  it("finds the future-epoch keyset of a token's vouchers", async () => {
    const wallet = useWalletStore();
    const url = "https://mint-a.example";
    epochsStore.isLocked.mockImplementation((id) => id === "00ff");
    expect(
      await wallet.futureKeysetOf(url, [{ id: "00ff" }, { id: "00ff" }])
    ).toBe("00ff");
    expect(epochsStore.refresh).toHaveBeenCalledWith(url);
    expect(epochsStore.keysFor).toHaveBeenCalledWith(url, "00ff");
    // Not future, mixed keysets, or no answer from the mine: the usual way.
    expect(await wallet.futureKeysetOf(url, [{ id: "00aa" }])).toBeUndefined();
    expect(
      await wallet.futureKeysetOf(url, [{ id: "00ff" }, { id: "00aa" }])
    ).toBeUndefined();
    epochsStore.refresh.mockRejectedValueOnce(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await wallet.futureKeysetOf(url, [{ id: "00ff" }])).toBeUndefined();
    warn.mockRestore();
    epochsStore.isLocked.mockReset();
    epochsStore.isLocked.mockReturnValue(false);
  });

  it("swaps into the given keyset when sending future-epoch vouchers", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00ff", amount: 8, reserved: false, secret: "s1" }];
    const builder = {
      asDeterministic: vi.fn(() => builder),
      keyset: vi.fn(() => builder),
      proofsWeHave: vi.fn(() => builder),
      includeFees: vi.fn(() => builder),
      run: vi.fn(async () => ({
        keep: [{ id: "00ff", amount: 4, secret: "k1" }],
        send: [{ id: "00ff", amount: 4, secret: "x1" }],
      })),
    };
    const swapWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "tih",
      keysetId: "00aa",
      selectProofsToSend: vi.fn(() => ({ send: [], keep: proofs })),
      ops: { send: vi.fn(() => builder) },
    };
    const mintWallet = vi
      .spyOn(wallet, "mintWallet")
      .mockResolvedValue(swapWallet);

    await wallet.send(proofs, swapWallet, 4, true, false, "normal", "00ff");

    expect(mintWallet).toHaveBeenCalledWith(
      "https://mint-a.example",
      "tih",
      true,
      "00ff"
    );
    expect(builder.keyset).toHaveBeenCalledWith("00ff");
  });

  describe("fewest proofs", () => {
    const exact = [
      { id: "00aa", amount: 4, reserved: false, secret: "a" },
      { id: "00aa", amount: 2, reserved: false, secret: "b" },
      { id: "00aa", amount: 2, reserved: false, secret: "c" },
    ];
    const other = { id: "00aa", amount: 16, reserved: false, secret: "d" };
    const setup = (run) => {
      const wallet = useWalletStore();
      const builder = {
        asDeterministic: vi.fn(() => builder),
        keyset: vi.fn(() => builder),
        proofsWeHave: vi.fn(() => builder),
        includeFees: vi.fn(() => builder),
        run: vi.fn(run),
      };
      const mw = {
        mint: { mintUrl: "https://mint-a.example" },
        unit: "tih",
        keysetId: "00aa",
        selectProofsToSend: vi.fn(() => ({ send: exact, keep: [other] })),
        ops: { send: vi.fn(() => builder) },
      };
      vi.spyOn(wallet, "mintWallet").mockResolvedValue(mw);
      vi.spyOn(wallet, "getFeesForProofs").mockReturnValue(0);
      return { wallet, builder, mw };
    };

    it("swaps an exact match of too many proofs into the fewest", async () => {
      const fresh = [{ id: "00aa", amount: 8, secret: "n" }];
      const { wallet, mw } = setup(async () => ({ keep: [], send: fresh }));
      const r = await wallet.send(
        [...exact, other],
        mw,
        8,
        false,
        false,
        "normal",
        undefined,
        true
      );
      expect(r.sendProofs).toEqual(fresh);
      const [amt, inputs] = mw.ops.send.mock.calls[0];
      expect(amt).toBe(8);
      expect(inputs.map((p) => p.secret)).toEqual(["a", "b", "c"]);
      expect(
        h.proofsStore.removeProofs.mock.calls[0][0].map((p) => p.secret)
      ).toEqual(["a", "b", "c"]);
      expect(h.proofsStore.setReserved).toHaveBeenCalledWith(fresh, true);
    });

    it("sends the exact match as it is when the swap fails", async () => {
      const { wallet, mw } = setup(async () => {
        throw new Error("offline");
      });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const r = await wallet.send(
        [...exact, other],
        mw,
        8,
        false,
        false,
        "normal",
        undefined,
        true
      );
      warn.mockRestore();
      expect(r.sendProofs).toEqual(exact);
      expect(h.proofsStore.removeProofs).not.toHaveBeenCalled();
      expect(h.proofsStore.setReserved).toHaveBeenCalledWith(exact, true);
    });

    it("leaves the exact match alone unless asked", async () => {
      const { wallet, mw } = setup(async () => ({ keep: [], send: [] }));
      const r = await wallet.send([...exact, other], mw, 8);
      expect(r.sendProofs).toEqual(exact);
      expect(mw.ops.send).not.toHaveBeenCalled();
    });

    it("only when a free swap into the same keyset would shorten it", () => {
      const { wallet, mw } = setup(async () => ({}));
      const can = (proofs, amount, fees = false, ks) =>
        wallet.canSendInFewerProofs(proofs, amount, mw, fees, ks);
      expect(can(exact, 8)).toBe(true);
      expect(can(exact.slice(0, 2), 6)).toBe(false); // already fewest
      expect(can(exact, 8, true)).toBe(false); // fees included
      expect(can(exact, 8, false, "00ff")).toBe(false); // other keyset
      wallet.getFeesForProofs.mockReturnValueOnce(1);
      expect(can(exact, 8)).toBe(false); // the swap would cost
      wallet.getFeesForProofs.mockImplementationOnce(() => {
        throw new Error("no keys");
      });
      expect(can(exact, 8)).toBe(false);
    });
  });

  it("gets fees using the provided mint context instead of the active mint", () => {
    const wallet = useWalletStore();
    h.mintsStore.mints.push({
      url: "https://mint-b.example",
      keys: [{ id: "00bb" }],
      keysets: [{ id: "00bb", unit: "sat", active: true }],
      info: { name: "mint-b" },
    });

    wallet.getFeesForProofs([{ id: "00bb" }], "https://mint-b.example", "sat");

    expect(h.keychainMintToCacheDTO).toHaveBeenLastCalledWith(
      "https://mint-b.example",
      [{ id: "00bb", unit: "sat", active: true }],
      [{ id: "00bb" }]
    );
    expect(h.walletGetFeesForProofs).toHaveBeenCalledWith([{ id: "00bb" }]);
  });

  it("refreshes stale keysets when requested", async () => {
    const wallet = useWalletStore();
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: { name: "mint-a" },
        lastKeysetsUpdated: "1970-01-01T00:00:00.000Z",
      },
    ];

    await wallet.mintWallet("https://mint-a.example", "sat", true);
    expect(h.mintsStore.updateMintInfoAndKeys).toHaveBeenCalledTimes(1);
  });

  it("uses the wallet instance directly for proof selection in send", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00bb", amount: 10, reserved: false, secret: "s1" }];
    const selectProofsToSend = vi.fn(() => ({ send: proofs, keep: [] }));
    const foreignWallet = {
      mint: { mintUrl: "https://mint-b.example" },
      unit: "sat",
      selectProofsToSend,
      ops: {
        send: vi.fn(() => ({
          asDeterministic: vi.fn(() => ({
            keyset: vi.fn(() => ({
              proofsWeHave: vi.fn(() => ({
                includeFees: vi.fn(() => ({
                  run: vi.fn(async () => ({ keep: [], send: [] })),
                })),
              })),
            })),
          })),
        })),
      },
    };

    h.mintsStore.mints.push({
      url: "https://mint-b.example",
      keys: [{ id: "00bb" }],
      keysets: [{ id: "00bb", unit: "sat", active: true }],
      info: { name: "mint-b" },
    });

    vi.spyOn(wallet, "getKeyset").mockReturnValue("00bb");

    await wallet.send(proofs, foreignWallet, 10, false, true);

    // exact-match no-swap shortcut goes through the foreign wallet
    expect(selectProofsToSend).toHaveBeenCalledWith(
      expect.any(Array),
      10,
      true,
      true
    );
  });

  it("forwards includeFees and raw amount to the swap when no exact match exists", async () => {
    // Regression test for the "Provided: 103, needed: 104" off-by-input-fees
    // melt bug. The pre-fix code computed `targetAmount = amount + fees(selected)`
    // and passed it to the swap WITHOUT `.includeFees(true)`. That made
    // sendProofs sum to targetAmount, but the mint then charged input fees on
    // those sendProofs (a different proof count), so the inputs fell short.
    //
    // The fix: pass the raw `amount` to the swap and chain `.includeFees(true)`.
    // cashu-ts then inflates the send outputs so sendProofs sum to
    // amount + fees(sendProofs) — exactly what melt validation requires.
    const wallet = useWalletStore();
    const proofs = [{ id: "00bb", amount: 128, reserved: false, secret: "s1" }];
    const selectProofsToSend = vi.fn(
      (proofs, _amount, _includeFees, exactMatch) => {
        if (exactMatch) return { send: [], keep: proofs };
        return { send: proofs, keep: [] };
      }
    );
    // Old code calls wallet.getFeesForProofs(selected).toNumber() to compute
    // targetAmount. Mock a small input fee so it reaches the swap branch.
    const getFeesForProofs = vi.fn(() => ({ toNumber: () => 1 }));

    // Capture each step in the swap builder chain.
    const includeFeesSpy = vi.fn();
    const sendSpy = vi.fn();
    const builder = {
      asDeterministic: vi.fn(),
      keyset: vi.fn(),
      proofsWeHave: vi.fn(),
      includeFees: vi.fn(),
      run: vi.fn(async () => ({
        keep: [{ id: "00bb", amount: 23, secret: "keep1" }],
        send: [
          { id: "00bb", amount: 64, secret: "send1" },
          { id: "00bb", amount: 32, secret: "send2" },
          { id: "00bb", amount: 4, secret: "send3" },
          { id: "00bb", amount: 4, secret: "send4" },
        ],
      })),
    };
    // Make every method return the builder for chaining; spy the two we assert on.
    builder.asDeterministic.mockReturnValue(builder);
    builder.keyset.mockReturnValue(builder);
    builder.proofsWeHave.mockReturnValue(builder);
    builder.includeFees = includeFeesSpy.mockReturnValue(builder);

    const swapWallet = {
      mint: { mintUrl: "https://mint-b.example" },
      unit: "sat",
      selectProofsToSend,
      getFeesForProofs,
      ops: {
        send: sendSpy.mockReturnValue(builder),
      },
    };

    h.mintsStore.mints.push({
      url: "https://mint-b.example",
      keys: [{ id: "00bb" }],
      keysets: [{ id: "00bb", unit: "sat", active: true }],
      info: { name: "mint-b" },
    });

    vi.spyOn(wallet, "getKeyset").mockReturnValue("00bb");
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(swapWallet);

    await wallet.send(proofs, swapWallet, 100, false, true);

    // The swap is called with the raw invoice amount, NOT a precomputed
    // `amount + fees(selectedProofs)` target.
    expect(sendSpy).toHaveBeenCalledWith(100, expect.any(Array));
    // .includeFees(true) must be chained so cashu-ts inflates the send
    // outputs to cover their own input fees.
    expect(includeFeesSpy).toHaveBeenCalledWith(true);
  });

  it("accounts for signed-output errors", async () => {
    const wallet = useWalletStore();
    wallet.keysetCounters = [{ id: "00aa", counter: 1 }];

    const handled = await wallet.handleOutputsHaveAlreadyBeenSignedError(
      "00aa",
      {
        message: "outputs have already been signed",
      }
    );

    expect(handled).toBe(true);
    expect(wallet.keysetCounter("00aa")).toBe(11);
    expect(h.notify).toHaveBeenCalledWith("wallet.notifications.trying_again");
  });

  it("retries once after Cashu TS repairs a stale keyset", async () => {
    const wallet = useWalletStore();
    const operation = vi
      .fn()
      .mockRejectedValueOnce(new h.StaleKeysetErrorMock(true))
      .mockResolvedValueOnce("minted");

    await expect(
      wallet.retryOnceOnRecoverableError("00aa", operation)
    ).resolves.toBe("minted");

    expect(operation).toHaveBeenCalledTimes(2);
    expect(h.notify).toHaveBeenCalledWith("wallet.notifications.trying_again");
  });

  it("cancels Bolt11 mint websocket subscriptions after a paid callback", async () => {
    const wallet = useWalletStore();
    const websocket = mockMintWebsocket();
    wallet.invoiceHistory = [
      {
        quote: "bolt11-q",
        amount: 100,
        request: "lnbc123",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt11,
      },
    ];
    h.mintsStore.mints[0].info = {
      nuts: {
        17: {
          supported: [
            {
              method: PaymentMethod.Bolt11,
              unit: "sat",
              commands: ["bolt11_mint_quote"],
            },
          ],
        },
      },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(websocket.mintWallet);
    vi.spyOn(wallet, "mintBolt11").mockResolvedValue([
      { id: "00aa", amount: 100, secret: "s1" },
    ]);

    await wallet.mintOnPaidBolt11("bolt11-q");
    await websocket.onUpdate()({ state: "PAID" });

    expect(websocket.connection.createSubscription).toHaveBeenCalledWith(
      { kind: "bolt11_mint_quote", filters: ["bolt11-q"] },
      expect.any(Function),
      expect.any(Function)
    );
    expect(websocket.connection.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(wallet.mintBolt11).toHaveBeenCalledWith(
      wallet.invoiceHistory[0],
      false
    );
    expect(
      websocket.mintWallet.checkMintQuoteBatchBolt11
    ).not.toHaveBeenCalled();
    expect(websocket.mintWallet.prepareBatchMint).not.toHaveBeenCalled();
    expect(websocket.mintWallet.completeBatchMint).not.toHaveBeenCalled();
  });

  it("reserves Bolt11 websocket setup before awaiting the mint wallet", async () => {
    const wallet = useWalletStore();
    const websocket = mockMintWebsocket();
    wallet.invoiceHistory = [
      {
        quote: "bolt11-setup-race-q",
        amount: 100,
        request: "lnbc123",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt11,
      },
    ];
    h.mintsStore.mints[0].info = {
      nuts: {
        17: {
          supported: [
            {
              method: PaymentMethod.Bolt11,
              unit: "sat",
              commands: ["bolt11_mint_quote"],
            },
          ],
        },
      },
    };
    let resolveMintWallet;
    const mintWalletPending = new Promise((resolve) => {
      resolveMintWallet = resolve;
    });
    const mintWallet = vi
      .spyOn(wallet, "mintWallet")
      .mockReturnValue(mintWalletPending);
    vi.spyOn(wallet, "mintBolt11").mockResolvedValue([]);

    const firstSetup = wallet.mintOnPaidBolt11("bolt11-setup-race-q");
    const duplicateSetup = wallet.mintOnPaidBolt11("bolt11-setup-race-q");

    expect(mintWallet).toHaveBeenCalledOnce();

    resolveMintWallet(websocket.mintWallet);
    await Promise.all([firstSetup, duplicateSetup]);

    expect(websocket.connection.createSubscription).toHaveBeenCalledOnce();
    await websocket.onUpdate()({ state: "PAID" });
  });

  it("does not overlap duplicate Bolt11 paid callbacks", async () => {
    const wallet = useWalletStore();
    const websocket = mockMintWebsocket();
    wallet.invoiceHistory = [
      {
        quote: "bolt11-paid-race-q",
        amount: 100,
        request: "lnbc123",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt11,
      },
    ];
    h.mintsStore.mints[0].info = {
      nuts: {
        17: {
          supported: [
            {
              method: PaymentMethod.Bolt11,
              unit: "sat",
              commands: ["bolt11_mint_quote"],
            },
          ],
        },
      },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(websocket.mintWallet);
    let resolveMint;
    const mintPending = new Promise((resolve) => {
      resolveMint = resolve;
    });
    const mintBolt11 = vi
      .spyOn(wallet, "mintBolt11")
      .mockReturnValue(mintPending);

    await wallet.mintOnPaidBolt11("bolt11-paid-race-q");
    const firstPaidCallback = websocket.onUpdate()({ state: "PAID" });
    const duplicatePaidCallback = websocket.onUpdate()({ state: "PAID" });

    expect(mintBolt11).toHaveBeenCalledOnce();

    resolveMint([]);
    await Promise.all([firstPaidCallback, duplicatePaidCallback]);

    expect(mintBolt11).toHaveBeenCalledOnce();
    expect(websocket.connection.cancelSubscription).toHaveBeenCalledOnce();
  });

  it("subscribes Bolt12 minting to Bolt12 websocket updates", async () => {
    const wallet = useWalletStore();
    const websocket = mockMintWebsocket();
    wallet.invoiceHistory = [
      {
        quote: "bolt12-q",
        amount: 0,
        request: "lno1offer",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt12,
      },
    ];
    h.mintsStore.mints[0].info = {
      nuts: {
        17: {
          supported: [
            {
              method: PaymentMethod.Bolt12,
              unit: "sat",
              commands: ["bolt12_mint_quote"],
            },
          ],
        },
      },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(websocket.mintWallet);
    vi.spyOn(wallet, "checkOfferAndMintBolt12").mockResolvedValue([
      { id: "00aa", amount: 100, secret: "s1" },
    ]);

    await wallet.mintOnPaidBolt12("bolt12-q");
    await websocket.onUpdate()({ state: "PAID" });

    expect(
      h.transactionWorkerStore.addBolt12OfferToChecker
    ).toHaveBeenCalledWith("bolt12-q");
    expect(websocket.connection.createSubscription).toHaveBeenCalledWith(
      { kind: "bolt12_mint_quote", filters: ["bolt12-q"] },
      expect.any(Function),
      expect.any(Function)
    );
    expect(wallet.checkOfferAndMintBolt12).toHaveBeenCalledWith(
      "bolt12-q",
      true,
      true
    );
    expect(websocket.connection.cancelSubscription).not.toHaveBeenCalled();
  });

  it("keeps on-chain quotes amountless until the mint reports a payment", async () => {
    const quote = {
      quote: "onchain-q",
      request: "bc1qaddress",
      unit: "sat",
      amount_paid: 0,
      amount_issued: 0,
      expiry: 0,
    };
    const mintWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "sat",
      createMintQuoteOnchain: vi.fn().mockResolvedValue(quote),
    };
    const wallet = useWalletStore();
    wallet.invoiceData.amount = 1234;
    await wallet.requestMintOnchain(mintWallet);
    expect(mintWallet.createMintQuoteOnchain).toHaveBeenCalledOnce();
    expect(mintWallet.createMintQuoteOnchain.mock.calls[0]).toEqual([
      expect.any(String),
    ]);
    expect(wallet.invoiceData).toMatchObject({
      amount: 0,
      request: quote.request,
    });
    expect(await cashuDb.paymentHistory.toArray()).toEqual([
      expect.objectContaining({ amount: 0, request: quote.request }),
    ]);
    await wallet.setInvoicePaid(quote.quote, { amount: 1500 });
    expect((await cashuDb.paymentHistory.toArray())[0]).toMatchObject({
      amount: 1500,
      status: "paid",
    });
  });

  it("subscribes on-chain minting to on-chain websocket updates", async () => {
    const wallet = useWalletStore();
    const websocket = mockMintWebsocket();
    wallet.invoiceHistory = [
      {
        quote: "onchain-q",
        amount: 0,
        request: "bc1qabc",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Onchain,
      },
    ];
    h.mintsStore.mints[0].info = {
      nuts: {
        17: {
          supported: [
            {
              method: PaymentMethod.Onchain,
              unit: "sat",
              commands: ["onchain_mint_quote"],
            },
          ],
        },
      },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(websocket.mintWallet);
    vi.spyOn(wallet, "checkOnchainAndMint").mockResolvedValue([
      { id: "00aa", amount: 100, secret: "s1" },
    ]);

    await wallet.mintOnPaidOnchain("onchain-q");
    await websocket.onUpdate()({ state: "PAID" });

    expect(
      h.transactionWorkerStore.addOnchainQuoteToChecker
    ).toHaveBeenCalledWith("onchain-q", true);
    expect(websocket.connection.createSubscription).toHaveBeenCalledWith(
      { kind: "onchain_mint_quote", filters: ["onchain-q"] },
      expect.any(Function),
      expect.any(Function)
    );
    expect(wallet.checkOnchainAndMint).toHaveBeenCalledWith(
      "onchain-q",
      true,
      true
    );
    expect(websocket.connection.cancelSubscription).not.toHaveBeenCalled();
  });

  it("subscribes sent-token proof-state websocket on the token mint", async () => {
    const wallet = useWalletStore();
    h.mintsStore.activeMintUrl = "https://mint-a.example";
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: { name: "mint-a" },
      },
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: {
          nuts: {
            17: {
              supported: [
                {
                  method: PaymentMethod.Bolt11,
                  unit: "sat",
                  commands: ["proof_state"],
                },
              ],
            },
          },
        },
      },
    ];
    const tokenWallet = {
      on: {
        proofStateUpdates: vi.fn(async () => vi.fn()),
      },
    };
    h.tokenModule.decodeFull.mockResolvedValue({ proofs: [] });
    h.tokenModule.getProofs.mockReturnValue([
      { id: "00bb", amount: 1, secret: "s1" },
    ]);
    const mintWalletSpy = vi
      .spyOn(wallet, "mintWallet")
      .mockResolvedValue(tokenWallet);
    vi.spyOn(wallet, "activeWallet");

    await wallet.onTokenPaid({
      token: "cashu-token",
      amount: -1,
      mint: "https://mint-b.example",
      unit: "sat",
      status: "pending",
    });

    expect(
      h.transactionWorkerStore.addOutgoingTokenToChecker
    ).toHaveBeenCalledWith("cashu-token", true);
    expect(mintWalletSpy).toHaveBeenCalledWith("https://mint-b.example", "sat");
    expect(wallet.activeWallet).not.toHaveBeenCalled();
    expect(tokenWallet.on.proofStateUpdates).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          id: "00bb",
          secret: "s1",
        }),
      ],
      expect.any(Function),
      expect.any(Function)
    );
  });

  it("uses only the transaction worker when sent-token WebSockets are unavailable", async () => {
    const wallet = useWalletStore();
    h.settingsStore.useWebsockets = false;
    h.mintsStore.mints = [
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: { nuts: {} },
      },
    ];
    const mintWalletSpy = vi.spyOn(wallet, "mintWallet");

    await wallet.onTokenPaid({
      token: "cashu-token-no-websocket",
      amount: -1,
      mint: "https://mint-b.example",
      unit: "sat",
      status: "pending",
    });

    expect(
      h.transactionWorkerStore.addOutgoingTokenToChecker
    ).toHaveBeenCalledWith("cashu-token-no-websocket", true);
    expect(mintWalletSpy).not.toHaveBeenCalled();
  });

  it("deduplicates sent-token websocket setup and spent checks", async () => {
    const wallet = useWalletStore();
    h.mintsStore.mints = [
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: {
          nuts: {
            17: {
              supported: [
                {
                  method: PaymentMethod.Bolt11,
                  unit: "sat",
                  commands: ["proof_state"],
                },
              ],
            },
          },
        },
      },
    ];
    const historyToken = {
      token: "cashu-token-concurrency",
      amount: -1,
      mint: "https://mint-b.example",
      unit: "sat",
      status: "pending",
    };
    let resolveDecode;
    const decodePending = new Promise((resolve) => {
      resolveDecode = resolve;
    });
    h.tokenModule.decodeFull.mockReturnValue(decodePending);
    h.tokenModule.getProofs.mockReturnValue([
      { id: "00bb", amount: 1, secret: "s1" },
    ]);
    let onProofStateUpdate;
    const unsubscribe = vi.fn();
    const tokenWallet = {
      on: {
        proofStateUpdates: vi.fn(async (_proofs, callback) => {
          onProofStateUpdate = callback;
          return unsubscribe;
        }),
      },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(tokenWallet);

    const firstSetup = wallet.onTokenPaid(historyToken);
    const duplicateSetup = wallet.onTokenPaid(historyToken);

    expect(h.tokenModule.decodeFull).toHaveBeenCalledOnce();
    resolveDecode({ proofs: [] });
    await Promise.all([firstSetup, duplicateSetup]);
    expect(tokenWallet.on.proofStateUpdates).toHaveBeenCalledOnce();

    let resolveSpendabilityCheck;
    const spendabilityCheckPending = new Promise((resolve) => {
      resolveSpendabilityCheck = resolve;
    });
    const checkTokenSpendable = vi
      .spyOn(wallet, "checkTokenSpendable")
      .mockReturnValue(spendabilityCheckPending);
    const firstUpdate = onProofStateUpdate({ state: "SPENT" });
    const duplicateUpdate = onProofStateUpdate({ state: "SPENT" });

    expect(checkTokenSpendable).toHaveBeenCalledOnce();
    resolveSpendabilityCheck(true);
    await Promise.all([firstUpdate, duplicateUpdate]);

    expect(checkTokenSpendable).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("serializes Bolt12 minting so concurrent checks use distinct counters", async () => {
    const wallet = useWalletStore();
    wallet.invoiceHistory = [
      {
        quote: "offer-q",
        amount: 0,
        request: "lno1offer",
        memo: "memo",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        privKey: "privkey",
        type: PaymentMethod.Bolt12,
      },
    ];
    wallet.keysetCounters = [{ id: "00aa", counter: 1 }];

    let locked = false;
    h.uiStore.lockMutex.mockImplementation(async () => {
      while (locked) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      locked = true;
    });
    h.uiStore.unlockMutex.mockImplementation(() => {
      locked = false;
    });

    const quoteStates = [
      { quote: "offer-q", amount_paid: 100, amount_issued: 0 },
      { quote: "offer-q", amount_paid: 100, amount_issued: 100 },
      { quote: "offer-q", amount_paid: 200, amount_issued: 100 },
      { quote: "offer-q", amount_paid: 200, amount_issued: 200 },
    ];
    const counters = [];
    const mintBolt12 = vi.fn((amount) => {
      const builder = {
        keyset: vi.fn(() => builder),
        asDeterministic: vi.fn(() => builder),
        proofsWeHave: vi.fn(() => builder),
        privkey: vi.fn(() => builder),
        run: vi.fn(async () => {
          const counter = wallet.keysetCounter("00aa");
          counters.push(counter);
          wallet.increaseKeysetCounter("00aa", 1);
          return [{ id: "00aa", amount, secret: `secret-${counter}` }];
        }),
      };
      return builder;
    });
    const mintWallet = {
      checkMintQuoteBolt12: vi.fn(async () => quoteStates.shift()),
      ops: { mintBolt12 },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(mintWallet);

    await Promise.all([
      wallet.checkOfferAndMintBolt12("offer-q", false, false),
      wallet.checkOfferAndMintBolt12("offer-q", false, false),
    ]);

    const subpayment = wallet.invoiceHistory.find(
      (invoice) => invoice.type === PaymentMethod.Bolt12Subpayment
    );
    expect(counters).toEqual([1, 2]);
    expect(wallet.keysetCounter("00aa")).toBe(3);
    expect(subpayment).toMatchObject({
      amount: 100,
      quote: "offer-q",
      parentQuote: "offer-q",
      type: PaymentMethod.Bolt12Subpayment,
    });
    expect(subpayment.id).toMatch(/^subpayment:/);
    expect(subpayment.id).not.toContain("offer-q");
    expect(h.uiStore.lockMutex).toHaveBeenCalledTimes(2);
    expect(h.uiStore.unlockMutex).toHaveBeenCalledTimes(2);
  });

  it("records on-chain subpayments with an explicit parent quote", async () => {
    const wallet = useWalletStore();
    const parentQuote = "onchain_quote_with_underscores";
    wallet.invoiceHistory = [
      {
        quote: parentQuote,
        amount: 100,
        request: "bc1qexample",
        memo: "memo",
        date: "old",
        paidDate: "old",
        status: "paid",
        mint: "https://mint-a.example",
        unit: "sat",
        privKey: "privkey",
        type: PaymentMethod.Onchain,
      },
    ];
    wallet.keysetCounters = [{ id: "00aa", counter: 1 }];

    const quoteStates = [
      { quote: parentQuote, amount_paid: 175, amount_issued: 100 },
      { quote: parentQuote, amount_paid: 175, amount_issued: 175 },
    ];
    const mintOnchain = vi.fn((amount) => {
      const builder = {
        keyset: vi.fn(() => builder),
        asDeterministic: vi.fn(() => builder),
        proofsWeHave: vi.fn(() => builder),
        privkey: vi.fn(() => builder),
        run: vi.fn(async () => [{ id: "00aa", amount, secret: "secret-1" }]),
      };
      return builder;
    });
    const mintWallet = {
      checkMintQuoteOnchain: vi.fn(async () => quoteStates.shift()),
      ops: { mintOnchain },
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(mintWallet);

    await wallet.checkOnchainAndMint(parentQuote, false, false);

    const subpayment = wallet.invoiceHistory.find(
      (invoice) => invoice.type === PaymentMethod.OnchainSubpayment
    );
    expect(subpayment).toMatchObject({
      amount: 75,
      quote: parentQuote,
      parentQuote,
      type: PaymentMethod.OnchainSubpayment,
    });
    expect(subpayment.id).toMatch(/^subpayment:/);
    expect(subpayment.id).not.toContain(parentQuote);
    expect(mintWallet.checkMintQuoteOnchain).toHaveBeenCalledWith(parentQuote);
  });

  it("converts fiat input to msat for amountless Bolt12 melt quotes", async () => {
    const wallet = useWalletStore();
    h.mintsStore.activeUnit = "usd";
    const createMeltQuoteBolt12 = vi.fn(async () => ({
      quote: "q",
      amount: 500,
      fee_reserve: 0,
    }));
    vi.spyOn(wallet, "activeWallet").mockResolvedValue({
      createMeltQuoteBolt12,
    });
    wallet.payInvoiceData.invoice = {
      bolt12: "lno1offer",
      msat: 0,
      sat: 0,
    };
    wallet.payInvoiceData.input.amount = 5;

    await wallet.meltQuoteInvoiceDataBolt12();

    expect(createMeltQuoteBolt12).toHaveBeenCalledWith("lno1offer", 5_000_000);
  });

  it("shows an error when no mint supports Bolt12 offers", async () => {
    const wallet = useWalletStore();
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt11" }] } },
        },
      },
    ];

    await wallet.handleBolt12Offer("lno1amountless");

    expect(wallet.payInvoiceData.meltQuote.error).toBe(
      "wallet.notifications.no_bolt12_mint"
    );
    expect(h.mintsStore.activateMintUrl).not.toHaveBeenCalled();
    expect(h.mintsStore.selectMintUrl).not.toHaveBeenCalled();
  });

  it("switches to a Bolt12-enabled mint when paying an offer", async () => {
    const wallet = useWalletStore();
    h.mintsStore.activeMintUrl = "https://mint-a.example";
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt11" }] } },
        },
      },
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt12" }] } },
        },
      },
    ];

    await wallet.handleBolt12Offer("lno1amountless");

    expect(h.mintsStore.selectMintUrl).toHaveBeenCalledWith(
      "https://mint-b.example"
    );
    expect(h.mintsStore.activateMintUrl).not.toHaveBeenCalled();
    expect(wallet.payInvoiceData.meltQuote.error).toBe("");
  });

  it("does not treat Bolt12 mint support as sufficient for paying an offer", async () => {
    const wallet = useWalletStore();
    h.mintsStore.activeMintUrl = "https://mint-a.example";
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: {
          nuts: { 4: { methods: [{ method: "bolt12" }] } },
        },
      },
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt12" }] } },
        },
      },
    ];

    await wallet.handleBolt12Offer("lno1amountless");

    expect(h.mintsStore.selectMintUrl).toHaveBeenCalledWith(
      "https://mint-b.example"
    );
    expect(h.mintsStore.activateMintUrl).not.toHaveBeenCalled();
    expect(wallet.payInvoiceData.meltQuote.error).toBe("");
  });

  it("shows an error when no mint supports Bolt11 invoices", async () => {
    const wallet = useWalletStore();
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt12" }] } },
        },
      },
    ];
    wallet.payInvoiceData.input.request = "lnbc123";

    await wallet.handleBolt11InvoiceBolt11();

    expect(wallet.payInvoiceData.meltQuote.error).toBe(
      "wallet.notifications.no_bolt11_mint"
    );
    expect(h.mintsStore.activateMintUrl).not.toHaveBeenCalled();
    expect(h.mintsStore.selectMintUrl).not.toHaveBeenCalled();
  });

  it("switches to a Bolt11 melt-enabled mint when paying an invoice", async () => {
    const wallet = useWalletStore();
    h.mintsStore.activeMintUrl = "https://mint-b.example";
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt11" }] } },
        },
      },
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt12" }] } },
        },
      },
    ];
    wallet.payInvoiceData.input.request = "lnbc123";
    const quoteSpy = vi
      .spyOn(wallet, "meltQuoteInvoiceDataBolt11")
      .mockResolvedValue(undefined);

    await wallet.handleBolt11InvoiceBolt11();

    expect(h.mintsStore.selectMintUrl).toHaveBeenCalledWith(
      "https://mint-a.example"
    );
    expect(h.mintsStore.activateMintUrl).not.toHaveBeenCalled();
    expect(quoteSpy).toHaveBeenCalled();
  });

  it("does not treat Bolt11 mint support as sufficient for paying an invoice", async () => {
    const wallet = useWalletStore();
    h.mintsStore.activeMintUrl = "https://mint-a.example";
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [{ id: "00aa" }],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
        info: {
          nuts: { 4: { methods: [{ method: "bolt11" }] } },
        },
      },
      {
        url: "https://mint-b.example",
        keys: [{ id: "00bb" }],
        keysets: [{ id: "00bb", unit: "sat", active: true }],
        info: {
          nuts: { 5: { methods: [{ method: "bolt11" }] } },
        },
      },
    ];
    wallet.payInvoiceData.input.request = "lnbc123";
    const quoteSpy = vi
      .spyOn(wallet, "meltQuoteInvoiceDataBolt11")
      .mockResolvedValue(undefined);

    await wallet.handleBolt11InvoiceBolt11();

    expect(h.mintsStore.selectMintUrl).toHaveBeenCalledWith(
      "https://mint-b.example"
    );
    expect(quoteSpy).toHaveBeenCalled();
  });

  it("clears stale Bolt11 melt quotes before requesting a replacement quote", async () => {
    const wallet = useWalletStore();
    wallet.payInvoiceData.input.request = "lnbc123";
    wallet.payInvoiceData.meltQuote.response = {
      quote: "old-quote-from-previous-mint",
      amount: 100,
      fee_reserve: 5,
    };
    vi.spyOn(wallet, "activeWallet").mockResolvedValue({});
    vi.spyOn(wallet, "meltQuoteBolt11").mockRejectedValue(
      new Error("quote failed")
    );

    await expect(wallet.meltQuoteInvoiceDataBolt11()).rejects.toThrow(
      "quote failed"
    );

    expect(wallet.payInvoiceData.meltQuote.response).toEqual({
      quote: "",
      amount: 0,
      fee_reserve: 0,
    });
  });

  it("resets stale Bolt12 amount and quote state for amountless offers", async () => {
    const wallet = useWalletStore();
    h.mintsStore.mints[0].info = {
      nuts: {
        5: {
          methods: [{ method: PaymentMethod.Bolt12, unit: "sat" }],
        },
      },
    };
    wallet.payInvoiceData.input.amount = 42;
    wallet.payInvoiceData.input.quote = "old-input-quote";
    wallet.payInvoiceData.meltQuote.error = "old error";
    wallet.payInvoiceData.meltQuote.response = {
      quote: "old-quote",
      amount: 42,
      fee_reserve: 1,
    };
    const quoteSpy = vi
      .spyOn(wallet, "meltQuoteInvoiceData")
      .mockResolvedValue(undefined);

    await wallet.handleBolt12Offer("lno1amountless");

    expect(wallet.payInvoiceData.input.amount).toBeUndefined();
    expect(wallet.payInvoiceData.input.quote).toBe("");
    expect(wallet.payInvoiceData.meltQuote.error).toBe("");
    expect(wallet.payInvoiceData.meltQuote.response).toEqual({
      quote: "",
      amount: 0,
      fee_reserve: 0,
    });
    expect(wallet.payInvoiceData.invoice.bolt12).toBe("lno1amountless");
    expect(quoteSpy).not.toHaveBeenCalled();
  });

  it("does not record a recovered outgoing Bolt12 payment as an ecash send", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00aa", amount: 105, secret: "s1" }];
    const checkMeltQuoteBolt12 = vi.fn(async () => ({
      quote: "bolt12-melt-q",
      amount: 101,
      fee_reserve: 4,
      state: "PAID",
    }));
    wallet.invoiceHistory = [
      {
        quote: "bolt12-melt-q",
        amount: -105,
        request: "lno1offer",
        memo: "Outgoing invoice",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt12,
      },
    ];
    h.proofsStore.getProofsForQuote.mockResolvedValue(proofs);
    vi.spyOn(wallet, "mintWallet").mockResolvedValue({
      mint: { checkMeltQuoteBolt12 },
      unit: "sat",
    });
    vi.spyOn(wallet, "checkProofsSpendable").mockResolvedValue(proofs);

    await wallet.checkOutgoingInvoice("bolt12-melt-q", false);

    expect(checkMeltQuoteBolt12).toHaveBeenCalledWith("bolt12-melt-q");
    expect(wallet.checkProofsSpendable).toHaveBeenCalledWith(
      proofs,
      expect.objectContaining({ mint: { checkMeltQuoteBolt12 } }),
      false
    );
    expect(wallet.invoiceHistory[0].status).toBe("paid");
    expect(wallet.invoiceHistory[0].meltQuote).toMatchObject({
      quote: "bolt12-melt-q",
      state: "PAID",
    });
  });

  it("persists melt change output data before completing a melt", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00aa", amount: 105, secret: "s1" }];
    const quote = {
      quote: "bolt11-melt-q",
      amount: 100,
      fee_reserve: 5,
      state: "PENDING",
      expiry: 0,
      request: "lnbc123",
      payment_preimage: null,
    };
    const preview = {
      method: "bolt11",
      inputs: proofs,
      outputData: [{ id: "change-output" }],
      keysetId: "00aa",
      quote,
    };
    const prepareMelt = vi.fn(async () => preview);
    const completeMelt = vi.fn(async () => ({
      quote: { ...quote, state: "PAID", payment_preimage: "preimage-1" },
      change: [{ id: "00aa", amount: 2, secret: "change" }],
      outputData: [],
    }));
    const mintWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "sat",
      keysetId: "00aa",
      prepareMelt,
      completeMelt,
    };
    vi.spyOn(wallet, "send").mockResolvedValue({
      keepProofs: [],
      sendProofs: proofs,
    });

    await wallet.meltGeneric(
      proofs,
      quote,
      mintWallet,
      true,
      vi.fn(),
      PaymentMethod.Bolt11
    );

    expect(prepareMelt).toHaveBeenCalledWith(
      PaymentMethod.Bolt11,
      expect.objectContaining({ quote: "bolt11-melt-q" }),
      proofs,
      { keysetId: "00aa" }
    );
    expect(h.outputDataSerialize).toHaveBeenCalledWith({ id: "change-output" });
    expect(completeMelt).toHaveBeenCalledWith(preview, undefined, undefined);
    expect(h.proofsStore.addMissingProofs).toHaveBeenCalledWith([
      { id: "00aa", amount: 2, secret: "change" },
    ]);
    expect(wallet.invoiceHistory[0].meltQuote).toMatchObject({
      quote: "bolt11-melt-q",
      state: "PAID",
      payment_preimage: "preimage-1",
      fee_paid: 3,
    });
    expect(wallet.invoiceHistory[0].meltChangeOutputData).toEqual([]);
    expect(wallet.invoiceHistory[0].meltOutputData).toEqual([]);
    expect(
      h.transactionWorkerStore.removeOutgoingInvoiceFromChecker
    ).toHaveBeenCalledWith("bolt11-melt-q");
  });

  it("keeps the mutex during normal melts and only releases when requested", async () => {
    const wallet = useWalletStore();
    wallet.invoiceHistory = [];
    wallet.payInvoiceData.input.request = "lnbc123";
    const proofs = [{ id: "00aa", amount: 105, secret: "s1" }];
    const quote = {
      quote: "bolt11-melt-q",
      amount: 100,
      fee_reserve: 5,
      state: "PENDING",
      expiry: 0,
      request: "lnbc123",
      payment_preimage: null,
    };
    const preview = {
      method: PaymentMethod.Bolt11,
      inputs: proofs,
      outputData: [],
      keysetId: "00aa",
      quote,
    };
    const prepareMelt = vi.fn(async () => preview);
    const completeMelt = vi.fn(async () => {
      expect(h.uiStore.unlockMutex).not.toHaveBeenCalled();
      return {
        quote: { ...quote, state: "PAID" },
        change: [],
        outputData: [],
      };
    });
    const mintWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "sat",
      keysetId: "00aa",
      prepareMelt,
      completeMelt,
    };
    vi.spyOn(wallet, "send").mockResolvedValue({
      keepProofs: [],
      sendProofs: proofs,
    });

    await wallet.meltGeneric(
      proofs,
      quote,
      mintWallet,
      true,
      vi.fn(),
      PaymentMethod.Bolt11
    );

    expect(h.uiStore.unlockMutex).toHaveBeenCalledTimes(1);

    h.uiStore.lockMutex.mockClear();
    h.uiStore.unlockMutex.mockClear();
    wallet.invoiceHistory = [];
    completeMelt.mockImplementationOnce(async () => {
      expect(h.uiStore.unlockMutex).toHaveBeenCalledTimes(1);
      return {
        quote: { ...quote, state: "PAID" },
        change: [],
        outputData: [],
      };
    });

    await wallet.meltGeneric(
      proofs,
      quote,
      mintWallet,
      true,
      vi.fn(),
      PaymentMethod.Bolt11,
      undefined,
      true
    );

    expect(h.uiStore.unlockMutex).toHaveBeenCalledTimes(2);
  });

  describe("melts the mint may still be taking", () => {
    const proofs = [{ id: "00aa", amount: 6000, secret: "s1" }];
    const quote = {
      quote: "hash-q",
      amount: 1024,
      fee_reserve: 4976,
      state: "UNPAID",
      expiry: 0,
      request: "{}",
      payment_preimage: null,
    };
    function mintWalletWith(completeMelt, states) {
      return {
        mint: { mintUrl: "https://mint-a.example" },
        unit: "tih",
        keysetId: "00aa",
        prepareMelt: vi.fn(async () => ({
          method: "hashrate",
          inputs: proofs,
          outputData: [],
          keysetId: "00aa",
          quote,
        })),
        completeMelt,
        checkProofsStates: vi.fn(async (ps) =>
          ps.map((_, i) => ({ state: states[i] }))
        ),
      };
    }
    beforeEach(() => {
      const wallet = useWalletStore();
      wallet.invoiceHistory = [];
      vi.spyOn(wallet, "send").mockResolvedValue({
        keepProofs: [],
        sendProofs: proofs,
      });
    });

    it("keeps the redemption when the melt request gets no answer", async () => {
      // The quote check can run before the mint has taken the inputs, so
      // it reads UNPAID while the melt is in fact going through.
      const wallet = useWalletStore();
      const mintWallet = mintWalletWith(
        vi.fn(async () => {
          throw new TypeError("Load failed");
        }),
        ["PENDING"]
      );
      await expect(
        wallet.meltGeneric(
          proofs,
          { ...quote },
          mintWallet,
          true,
          vi.fn(async () => ({ ...quote, state: "UNPAID" })),
          "hashrate"
        )
      ).rejects.toThrow("Load failed");

      expect(h.proofsStore.setReserved).not.toHaveBeenCalledWith(proofs, false);
      expect(wallet.invoiceHistory.map((i) => i.quote)).toEqual(["hash-q"]);
      expect(
        h.transactionWorkerStore.addOutgoingInvoiceToChecker
      ).toHaveBeenCalledWith("hash-q");
    });

    it("sets aside inputs another melt holds when the mint says Token Pending", async () => {
      const wallet = useWalletStore();
      const tokenPending = Object.assign(new Error("Token Pending"), {
        name: "MintOperationError",
        code: 11002,
      });
      const mintWallet = mintWalletWith(
        vi.fn(async () => {
          throw tokenPending;
        }),
        ["PENDING"]
      );
      await expect(
        wallet.meltGeneric(
          proofs,
          { ...quote },
          mintWallet,
          true,
          vi.fn(async () => ({ ...quote, state: "UNPAID" })),
          "hashrate"
        )
      ).rejects.toMatchObject({ notified: true });

      expect(h.proofsStore.setReserved).toHaveBeenCalledWith(
        proofs,
        true,
        "mint-locked"
      );
      expect(h.proofsStore.setReserved).not.toHaveBeenCalledWith(proofs, false);
      expect(wallet.invoiceHistory).toEqual([]);
    });

    it("gives inputs back when the mint refused the melt and holds none", async () => {
      const wallet = useWalletStore();
      const refused = Object.assign(new Error("Quote expired"), {
        name: "MintOperationError",
        code: 20007,
      });
      const mintWallet = mintWalletWith(
        vi.fn(async () => {
          throw refused;
        }),
        ["UNSPENT"]
      );
      await expect(
        wallet.meltGeneric(
          proofs,
          { ...quote },
          mintWallet,
          true,
          vi.fn(async () => ({ ...quote, state: "UNPAID" })),
          "hashrate"
        )
      ).rejects.toThrow("Quote expired");

      expect(h.proofsStore.setReserved).toHaveBeenCalledWith(proofs, false);
      expect(wallet.invoiceHistory).toEqual([]);
    });

    it("waits before treating a fresh unpaid melt as failed", async () => {
      const wallet = useWalletStore();
      h.mintsStore.mints = [
        {
          url: "https://mint-a.example",
          keysets: [{ id: "00aa", unit: "tih" }],
        },
      ];
      const entry = (date) => ({
        quote: "hash-q",
        amount: -6000,
        request: "{}",
        date,
        status: "pending",
        mint: "https://mint-a.example",
        unit: "tih",
        type: "hashrate",
      });
      h.proofsStore.getProofsForQuote.mockResolvedValue(proofs);
      const mintWallet = mintWalletWith(vi.fn(), ["PENDING"]);
      vi.spyOn(wallet, "mintWallet").mockResolvedValue(mintWallet);
      const check = vi.fn(async () => ({ ...quote, state: "UNPAID" }));

      wallet.invoiceHistory = [entry(new Date().toISOString())];
      await expect(
        wallet.checkOutgoingInvoiceGeneric("hash-q", false, check)
      ).rejects.toThrow();
      expect(wallet.invoiceHistory).toHaveLength(1);
      expect(h.proofsStore.setReserved).not.toHaveBeenCalled();

      // Later, still UNPAID: the melt never took. Inputs another melt
      // holds stay set aside instead of going back to the balance.
      wallet.invoiceHistory = [
        entry(new Date(Date.now() - 10 * 60_000).toISOString()),
      ];
      await wallet.checkOutgoingInvoiceGeneric("hash-q", false, check);
      expect(wallet.invoiceHistory).toEqual([]);
      expect(h.proofsStore.setReserved).toHaveBeenCalledWith(
        proofs,
        true,
        "mint-locked"
      );
    });
  });

  it("forwards the silent flag and mutex priority through meltInvoiceData", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00aa", amount: 105, secret: "s1" }];
    const quote = {
      quote: "bolt11-melt-q",
      amount: 100,
      fee_reserve: 5,
      state: "PENDING",
      expiry: 0,
      request: "lnbc123",
      payment_preimage: null,
    };
    wallet.invoiceHistory = [];
    wallet.payInvoiceData.invoice = {
      sat: 100,
      memo: "",
      request: "lnbc123",
    };
    wallet.payInvoiceData.meltQuote.response = quote;
    h.mintsStore.activeProofs = proofs;
    const mintWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "sat",
    };
    vi.spyOn(wallet, "mintWallet").mockResolvedValue(mintWallet);
    const meltBolt11 = vi.spyOn(wallet, "meltBolt11").mockResolvedValue({
      change: [],
    });

    await wallet.meltInvoiceData(true, "foreground");

    expect(meltBolt11).toHaveBeenCalledWith(
      proofs,
      quote,
      mintWallet,
      true,
      false,
      "foreground"
    );
  });

  it("passes selected on-chain fee index through recoverable melt completion", async () => {
    const wallet = useWalletStore();
    wallet.payInvoiceData.input.request = "bitcoin:bc1qabc?amount=0.00000100";
    const proofs = [{ id: "00aa", amount: 112, secret: "s1" }];
    const quote = {
      quote: "onchain-melt-q",
      amount: 100,
      fee_reserve: 12,
      unit: "sat",
      state: "PENDING",
      expiry: 0,
      request: "bitcoin:bc1qabc?amount=0.00000100",
      payment_preimage: null,
      selected_fee_index: 7,
      fee_options: [
        { fee_index: 3, fee_reserve: 20, estimated_blocks: 6 },
        { fee_index: 7, fee_reserve: 12, estimated_blocks: 12 },
      ],
    };
    const preview = {
      method: PaymentMethod.Onchain,
      inputs: proofs,
      outputData: [{ id: "change-output" }],
      keysetId: "00aa",
      quote,
    };
    const prepareMelt = vi.fn(async () => preview);
    const completeMelt = vi.fn(async () => ({
      quote: { ...quote, state: "PAID" },
      change: [],
      outputData: [],
    }));
    const mintWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "sat",
      keysetId: "00aa",
      prepareMelt,
      completeMelt,
    };
    vi.spyOn(wallet, "send").mockResolvedValue({
      keepProofs: [],
      sendProofs: proofs,
    });

    await wallet.meltOnchain(proofs, quote, mintWallet, true);

    expect(prepareMelt).toHaveBeenCalledWith(
      PaymentMethod.Onchain,
      expect.objectContaining({ quote: "onchain-melt-q" }),
      proofs,
      { keysetId: "00aa" }
    );
    expect(completeMelt).toHaveBeenCalledWith(preview, undefined, {
      extraPayload: { fee_index: 7 },
    });
  });

  it("recovers deferred melt change before finalizing pending payments", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00aa", amount: 105, secret: "s1" }];
    const changeProofs = [{ id: "00aa", amount: 3, secret: "change" }];
    const changeSigs = [{ id: "00aa", amount: 3, C_: "sig" }];
    const checkMeltQuoteBolt12 = vi.fn(async () => ({
      quote: "bolt12-melt-q",
      amount: 100,
      fee_reserve: 5,
      state: "PAID",
      change: changeSigs,
    }));
    const createMeltChangeProofs = vi.fn(() => changeProofs);
    wallet.invoiceHistory = [
      {
        quote: "bolt12-melt-q",
        amount: -105,
        request: "lno1offer",
        memo: "Outgoing invoice",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt12,
        meltChangeOutputData: [{ serialized: "change-output" }],
      },
    ];
    h.proofsStore.getProofsForQuote.mockResolvedValue(proofs);
    vi.spyOn(wallet, "mintWallet").mockResolvedValue({
      mint: { checkMeltQuoteBolt12 },
      unit: "sat",
      createMeltChangeProofs,
    });
    vi.spyOn(wallet, "checkProofsSpendable").mockResolvedValue(proofs);

    await wallet.checkOutgoingInvoice("bolt12-melt-q", false);

    expect(h.outputDataDeserialize).toHaveBeenCalledWith({
      serialized: "change-output",
    });
    const [restoredOutputs, restoredChangeSigs] =
      createMeltChangeProofs.mock.calls[0];
    expect(restoredOutputs).toEqual([
      { deserialized: { serialized: "change-output" } },
    ]);
    expect(restoredChangeSigs[0]).toMatchObject({ id: "00aa", C_: "sig" });
    expect(restoredChangeSigs[0].amount.toNumber()).toBe(3);
    expect(h.proofsStore.addMissingProofs).toHaveBeenCalledWith(changeProofs);
    expect(wallet.invoiceHistory[0]).toMatchObject({
      status: "paid",
      amount: -102,
      meltChangeOutputData: [],
    });
    expect(wallet.invoiceHistory[0].meltQuote).toMatchObject({
      fee_paid: 2,
    });
  });

  it("recovers deferred melt change from legacy output data records", async () => {
    const wallet = useWalletStore();
    const proofs = [{ id: "00aa", amount: 105, secret: "s1" }];
    const changeProofs = [{ id: "00aa", amount: 3, secret: "change" }];
    const changeSigs = [{ id: "00aa", amount: 3, C_: "sig" }];
    const createMeltChangeProofs = vi.fn(() => changeProofs);
    wallet.invoiceHistory = [
      {
        quote: "legacy-melt-q",
        amount: -105,
        request: "lnbc",
        memo: "Outgoing invoice",
        date: "old",
        status: "pending",
        mint: "https://mint-a.example",
        unit: "sat",
        type: PaymentMethod.Bolt11,
        meltOutputData: [{ serialized: "legacy-change-output" }],
      },
    ];

    await wallet.finalizePaidMeltInvoice(
      "legacy-melt-q",
      { createMeltChangeProofs },
      {
        quote: "legacy-melt-q",
        amount: 100,
        fee_reserve: 5,
        state: "PAID",
        change: changeSigs,
      },
      proofs,
      false
    );

    expect(h.outputDataDeserialize).toHaveBeenCalledWith({
      serialized: "legacy-change-output",
    });
    const [restoredOutputs, restoredChangeSigs] =
      createMeltChangeProofs.mock.calls[0];
    expect(restoredOutputs).toEqual([
      { deserialized: { serialized: "legacy-change-output" } },
    ]);
    expect(restoredChangeSigs[0]).toMatchObject({ id: "00aa", C_: "sig" });
    expect(restoredChangeSigs[0].amount.toNumber()).toBe(3);
    expect(wallet.invoiceHistory[0]).toMatchObject({
      status: "paid",
      amount: -102,
      meltChangeOutputData: [],
      meltOutputData: [],
    });
  });

  it("routes decodeRequest branches", async () => {
    const wallet = useWalletStore();
    vi.spyOn(wallet, "handleBolt11InvoiceBolt11").mockResolvedValue(undefined);
    vi.spyOn(wallet, "lnurlPayFirst").mockResolvedValue(undefined);
    vi.spyOn(wallet, "handlePaymentRequest").mockResolvedValue(undefined);

    await wallet.decodeRequest(" lightning:lnbcabc ");
    await wallet.decodeRequest(
      "bitcoin:bc1qxyz?lightning=lnbcfrombitcoin&amount=1"
    );
    await wallet.decodeRequest(
      "bitcoin:bc1qxyz?creq=creqb1cashurequest&lightning=lnbcfrombitcoin&amount=1"
    );
    await wallet.decodeRequest("lnurl:lnurl1example");
    await wallet.decodeRequest("cashuAabcdef");

    h.p2pkStore.isValidPubkey.mockReturnValueOnce(true);
    await wallet.decodeRequest("02abcdef");
    await wallet.decodeRequest("https://mint-b.example");
    await wallet.decodeRequest("creqA123");
    await wallet.decodeRequest("creqb1xyz");

    expect(h.receiveTokensStore.receiveData.tokensBase64).toBe("cashuAabcdef");
    expect(h.sendTokensStore.sendData.p2pkPubkey).toBe("02abcdef");
    expect(h.mintsStore.addMintData.url).toBe("https://mint-b.example");
    expect(h.mintsStore.showAddMintDialog).toBe(true);
    expect(h.uiStore.setTab).toHaveBeenCalledWith("mines");
    expect(wallet.handlePaymentRequest).toHaveBeenCalledWith("creqA123");
    expect(wallet.handlePaymentRequest).toHaveBeenCalledWith("creqb1xyz");
    expect(wallet.handlePaymentRequest).toHaveBeenCalledWith(
      "creqb1cashurequest"
    );
    expect(h.uiStore.closeDialogs).toHaveBeenCalled();
  });

  it("decodes BIP-321 bitcoin: URIs with uppercase query keys", async () => {
    const wallet = useWalletStore();
    vi.spyOn(wallet, "handleBolt11InvoiceBolt11").mockResolvedValue(undefined);
    vi.spyOn(wallet, "handlePaymentRequest").mockResolvedValue(undefined);

    await wallet.decodeRequest(
      "BITCOIN:?LIGHTNING=LNBCUPPER&CREQ=CREQB1UPPERCASE"
    );

    expect(wallet.handlePaymentRequest).toHaveBeenCalledWith("CREQB1UPPERCASE");
  });

  it("redeem shows the normalized received amount for v4 proofs", async () => {
    const wallet = useWalletStore();
    h.receiveTokensStore.receiveData.tokensBase64 = "cashuB500";

    const decodedToken = { mint: "https://mint-a.example", unit: "sat" };
    const inputProofs = [{ id: "00aa", amount: 500, secret: "s-in" }];
    const receivedProofs = [
      { id: "00aa", amount: { weird: "amount-shape" }, secret: "s-out" },
    ];

    h.tokenModule.decodeFull.mockResolvedValue(decodedToken);
    h.tokenModule.getProofs.mockReturnValue(inputProofs);
    h.tokenModule.getMint.mockReturnValue("https://mint-a.example");
    h.tokenModule.getUnit.mockReturnValue("sat");

    h.proofsStore.sumProofs.mockImplementation((proofs) => {
      if (proofs === receivedProofs) return 500;
      return proofs.reduce((sum, p) => sum + p.amount, 0);
    });

    vi.spyOn(wallet, "mintWallet").mockResolvedValue({
      ops: {
        receive: vi.fn(() => ({
          asDeterministic: vi.fn(() => ({
            privkey: vi.fn(() => ({
              proofsWeHave: vi.fn(() => ({
                run: vi.fn(async () => receivedProofs),
              })),
            })),
          })),
        })),
      },
    });

    await wallet.redeem();

    expect(h.notifySuccess).toHaveBeenCalledWith(
      "wallet.notifications.received"
    );
    expect(h.uiStore.formatCurrency).toHaveBeenCalledWith(500, "sat");
    expect(h.tokensStore.addPaidToken).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 500, fee: 0, unit: "sat" })
    );
  });

  it("redeem keeps future-epoch vouchers in their keyset", async () => {
    const wallet = useWalletStore();
    h.receiveTokensStore.receiveData.tokensBase64 = "cashuBfuture";
    const inputProofs = [{ id: "00ff", amount: 8, secret: "s-in" }];
    const received = [{ id: "00ff", amount: 8, secret: "s-out" }];
    h.tokenModule.decodeFull.mockResolvedValue({});
    h.tokenModule.getProofs.mockReturnValue(inputProofs);
    h.tokenModule.getMint.mockReturnValue("https://mint-a.example");
    h.tokenModule.getUnit.mockReturnValue("tih");
    epochsStore.isLocked.mockImplementation((id) => id === "00ff");
    const op = {
      keyset: vi.fn(() => op),
      asDeterministic: vi.fn(() => op),
      privkey: vi.fn(() => op),
      proofsWeHave: vi.fn(() => op),
      run: vi.fn(async () => received),
    };
    const mintWallet = vi
      .spyOn(wallet, "mintWallet")
      .mockResolvedValue({ ops: { receive: vi.fn(() => op) } });

    await wallet.redeem();

    expect(mintWallet).toHaveBeenCalledWith(
      "https://mint-a.example",
      "tih",
      true,
      "00ff"
    );
    expect(op.keyset).toHaveBeenCalledWith("00ff");
    expect(h.proofsStore.addProofs).toHaveBeenCalledWith(received);
    epochsStore.isLocked.mockReset();
    epochsStore.isLocked.mockReturnValue(false);
  });
});

// Glossia voucher text is a paragraph (40+ words).
const PARAGRAPH = Array(40).fill("alpha").join(" ");

describe("wallet store: reading what the user pastes or scans", () => {
  let w;
  beforeEach(() => {
    vi.clearAllMocks();
    words.tokenFromWords.mockResolvedValue(null);
    words.requestFromWords.mockResolvedValue(null);
    h.receiveTokensStore.showReceiveTokens = false;
    h.receiveTokensStore.receiveData.tokensBase64 = "";
    h.sendTokensStore.showSendTokens = false;
    h.mintsStore.showAddMintDialog = false;
    h.mintsStore.activeUnit = "sat";
    h.p2pkStore.isValidPubkey.mockReturnValue(false);
    w = useWalletStore();
    w.handleBolt11InvoiceBolt11 = vi.fn(async () => undefined);
    w.handleBolt12Offer = vi.fn(async () => undefined);
    w.handleOnchainAddress = vi.fn(async () => undefined);
    w.lnurlPayFirst = vi.fn(async () => undefined);
  });

  const ADDR = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

  it("routes Lightning invoices, offers and lightning: links", async () => {
    await w.decodeRequest("  LNBC10n1xyz ");
    expect(w.handleBolt11InvoiceBolt11).toHaveBeenCalledTimes(1);
    expect(w.payInvoiceData.input.request).toBe("LNBC10n1xyz");
    await w.decodeRequest("lightning:lnbc1abc");
    expect(w.payInvoiceData.input.request).toBe("lnbc1abc");
    await w.decodeRequest("lightning:lno1offer");
    expect(w.handleBolt12Offer).toHaveBeenCalledWith("lno1offer");
    await w.decodeRequest("lno1direct");
    expect(w.handleBolt12Offer).toHaveBeenCalledWith("lno1direct");
    expect(h.uiStore.closeDialogs).toHaveBeenCalled();
  });

  it("routes BIP-321 bitcoin: URIs by creq, lightning, then address", async () => {
    const pr = vi.spyOn(w, "handlePaymentRequest").mockResolvedValue();
    await w.decodeRequest(`bitcoin:${ADDR}?CREQ=creqAxyz`);
    expect(pr).toHaveBeenCalledWith("creqAxyz");
    await w.decodeRequest(`bitcoin:${ADDR}?lightning=lno1o`);
    expect(w.handleBolt12Offer).toHaveBeenCalledWith("lno1o");
    await w.decodeRequest(`bitcoin:${ADDR}?lightning=lnurl1abc`);
    expect(w.lnurlPayFirst).toHaveBeenCalledWith("lnurl1abc");
    await w.decodeRequest(`bitcoin:${ADDR}?lightning=lnbc1inv`);
    expect(w.handleBolt11InvoiceBolt11).toHaveBeenCalled();
    await w.decodeRequest(`bitcoin:${ADDR}?amount=0.1`);
    expect(w.handleOnchainAddress).toHaveBeenCalledWith(ADDR);
    await w.decodeRequest(ADDR);
    expect(w.handleOnchainAddress).toHaveBeenCalledTimes(2);
  });

  it("falls back to pattern matching for bitcoin: URIs that URL() rejects", async () => {
    const pr = vi.spyOn(w, "handlePaymentRequest").mockResolvedValue();
    const RealURL = globalThis.URL;
    vi.stubGlobal(
      "URL",
      class extends RealURL {
        constructor(u, b) {
          if (String(u).startsWith("bitcoin://")) throw new TypeError("bad");
          super(u, b);
        }
      }
    );
    await w.decodeRequest(`bitcoin:${ADDR}?creq=creqBfall`);
    expect(pr).toHaveBeenCalledWith("creqBfall");
    await w.decodeRequest(`bitcoin:${ADDR}?lightning=lno1fall`);
    expect(w.handleBolt12Offer).toHaveBeenCalledWith("lno1fall");
    await w.decodeRequest(`bitcoin:${ADDR}?lightning=lnbc1fall`);
    expect(w.handleBolt11InvoiceBolt11).toHaveBeenCalled();
    await w.decodeRequest(`bitcoin:${ADDR}`);
    expect(w.handleOnchainAddress).toHaveBeenCalledWith(ADDR);
    vi.unstubAllGlobals();
  });

  it("routes LNURLs and lightning addresses", async () => {
    await w.decodeRequest("lnurl:lnurl1xyz");
    expect(w.lnurlPayFirst).toHaveBeenLastCalledWith("lnurl1xyz");
    await w.decodeRequest("https://shop.example/?lightning=lnurl1shop&x=1");
    expect(w.lnurlPayFirst).toHaveBeenLastCalledWith("lnurl1shop");
    await w.decodeRequest("satoshi@pay.example");
    expect(w.lnurlPayFirst).toHaveBeenLastCalledWith("satoshi@pay.example");
  });

  it("opens Receive for tokens, token links and voucher words", async () => {
    await w.decodeRequest("cashuBtoken");
    expect(h.receiveTokensStore.receiveData.tokensBase64).toBe("cashuBtoken");
    expect(h.receiveTokensStore.showReceiveTokens).toBe(true);
    await w.decodeRequest("https://wallet.example/#token=cashuAlink");
    expect(h.receiveTokensStore.receiveData.tokensBase64).toBe("cashuAlink");
    words.tokenFromWords.mockResolvedValueOnce({
      token: "cashuBwords",
      repaired: 0,
    });
    await w.decodeRequest(PARAGRAPH);
    expect(h.receiveTokensStore.receiveData.tokensBase64).toBe("cashuBwords");
    expect(h.receiveTokensStore.receiveWords).toEqual({
      token: "cashuBwords",
      words: PARAGRAPH,
    });
  });

  it("pays payment requests given as creq or as words, and warns on other words", async () => {
    const pr = vi.spyOn(w, "handlePaymentRequest").mockResolvedValue();
    words.requestFromWords.mockResolvedValueOnce({
      request: "creqAw",
      repaired: 0,
    });
    await w.decodeRequest(PARAGRAPH);
    expect(pr).toHaveBeenLastCalledWith("creqAw");
    await w.decodeRequest(PARAGRAPH);
    expect(h.notifyWarning).toHaveBeenCalled();
    words.requestFromWords.mockResolvedValueOnce({
      request: "creqAshort",
      repaired: 0,
    });
    await w.decodeRequest("Shortword");
    expect(pr).toHaveBeenLastCalledWith("creqAshort");
    await w.decodeRequest("creqAdirect");
    expect(pr).toHaveBeenLastCalledWith("creqAdirect");
  });

  it("opens Send for a P2PK key and Add mine for a URL", async () => {
    h.p2pkStore.isValidPubkey.mockReturnValueOnce(true);
    await w.decodeRequest("02" + "ab".repeat(32));
    expect(h.sendTokensStore.sendData.p2pkPubkey).toBe("02" + "ab".repeat(32));
    expect(h.sendTokensStore.showSendTokens).toBe(true);
    await w.decodeRequest("https://mint.example");
    expect(h.mintsStore.addMintData).toEqual({
      url: "https://mint.example",
      nickname: "",
    });
    expect(h.mintsStore.showAddMintDialog).toBe(true);
    expect(h.uiStore.setTab).toHaveBeenCalledWith("mines");
  });

  it("reports a payment request that cannot be decoded", async () => {
    h.prStore.decodePaymentRequest.mockRejectedValueOnce(new Error("expired"));
    await w.handlePaymentRequest("creqAbad");
    expect(h.notifyError).toHaveBeenCalledWith(
      "expired",
      "Could not pay request"
    );
    await w.handlePaymentRequest("creqAgood");
    expect(w.payInvoiceData.show).toBe(false);
  });

  it("recognises Bitcoin addresses", () => {
    expect(w.isBitcoinAddress(ADDR)).toBe(true);
    expect(w.isBitcoinAddress("1BoatSLRHtKNngkdXEeobR76b53LETtpyT")).toBe(true);
    expect(w.isBitcoinAddress("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn")).toBe(true);
    expect(w.isBitcoinAddress("hello")).toBe(false);
  });
});

describe("wallet store: LNURL pay", () => {
  let w;
  beforeEach(async () => {
    vi.clearAllMocks();
    h.mintsStore.activeUnit = "sat";
    w = useWalletStore();
    // Decode invoices for real: the amount check reads them.
    const real = await vi.importActual("light-bolt11-decoder");
    bolt11Decoder.decode.mockImplementation(real.decode);
  });
  afterEach(() => {
    bolt11Decoder.decode.mockImplementation(() => ({
      paymentRequest: "lnbc123",
      sections: [],
    }));
  });

  it("resolves a lightning address and fixes the amount when min = max", async () => {
    const get = vi.spyOn(axios, "get").mockResolvedValue({
      data: {
        tag: "payRequest",
        minSendable: 21000,
        maxSendable: 21000,
        callback: "https://pay.example/cb",
      },
    });
    await w.lnurlPayFirst("alice@pay.example");
    expect(get).toHaveBeenCalledWith(
      "https://pay.example/.well-known/lnurlp/alice"
    );
    expect(w.payInvoiceData.lnurlpay.domain).toBe("pay.example");
    expect(w.payInvoiceData.lnurlpay.lightningAddress).toBe(
      "alice@pay.example"
    );
    expect(w.payInvoiceData.show).toBe(true);
  });

  it("decodes a bech32 LNURL and rejects anything else", async () => {
    const { bech32 } = await import("bech32");
    const url = "https://lnurl.example/pay/1";
    const lnurl = bech32.encode(
      "lnurl",
      bech32.toWords(new TextEncoder().encode(url)),
      2000
    );
    const get = vi.spyOn(axios, "get").mockResolvedValue({
      data: {
        tag: "payRequest",
        minSendable: 1000,
        maxSendable: 5000,
        callback: "https://lnurl.example/cb?x=1",
      },
    });
    await w.lnurlPayFirst(lnurl);
    expect(get).toHaveBeenCalledWith(url);
    expect(w.payInvoiceData.lnurlpay.lightningAddress).toBe("");
    await w.lnurlPayFirst("nonsense");
    expect(h.notifyError).toHaveBeenCalled();
  });

  // A real 2,000 sat invoice (20u).
  const INV_2000 =
    "lnbc20u1p3y0x3hpp5743k2g0fsqqxj7n8qzuhns5gmkk4djeejk3wkp64ppevgekvc0jsdqcve5kzar2v9nr5gpqd4hkuetesp5ez2g297jduwc20t6lmqlsg3man0vf2jfd8ar9fh8fhn2g8yttfkqxqy9gcqcqzys9qrsgqrzjqtx3k77yrrav9hye7zar2rtqlfkytl094dsp0ms5majzth6gt7ca6uhdkxl983uywgqqqqlgqqqvx5qqjqrzjqd98kxkpyw0l9tyy8r8q57k7zpy9zjmh6sez752wj6gcumqnj3yxzhdsmg6qq56utgqqqqqqqqqqqeqqjq7jd56882gtxhrjm03c93aacyfy306m4fq0tskf83c0nmet8zc2lxyyg3saz8x6vwcp26xnrlagf9semau3qm2glysp7sv95693fphvsp54l567";

  it("asks the LNURL server for an invoice in sats or converted from USD", async () => {
    const decode = vi.spyOn(w, "decodeRequest").mockResolvedValue();
    w.payInvoiceData.lnurlpay = {
      tag: "payRequest",
      minSendable: 1000,
      maxSendable: 1_000_000_000,
      callback: "https://pay.example/cb?u=1",
    };
    w.payInvoiceData.input.amount = 2000;
    const get = vi
      .spyOn(axios, "get")
      .mockResolvedValue({ data: { pr: INV_2000 } });
    await w.lnurlPaySecond();
    expect(get).toHaveBeenLastCalledWith(
      "https://pay.example/cb?u=1&amount=2000000"
    );
    expect(decode).toHaveBeenCalledWith(INV_2000);
    h.mintsStore.activeUnit = "usd";
    w.payInvoiceData.input.amount = 2; // $2 at $100k/BTC = 2000 sat
    await w.lnurlPaySecond();
    expect(get).toHaveBeenLastCalledWith(
      "https://pay.example/cb?u=1&amount=2000000"
    );
    expect(decode).toHaveBeenCalledTimes(2);
    h.priceStore.bitcoinPrice = 0;
    await w.lnurlPaySecond();
    expect(h.notifyError).toHaveBeenCalledTimes(1);
    h.priceStore.bitcoinPrice = 100_000;
    h.mintsStore.activeUnit = "sat";
    get.mockResolvedValueOnce({ data: { status: "ERROR", reason: "too big" } });
    await w.lnurlPaySecond();
    expect(h.notifyError).toHaveBeenLastCalledWith(
      "too big",
      expect.anything()
    );
    w.payInvoiceData.input.amount = null;
    await w.lnurlPaySecond();
    w.payInvoiceData.input.amount = 5;
    w.payInvoiceData.lnurlpay = null;
    await w.lnurlPaySecond();
    expect(h.notifyError).toHaveBeenCalledTimes(4);
  });

  it("refuses an LNURL invoice that isn't for the amount asked", async () => {
    const decode = vi.spyOn(w, "decodeRequest").mockResolvedValue();
    w.payInvoiceData.lnurlpay = {
      tag: "payRequest",
      minSendable: 1000,
      maxSendable: 1_000_000_000,
      callback: "https://pay.example/cb",
    };
    const get = vi.spyOn(axios, "get");
    // The user typed 21 sat; the server answers with a 2,000 sat invoice,
    // an invoice without an amount, garbage, or nothing at all.
    w.payInvoiceData.input.amount = 21;
    for (const pr of [INV_2000, "lnbc1notaninvoice", undefined, 42]) {
      get.mockResolvedValueOnce({ data: { pr } });
      await w.lnurlPaySecond();
    }
    expect(decode).not.toHaveBeenCalled();
    expect(h.notifyError).toHaveBeenCalledTimes(4);
    expect(h.notifyError).toHaveBeenLastCalledWith(
      "wallet.notifications.lnurl_wrong_amount",
      expect.anything()
    );
  });
});

describe("wallet store: checking sent tokens", () => {
  let w;
  const proofs = [
    { id: "00aa", amount: 2, secret: "a", C: "c" },
    { id: "00aa", amount: 8, secret: "b", C: "c" },
  ];
  beforeEach(() => {
    vi.clearAllMocks();
    w = useWalletStore();
    h.proofsStore.sumProofs.mockImplementation((ps) =>
      ps.reduce((s, p) => s + p.amount, 0)
    );
    h.proofsStore.serializeProofs = vi.fn(
      (ps) => `tok:${ps.map((p) => p.secret).join("")}`
    );
    h.tokensStore.editHistoryToken = vi.fn(() => ({
      amount: -2,
      unit: "sat",
      mint: "https://mint-a.example",
    }));
    h.tokensStore.addPendingToken = vi.fn();
    h.tokenModule.decodeFull.mockResolvedValue({ proofs });
    h.tokenModule.getProofs.mockReturnValue(proofs);
  });

  function walletWithSpent(spent) {
    return {
      unit: "sat",
      mint: { mintUrl: "https://mint-a.example" },
      groupProofsByState: vi.fn(async () => ({ spent })),
    };
  }

  it("removes spent proofs and records them as sent", async () => {
    const mw = walletWithSpent([proofs[0]]);
    const spent = await w.checkProofsSpendable(proofs, mw, true);
    expect(spent).toEqual([proofs[0]]);
    expect(h.proofsStore.removeProofs).toHaveBeenCalledWith([proofs[0]]);
    expect(h.tokensStore.addPaidToken).toHaveBeenCalledWith({
      amount: -2,
      token: "tok:a",
      unit: "sat",
      mint: "https://mint-a.example",
    });
    expect(await w.checkProofsSpendable([], mw)).toBeUndefined();
    const failing = {
      groupProofsByState: vi.fn(async () => {
        throw new Error("offline");
      }),
    };
    await expect(w.checkProofsSpendable(proofs, failing)).rejects.toThrow(
      "offline"
    );
    expect(h.notifyApiError).toHaveBeenCalled();
  });

  it("marks a fully spent token paid, splits a partly spent one, and says when nothing is spent", async () => {
    const hist = {
      token: "cashuBx",
      mint: "https://mint-a.example",
      unit: "sat",
      amount: -10,
    };
    vi.spyOn(w, "mintWallet").mockResolvedValue(walletWithSpent(proofs));
    expect(await w.checkTokenSpendable(hist)).toBe(true);
    expect(h.tokensStore.setTokenPaid).toHaveBeenCalledWith("cashuBx");
    w.mintWallet.mockResolvedValue(walletWithSpent([proofs[0]]));
    expect(await w.checkTokenSpendable(hist)).toBe(true);
    expect(h.tokensStore.editHistoryToken).toHaveBeenCalledWith("cashuBx", {
      newAmount: 2,
      newStatus: "paid",
      newToken: "tok:a",
    });
    expect(h.tokensStore.addPendingToken).toHaveBeenCalledWith({
      amount: -8,
      token: "tok:b",
      unit: "sat",
      mint: "https://mint-a.example",
    });
    w.mintWallet.mockResolvedValue(walletWithSpent([]));
    expect(await w.checkTokenSpendable(hist)).toBe(false);
    expect(h.notify).toHaveBeenCalled();
    await expect(
      w.checkTokenSpendable({ ...hist, mint: "https://gone" })
    ).rejects.toThrow("mint not found");
    h.tokenModule.decodeFull.mockResolvedValue(undefined);
    await expect(w.checkTokenSpendable(hist)).rejects.toThrow(
      "no tokens provided."
    );
  });
});

describe("wallet store: sending when the mint holds some vouchers", () => {
  const proofs = [
    { id: "00aa", amount: 4, secret: "a", C: "c", reserved: false },
    { id: "00aa", amount: 4, secret: "b", C: "c", reserved: false },
  ];
  const tokenPending = Object.assign(new Error("Token pending"), {
    name: "MintOperationError",
    code: 11002,
  });
  let w;
  let swapWallet;
  beforeEach(() => {
    vi.clearAllMocks();
    w = useWalletStore();
    h.proofsStore.sumProofs.mockImplementation((ps) =>
      ps.reduce((s, p) => s + p.amount, 0)
    );
    swapWallet = {
      mint: { mintUrl: "https://mint-a.example" },
      unit: "sat",
      keysetId: "00aa",
      selectProofsToSend: vi.fn(() => ({ send: [], keep: proofs })),
      checkProofsStates: vi.fn(async (ps) =>
        ps.map((p) => ({ state: p.secret === "b" ? "PENDING" : "UNSPENT" }))
      ),
      ops: {
        send: vi.fn(() => {
          throw tokenPending;
        }),
      },
    };
    vi.spyOn(w, "mintWallet").mockResolvedValue(swapWallet);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("sets held vouchers aside and says how much the mint holds", async () => {
    await expect(w.send(proofs, swapWallet, 6)).rejects.toThrow(
      "wallet.notifications.vouchers_held_by_mint"
    );
    expect(h.proofsStore.setReserved).toHaveBeenCalledWith(
      [expect.objectContaining({ secret: "b" })],
      true,
      "mint-locked"
    );
    expect(h.proofsStore.setReserved).toHaveBeenCalledWith(
      [expect.objectContaining({ secret: "a" })],
      false
    );
    expect(h.notifyWarning).toHaveBeenCalled();
    expect(h.notifyApiError).not.toHaveBeenCalled();
    expect(h.uiStore.unlockMutex).toHaveBeenCalled();
  });

  it("shows the mint's own error when it can't say which are held", async () => {
    swapWallet.checkProofsStates.mockRejectedValueOnce(new Error("offline"));
    await expect(w.send(proofs, swapWallet, 6)).rejects.toBe(tokenPending);
    expect(h.notifyApiError).toHaveBeenCalledWith(tokenPending);

    // None pending after all: same plain error.
    h.notifyApiError.mockClear();
    swapWallet.checkProofsStates.mockResolvedValueOnce([
      { state: "UNSPENT" },
      { state: "UNSPENT" },
    ]);
    await expect(w.send(proofs, swapWallet, 6)).rejects.toBe(tokenPending);
    expect(h.notifyApiError).toHaveBeenCalledWith(tokenPending);
  });

  it("refuses to send more than the unreserved balance", async () => {
    await expect(
      w.send(
        [{ ...proofs[0] }, { ...proofs[1], reserved: true }],
        swapWallet,
        6
      )
    ).rejects.toThrow("balance_too_low");
    expect(swapWallet.ops.send).not.toHaveBeenCalled();
  });
});

describe("wallet store: coin selection", () => {
  it("picks proofs covering the amount, or none when short", () => {
    const w = useWalletStore();
    const proofs = [
      { id: "00aa", amount: 2, secret: "a", C: "c", reserved: true },
      { id: "00aa", amount: 8, secret: "b", C: "c", reserved: true },
    ];
    const wallet = {
      selectProofsToSend: vi.fn((ps) => ({
        send: ps
          .filter((p) => p.secret === "b")
          .map((p) => ({ ...p, amount: 8 })),
        keep: [],
      })),
    };
    expect(w.coinSelect(proofs, wallet, 20)).toEqual([]);
    expect(wallet.selectProofsToSend).not.toHaveBeenCalled();
    const picked = w.coinSelect(proofs, wallet, 5, true);
    expect(picked).toEqual([
      expect.objectContaining({ secret: "b", amount: 8, reserved: false }),
    ]);
    expect(wallet.selectProofsToSend.mock.calls[0][2]).toBe(true);
  });
});

describe("wallet store: receiving vouchers, the edge cases", () => {
  let w;
  const op = (result) => {
    const o = {
      keyset: vi.fn(() => o),
      asDeterministic: vi.fn(() => o),
      privkey: vi.fn(() => o),
      proofsWeHave: vi.fn(() => o),
      run: vi.fn(result),
    };
    return o;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    w = useWalletStore();
    h.receiveTokensStore.receiveData.tokensBase64 = "cashuBx";
    h.receiveTokensStore.receiveData.p2pkPrivateKey = "pk";
    h.tokenModule.decodeFull.mockResolvedValue({});
    h.tokenModule.getProofs.mockReturnValue([
      { id: "00aa", amount: 10, secret: "in" },
    ]);
    h.tokenModule.getMint.mockReturnValue("https://mint-a.example");
    h.tokenModule.getUnit.mockReturnValue("sat");
    h.proofsStore.sumProofs.mockImplementation((ps) =>
      ps.reduce((s, p) => s + p.amount, 0)
    );
    h.tokensStore.historyTokens = [];
    h.mintsStore.mints = [
      {
        url: "https://mint-a.example",
        keys: [],
        keysets: [{ id: "00aa", unit: "sat", active: true }],
      },
    ];
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("refuses what isn't a voucher it can take", async () => {
    h.receiveTokensStore.receiveData.tokensBase64 = "";
    await expect(w.redeem()).rejects.toThrow("no tokens provided.");
    h.receiveTokensStore.receiveData.tokensBase64 = "cashuBx";
    h.tokenModule.decodeFull.mockResolvedValueOnce(undefined);
    await expect(w.redeem()).rejects.toThrow("no tokens provided.");
    h.tokenModule.getProofs.mockReturnValueOnce([]);
    await expect(w.redeem()).rejects.toThrow("no proofs found.");
    vi.spyOn(w, "mintWallet").mockResolvedValue({ ops: {} });
    h.tokenModule.getMint.mockReturnValueOnce("https://gone.example");
    await expect(w.redeem()).rejects.toThrow("mint not found");
  });

  it("reports a receive the mine refused, and unlocks", async () => {
    vi.spyOn(w, "mintWallet").mockResolvedValue({
      keysetId: "00aa",
      ops: {
        receive: () => op(async () => Promise.reject(new Error("spent"))),
      },
    });
    await expect(w.redeem()).rejects.toThrow("Error receiving tokens");
    expect(h.notifyApiError).toHaveBeenCalled();
    expect(h.uiStore.unlockMutex).toHaveBeenCalled();
    expect(h.proofsStore.addProofs).not.toHaveBeenCalled();
  });

  it("shows the fee, settles a self-sent voucher, and closes the dialog", async () => {
    vi.spyOn(w, "mintWallet").mockResolvedValue({
      keysetId: "00aa",
      ops: {
        receive: () => op(async () => [{ id: "00aa", amount: 9, secret: "o" }]),
      },
    });
    h.tokensStore.historyTokens = [{ token: "cashuBx", amount: -10 }];
    h.receiveTokensStore.showReceiveTokens = true;
    await w.redeem();
    expect(h.tokensStore.setTokenPaid).toHaveBeenCalledWith("cashuBx");
    expect(h.tokensStore.addPaidToken).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 9, fee: 1 })
    );
    expect(h.notifySuccess).toHaveBeenCalledWith(
      "wallet.notifications.receivedwallet.notifications.fee"
    );
    expect(h.receiveTokensStore.showReceiveTokens).toBe(false);
    expect(h.uiStore.closeDialogs).toHaveBeenCalled();
    expect(h.p2pkStore.setPrivateKeyUsed).toHaveBeenCalledWith("pk");

    // Already received once: just marked paid, not added again.
    h.tokensStore.addPaidToken.mockClear();
    h.tokensStore.historyTokens = [{ token: "cashuBx", amount: 10 }];
    await w.redeem();
    expect(h.tokensStore.addPaidToken).not.toHaveBeenCalled();
  });
});

describe("wallet store: paying, by kind of request", () => {
  let w;
  beforeEach(() => {
    vi.clearAllMocks();
    w = useWalletStore();
  });

  it("starts an on-chain payment, or says no mine can pay on-chain", async () => {
    const addr = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";
    const mint = (methods) => ({
      url: "https://mint-a.example",
      keys: [],
      keysets: [{ id: "00aa", unit: "sat", active: true }],
      info: { nuts: { 5: { methods } } },
    });
    h.mintsStore.activeMintUrl = "https://mint-a.example";
    h.mintsStore.activeUnit = "sat";
    h.mintsStore.mints = [mint([{ method: "onchain", unit: "sat" }])];
    await w.handleOnchainAddress(addr);
    expect(w.payInvoiceData.show).toBe(true);
    expect(w.payInvoiceData.invoice).toMatchObject({
      onchain: addr,
      network: "bitcoin",
    });
    expect(w.payInvoiceData.meltQuote.error).toBe("");
    h.mintsStore.mints = [mint([{ method: "bolt11", unit: "sat" }])];
    await w.handleOnchainAddress("tb1qtest");
    expect(w.payInvoiceData.meltQuote.error).toContain("on-chain");
    expect(w.payInvoiceData.invoice.network).toBe("mutinynet");
  });

  it("checks only the last few pending sent vouchers", async () => {
    const check = vi.spyOn(w, "checkTokenSpendable").mockResolvedValue(true);
    vi.spyOn(console, "log").mockImplementation(() => {});
    h.tokensStore.historyTokens = [
      ...Array.from({ length: 7 }, (_, i) => ({
        token: `t${i}`,
        amount: -1,
        status: "pending",
      })),
      { token: "in", amount: 5, status: "pending" },
      { token: "done", amount: -5, status: "paid" },
      { amount: -5, status: "pending" },
    ];
    await w.checkPendingTokens(false);
    expect(check.mock.calls.map((c) => c[0].token)).toEqual([
      "t6",
      "t5",
      "t4",
      "t3",
      "t2",
    ]);
  });
});
