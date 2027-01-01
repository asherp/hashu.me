import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { reactive } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useMintsStore } from "src/stores/mints";
import { useEpochsStore } from "src/stores/epochs";
import { useUiStore } from "src/stores/ui";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useTokensStore } from "src/stores/tokens";
import { useWelcomeStore } from "src/stores/welcome";
import { useMigrationsStore } from "src/stores/migrations";
import { useNostrStore } from "src/stores/nostr";
import { useNpubCashStore } from "src/stores/npubcash";
import { useNWCStore } from "src/stores/nwc";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { useDexieStore } from "src/stores/dexie";
import { useStorageStore } from "src/stores/storage";
import { useHashuOnchainStore } from "src/stores/hashuOnchain";
import { usePRStore } from "src/stores/payment-request";
import { useCameraStore } from "src/stores/camera";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useSettingsStore } from "src/stores/settings";
import { useHistoryCopyStore } from "src/stores/historyCopy";
import { useAutoRestoreStore } from "src/stores/autoRestore";
import { useStorageHealthStore } from "src/stores/storageHealth";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("stores/wallet", () => ({ useWalletStore: () => wallet.store }));

let Page: any;
let wrapper: VueWrapper<any> | null = null;
let push: ReturnType<typeof vi.fn>;
let replace: ReturnType<typeof vi.fn>;
let route: { query: Record<string, any> };
let channels: any[];

function setUrl(url: string) {
  (window as any).happyDOM.setURL(url);
}

