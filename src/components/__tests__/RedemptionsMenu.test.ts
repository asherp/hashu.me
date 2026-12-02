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
import { createRouter, createMemoryHistory } from "vue-router";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { useUiStore } from "src/stores/ui";

const wallet = vi.hoisted(() => ({ store: null as any }));
vi.mock("src/stores/wallet", async () => {
  const { reactive } = await import("vue");
  wallet.store = reactive({ invoiceHistory: [] as any[] });
  return { useWalletStore: () => wallet.store };
});

const MINT = "https://mine.example";

/** A history row for redemption `quote` to `pool`. */
function row(
  quote: string,
  pool: string,
  status: "pending" | "paid",
  date: string,
  extra: any = {}
) {
  return {
    type: "hashrate",
    quote,
    mint: MINT,
    request: JSON.stringify({
      pool_url: pool,
      worker_name: `me.${quote}`,
      amount_tih: 4096,
      nonce: quote,
    }),
    amount: status === "paid" ? -3072 : -4096,
    status,
    date,
    ...extra,
  };
}

let RedemptionsMenu: any;
let MainLayout: any;
let router: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  RedemptionsMenu = (await import("../RedemptionsMenu.vue")).default;
  MainLayout = (await import("src/layouts/MainLayout.vue")).default;
});
beforeEach(async () => {
  localStorage.clear();
  wallet.store.invoiceHistory = [];
  const ui = useUiStore();
  ui.showMainMenu = false;
  ui.showRedeemPoolDialog = false;
  ui.redeemPoolQuote = "";
  ui.globalMutexLock = false;
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: { template: "<div />" } },
      { path: "/settings", component: { template: "<div />" } },
    ],
  });
  await router.push("/");
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

async function mount(c: any) {
  wrapper = await mountApp(c, { global: { plugins: [router] } });
  await settle(5);
  return wrapper;
}

describe("RedemptionsMenu", () => {
  it("says when there are no redemptions yet", async () => {
    const w = await mount(RedemptionsMenu);
    expect(w.find('[data-testid="menu-redemptions-empty"]').exists()).toBe(
      true
    );
    expect(w.find('[data-testid="menu-all-redemptions"]').exists()).toBe(false);
    expect(w.find('[data-testid="menu-settings"]').exists()).toBe(true);
  });

  it("groups redemptions by pool, open pools expanded first", async () => {
    wallet.store.invoiceHistory = [
      row(
        "a",
        "stratum+tcp://ocean.example:3334",
        "paid",
        "2026-12-01 09:00:00"
      ),
      row(
        "b",
        "stratum+ssl://public.example:4333",
        "paid",
        "2026-12-01 12:00:00"
      ),
      row(
        "c",
        "stratum+tcp://ocean.example:3334",
        "pending",
        "2026-11-30 08:00:00"
      ),
    ];
    const w = await mount(RedemptionsMenu);
    const pools = w.findAll('[data-testid="menu-pool"]');
    expect(pools.map((p) => p.text())).toEqual([
      expect.stringContaining("ocean.example:3334"),
      expect.stringContaining("public.example:4333"),
    ]);
    expect(pools[0].text()).toMatch(/1 active · .* sent/);
    expect(pools[1].text()).toMatch(/^public.*1 redemption · .* sent/);
    // The pool with an open redemption starts expanded.
    const rows = pools[0].findAll('[data-testid="menu-redemption"]');
    expect(rows.map((r) => r.text())).toEqual([
      expect.stringContaining("me.a"),
      expect.stringContaining("me.c"),
    ]);
    expect(rows[1].text()).toContain("Active");
    const vm = w.vm as any;
    expect(vm.amountOf(vm.pools[0].entries[0])).toBe(3072);
    expect(vm.amountOf(vm.pools[0].entries[1])).toBe(4096);
    expect(
      vm.poolCaption({ ...vm.pools[1], entries: [{}, {}], active: 0 })
    ).toMatch(/^2 redemptions · /);
  });

  it("opens a redemption's sheet and closes the menu", async () => {
    wallet.store.invoiceHistory = [
      row(
        "c",
        "stratum+tcp://ocean.example:3334",
        "pending",
        "2026-11-30 08:00:00"
      ),
    ];
    const ui = useUiStore();
    ui.showMainMenu = true;
    const w = await mount(RedemptionsMenu);
    await w.find('[data-testid="menu-redemption"]').trigger("click");
    expect(ui.redeemPoolQuote).toBe("c");
    expect(ui.showRedeemPoolDialog).toBe(true);
    expect(ui.showMainMenu).toBe(false);
  });

  it("opens the redeem form, all redemptions and settings", async () => {
    wallet.store.invoiceHistory = [
      row(
        "c",
        "stratum+tcp://ocean.example:3334",
        "pending",
        "2026-11-30 08:00:00"
      ),
    ];
    const ui = useUiStore();
    ui.redeemPoolQuote = "old";
    ui.tab = "history";
    ui.expandHistory = false;
    const w = await mount(RedemptionsMenu);

    ui.showMainMenu = true;
    await w.find('[data-testid="menu-redeem"]').trigger("click");
    expect(ui.redeemPoolQuote).toBe("");
    expect(ui.showRedeemPoolDialog).toBe(true);
    expect(ui.showMainMenu).toBe(false);

    ui.showMainMenu = true;
    await w.find('[data-testid="menu-all-redemptions"]').trigger("click");
    expect(ui.tab).toBe("redemptions");
    expect(ui.expandHistory).toBe(true);
    expect(ui.showMainMenu).toBe(false);

    ui.showMainMenu = true;
    await w.find('[data-testid="menu-settings"]').trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/settings");
    expect(ui.showMainMenu).toBe(false);
  });
});

describe("MainHeader", () => {
  it("opens the menu from the burger and settings from the gear", async () => {
    const ui = useUiStore();
    // The header only renders inside its layout.
    const w = await mount(MainLayout);
    await w.find('[data-testid="menu-button"]').trigger("click");
    expect(ui.showMainMenu).toBe(true);
    await w.find('[data-testid="menu-button"]').trigger("click");
    expect(ui.showMainMenu).toBe(false);
    expect(router.currentRoute.value.path).toBe("/");
    await w.find('[data-testid="settings-button"]').trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/settings");
  });
});

describe("MainLayout", () => {
  it("shows the redemptions menu in a drawer when opened", async () => {
    const ui = useUiStore();
    const w = await mount(MainLayout);
    ui.showMainMenu = true;
    await settle(5);
    expect(document.querySelector('[data-testid="main-menu"]')).not.toBeNull();
    expect(w.find('[data-testid="menu-button"]').exists()).toBe(true);
  });
});
