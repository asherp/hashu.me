import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { VueWrapper } from "@vue/test-utils";
import { useSettingsStore } from "src/stores/settings";
import { usePriceStore } from "src/stores/price";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useUiStore } from "src/stores/ui";

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("axios", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, default: { ...actual.default, get: http.get } };
});

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", async () => {
  const { reactive } = await import("vue");
  wallet.store = reactive({
    invoiceHistory: [] as any[],
    checkOutgoingInvoice: async () => undefined as any,
  });
  return { useWalletStore: () => wallet.store };
});

const remember = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("src/stores/walletHashrate", () => ({
  rememberPoolTih: remember,
  rememberBackup: async () => {},
}));

const MINT = "https://mine.example";
const req = (worker: string, nonce: string) =>
  JSON.stringify({
    pool_url: "stratum+ssl://pool.example:3333",
    worker_name: worker,
    amount_tih: 4096,
    nonce,
  });

/** A history row for redemption `quote`. */
function row(quote: string, status: "pending" | "paid", extra: any = {}) {
  return {
    type: "hashrate",
    quote,
    mint: MINT,
    request: req(`me.${quote}`, quote),
    amount: status === "paid" ? -3072 : -4096,
    status,
    date: "2026-12-01T10:00:00Z",
    paidDate: status === "paid" ? "2026-12-01T11:00:00Z" : undefined,
    ...extra,
  };
}

let RedemptionsTable: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  RedemptionsTable = (await import("../RedemptionsTable.vue")).default;
});
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  wallet.store.invoiceHistory = [];
  wallet.store.checkOutgoingInvoice = vi.fn(async () => {});
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

/** The open-redemptions list inside the table. */
function active(w: VueWrapper<any>): VueWrapper<any> {
  return w.findComponent({ name: "ActiveRedemptions" }) as VueWrapper<any>;
}

async function mountTable() {
  wrapper = await mountApp(RedemptionsTable);
  await settle(5);
  return wrapper;
}