async function mountPage() {
  wrapper = await mountApp(Page, {
    global: {
      mocks: { $router: { push, replace }, $route: route },
      stubs: {
        BalanceView: true,
        MintSettings: true,
        HistoryTable: true,
        RedemptionsTable: true,
        NoMintWarnBanner: true,
        WelcomeDialog: true,
        SendTokenDialog: true,
        ReceiveTokenDialog: true,
        PayInvoiceDialog: true,
        RedeemPoolDialog: true,
        BuyHashesDialog: true,
        HashpoolMinerDialog: true,
        PoolMineDialog: true,
        PoolActionSheet: true,
        PoolPayoutsDialog: true,
        PoolSwapDialog: true,
        InvoiceDetailDialog: true,
        CreateInvoiceDialog: true,
        QrcodeReader: true,
        SendDialog: true,
        EpochSendDialog: true,
        ReceiveDialog: true,
        iOSPWAPrompt: true,
        AndroidPWAPrompt: true,
      },
    },
  });
  await settle(8);
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Page = (await import("../WalletPage.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setUrl("http://localhost/");
  push = vi.fn();
  route = reactive({ query: {} as Record<string, any> });
  replace = vi.fn((to: any) => {
    route.query = to.query;
  });
  channels = [];
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      posted: any[] = [];
      onmessage: any = null;
      constructor(public name: string) {
        channels.push(this);
      }
      postMessage(m: any) {
        this.posted.push(m);
      }
    }
  );
  wallet.store = reactive({
    invoiceHistory: [],
    invoiceData: { amount: 1, request: "x", hash: "h", memo: "m" },
    payInvoiceData: {
      show: false,
      invoice: {},
      lnurlpay: {},
      domain: "d",
      lnurlauth: {},
      input: { request: "r", comment: "c" },
    },
    setInvoicePaid: vi.fn(),
    mint: vi.fn(),
    checkPendingTokens: vi.fn(),
    decodeRequest: vi.fn(),
    initializeMnemonic: vi.fn(),
    initPaymentHistory: vi.fn(async () => undefined),
  });
  const mig = useMigrationsStore();
  mig.initMigrations = vi.fn() as any;
  mig.runMigrations = vi.fn(async () => undefined) as any;
  useTokensStore().initEcashHistory = vi.fn(async () => undefined) as any;
  useNpubCashStore().initializeNpubCash = vi.fn() as any;
  const nostr = useNostrStore();
  nostr.initSigner = vi.fn() as any;
  nostr.subscribeToNip17DirectMessages = vi.fn() as any;
  const nwc = useNWCStore();
  nwc.listenToNWCCommands = vi.fn() as any;
  const worker = useTransactionWorkerStore();
  worker.startTransactionWorker = vi.fn() as any;
  worker.checkPendingTransactions = vi.fn() as any;
  useDexieStore().migrateToDexie = vi.fn(async () => undefined) as any;
  useStorageStore().checkLocalStorage = vi.fn() as any;
  useHashuOnchainStore().start = vi.fn() as any;
  useUiStore().enableDebugConsole = vi.fn() as any;
  const welcome = useWelcomeStore();
  welcome.termsAccepted = true;
  welcome.showWelcome = false;
  useMintsStore().mints = [];
  useMintsStore().addDefaultPoolMint = vi.fn(async () => true) as any;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("WalletPage checkout links", () => {
  it("opens the buy screen with the amount a checkout link asked for", async () => {
    route.query = { buy: "2048", list: "history" };
    await mountPage();
    expect(replace).toHaveBeenCalledWith({
      path: "/",
      query: { list: "history" },
    });
    expect(useUiStore().showCreateInvoiceDialog).toBe(true);
    expect(wallet.store.invoiceData.amount).toBe(2048);
    // Straight on to the invoice.
    expect(useUiStore().checkoutAutoCreate).toBe(true);
    useUiStore().showCreateInvoiceDialog = false;
    useUiStore().checkoutAutoCreate = false;
    useUiStore().listSheet = "";
  });

  it("opens an empty buy screen without an amount", async () => {
    route.query = { buy: "" };
    await mountPage();
    expect(useUiStore().showCreateInvoiceDialog).toBe(true);
    expect(wallet.store.invoiceData.amount).toBe("");
    expect(useUiStore().checkoutAutoCreate).toBe(false);
    useUiStore().showCreateInvoiceDialog = false;
  });
});

describe("WalletPage tabs and lists", () => {
  it("opens History from a reloaded ?list=history URL", async () => {
    route.query = { list: "history" };
    useUiStore().listSheet = "";
    await mountPage();
    expect(useUiStore().listSheet).toBe("history");
    useUiStore().listSheet = "";
  });

  it("opens on the tab of an account added while the page was closed", async () => {
    useMintsStore().mints = [
      {
        url: "https://mint.example",
        keys: [],
        keysets: [{ id: "s", unit: "sat", active: true }],
      },
    ] as any;
    useMintsStore().activeMintUrl = "https://mint.example";
    useUiStore().tab = "mines";
    await mountPage();
    expect(useUiStore().tab).toBe("mints");
    useMintsStore().mints = [];
    useMintsStore().activeMintUrl = "";
  });

  it("shows Mines, Pools and Mints tabs and opens History and Redemptions full screen", async () => {
    localStorage.setItem("cashu.activeMintUrl", "https://mine.example");
    const ui = useUiStore();
    ui.tab = "history";
    ui.listSheet = "";
    const w = await mountPage();
    // An old History or Redemptions tab opens Mines.
    expect(ui.tab).toBe("mines");
    expect(
      ["mines", "pools", "mints"].map((t) =>
        w.find(`[data-testid="tab-${t}"]`).exists()
      )
    ).toEqual([true, true, true]);
    expect(w.find('[data-testid="tab-history"]').exists()).toBe(false);
    w.vm.setTab("pools");
    expect(ui.tab).toBe("pools");

    // Opened from the URL (?list=), and kept there.
    ui.listSheet = "";
    route.query = { list: "history" };
    await settle(4);
    expect(ui.listSheet).toBe("history");
    route.query = { list: "nope" };
    await settle(2);
    expect(ui.listSheet).toBe("");
    ui.listSheet = "history";
    await settle(4);
    expect(replace).toHaveBeenLastCalledWith({ query: { list: "history" } });
    expect(
      document.querySelector('[data-testid="list-sheet-history"]')
    ).not.toBeNull();
    expect(document.body.innerHTML).toContain("history-table-stub");
    ui.listSheet = "redemptions";
    await settle(4);
    expect(document.body.innerHTML).toContain("redemptions-table-stub");
    (
      document.querySelector('[data-testid="list-sheet-close"]') as HTMLElement
    ).click();
    await settle(4);
    expect(ui.listSheet).toBe("");
    expect(route.query).toEqual({});
    // The tab follows the active account's kind.
    useMintsStore().mints = [
      {
        url: "https://mine.example",
        keys: [],
        keysets: [{ id: "k", unit: "tih", active: true }],
      },
      {
        url: "https://mint.example",
        keys: [],
        keysets: [{ id: "s", unit: "sat", active: true }],
      },
    ] as any;
    useMintsStore().activeMintUrl = "https://mint.example";
    await settle(2);
    expect(ui.tab).toBe("mints");
    useMintsStore().activeMintUrl = "https://mine.example";
    await settle(2);
    expect(ui.tab).toBe("mines");
    // ...and the account follows the tab: Mints shows the mint last
    // selected there, Mines the mine; Pools changes nothing.
    expect(ui.selectedByKind).toMatchObject({
      mints: "https://mint.example",
      mines: "https://mine.example",
    });
    ui.tab = "mints";
    await settle(2);
    expect(useMintsStore().activeMintUrl).toBe("https://mint.example");
    ui.tab = "pools";
    await settle(2);
    expect(useMintsStore().activeMintUrl).toBe("https://mint.example");
    ui.tab = "mines";
    await settle(2);
    expect(useMintsStore().activeMintUrl).toBe("https://mine.example");
    useMintsStore().activeMintUrl = "https://gone.example";
    await settle(2);
    expect(ui.tab).toBe("mines");
    w.vm.showListSheet = true;
    w.vm.showListSheet = false;
    expect(ui.listSheet).toBe("");
  });
});

describe("WalletPage", () => {
  it("runs the startup tasks once and opens the mines tab without an active mine", async () => {
    // Hashpool's default mint is tried in the background; a failure is
    // only logged.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    useMintsStore().addDefaultPoolMint = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    const w = await mountPage();
    expect(useMintsStore().addDefaultPoolMint).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("default pool mint", expect.any(Error));
    expect(useMigrationsStore().runMigrations).toHaveBeenCalled();
    expect(wallet.store.initPaymentHistory).toHaveBeenCalled();
    expect(useTokensStore().initEcashHistory).toHaveBeenCalled();
    expect(w.vm.historyHydrated).toBe(true);
    expect(useDexieStore().migrateToDexie).toHaveBeenCalled();
    expect(useStorageStore().checkLocalStorage).toHaveBeenCalled();
    expect(wallet.store.initializeMnemonic).toHaveBeenCalled();
    expect(useNostrStore().initSigner).toHaveBeenCalled();
    expect(
      useTransactionWorkerStore().startTransactionWorker
    ).toHaveBeenCalled();
    expect(
      useTransactionWorkerStore().checkPendingTransactions
    ).toHaveBeenCalled();
    expect(useHashuOnchainStore().start).toHaveBeenCalledWith(wallet.store);
    expect(useNpubCashStore().initializeNpubCash).toHaveBeenCalled();
    expect(useNWCStore().listenToNWCCommands).not.toHaveBeenCalled();
    expect(useUiStore().tab).toBe("mines");
    expect(push).not.toHaveBeenCalled();
    // Another tab hears about this one.
    expect(channels[0].posted[0].type).toBe("new_tab_opened");
  });

  it("brings an emptied History back from the wallet's copy, then follows History", async () => {
    const copy = useHistoryCopyStore();
    copy.restoreIfEmpty = vi.fn(async () => 3) as any;
    copy.start = vi.fn() as any;
    const health = useStorageHealthStore();
    health.checkDatabase = vi.fn(async () => {
      health.lostAt = 500;
      return 500;
    }) as any;
    const auto = useAutoRestoreStore();
    auto.run = vi.fn(async () => true) as any;
    usePaymentHistoryStore().refreshFromDexie = vi.fn(async () => {}) as any;
    wallet.store.syncPaymentHistoryCache = vi.fn();
    await mountPage();
    expect(copy.restoreIfEmpty).toHaveBeenCalled();
    expect(health.historyRestored).toBe(true);
    expect(health.restoredRows).toBe(3);
    expect(usePaymentHistoryStore().refreshFromDexie).toHaveBeenCalled();
    expect(wallet.store.syncPaymentHistoryCache).toHaveBeenCalled();
    expect(copy.start).toHaveBeenCalled();
    // Hashes come back from the seed on their own.
    expect(auto.pendingFor).toBe(500);
    expect(auto.run).toHaveBeenCalled();
  });

  it("starts the copy even when bringing History back fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const copy = useHistoryCopyStore();
    copy.restoreIfEmpty = vi.fn(async () => {
      throw new Error("broken");
    }) as any;
    copy.start = vi.fn() as any;
    await mountPage();
    expect(warn).toHaveBeenCalledWith(
      "history copy restore",
      expect.any(Error)
    );
    expect(copy.start).toHaveBeenCalled();
  });

  it("answers other tabs and moves aside when one is already running", async () => {
    await mountPage();
    const ch = channels[0];
    const me = sessionStorage.getItem("tabId");
    await ch.onmessage({ data: { type: "new_tab_opened", senderId: me } });
    expect(ch.posted).toHaveLength(1);
    await ch.onmessage({ data: { type: "new_tab_opened", senderId: "other" } });
    expect(ch.posted[1].type).toBe("already_running");
    await ch.onmessage({
      data: { type: "already_running", senderId: "other" },
    });
    expect(push).toHaveBeenCalledWith("/already-running");
  });

  it("opens the add-mine dialog, receive dialog and pay dialog from link parameters", async () => {
    localStorage.setItem("cashu.activeMintUrl", "https://m.example");
    setUrl(
      "http://localhost/?mint=https%3A%2F%2Fnew.example&token=cashuBabc&lightning=lnbc1"
    );
    const w = await mountPage();
    const mints = useMintsStore();
    expect(mints.showAddMintDialog).toBe(true);
    expect(mints.addMintData).toEqual({ url: "https://new.example" });
    expect(useReceiveTokensStore().receiveData.tokensBase64).toBe("cashuBabc");
    expect(useReceiveTokensStore().showReceiveTokens).toBe(true);
    expect(wallet.store.payInvoiceData.show).toBe(true);
    expect(wallet.store.payInvoiceData.input.request).toBe("lnbc1");
    expect(w.vm.payments).toEqual([]);
  });

  it("ignores a token link already received", async () => {
    useTokensStore().historyTokens = [
      {
        token: "cashuBseen",
        amount: 5,
        status: "paid",
        date: "",
        mint: "",
        unit: "sat",
      },
    ] as any;
    setUrl("http://localhost/#token=cashuBseen");
    await mountPage();
    expect(useReceiveTokensStore().showReceiveTokens).toBe(false);
  });

  it("sends new users to the welcome pages and listens for NWC and payment requests", async () => {
    const welcome = useWelcomeStore();
    welcome.termsAccepted = false;
    welcome.showWelcome = true;
    welcome.onboardingPath = "restore" as any;
    useNWCStore().nwcEnabled = true;
    usePRStore().enablePaymentRequest = true;
    setUrl("http://localhost/?x=1#frag");
    await mountPage();
    expect(push).toHaveBeenCalledWith("/welcome?x=1#frag");
    // Onboarding adds Hashpool's mint itself, after Hashu's.
    expect(useMintsStore().addDefaultPoolMint).not.toHaveBeenCalled();
    expect(wallet.store.initializeMnemonic).not.toHaveBeenCalled();
    expect(useNWCStore().listenToNWCCommands).toHaveBeenCalled();
    expect(useNostrStore().subscribeToNip17DirectMessages).toHaveBeenCalled();
    // Coming back to the foreground re-listens to NWC.
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(useNWCStore().listenToNWCCommands).toHaveBeenCalledTimes(2);
  });

  it("opens the send, receive and invoice dialogs with fresh data", async () => {
    const w = await mountPage();
    (
      document.querySelector('[data-testid="wallet-receive"]') as HTMLElement
    ).click();
    (
      document.querySelector('[data-testid="wallet-send"]') as HTMLElement
    ).click();
    await settle();
    const ui = useUiStore();
    expect(ui.showReceiveDialog).toBe(true);
    expect(ui.showSendDialog).toBe(true);
    await w.vm.showInvoiceCreateDialog();
    expect(wallet.store.invoiceData).toEqual({
      amount: "",
      request: "",
      hash: "",
      memo: "",
    });
    expect(ui.showCreateInvoiceDialog).toBe(true);
    w.vm.showSendTokensDialog();
    expect(useSendTokensStore().showSendTokens).toBe(true);
    expect(useSendTokensStore().sendData.tokensBase64).toBe("");
    w.vm.hideSendTokensDialog();
    expect(useSendTokensStore().showSendTokens).toBe(false);
    useReceiveTokensStore().receiveData.tokensBase64 = "old";
    w.vm.showReceiveTokensDialog();
    expect(useReceiveTokensStore().receiveData.tokensBase64).toBe("");
    expect(useReceiveTokensStore().showReceiveTokens).toBe(true);
  });

  it("decodes a scanned QR code and summarises proofs", async () => {
    const w = await mountPage();
    const cam = useCameraStore();
    cam.camera.show = true;
    w.vm.decodeQR("lnbc1scan");
    expect(cam.camera.show).toBe(false);
    expect(cam.camera.data).toBe("lnbc1scan");
    expect(wallet.store.decodeRequest).toHaveBeenCalledWith("lnbc1scan");
    expect(w.vm.shortenString("a".repeat(40))).toContain("...");
    expect(w.vm.paymentTableRowKey({ payment_hash: "h", amount: 3 })).toBe(
      "h3"
    );
    expect(w.vm.pendingPaymentsExist).toBe(false);
    w.vm.payments = [{ pending: true }];
    expect(w.vm.pendingPaymentsExist).toBe(true);
    w.vm.showChart();
    expect(w.vm.paymentsChart.show).toBe(true);
    expect(w.vm.getPwaDisplayMode()).toBe("browser");
    expect(w.vm.balance).toBe(0);
    expect(w.vm.getTokenList()).toEqual([]);
  });

  it("offers to install the PWA once the browser allows it", async () => {
    const w = await mountPage();
    const choice = { outcome: "accepted" };
    const evt: any = new Event("beforeinstallprompt");
    evt.prompt = vi.fn();
    evt.userChoice = Promise.resolve(choice);
    window.dispatchEvent(evt);
    await settle();
    expect(w.vm.deferredPWAInstallPrompt.prompt).toBe(evt.prompt);
    w.vm.setWelcomeDialogSeen = vi.fn();
    w.vm.triggerPwaInstall();
    await settle();
    expect(evt.prompt).toHaveBeenCalled();
    choice.outcome = "dismissed";
    evt.userChoice = Promise.resolve(choice);
    w.vm.triggerPwaInstall();
    await settle();
  });

  it("evens out the action buttons", async () => {
    const w = await mountPage();
    w.vm.equalizeButtonWidths();
    await settle();
    const btns = document.querySelectorAll<HTMLElement>(".wallet-action-btn");
    expect(btns.length).toBe(2);
    expect(btns[0].style.width).toBe(btns[1].style.width);
  });

  it("sends from the future epoch picked on the mine's card", async () => {
    const w = await mountPage();
    const epochs = useEpochsStore();
    const url = useMintsStore().activeMintUrl;
    epochs.selectedRow = vi.fn((u: string) =>
      u === url ? ({ status: "future", epoch: 9, amount: 4 } as any) : undefined
    ) as any;
    w.vm.openSend();
    expect(epochs.showSendDialog).toBe(true);
    expect(w.vm.showSendDialog).toBe(false);
    epochs.showSendDialog = false;
    epochs.selectedRow = vi.fn(() => undefined) as any;
    w.vm.openSend();
    expect(w.vm.showSendDialog).toBe(true);
    expect(epochs.showSendDialog).toBe(false);
  });
});

