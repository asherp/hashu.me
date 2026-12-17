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
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";

let PoolActionSheet: any;
let PoolPayoutsDialog: any;
let PoolSwapDialog: any;
let wrapper: VueWrapper<any> | null = null;
let push: ReturnType<typeof vi.fn>;

const hashpool = {
  url: "https://hp.example",
  keys: [],
  keysets: [{ id: "h", unit: "hash_ab_1", active: true }],
  info: { nuts: { 4: { methods: [{ method: "ehash", unit: "hash_ab_1" }] } } },
};

beforeAll(async () => {
  await bootApp();
  PoolActionSheet = (await import("../PoolActionSheet.vue")).default;
  PoolPayoutsDialog = (await import("../PoolPayoutsDialog.vue")).default;
  PoolSwapDialog = (await import("../PoolSwapDialog.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  push = vi.fn();
  useMintsStore().mints = [];
  const pools = usePoolAccountsStore();
  pools.accounts = [];
  pools.customPools = [];
  pools.hiddenAuto = [];
  pools.selectedCard = "";
  const miner = useHashpoolMinerStore();
  miner.error = "";
  miner.busy = false;
  miner.lastCollect = null;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  const ui = useUiStore();
  ui.showPoolPayoutsDialog = false;
  ui.showPoolSwapDialog = false;
});

const q = (id: string) =>
  document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

async function mount(
  c: any,
  flag: "showPoolPayoutsDialog" | "showPoolSwapDialog"
) {
  wrapper = await mountApp(c, {
    global: { mocks: { $router: { push } } },
  });
  useUiStore()[flag] = true;
  await settle(4);
  return wrapper;
}

describe("PoolActionSheet", () => {
  it("lists the rows, emits the one picked and closes", async () => {
    const rows = [
      {
        id: "miner",
        label: "Point a miner here",
        caption: "c",
        icon: "mining",
      },
      { id: "redeem", label: "Redeem hashes here", icon: "hashes" },
      { id: "payouts", label: "Payouts", icon: "payouts" },
      { id: "sync", label: "Sync shares", icon: "sync" },
    ];
    wrapper = await mountApp(PoolActionSheet, {
      props: { modelValue: true, title: "Receive at OCEAN", rows, testid: "s" },
    });
    await settle(4);
    expect(document.body.textContent).toContain("Receive at OCEAN");
    expect(q("s-sync")!.querySelector("svg")).not.toBeNull();
    q("s-redeem")!.click();
    await settle();
    expect(wrapper.emitted("pick")).toEqual([["redeem"]]);
    expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);
  });

  it("says why when there is nothing to pick", async () => {
    wrapper = await mountApp(PoolActionSheet, {
      props: {
        modelValue: true,
        title: "Send from OCEAN",
        rows: [],
        empty: "Nothing to send",
        testid: "s",
      },
    });
    await settle(4);
    expect(q("s-empty")!.textContent).toContain("Nothing to send");
  });
});

describe("PoolSwapDialog", () => {
  beforeEach(async () => {
    const { useHashpoolStore } = await import("src/stores/hashpool");
    useHashpoolStore().refresh = vi.fn(async () => undefined) as any;
  });
  it("shows the Hashpool card's shares and says when no mine takes them", async () => {
    useMintsStore().mints = [JSON.parse(JSON.stringify(hashpool))] as any;
    const { usePriceStore } = await import("src/stores/price");
    usePriceStore().hashuEhashMints = {};
    const w = await mount(PoolSwapDialog, "showPoolSwapDialog");
    expect(w.vm.mintUrl).toBe(hashpool.url);
    expect(q("pool-swap-no-mine")).not.toBeNull();
    expect(q("hashpool-shares")).not.toBeNull();
    usePriceStore().hashuEhashMints = {
      "https://mine.example": [hashpool.url],
    };
    await settle();
    expect(w.vm.mines).toEqual(["https://mine.example"]);
    expect(q("pool-swap-no-mine")).toBeNull();
  });

  it("has nothing to swap without a Hashpool card", async () => {
    const w = await mount(PoolSwapDialog, "showPoolSwapDialog");
    expect(w.vm.mintUrl).toBe("");
    expect(w.vm.mines).toEqual([]);
  });
});

describe("PoolPayoutsDialog", () => {
  it("shows where the pool pays and opens its details", async () => {
    usePoolAccountsStore().accounts = [
      { id: "pa_1", provider: "ocean", address: "bc1qme" },
    ] as any;
    const w = await mount(PoolPayoutsDialog, "showPoolPayoutsDialog");
    expect(q("pool-receive-user")!.textContent!.trim()).toBe("bc1qme");
    expect(document.body.textContent).toContain("Payouts from OCEAN");
    const copy = vi.spyOn(w.vm, "copyText").mockImplementation(() => {});
    (
      document.querySelector(
        '[data-testid="pool-receive-dialog"] .q-btn[aria-label^="Copy"]'
      ) as HTMLElement
    ).click();
    expect(copy).toHaveBeenCalledWith("bc1qme");
    q("pool-receive-details")!.click();
    await settle();
    expect(push).toHaveBeenCalledWith({
      path: "/pooldetails",
      query: { id: "pa_1" },
    });
    expect(useUiStore().showPoolPayoutsDialog).toBe(false);
  });

  it("says so when the card doesn't know the payout yet", async () => {
    usePoolAccountsStore().customPools = ["stratum+tcp://pool.example:3333"];
    await mount(PoolPayoutsDialog, "showPoolPayoutsDialog");
    expect(q("pool-receive-no-user")).not.toBeNull();
    expect(q("pool-receive-details")).not.toBeNull();
  });

  it("collects Hashpool ehash and reports what came in", async () => {
    useMintsStore().mints = [JSON.parse(JSON.stringify(hashpool))] as any;
    const miner = useHashpoolMinerStore();
    const results = [
      { minted: 64, quotes: 1, failed: 0 },
      { minted: 0, quotes: 0, failed: 0 },
    ];
    miner.sync = vi.fn(async () => {
      miner.lastCollect = results.shift() as any;
    }) as any;
    const w = await mount(PoolPayoutsDialog, "showPoolPayoutsDialog");
    expect(w.vm.hashpoolMint).toBe(hashpool.url);
    expect(document.body.textContent).toContain("Sync Hashpool shares");
    await w.vm.collect();
    expect(miner.sync).toHaveBeenCalledWith(hashpool.url);
    expect(w.vm.collected).toContain("Collected");
    await w.vm.collect();
    expect(w.vm.collected).toBe("No new ehash yet.");
    // A failed collect shows the error, not a result.
    miner.sync = vi.fn(async () => {
      miner.error = "offline";
    }) as any;
    w.vm.collected = "";
    await w.vm.collect();
    expect(w.vm.collected).toBe("");
    await settle();
    expect(q("pool-receive-error")!.textContent).toContain("offline");
    // Reopening clears the last result.
    w.vm.collected = "x";
    useUiStore().showPoolPayoutsDialog = false;
    await settle();
    useUiStore().showPoolPayoutsDialog = true;
    await settle();
    expect(w.vm.collected).toBe("");
  });
});
