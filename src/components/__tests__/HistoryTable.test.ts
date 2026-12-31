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
import { useTokensStore } from "src/stores/tokens";
import { useUiStore } from "src/stores/ui";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { useHashuOnchainStore } from "src/stores/hashuOnchain";
import token from "src/js/token";
import { rowsThatFit, MIN_PAGE_SIZE } from "src/js/history-page-size";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", () => ({
  useWalletStore: () => wallet.store,
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  notify,
}));

const OLD_BOLT11 =
  "lnbc60n1p43ne47pp5cl8nzv892n062tk3grr3mfv092y0seud79ystkwpnjxwujc35w2qcqzyssp5y3way2zfxmrlvkqq7cc0dnpprxnexkfwa739adlu2zelk6h5d3wq9q7sqqqqqqqqqqqqqqqqqqqsqqqqqysgqdqcfpshx6r48gsrsdehxys9g62gmqz9gxqrrssrzjqwryaup9lh50kkranzgcdnn2fgvx390wgj5jd07rwr3vxeje0glcllu7udnja478wuqqqqlgqqqqqeqqjq09fvshc3fu6atju86x7ylayfjpehkgr7yyyr82gzvvzpxuz5elk3yan0eahag7uxfuu7ncqh60dsps4xn8p4545emgk6usjhelxuqdcp29n8vd";

const iso = (minAgo: number) =>
  new Date(Date.now() - minAgo * 60_000).toISOString();

const tokens = [
  {
    id: "t1",
    amount: 2048,
    unit: "tih",
    status: "pending",
    date: iso(1),
    token: "cashuBin",
    mint: "https://m",
  },
  {
    id: "t2",
    amount: -1024,
    unit: "tih",
    status: "pending",
    date: iso(2),
    token: "cashuBout",
    mint: "https://m",
  },
  {
    id: "t3",
    amount: 5,
    unit: "hash_" + "02" + "ab".repeat(32) + "_1",
    status: "paid",
    date: iso(3),
    token: "cashuBshare",
    mint: "https://p",
  },
];
const invoices = [
  {
    quote: "q-buy",
    amount: 1024,
    unit: "tih",
    status: "pending",
    date: iso(4),
    mint: "https://m",
  },
  {
    quote: "q-sat",
    amount: 100,
    unit: "sat",
    status: "paid",
    date: iso(5),
    mint: "https://m",
  },
  {
    quote: "q-pay",
    amount: -50,
    unit: "sat",
    status: "pending",
    date: iso(6),
    mint: "https://m",
  },
  {
    quote: "q-mined",
    amount: -1024,
    unit: "tih",
    status: "paid",
    method: "hashrate",
    date: iso(7),
    mint: "https://m",
  },
  {
    quote: "q-b12",
    parentQuote: "offer",
    amount: 10,
    unit: "sat",
    status: "pending",
    method: "bolt12-subpayment",
    date: iso(8),
    mint: "https://m",
  },
  {
    quote: "q-chain",
    amount: 1024,
    unit: "tih",
    status: "pending",
    method: "hashu-onchain",
    date: iso(9),
    mint: "https://m",
  },
  {
    id: 7,
    quote: "q-oc",
    amount: 500,
    unit: "sat",
    status: "pending",
    paymentType: "onchain",
    date: iso(10),
    mint: "https://m",
  },
  {
    quote: "q-ocs",
    parentQuote: "oc-parent",
    amount: 600,
    unit: "sat",
    status: "pending",
    method: "onchain-subpayment",
    date: iso(11),
    mint: "https://m",
  },
  {
    quote: "q-ocout",
    amount: -700,
    unit: "sat",
    status: "pending",
    method: "onchain",
    date: iso(12),
    mint: "https://m",
  },
];