describe("WalletPage on the Pools tab", () => {
  const mine = {
    url: "https://mine.example",
    keys: [],
    keysets: [{ id: "k", unit: "tih", active: true }],
  };
  const mint = {
    url: "https://mint.example",
    keys: [],
    keysets: [{ id: "s", unit: "sat", active: true }],
  };
  const hashpool = {
    url: "https://hp.example",
    keys: [],
    keysets: [{ id: "h", unit: "hash_ab_1", active: true }],
    info: {
      nuts: { 4: { methods: [{ method: "ehash", unit: "hash_ab_1" }] } },
    },
  };
  let warn: ReturnType<typeof vi.fn>;

  async function onPools(mints: any[], active: string) {
    useMintsStore().mints = mints.map((m) => JSON.parse(JSON.stringify(m)));
    useMintsStore().activeMintUrl = active;
    const w = await mountPage();
    useUiStore().tab = "pools";
    await settle(2);
    return w;
  }

  beforeEach(async () => {
    const notify = await import("src/js/notify");
    warn = vi
      .spyOn(notify, "notifyWarning")
      .mockImplementation(() => {}) as any;
    const pools = usePoolAccountsStore();
    pools.accounts = [];
    pools.customPools = [];
    pools.hiddenAuto = [];
    pools.selectedCard = "";
    const s = useSettingsStore() as any;
    s.hashuPoolId = "other";
    s.hashuPoolUrl = "";
    s.hashuWorkerName = "";
    s.hashuWorkerPassword = "";
    s.hashuFallbackPools = [];
    useUiStore().showRedeemPoolDialog = false;
    useUiStore().closeDialogs();
    useUiStore().showPoolMineDialog = false;
    useHashpoolMinerStore().showDialog = false;
    useSendTokensStore().showSendTokens = false;
  });

  it("labels the buttons per tab, and warns on Pools without a pool", async () => {
    const w = await onPools([mine], mine.url);
    const labels = () => [
      w.find('[data-testid="wallet-receive"]').text(),
      w.find('[data-testid="wallet-send"]').text(),
    ];
    expect(labels()).toEqual(["Receive", "Send"]);
    w.vm.openReceive();
    w.vm.openSend();
    await w.vm.openPoolRedeem();
    expect(warn).toHaveBeenCalledTimes(3);
    expect(useUiStore().showPoolReceiveSheet).toBe(false);
    expect(useUiStore().showPoolSendSheet).toBe(false);
    expect(useUiStore().showRedeemPoolDialog).toBe(false);
    w.vm.openPoolMiner();
    expect(useUiStore().showPoolMineDialog).toBe(false);
    useUiStore().tab = "mines";
    await settle(2);
    expect(labels()).toEqual(["Receive", "Send"]);
    w.vm.openReceive();
    expect(w.vm.showReceiveDialog).toBe(true);
    useUiStore().tab = "mints";
    await settle(2);
    expect(labels()).toEqual(["Receive", "Send"]);
  });

  it("Receive offers a miner's settings, redeeming there and payouts; Send has nothing on a non-ehash pool; Redeem stays on Pools", async () => {
    const pools = usePoolAccountsStore();
    pools.accounts = [
      { id: "pa_1", provider: "ocean", address: "bc1qmeexample" },
    ] as any;
    const w = await onPools([mint, mine], mint.url);
    w.vm.openReceive();
    expect(useUiStore().showPoolReceiveSheet).toBe(true);
    expect(w.vm.poolReceiveRows.map((r: any) => r.id)).toEqual([
      "miner",
      "redeem",
      "payouts",
    ]);
    w.vm.onPoolReceive("miner");
    expect(useUiStore().showPoolMineDialog).toBe(true);
    expect(w.vm.poolReceiveRows[2].label).toBe("Payouts");
    w.vm.onPoolReceive("payouts");
    expect(useUiStore().showPoolPayoutsDialog).toBe(true);
    w.vm.onPoolReceive("nope");
    w.vm.openSend();
    expect(useUiStore().showPoolSendSheet).toBe(true);
    expect(w.vm.poolSendRows).toEqual([]);

    w.vm.onPoolReceive("redeem");
    await settle(4);
    await settle(4);
    const s = useSettingsStore() as any;
    expect(s.hashuPoolId).toBe("ocean");
    expect(s.hashuWorkerName).toBe("bc1qmeexample");
    expect(pools.selectedCard).toBe("account:pa_1");
    expect(useMintsStore().activeMintUrl).toBe(mine.url);
    expect(useUiStore().tab).toBe("pools");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
    // Already on a mine: it spends from that one.
    expect(w.vm.mintForRedeem()).toBe(mine.url);
  });

  it("a card without a worker opens Redeem without changing the pool", async () => {
    usePoolAccountsStore().customPools = ["stratum+tcp://pool.example:3333"];
    const w = await onPools([mine], mine.url);
    await w.vm.openPoolRedeem();
    expect((useSettingsStore() as any).hashuPoolId).toBe("other");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
  });

  it("warns when there is no Hashu mine to redeem from", async () => {
    usePoolAccountsStore().customPools = ["stratum+tcp://pool.example:3333"];
    const w = await onPools([mint], mint.url);
    await w.vm.openPoolRedeem();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(useUiStore().showRedeemPoolDialog).toBe(false);
  });

  it("on a Hashpool card, Point a miner opens Hashpool's own sheet and Redeem uses this wallet's key", async () => {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "pool.hashpool.dev",
      port: 34255,
      user: "npubminer.hashu",
      password: "x",
    })) as any;
    const w = await onPools([hashpool, mine], hashpool.url);
    w.vm.openPoolMiner();
    expect(miner.showDialog).toBe(true);
    expect(miner.dialogMint).toBe(hashpool.url);
    expect(useUiStore().showPoolMineDialog).toBe(false);

    await w.vm.openPoolRedeem();
    const s = useSettingsStore() as any;
    expect(s.hashuPoolId).toBe(`hashpool:${hashpool.url}`);
    expect(s.hashuWorkerName).toBe("npubminer.hashu");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);

    // No seed words yet: says why and opens nothing.
    useUiStore().showRedeemPoolDialog = false;
    miner.stratum = vi.fn(async () => {
      throw new Error("wallet has no seed words yet");
    }) as any;
    const notify = await import("src/js/notify");
    const err = vi.spyOn(notify, "notifyError").mockImplementation(() => {});
    await w.vm.openPoolRedeem();
    expect(useUiStore().showRedeemPoolDialog).toBe(false);
    expect(err).toHaveBeenCalledWith("wallet has no seed words yet");
  });

  it("on a Hashpool card, sends and receives shares and swaps them for hashes", async () => {
    const w = await onPools([hashpool, mine], mine.url);
    expect(w.vm.poolReceiveRows[0].id).toBe("ehash");
    expect(w.vm.poolReceiveRows[0].label).toBe("Shares");
    const sync = w.vm.poolReceiveRows.find((r: any) => r.id === "payouts");
    expect(sync.label).toBe("Sync Hashpool shares");
    expect(sync.caption).toBe(
      "Fetches Hashpool mining shares denominated in ehash"
    );
    expect(sync.icon).toBe("sync");
    expect(w.vm.poolSendRows.map((r: any) => r.id)).toEqual(["ehash", "swap"]);
    w.vm.onPoolReceive("ehash");
    expect(useUiStore().showReceiveEcashDrawer).toBe(true);
    w.vm.onPoolSend("swap");
    expect(useUiStore().showPoolSwapDialog).toBe(true);
    w.vm.onPoolSend("nope");

    // No shares held: says so.
    w.vm.onPoolSend("ehash");
    expect(warn).toHaveBeenCalledWith("No shares to send.");
    expect(useSendTokensStore().showSendTokens).toBe(false);

    // Shares held: Send opens on that day's unit, staying on Pools.
    const mints = useMintsStore();
    mints.mintUnitProofs = vi.fn((_m: any, u: string) =>
      u === "hash_ab_1"
        ? ([
            { amount: 4, reserved: false },
            { amount: 2, reserved: true },
          ] as any)
        : []
    ) as any;
    w.vm.onPoolSend("ehash");
    await settle(4);
    expect(mints.activeMintUrl).toBe(hashpool.url);
    expect(mints.activeUnit).toBe("hash_ab_1");
    expect(useUiStore().tab).toBe("pools");
    expect(useSendTokensStore().showSendTokens).toBe(true);
    expect(useSendTokensStore().sendData.amount).toBeNull();
  });
});