describe("RedemptionsTable", () => {
  it("says when there are none", async () => {
    const w = await mountTable();
    expect(w.find('[data-testid="redemptions-empty"]').exists()).toBe(true);
    expect(w.text()).toContain("No redemptions yet");
    expect(http.get).not.toHaveBeenCalled();
  });

  it("follows open redemptions and lists past ones", async () => {
    wallet.store.invoiceHistory = [
      row("a", "pending"),
      row("b", "pending"),
      row("c", "paid", {
        poolTih: [
          { pool_url: "stratum+ssl://one.example:1", worker_name: "x", tih: 1 },
          { pool_url: "stratum+ssl://two.example:1", worker_name: "x", tih: 2 },
        ],
      }),
    ];
    const progress: Record<string, any> = {
      a: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 1024,
        paused_by: "operator",
        pool_url: "stratum+ssl://new.example:1",
        worker_name: "me.new",
      },
      b: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 0,
        waiting_for_rig: true,
        start_in_s: 900,
        // On its backup: the row names the backup, not the main pool.
        pool_url: "stratum+tcp://main.example:1",
        worker_name: "me.b",
        serving_pool: 1,
        serving_pool_url: "stratum+ssl://backup.example:1",
        fallback_pools: [
          { pool_url: "stratum+ssl://backup.example:1", worker_name: "me.bk" },
        ],
      },
    };
    const w0 = await mountApp(RedemptionsTable);
    wrapper = w0;
    const vm = active(w0).vm;
    // Answer by quote: the list polls each open one through urlFor.
    http.get.mockImplementation(async (url: string) => {
      const quote = Object.keys(vm.urls).find((q) => vm.urls[q] === url);
      return { data: progress[quote!] };
    });
    await vm.poll();
    await settle();
    expect(w0.vm.active.map((e: any) => e.quote)).toEqual(["a", "b"]);
    expect(w0.vm.past.map((e: any) => e.quote)).toEqual(["c"]);
    const [a, b] = vm.entries;
    // Each polled redemption gets a share transfer bar; "a" is paused.
    const bars = w0.findAll('[data-testid="share-transfer"]');
    expect(bars).toHaveLength(2);
    expect(bars[0].classes()).toContain("share-transfer--paused");
    expect(bars[1].classes()).not.toContain("share-transfer--paused");
    expect(vm.poolOf(a)).toBe("stratum+ssl://new.example:1");
    expect(vm.workerOf(a)).toBe("me.new");
    expect(vm.poolOf(b)).toBe("stratum+ssl://backup.example:1");
    expect(vm.workerOf(b)).toBe("me.bk");
    expect(vm.pausedBy(a)).toBe("operator");
    expect(vm.pausedBy(b)).toBe("");
    expect(vm.progressText(a)).toMatch(/of .* delivered$/);
    expect(vm.progressText(b)).toMatch(/^Starts in [^·]*$/);
    expect(w0.vm.pastPools(w0.vm.past[0])).toMatch(/two\.example.* and 1 more/);
    expect(w0.text()).toContain("Paused by the mine");
    expect(w0.text()).not.toContain("Waiting for a rig");
    expect(remember).toHaveBeenCalled();
    expect(vm.mintHost(MINT)).toBe("mine.example");
    expect(vm.mintHost("not a url")).toBe("not a url");
  });

  it("shows delivered work as energy at the rigs that mined it", async () => {
    wallet.store.invoiceHistory = [row("a", "pending")];
    http.get.mockResolvedValue({
      data: { state: "active", amount_tih: 4096, filled_tih: 1024 },
    });
    const w = active(await mountTable());
    const a = w.vm.entries[0];
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "WH";
    settings.hashuAutoScaleUnit = false;
    usePriceStore().hashuEfficiency = { [MINT]: { jPerTh: 20, watts: 1 } };
    const p = {
      state: "active",
      amount_tih: 4096,
      filled_tih: 1024,
      delivered_efficiency: { j_per_th: 20, kwh: 0.0063 },
    };
    w.vm.progress = { a: p };
    expect(w.vm.mineJPerTh(a)).toBe(20);
    expect(w.vm.deliveredJPerTh(p)).toBe(20);
    // Same rigs: "x of y".
    expect(w.vm.progressText(a)).toMatch(/^6.255 Wh of 25.02 Wh delivered/);
    // Mined at other rigs than the mine's now: the work alone.
    w.vm.progress = {
      a: { ...p, delivered_efficiency: { j_per_th: 40 } },
    };
    expect(w.vm.progressText(a)).toMatch(/^12.51 Wh delivered/);
    // Not stated: hashes.
    w.vm.progress = { a: { ...p, delivered_efficiency: null } };
    expect(w.vm.progressText(a)).toMatch(/^1 PiH of 4 PiH delivered/);
    settings.hashuDisplayUnit = "TiH";
    settings.hashuAutoScaleUnit = true;
  });

  it("collects the change when delivery ends", async () => {
    wallet.store.invoiceHistory = [row("a", "pending")];
    http.get.mockResolvedValue({
      data: { state: "completed", amount_tih: 4096, filled_tih: 4096 },
    });
    wallet.store.checkOutgoingInvoice = vi.fn(async () => {
      throw new Error("not signed yet");
    });
    await mountTable();
    expect(wallet.store.checkOutgoingInvoice).toHaveBeenCalledWith("a", false);
  });

  it("shows time left, waiting and unavailable progress", async () => {
    wallet.store.invoiceHistory = [row("a", "pending")];
    http.get.mockRejectedValueOnce(new Error("404"));
    const w = active(await mountTable());
    const a = w.vm.entries[0];
    expect(w.vm.progressText(a)).toMatch(/^Progress isn't available/);

    w.vm.unavailable = {};
    w.vm.progress = { a: { state: "active", amount_tih: 4096, filled_tih: 0 } };
    expect(w.vm.progressText(a)).toMatch(/^Waiting for the first shares/);
    w.vm.progress = {
      a: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 0,
        waiting_for_rig: true,
      },
    };
    // No start time from the mine: the badge alone.
    expect(w.vm.progressText(a)).toBe("");
    await w.vm.$nextTick();
    expect(w.find('[data-testid="redemption-rig-wait"]').exists()).toBe(true);
    const now = Date.now();
    w.vm.progress = {
      a: {
        state: "active",
        amount_tih: 4096,
        filled_tih: 1024,
        now_ms: now,
        track: {
          opened_ms: now - 60_000,
          points: [
            [now - 60_000, 0],
            [now, 60 * 2 ** 40],
          ],
        },
      },
    };
    expect(w.vm.progressText(a)).toMatch(/delivered · \d+ min left$/);
    w.vm.progress = {
      a: { ...w.vm.progress.a, waiting_for_rig: true, start_in_s: 60 },
    };
    // Waiting in line: only when it starts, no badge.
    expect(w.vm.progressText(a)).toBe("Starts in 1 min");
    await w.vm.$nextTick();
    expect(w.find('[data-testid="redemption-rig-wait"]').exists()).toBe(false);
    w.vm.progress = {
      a: { ...w.vm.progress.a, finish_in_s: 1800 },
    };
    expect(w.vm.progressText(a)).toBe("Starts in 1 min");
    // Paused wins over waiting.
    w.vm.progress = {
      a: { ...w.vm.progress.a, paused_by: "redeemer" },
    };
    expect(w.vm.startsIn(a)).toBe("");
  });

  it("opens a redemption in the redeem sheet, and pages past ones", async () => {
    wallet.store.invoiceHistory = Array.from({ length: 12 }, (_, i) =>
      row(`p${i}`, "paid")
    );
    const w = await mountTable();
    expect(w.vm.shownPast).toHaveLength(10);
    w.vm.pastLimit += 10;
    expect(w.vm.shownPast).toHaveLength(12);
    expect(w.vm.pastPools(w.vm.past[0])).toMatch(/pool\.example/);
    w.vm.open(w.vm.past[0]);
    expect(useUiStore().redeemPoolQuote).toBe(w.vm.past[0].quote);
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
  });
});
