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
let AccountingPage: any;
let MainLayout: any;
let router: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  RedemptionsMenu = (await import("../RedemptionsMenu.vue")).default;
  MainLayout = (await import("src/layouts/MainLayout.vue")).default;
  AccountingPage = (await import("src/pages/AccountingPage.vue")).default;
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
      { path: "/accounting", component: { template: "<div />" } },
      { path: "/settings/units", component: { template: "<div />" } },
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
  it("has no Sent to pools section any more", async () => {
    wallet.store.invoiceHistory = [
      row("a", "stratum+tcp://ocean.example:3334", "paid", "2026-12-01"),
    ];
    const w = await mount(RedemptionsMenu);
    expect(w.text()).not.toContain("Sent to pools");
    expect(w.find('[data-testid="menu-export"]').text()).toContain("Backup");
    expect(w.find('[data-testid="accounting-pool"]').exists()).toBe(false);
    expect(w.find('[data-testid="menu-settings"]').exists()).toBe(true);
  });

  it("opens settings and closes the menu", async () => {
    const ui = useUiStore();
    ui.showMainMenu = true;
    const w = await mount(RedemptionsMenu);
    await w.find('[data-testid="menu-settings"]').trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/settings");
    expect(ui.showMainMenu).toBe(false);
  });

  it("opens Accounting and closes the menu", async () => {
    const ui = useUiStore();
    ui.showMainMenu = true;
    const w = await mount(RedemptionsMenu);
    await w.find('[data-testid="menu-accounting"]').trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/accounting");
    expect(ui.showMainMenu).toBe(false);
  });
});

describe("RedemptionsMenu Units", () => {
  it("opens Units and closes the menu", async () => {
    const ui = useUiStore();
    ui.showMainMenu = true;
    const w = await mount(RedemptionsMenu);
    await w.find('[data-testid="menu-units"]').trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/settings/units");
    expect(ui.showMainMenu).toBe(false);
  });

  it("MainLayout opens the menu on a left-edge swipe", async () => {
    const ui = useUiStore();
    await mount(MainLayout);
    const fire = (type: string, x: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true }) as any;
      e.touches = [{ clientX: x, clientY: 200 }];
      document.body.dispatchEvent(e);
    };
    fire("touchstart", 30);
    fire("touchmove", 40);
    fire("touchmove", 120);
    expect(ui.showMainMenu).toBe(true);
  });
});

describe("Accounting sent to pools", () => {
  it("says when there are no redemptions yet", async () => {
    const w = await mount(AccountingPage);
    expect(w.text()).toContain("Sent to pools");
    expect(w.find('[data-testid="accounting-sent-empty"]').exists()).toBe(true);
  });

  it("shows TiH sent to each pool, open pools first", async () => {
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
    const w = await mount(AccountingPage);
    const pools = w.findAll('[data-testid="accounting-pool"]');
    expect(pools.map((p) => p.text())).toEqual([
      expect.stringContaining("ocean.example"),
      expect.stringContaining("public.example"),
    ]);
    expect(pools[0].text()).toMatch(/2 redemptions · 1 active/);
    expect(pools[0].text()).toMatch(/3,072 TiH/);
    expect(pools[1].text()).toMatch(/1 redemption3,072/);
    const vm = w.vm as any;
    expect(vm.poolCaption({ ...vm.pools[0], entries: [{}], active: 1 })).toBe(
      "1 redemption · 1 active"
    );
  });
});

describe("RedemptionsMenu backup age", () => {
  it("says never backed up with a red dot, then counts days since the last backup", async () => {
    const storage = (await import("src/stores/storage")).useStorageStore();
    storage.lastWalletBackup = 0;
    const w = await mount(RedemptionsMenu);
    const age = () => w.find('[data-testid="menu-backup-age"]').text();
    const dot = () => w.find('[data-testid="menu-backup-stale"]').exists();
    expect(age()).toBe("Wallet never backed up");
    expect(dot()).toBe(true);
    const day = 86_400_000;
    storage.lastWalletBackup = Date.now() - 1000;
    await settle();
    expect(age()).toBe("Wallet backed up today");
    expect(dot()).toBe(false);
    storage.lastWalletBackup = Date.now() - 1 * day - 1000;
    await settle();
    expect(age()).toBe("Wallet backed up 1 day ago");
    storage.lastWalletBackup = Date.now() - 6 * day - 1000;
    await settle();
    expect(age()).toBe("Wallet backed up 6 days ago");
    expect(dot()).toBe(false);
    storage.lastWalletBackup = Date.now() - 7 * day - 1000;
    await settle();
    expect(age()).toBe("Wallet backed up 7 days ago");
    expect(dot()).toBe(true);
    // Opening the menu re-reads the clock.
    const ui = useUiStore();
    ui.showMainMenu = true;
    await settle();
    expect((w.vm as any).now).toBeGreaterThan(0);
    storage.lastWalletBackup = 0;
  });
});

