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

let PoolMineSheet: any;
let PoolReceiveDialog: any;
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
  PoolMineSheet = (await import("../PoolMineSheet.vue")).default;
  PoolReceiveDialog = (await import("../PoolReceiveDialog.vue")).default;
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
  ui.showPoolMineSheet = false;
  ui.showPoolReceiveDialog = false;
});

const q = (id: string) =>
  document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

async function mount(
  c: any,
  flag: "showPoolMineSheet" | "showPoolReceiveDialog"
) {
  wrapper = await mountApp(c, {
    global: { mocks: { $router: { push } } },
  });
  useUiStore()[flag] = true;
  await settle(4);
  return wrapper;
}

describe("PoolMineSheet", () => {
  it("offers pointing a miner or redeeming hashes at the shown pool", async () => {
    usePoolAccountsStore().accounts = [
      { id: "pa_1", provider: "ocean", address: "bc1qme" },
    ] as any;
    const w = await mount(PoolMineSheet, "showPoolMineSheet");
    expect(document.body.textContent).toContain("Mine at OCEAN");
    expect(document.body.textContent).toContain(
      "Send hashes from a Hashu mine to OCEAN"
    );
    q("pool-mine-miner")!.click();
    await settle();
    expect(w.emitted("miner")).toHaveLength(1);
    expect(useUiStore().showPoolMineSheet).toBe(false);
    useUiStore().showPoolMineSheet = true;
    await settle(4);
    q("pool-mine-redeem")!.click();
    await settle();
    expect(w.emitted("redeem")).toHaveLength(1);
  });
});

describe("PoolReceiveDialog", () => {
  it("shows where the pool pays and opens its details", async () => {
    usePoolAccountsStore().accounts = [
      { id: "pa_1", provider: "ocean", address: "bc1qme" },
    ] as any;
    const w = await mount(PoolReceiveDialog, "showPoolReceiveDialog");
    expect(q("pool-receive-user")!.textContent!.trim()).toBe("bc1qme");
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
    expect(useUiStore().showPoolReceiveDialog).toBe(false);
  });

  it("says so when the card doesn't know the payout yet", async () => {
    usePoolAccountsStore().customPools = ["stratum+tcp://pool.example:3333"];
    await mount(PoolReceiveDialog, "showPoolReceiveDialog");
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
    const w = await mount(PoolReceiveDialog, "showPoolReceiveDialog");
    expect(w.vm.hashpoolMint).toBe(hashpool.url);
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
    useUiStore().showPoolReceiveDialog = false;
    await settle();
    useUiStore().showPoolReceiveDialog = true;
    await settle();
    expect(w.vm.collected).toBe("");
  });
});