let HistoryTable: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  HistoryTable = (await import("../HistoryTable.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  notify.mockReset();
  wallet.store = reactive({
    invoiceHistory: [] as any[],
    invoiceData: {},
    payInvoiceData: {},
    checkTokenSpendable: vi.fn(),
    checkInvoiceBolt11: vi.fn(async () => undefined),
    checkOutgoingInvoice: vi.fn(),
    checkOfferAndMintBolt12: vi.fn(),
    checkOnchainAndMint: vi.fn(),
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function mountTable() {
  wrapper = await mountApp(HistoryTable);
  await settle();
  useTokensStore().historyTokens = tokens.map((t) => ({ ...t })) as any;
  wallet.store.invoiceHistory = invoices.map((i) => ({ ...i }));
  await settle();
  return wrapper;
}

describe("HistoryTable", () => {
  it("shows a swap row with what was given up", async () => {
    const w = await mountTable();
    useTokensStore().historyTokens = [
      {
        id: "sw",
        amount: 2048,
        unit: "tih",
        status: "paid",
        date: iso(0),
        token: "cashuBswap",
        mint: "https://m",
        swap: { amount: 64, unit: "msat", mint: "https://p" },
      },
    ] as any;
    await settle();
    const row = w.find('[data-testid="history-row"]');
    expect(row.text()).toContain("Swap");
    expect(row.find('[data-testid="history-swap-from"]').text()).toMatch(/^-/);
  });

  it("merges, sorts, labels and pages all transactions", async () => {
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(300);
    const w = await mountTable();
    w.vm.fitPageSize();
    await settle();
    const all = w.vm.unifiedTransactions;
    expect(all).toHaveLength(12);
    expect(all.map((t: any) => t.id).slice(0, 3)).toEqual(["t1", "t2", "t3"]);
    expect(all.find((t: any) => t.quote === "q-oc").id).toBe("payment-7");
    expect(w.findAll('[data-testid="history-row"]')).toHaveLength(5);
    expect(w.vm.maxPages).toBe(3);
    w.vm.handlePageChange(3);
    await settle();
    expect(w.findAll('[data-testid="history-row"]')).toHaveLength(2);

    const label = (q: string) =>
      w.vm.getTransactionLabel(
        all.find((t: any) => t.quote === q || t.id === q)
      );
    expect(label("q-buy")).toBe("Unpaid");
    expect(label("q-sat")).toBe("Received");
    expect(label("q-pay")).toBe("Paid");
    expect(label("q-mined")).toBe("Mined");
    expect(label("q-chain")).toBe("Unpaid");
    expect(label("q-oc")).toBe("On-chain");
    expect(label("t1")).toBe("Received");
    expect(label("t2")).toBe("Sent");
    expect(w.vm.getTransactionLabel({ label: "Mine" })).toBe("Mine");
    expect(
      w.vm.getTransactionLabel({
        amount: 1024,
        unit: "tih",
        swap: { amount: 32, unit: "hash_x", mint: "https://p" },
      })
    ).toBe("Swap");

    const t3 = all.find((t: any) => t.id === "t3");
    expect(w.vm.isShareTransaction(t3)).toBe(true);
    expect(w.vm.isTihTransaction(t3)).toBe(false);
    expect(w.vm.getTransactionIcon({ type: "lightning" })).toBe("flash_on");
    expect(w.vm.getTransactionIcon({ type: "ecash" })).toBe(
      "account_balance_wallet"
    );
    expect(w.vm.getTransactionIconColor({ type: "lightning" })).toBe("orange");
    expect(w.vm.getTransactionIconColor({ type: "ecash" })).toBe("blue");
    expect(w.vm.isLightningTransaction({ type: "lightning" })).toBe(true);
    expect(w.vm.isOnchainTransaction({ type: "onchain" })).toBe(true);
    expect(w.vm.formattedDate(iso(1))).toContain("minute");
    expect(w.vm.shortenString("x".repeat(50)).length).toBeLessThan(50);
    expect(w.vm.getTransactionKey({ id: "k" })).toBe("k");
  });

  it("labels invoices by payment: unpaid, expired, then purchased", async () => {
    const w = await mountTable();
    const past = Math.floor(Date.now() / 1000) - 60;
    const future = past + 3600;
    const buy = (extra: any) =>
      w.vm.getTransactionLabel({
        type: "lightning",
        amount: 1024,
        unit: "tih",
        status: "pending",
        ...extra,
      });
    expect(buy({ mintQuote: { expiry: future } })).toBe("Unpaid");
    expect(buy({ mintQuote: { expiry: past } })).toBe("Expired");
    // No stored quote: the BOLT11 invoice's own expiry (an old invoice).
    expect(buy({ request: OLD_BOLT11 })).toBe("Expired");
    expect(buy({ request: "lno1offer" })).toBe("Unpaid");
    expect(buy({ unit: "sat", mintQuote: { expiry: past } })).toBe("Expired");
    // On-chain orders still count a late payment.
    expect(
      buy({
        type: "onchain",
        method: "hashu-onchain",
        mintQuote: { expiry: past },
      })
    ).toBe("Unpaid");
    expect(buy({ status: "paid", mintQuote: { expiry: past } })).toBe(
      "Purchased"
    );
    expect(buy({ amount: -1024 })).toBe("Paid");

    // The row drops "Pending" (the label says it) and relabels once paid.
    wallet.store.invoiceHistory = [
      {
        quote: "q-new",
        amount: 1024,
        unit: "tih",
        status: "pending",
        date: iso(0),
        mint: "https://m",
        mintQuote: { expiry: future },
      },
    ];
    useTokensStore().historyTokens = [];
    await settle();
    let row = w.find('[data-testid="history-row"]');
    expect(row.text()).toContain("Unpaid");
    expect(row.text()).not.toContain("Pending");
    // A row with its own label (e.g. a BOLT12 offer) keeps "Pending".
    wallet.store.invoiceHistory.push({
      quote: "q-offer",
      label: "Lightning Bolt12",
      amount: 10,
      unit: "sat",
      status: "pending",
      date: iso(1),
      mint: "https://m",
    });
    await settle();
    expect(w.findAll('[data-testid="history-row"]')[1].text()).toContain(
      "Pending"
    );
    wallet.store.invoiceHistory[0].status = "paid";
    await settle();
    row = w.find('[data-testid="history-row"]');
    expect(row.text()).toContain("Purchased");
  });

  it("shows msat amounts in sats, like the pool's balance", async () => {
    const w = await mountTable();
    useTokensStore().historyTokens = [
      {
        id: "tm",
        amount: 10_740,
        unit: "msat",
        status: "paid",
        date: iso(0),
        token: "cashuBmsat",
        mint: "https://p",
      },
    ] as any;
    wallet.store.invoiceHistory = [];
    await settle();
    const rows = w.findAll('[data-testid="history-row"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].text()).toContain("+10.74 sat");
  });

  it("filters pending, then pending ecash, and resets", async () => {
    const w = await mountTable();
    w.vm.currentPage = 2;
    w.vm.filterPending = true;
    await settle();
    expect(w.vm.currentPage).toBe(1);
    expect(
      w.vm.filteredTransactions.every((t: any) => t.status === "pending")
    ).toBe(true);
    w.vm.filterPendingEcash = true;
    await settle();
    expect(w.vm.filteredTransactions.map((t: any) => t.id)).toEqual([
      "t1",
      "t2",
    ]);
    w.vm.filterPending = false;
    await settle();
    expect(w.vm.filterPendingEcash).toBe(false);
    expect(w.vm.filteredTransactions).toHaveLength(12);
  });

  it("checks each kind of transaction with the right action", async () => {
    const w = await mountTable();
    const by = (q: string) =>
      w.vm.unifiedTransactions.find((t: any) => t.quote === q || t.id === q);
    const onchain = useHashuOnchainStore();
    const check = vi
      .spyOn(onchain, "check")
      .mockResolvedValue(undefined as any);

    w.vm.checkTransactionStatus(by("t1"));
    expect(useReceiveTokensStore().showReceiveTokens).toBe(true);
    expect(useReceiveTokensStore().receiveData.tokensBase64).toBe("cashuBin");
    w.vm.checkTransactionStatus(by("t2"));
    expect(wallet.store.checkTokenSpendable).toHaveBeenCalled();
    w.vm.checkTransactionStatus(by("q-chain"));
    expect(check).toHaveBeenCalledWith(wallet.store, "q-chain", true);
    w.vm.checkTransactionStatus(by("q-ocout"));
    expect(wallet.store.checkOutgoingInvoice).toHaveBeenCalledWith(
      "q-ocout",
      true
    );
    w.vm.checkTransactionStatus(by("q-ocs"));
    expect(wallet.store.checkOnchainAndMint).toHaveBeenCalledWith(
      "oc-parent",
      true
    );
    w.vm.checkTransactionStatus(by("q-oc"));
    expect(wallet.store.checkOnchainAndMint).toHaveBeenCalledWith("q-oc", true);
    w.vm.checkTransactionStatus(by("q-pay"));
    expect(wallet.store.checkOutgoingInvoice).toHaveBeenCalledWith(
      "q-pay",
      true
    );
    w.vm.checkTransactionStatus(by("q-b12"));
    expect(wallet.store.checkOfferAndMintBolt12).toHaveBeenCalledWith(
      "offer",
      true
    );
    w.vm.checkTransactionStatus(by("q-buy"));
    expect(wallet.store.checkInvoiceBolt11).toHaveBeenCalledWith("q-buy", true);
  });

  it("opens the right dialog for each row", async () => {
    const w = await mountTable();
    const by = (q: string) =>
      w.vm.unifiedTransactions.find((t: any) => t.quote === q || t.id === q);
    const ui = useUiStore();
    const worker = useTransactionWorkerStore();
    const spies = {
      inv: vi
        .spyOn(worker, "addInvoiceToChecker")
        .mockReturnValue(undefined as any),
      b12: vi
        .spyOn(worker, "addBolt12OfferToChecker")
        .mockReturnValue(undefined as any),
      out: vi
        .spyOn(worker, "addOutgoingInvoiceToChecker")
        .mockReturnValue(undefined as any),
      tok: vi
        .spyOn(worker, "addOutgoingTokenToChecker")
        .mockReturnValue(undefined as any),
    };
    const onchain = useHashuOnchainStore();
    vi.spyOn(onchain, "check").mockResolvedValue(undefined as any);
    const start = vi.spyOn(onchain, "start").mockReturnValue(undefined as any);
    vi.spyOn(token, "decodeMeta").mockReturnValue({} as any);
    vi.spyOn(token, "getProofs").mockReturnValue([{ amount: 1 }] as any);

    w.vm.showTransactionDialog(by("q-mined"));
    expect(ui.showRedeemPoolDialog).toBe(true);
    expect(ui.redeemPoolQuote).toBe("q-mined");

    w.vm.showTransactionDialog(by("t1"));
    expect(useReceiveTokensStore().showReceiveTokens).toBe(true);

    w.vm.showTransactionDialog(by("t2"));
    const send = useSendTokensStore();
    expect(send.showSendTokens).toBe(true);
    expect(send.sendData.tokensBase64).toBe("cashuBout");
    expect(spies.tok).toHaveBeenCalledWith("cashuBout", true);

    w.vm.showTokenDialog({ amount: 1 });
    expect(notify).toHaveBeenCalled();

    await w.vm.showTransactionDialog(by("q-buy"));
    expect(ui.showInvoiceDetails).toBe(true);
    expect(wallet.store.invoiceData.quote).toBe("q-buy");
    expect(spies.inv).toHaveBeenCalledWith("q-buy", true);
    expect(wallet.store.checkInvoiceBolt11).toHaveBeenCalledWith(
      "q-buy",
      false,
      false
    );
    wallet.store.checkInvoiceBolt11.mockRejectedValueOnce(new Error("x"));
    await w.vm.showInvoiceDialog(by("q-buy"));

    await w.vm.showInvoiceDialog(by("q-pay"));
    expect(spies.out).toHaveBeenCalledWith("q-pay", true);
    await w.vm.showInvoiceDialog(by("q-b12"));
    expect(spies.b12).toHaveBeenCalledWith("offer", true);
    expect(wallet.store.checkOfferAndMintBolt12).toHaveBeenCalledWith(
      "offer",
      false,
      false
    );
    await w.vm.showInvoiceDialog(by("q-chain"));
    expect(start).toHaveBeenCalled();
    await w.vm.showInvoiceDialog(by("q-ocout"));
    expect(wallet.store.checkOutgoingInvoice).toHaveBeenCalledWith(
      "q-ocout",
      false
    );
    await w.vm.showInvoiceDialog(by("q-ocs"));
    expect(wallet.store.checkOnchainAndMint).toHaveBeenCalledWith(
      "oc-parent",
      false,
      false
    );
    await w.vm.showInvoiceDialog(by("q-oc"));
    expect(wallet.store.checkOnchainAndMint).toHaveBeenCalledWith(
      "q-oc",
      false,
      false
    );
    // A paid row only opens the details.
    await w.vm.showInvoiceDialog(by("q-sat"));
  });

  it("receives a pending token on a long press", async () => {
    const w = await mountTable();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const t = w.vm.unifiedTransactions[0];
    w.vm.startLongPress(t);
    vi.advanceTimersByTime(1000);
    expect(t.longPressActive).toBe(true);
    w.vm.endLongTap(t);
    expect(useReceiveTokensStore().showReceiveTokens).toBe(true);
    w.vm.startLongPress(t);
    w.vm.endLongPress(t);
    w.vm.startLongPress({ type: "lightning" });
    vi.useRealTimers();
  });

  it("fits as many rows as the screen holds", async () => {
    expect(rowsThatFit(300, 0, 56)).toBe(MIN_PAGE_SIZE);
    expect(rowsThatFit(940, 100, 56)).toBe(13);
    expect(rowsThatFit(940, 100, 0)).toBe(13);

    const h = vi.spyOn(window, "innerHeight", "get").mockReturnValue(300);
    const w = await mountTable();
    w.vm.fitPageSize();
    await settle();
    expect(w.vm.pageSize).toBe(MIN_PAGE_SIZE);
    w.vm.handlePageChange(3);
    await settle();

    // A taller screen shows more rows and keeps row 11 in view.
    h.mockReturnValue(1200);
    window.dispatchEvent(new Event("resize"));
    await settle();
    expect(w.vm.pageSize).toBeGreaterThan(MIN_PAGE_SIZE);
    expect(w.vm.currentPage).toBe(1);
    expect(w.findAll('[data-testid="history-row"]')).toHaveLength(12);

    // Same size again changes nothing.
    w.vm.currentPage = 1;
    w.vm.fitPageSize();
    expect(w.vm.currentPage).toBe(1);

    // Gone after unmount.
    const off = vi.spyOn(window, "removeEventListener");
    w.unmount();
    wrapper = null;
    expect(off).toHaveBeenCalledWith("resize", expect.any(Function));
  });
});
