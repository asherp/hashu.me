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
