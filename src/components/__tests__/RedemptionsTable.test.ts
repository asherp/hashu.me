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
vi.mock("src/stores/walletHashrate", () => ({ rememberPoolTih: remember }));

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
    expect(vm.workerOf(b)).toBe("me.b");
    expect(vm.pausedBy(a)).toBe("operator");
    expect(vm.pausedBy(b)).toBe("");
    expect(vm.progressText(a)).toMatch(/of .* delivered$/);
    expect(vm.progressText(b)).toMatch(/^starts in about .* · Started/);
    expect(w0.vm.pastPools(w0.vm.past[0])).toMatch(/two\.example.* and 1 more/);
    expect(w0.text()).toContain("Paused by the mine");
    expect(w0.text()).toContain("Waiting for a rig");
    expect(remember).toHaveBeenCalled();
    expect(vm.mintHost(MINT)).toBe("mine.example");
    expect(vm.mintHost("not a url")).toBe("not a url");
  });

  it("adds the energy delivered where the mine states it", async () => {
    wallet.store.invoiceHistory = [row("a", "pending")];
    http.get.mockResolvedValue({
      data: { state: "active", amount_tih: 4096, filled_tih: 1024 },
    });
    const w = active(await mountTable());
    const a = w.vm.entries[0];
    const p = {
      state: "active",
      amount_tih: 4096,
      filled_tih: 1024,
      delivered_efficiency: { j_per_th: 21.5, kwh: 0.12 },
    };
    w.vm.progress = { a: p };
    // Energy units off: no energy.
    expect(w.vm.energyText(p)).toBe("");
    useSettingsStore().hashuEnergyUnit = "Wh";
    expect(w.vm.energyText(p)).toBe("120 Wh at 21.5 J/TH");
    expect(w.vm.progressText(a)).toContain("delivered · 120 Wh at 21.5 J/TH");
    // A share from a rig with no stated figure: nothing guessed.
    expect(w.vm.energyText({ ...p, delivered_efficiency: null } as any)).toBe(
      ""
    );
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
    expect(w.vm.progressText(a)).toMatch(/^Started/);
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
    expect(w.vm.progressText(a)).toMatch(/about .* left$/);
    w.vm.progress = {
      a: { ...w.vm.progress.a, waiting_for_rig: true, start_in_s: 60 },
    };
    expect(w.vm.progressText(a)).toMatch(/delivered · starts in about/);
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