describe("RedemptionsMenu lists", () => {
  it("lists Redemptions above History", async () => {
    const w = await mount(RedemptionsMenu);
    const keys = w
      .findAll('[data-testid^="menu-"]')
      .map((e) => e.attributes("data-testid"))
      .filter((k) => k === "menu-history" || k === "menu-redemptions");
    expect(keys).toEqual(["menu-redemptions", "menu-history"]);
  });

  it("opens History and Redemptions over the wallet, from any page", async () => {
    const ui = useUiStore();
    ui.listSheet = "";
    ui.showMainMenu = true;
    await router.push("/settings");
    const w = await mount(RedemptionsMenu);
    await w.find('[data-testid="menu-history"]').trigger("click");
    await settle();
    expect(ui.listSheet).toBe("history");
    expect(ui.showMainMenu).toBe(false);
    expect(router.currentRoute.value.path).toBe("/");
    expect(router.currentRoute.value.query.list).toBe("history");
    await w.find('[data-testid="menu-redemptions"]').trigger("click");
    await settle();
    expect(ui.listSheet).toBe("redemptions");
    expect(router.currentRoute.value.query.list).toBe("redemptions");
    ui.listSheet = "";
  });
});

describe("MainHeader", () => {
  it("exports every share, and the wallet backup", async () => {
    const shares = (
      await import("src/stores/redemptionShares")
    ).useRedemptionSharesStore();
    const storage = (await import("src/stores/storage")).useStorageStore();
    const all = vi.spyOn(shares, "exportAllJson").mockResolvedValue("{}");
    const backup = vi
      .spyOn(storage, "exportWalletState")
      .mockResolvedValue(undefined as any);
    const dl = await import("src/js/download");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    Object.assign(window.URL, {
      createObjectURL: vi.fn(() => "blob:x"),
      revokeObjectURL: vi.fn(),
    });
    const w = await mount(RedemptionsMenu);
    await w.find('[data-testid="menu-export"] .q-item').trigger("click");
    await settle();
    await w.find('[data-testid="menu-export-shares"]').trigger("click");
    await settle();
    expect(all).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    await w.find('[data-testid="menu-export-wallet"]').trigger("click");
    await settle();
    expect(backup).toHaveBeenCalled();
    expect(dl.downloadText).toBeTypeOf("function");
  });

  it("opens the menu from the burger, with no settings gear", async () => {
    const ui = useUiStore();
    // The header only renders inside its layout.
    const w = await mount(MainLayout);
    await w.find('[data-testid="menu-button"]').trigger("click");
    expect(ui.showMainMenu).toBe(true);
    await w.find('[data-testid="menu-button"]').trigger("click");
    expect(ui.showMainMenu).toBe(false);
    // Settings is in the menu only.
    expect(w.find('[data-testid="settings-button"]').exists()).toBe(false);
  });

  it("refreshes after a countdown from the button or a pull, and cancels", async () => {
    const ui = useUiStore();
    ui.reloadCountdown = 0;
    ui.globalMutexLock = false;
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload, host: "x" });
    const w = await mount(MainLayout);
    vi.useFakeTimers();
    try {
      // The refresh button counts down, and a second tap cancels.
      await w.find('[data-testid="refresh-button"]').trigger("click");
      expect(ui.reloadCountdown).toBe(3);
      await w.vm.$nextTick();
      expect(w.find('[data-testid="reload-countdown"]').exists()).toBe(true);
      await w.find('[data-testid="refresh-button"]').trigger("click");
      expect(ui.reloadCountdown).toBe(0);
      expect(ui.globalMutexLock).toBe(false);
      // Pulling down starts the same countdown, never cancels it.
      const done = vi.fn();
      (w.vm as any).$.setupState.pullRefresh(done);
      expect(done).toHaveBeenCalled();
      expect(ui.reloadCountdown).toBe(3);
      (w.vm as any).$.setupState.pullRefresh(done);
      expect(ui.reloadCountdown).toBe(3);
      vi.advanceTimersByTime(3000);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(ui.reloadCountdown).toBe(0);
      expect(ui.globalMutexLock).toBe(false);
      // Nothing starts while something else holds the lock, and the pull
      // stays enabled (toggling its disable would remount the page and
      // reset open sheets, like the redeem sheet mid-redemption).
      const page = w.find('[data-testid="pull-to-refresh"]').element;
      ui.globalMutexLock = true;
      await w.vm.$nextTick();
      expect(w.find('[data-testid="pull-to-refresh"]').element).toBe(page);
      (w.vm as any).$.setupState.pullRefresh(done);
      ui.reloadApp();
      expect(ui.reloadCountdown).toBe(0);
      ui.globalMutexLock = false;
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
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
