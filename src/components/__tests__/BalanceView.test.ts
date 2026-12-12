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
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";
import { useSettingsStore } from "src/stores/settings";
import { useEpochsStore } from "src/stores/epochs";
import { useHashpoolStore } from "src/stores/hashpool";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useTokensStore } from "src/stores/tokens";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { mintAccountKind } from "src/js/account-kind";

const walletState = vi.hoisted(() => ({ invoiceHistory: [] as any[] }));
vi.mock("src/stores/wallet", () => ({
  useWalletStore: () => ({
    checkPendingTokens: vi.fn(),
    invoiceHistory: walletState.invoiceHistory,
  }),
}));

const KEY = "02" + "ab".repeat(32);
const SHARE1 = `hash_${KEY}_1`;
const SHARE2 = `hash_${KEY}_2`;
const MINE = "https://mine.example";
const POOL = "https://pool.example";
const CASHU = "https://cashu.example";

const mine = {
  url: MINE,
  keys: [],
  keysets: [
    { id: "kt", unit: "tih", active: true },
    { id: "kold", unit: "thh", active: false },
  ],
  info: {
    nuts: {
      4: {
        methods: [
          { method: "bolt11", unit: "tih" },
          { method: "bolt11", unit: "thh" },
        ],
      },
      5: { methods: [{ method: "hashrate", unit: "tih" }] },
    },
  },
};
const pool = {
  url: POOL,
  keys: [],
  keysets: [
    { id: "ks1", unit: SHARE1, active: true },
    { id: "ks2", unit: SHARE2, active: true },
    { id: "km", unit: "sat", active: true },
  ],
  info: { nuts: { 4: { methods: [{ method: "ehash", unit: SHARE1 }] } } },
};
const cashu = {
  url: CASHU,
  keys: [],
  keysets: [
    { id: "kc", unit: "sat", active: true },
    { id: "ku", unit: "usd", active: true },
    { id: "ke", unit: "eur", active: true },
  ],
  info: {},
};

let BalanceView: any;
let wrapper: VueWrapper<any> | null = null;
const setTab = vi.fn();

beforeAll(async () => {
  await bootApp();
  BalanceView = (await import("../BalanceView.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  walletState.invoiceHistory = [];
  setTab.mockReset();
  const price = usePriceStore();
  price.fetchBitcoinPrice = vi.fn(async () => {}) as any;
  price.fetchHashuPrice = vi.fn(async () => {}) as any;
  useEpochsStore().refresh = vi.fn(async () => {}) as any;
  useHashpoolStore().refresh = vi.fn(async () => {}) as any;
  useHashpoolMinerStore().autoSync = vi.fn(async () => {}) as any;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function mountAt(url: string, unit = "sat", tab?: string) {
  const mints = useMintsStore();
  mints.mints = [mine, pool, cashu].map((m) => JSON.parse(JSON.stringify(m)));
  mints.activeMintUrl = url;
  // The tab the account is on, unless the test picks one.
  useUiStore().tab =
    tab ?? mintAccountKind(mints.mints.find((m) => m.url === url) as any);
  mints.activeUnit = unit;
  wrapper = await mountApp(BalanceView, { props: { setTab } });
  await settle();
  useProofsStore().proofs = [
    { id: "kt", amount: 4096, secret: "t" },
    { id: "ks1", amount: 12, secret: "s1" },
    { id: "ks2", amount: 3, secret: "s2" },
    { id: "km", amount: 100, secret: "m" },
    { id: "kc", amount: 1000, secret: "c" },
    { id: "ku", amount: 250, secret: "u" },
    { id: "ku", amount: 99, secret: "r", reserved: true },
  ] as any;
  await settle();
  return wrapper;
}

describe("BalanceView", () => {
  it("shows the future epoch picked on the mine's card, and goes back", async () => {
    const epochs = useEpochsStore();
    const now = Date.now() / 1000;
    epochs.indexes = {
      [MINE]: {
        index: {
          epoch: 470,
          ends_at: now + 3600,
          keysets: { kt: { epoch: 470, active: true, perpetual: false } },
          epochs: [{ epoch: 471, keyset_id: "kf", starts_at: now + 3600 }],
        },
        fetchedAt: Date.now(),
      },
    } as any;
    const w = await mountAt(MINE, "tih");
    const mints = useMintsStore();
    mints.mints[0].keysets.push({ id: "kf", unit: "tih", active: false });
    useProofsStore().proofs = [
      ...useProofsStore().proofs,
      { id: "kf", amount: 2048, secret: "f" },
    ] as any;
    await settle();
    expect(w.vm.totalBalanceForUnit("tih")).toBe(4096);
    expect(w.find('[data-testid="balance-epoch"]').exists()).toBe(false);
    epochs.select(MINE, 471);
    await settle();
    expect(w.vm.totalBalanceForUnit("tih")).toBe(2048);
    expect(w.vm.showTotal).toBe(false);
    expect(w.find('[data-testid="balance-epoch"]').text()).toContain(
      "Epoch 471"
    );
    // The mine's price for that epoch, once it says.
    const price = usePriceStore();
    price.hashuPrices = {
      [MINE]: { msatPerPih: 600_000, updated: Date.now() },
    } as any;
    await settle();
    expect(w.vm.msatPerPih).toBe(600_000);
    price.hashuEpochPrices = { [MINE]: { 470: 600_000, 471: 500_000 } };
    await settle();
    expect(w.vm.msatPerPih).toBe(500_000);
    w.vm.clearEpoch();
    await settle();
    expect(epochs.selection).toBe(null);
    expect(w.vm.msatPerPih).toBe(600_000);
    price.hashuEpochPrices = {};
    price.hashuPrices = {};
    expect(w.vm.totalBalanceForUnit("tih")).toBe(4096);
    // Picked on this mine, then another account becomes the wallet's.
    epochs.select(MINE, 471);
    mints.activeMintUrl = CASHU;
    await settle();
    expect(epochs.selection).toBe(null);
    epochs.indexes = {};
  });

  it("shows a Hashu mine's TiH balance and price", async () => {
    usePriceStore().hashuPrices = {
      [MINE]: { msatPerPih: 600_000, updated: Date.now() },
    } as any;
    const w = await mountAt(MINE, "tih");
    expect(w.vm.balanceUnits).toEqual(["tih"]);
    expect(w.vm.hasMultipleBalanceUnits).toBe(false);
    expect(w.vm.activeMintKind).toBe("mines");
    expect(w.vm.activeMintLabel).toBe("mine.example");
    expect(w.vm.totalBalanceForUnit("tih")).toBe(4096);
    expect(w.vm.showSecondaryBalance("tih")).toBe(true);
    expect(w.vm.secondaryBalanceValue("tih")).toBeGreaterThan(0);
    expect(w.vm.formatSecondary(2400, "tih")).toMatch(/^≈ /);
    expect(w.vm.hashprice).toBeTruthy();
    expect(w.vm.formatMsatPerPih()).toContain("600");
    expect(w.find('[data-testid="balance-hashprice"]').exists()).toBe(true);
    expect(useEpochsStore().refresh).toHaveBeenCalledWith(MINE);
    expect(useHashpoolMinerStore().autoSync).toHaveBeenCalledWith(MINE);

    useUiStore().hideBalance = false;
    w.vm.toggleHideBalance();
    expect(useUiStore().hideBalance).toBe(true);
    expect(w.vm.formatSecondary(2400, "tih")).toBe("≈ ****");
    await w.find('[data-testid="wallet-balance"]').trigger("click");
    expect(useUiStore().hideBalance).toBe(false);
  });

  it("shows the balance as energy where the mine states its J/TH", async () => {
    usePriceStore().hashuPrices = {
      [MINE]: { msatPerPih: 600_000, updated: Date.now() },
    } as any;
    const w = await mountAt(MINE, "tih");
    usePriceStore().hashuEfficiency = {};
    useSettingsStore().hashuEnergyUnit = "Wh";
    // No stated figure: no energy.
    expect(w.vm.energyText("tih")).toBe("");
    expect(w.vm.energyTooltip).toBe("");
    usePriceStore().hashuEfficiency = { [MINE]: { jPerTh: 20, watts: 500 } };
    await settle();
    // 4096 TiH at 20 J/TH ≈ 25 Wh
    expect(w.vm.energyText("tih")).toBe("≈ 25 Wh");
    expect(w.vm.energyTooltip).toContain("20 J/TH");
    expect(w.find('[data-testid="wallet-balance-energy"]').text()).toContain(
      "≈ 25 Wh"
    );
    expect(w.vm.energyText("sat")).toBe("");
    useUiStore().hideBalance = true;
    expect(w.vm.energyText("tih")).toBe("≈ ****");
    useUiStore().hideBalance = false;
    useSettingsStore().hashuEnergyUnit = "off";
    expect(w.vm.energyText("tih")).toBe("");
  });

  it("says when the mine is redeeming, and opens the redemption", async () => {
    const melt = (
      quote: string,
      mint: string,
      pool: string,
      status = "pending"
    ) => ({
      type: "hashrate",
      quote,
      mint,
      request: JSON.stringify({
        pool_url: pool,
        worker_name: "me.wallet",
        amount_tih: 4096,
        nonce: quote,
      }),
      amount: -4096,
      status,
      date: "2026-12-11T10:00:00Z",
    });
    const BRAIINS = "stratum+ssl://stratum.braiins.com:3443";
    walletState.invoiceHistory = [
      melt("a", `${MINE}/`, BRAIINS),
      melt("done", MINE, BRAIINS, "paid"),
      melt("other", CASHU, BRAIINS),
    ];
    useSettingsStore().hashuAutoScaleUnit = true;
    useUiStore().hideBalance = false;
    const w = await mountAt(MINE, "tih");
    expect(w.vm.activeRedemptions.map((r: any) => r.quote)).toEqual(["a"]);
    const chip = w.find('[data-testid="balance-redeeming-chip"]');
    expect(chip.text()).toBe("Redeeming 4 PiH at Braiins Pool");
    await chip.trigger("click");
    expect(useUiStore().redeemPoolQuote).toBe("a");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);

    // Two pools: summed, counted.
    walletState.invoiceHistory.push(
      melt("b", MINE, "stratum+tcp://mine.ocean.xyz:3334")
    );
    wrapper!.unmount();
    const w2 = await mountAt(MINE, "tih");
    expect(w2.vm.redeemingLabel).toBe("Redeeming 8 PiH at 2 pools");
    useUiStore().hideBalance = true;
    await settle();
    expect(w2.vm.redeemingLabel).toBe("Redeeming **** at 2 pools");
    useUiStore().hideBalance = false;

    w2.unmount();

    // Not on another account.
    const w3 = await mountAt(POOL, "sat");
    expect(w3.vm.activeRedemptions).toEqual([]);
    expect(w3.find('[data-testid="balance-redeeming"]').exists()).toBe(false);
    useUiStore().showRedeemPoolDialog = false;
    w3.vm.openRedemption();
    expect(useUiStore().showRedeemPoolDialog).toBe(false);
  });

  it("leaves Hashpool ehash out of a mint's balance pages", async () => {
    const w = await mountAt(POOL, "sat");
    expect(w.vm.balanceUnits).toEqual(["sat"]);
    expect(w.vm.unitLabel("sat")).toBe("BTC");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(100);
    // the cashu mint's sats too
    expect(w.vm.allAccountsBalance).toBe(1100);
    expect(w.find('[data-testid="balance-total"]').exists()).toBe(true);
  });

  it("converts sat and fiat balances with the bitcoin price", async () => {
    const price = usePriceStore();
    price.bitcoinPrice = 100_000;
    price.bitcoinPrices = { USD: 100_000, EUR: 90_000 } as any;
    const w = await mountAt(CASHU, "sat");
    expect(w.vm.balanceUnits).toEqual(["sat", "eur", "usd"]);
    expect(w.vm.activeMintKind).toBe("mints");
    expect(w.vm.totalBalanceForUnit("usd")).toBe(250);
    expect(w.vm.isFiatUnit("usd")).toBe(true);
    expect(w.vm.bitcoinPriceForUnit("eur")).toBe(90_000);
    expect(w.vm.priceDisplayUnit("usd")).toBe("usd");
    expect(w.vm.priceDisplayUnit("sat")).toBe(w.vm.bitcoinPriceCurrency);
    expect(w.vm.secondaryUnit("sat")).toBe(w.vm.bitcoinPriceCurrency);
    expect(w.vm.secondaryUnit("usd")).toBe("sat");
    expect(w.vm.showSecondaryBalance("sat")).toBe(true);
    // this mint's 1,000 sats only (the pool's 100 are on its own page)
    expect(w.vm.secondaryBalanceValue("sat")).toBeCloseTo(1);
    expect(w.vm.secondaryBalanceValue("usd")).toBe(2500);
    expect(w.vm.formatSecondary(2500, "usd")).toBeTruthy();
    expect(w.vm.balanceFontStyle("sat")).toEqual({});
    expect(w.vm.getBalance).toBeGreaterThanOrEqual(0);
    // the pool holds sats too: the line under says all accounts' total
    expect(w.vm.showTotal).toBe(true);
    w.vm.setActiveUnit("usd");
    await settle();
    // only this mint holds usd
    expect(w.vm.showTotal).toBe(false);
    expect(w.vm.allMintKeysets.length).toBe(8);

    price.bitcoinPrice = 0;
    price.bitcoinPrices = {} as any;
    expect(w.vm.secondaryBalanceValue("usd")).toBe(0);
    expect(w.vm.showSecondaryBalance("usd")).toBe(false);
  });

  it("follows the active mint and keeps a held unit", async () => {
    useTokensStore().historyTokens = [
      { status: "pending", unit: "sat", amount: -5 },
      { status: "paid", unit: "sat", amount: -7 },
    ] as any;
    const w = await mountAt(CASHU, "tih");
    // tih isn't held here, so the first unit is picked.
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.pendingBalance).toBe(5);
    useUiStore().tab = "mines";
    useMintsStore().activeMintUrl = MINE;
    await settle();
    expect(usePriceStore().fetchHashuPrice).toHaveBeenLastCalledWith(MINE);
    expect(useMintsStore().activeUnit).toBe("tih");
    expect(w.vm.balanceFontStyle("tih")).toBeDefined();
  });
});

describe("BalanceView sat and msat", () => {
  const HP = "https://hashpool.example";
  const SHARE = `hash_${KEY}_7`;
  const hashpool = {
    url: HP,
    keys: [],
    keysets: [
      { id: "hs", unit: "sat", active: true },
      { id: "hm", unit: "msat", active: true },
      { id: "he", unit: SHARE, active: true },
    ],
    info: {
      nuts: {
        4: {
          methods: [
            { method: "bolt11", unit: "sat" },
            { method: "bolt11", unit: "msat" },
            { method: "ehash", unit: SHARE },
          ],
        },
      },
    },
  };

  async function mountHashpool(proofs: any[], unit = "sat") {
    const mints = useMintsStore();
    mints.mints = [JSON.parse(JSON.stringify(hashpool))];
    mints.activeMintUrl = HP;
    mints.activeUnit = unit;
    useUiStore().tab = "mints";
    useHashpoolStore().describe = vi.fn(() => "Epoch 7") as any;
    useHashpoolStore().estimateMsat = vi.fn(() => 0) as any;
    useProofsStore().proofs = proofs as any;
    wrapper = await mountApp(BalanceView, { props: { setTab } });
    await settle();
    return wrapper;
  }

  it("shows a pool's sat and msat as one page, on the unit that holds them", async () => {
    usePriceStore().bitcoinPrice = 100_000;
    const w = await mountHashpool([{ id: "hm", amount: 10_740, secret: "a" }]);
    expect(w.vm.satsMerged).toBe(true);
    // One sats page (ehash is on the pool card); Send spends msat.
    expect(w.vm.balanceUnits).toEqual(["sat"]);
    expect(w.vm.activePage).toBe("sat");
    expect(useMintsStore().activeUnit).toBe("msat");
    expect(w.vm.displayUnit("msat")).toBe("msat");
    expect(w.vm.unitLabel("msat")).toBe("BTC");
    expect(w.vm.totalBalanceForUnit("msat")).toBe(10_740);
    expect(w.vm.formatBalance(10_740, w.vm.displayUnit("msat"), true)).toBe(
      "10.74 sat"
    );
    // msat gets its fiat value like sat: 10.74 sat at $100k.
    expect(w.vm.showSecondaryBalance("msat")).toBe(true);
    expect(w.vm.secondaryBalanceValue("msat")).toBeCloseTo(0.010_74);
    expect(w.findAll(".balance-unit-dot").length).toBe(1);

    // Sats arrive and now hold more: the page moves to sat, total in msat.
    useProofsStore().proofs = [
      { id: "hm", amount: 10_740, secret: "a" },
      { id: "hs", amount: 20, secret: "b" },
    ] as any;
    await settle();
    expect(w.vm.balanceUnits).toEqual(["sat"]);
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(30_740);
    expect(w.vm.allAccountsBalance).toBe(30_740);
    w.vm.setActiveUnit("sat");
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.secondaryBalanceValue("sat")).toBeCloseTo(0.030_74);
  });

  it("opens on sat when the pool holds nothing", async () => {
    const w = await mountHashpool([], "msat");
    expect(w.vm.balanceUnits).toEqual(["sat"]);
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(0);
  });

  it("leaves a sat-only mint's page as it was", async () => {
    const w = await mountAt(CASHU, "sat");
    expect(w.vm.satsMerged).toBe(false);
    expect(w.vm.displayUnit("sat")).toBe("sat");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(1000);
  });
});

describe("BalanceView on the Pools and empty tabs", () => {
  const ADDR = "bc1qvqkf8v4z6r5vxm4wqf4h0cs5ysqe4vjg6dnjrf";
  const amount = (w: any) =>
    w.find('[data-testid="pool-balance-amount"]').text();
  const label = (w: any) => w.find('[data-testid="pool-balance-label"]').text();

  it("says when a tab has no account", async () => {
    const mints = useMintsStore();
    mints.mints = [JSON.parse(JSON.stringify(mine))];
    mints.activeMintUrl = MINE;
    mints.activeUnit = "tih";
    useUiStore().tab = "mints";
    wrapper = await mountApp(BalanceView, { props: { setTab } });
    await settle();
    expect(wrapper.vm.kindMismatch).toBe(true);
    expect(wrapper.find('[data-testid="kind-balance-empty"]').text()).toContain(
      "No mints yet"
    );
    expect(wrapper.find('[data-testid="wallet-balance"]').exists()).toBe(false);
    expect(wrapper.vm.showTotal).toBe(false);
  });

  it("shows no pool when there are no pool cards", async () => {
    const mints = useMintsStore();
    mints.mints = [JSON.parse(JSON.stringify(mine))];
    mints.activeMintUrl = MINE;
    useUiStore().tab = "pools";
    const w = (wrapper = await mountApp(BalanceView, { props: { setTab } }));
    await settle();
    expect(w.vm.poolPages).toEqual([{ kind: "none" }]);
    expect(amount(w)).toBe("—");
    expect(label(w)).toBe("No pool cards yet");
    expect(w.findAll('[data-testid="pool-balance-dot"]')).toHaveLength(1);
    expect(w.vm.showTotal).toBe(false);
  });

  it("pages between what the pool owes and what it accepted", async () => {
    const store = usePoolAccountsStore();
    const ocean = store.add({ provider: "ocean", address: ADDR }) as any;
    store.byId = {
      [ocean.id]: { stats: { hashrate: 0, workers: [], balanceSats: 1234 } },
    } as any;
    store.selectedCard = `account:${ocean.id}`;
    const shown = store.shownCard as any;
    vi.spyOn(store, "shownCard", "get").mockReturnValue({
      ...shown,
      workers: [{ tih: 2048 }],
    });
    useUiStore().hideBalance = false;
    const w = await mountAt(MINE, "tih", "pools");
    expect(w.vm.poolPages.map((b: any) => b.kind)).toEqual([
      "pending-sats",
      "accepted",
    ]);
    expect(w.vm.shownPoolPage).toBe("pending-sats");
    expect(amount(w)).toContain("1,234");
    expect(label(w)).toBe("Pending at OCEAN");
    const dots = w.findAll('[data-testid="pool-balance-dot"]');
    expect(dots).toHaveLength(2);
    await dots[1].trigger("click");
    await settle(2);
    expect(w.vm.shownPoolPage).toBe("accepted");
    expect(w.find('[data-kind="accepted"]').exists()).toBe(true);
    expect(w.vm.poolAmount(w.vm.poolPages[1])).toMatch(/2,048|2 PiH/);
    expect(w.vm.poolLabel(w.vm.poolPages[1])).toBe(
      "Lifetime work accepted by OCEAN"
    );
    // a page the next card lacks falls back to its first
    w.vm.shownPoolPage = "unknown";
    expect(w.vm.shownPoolPage).toBe("pending-sats");
    // Braiins can't be read from a browser
    expect(w.vm.poolAmount({ kind: "unreadable", name: "Braiins Pool" })).toBe(
      "—"
    );
    expect(
      w.vm.poolLabel({ kind: "unreadable", name: "Braiins Pool" })
    ).toContain("Pending at Braiins Pool");
    useUiStore().hideBalance = true;
    expect(w.vm.poolAmount(w.vm.poolPages[0])).toBe("****");
  });

  it("shows a Hashpool card's unconverted ehash as pending", async () => {
    const hp = {
      url: "https://mint.hashpool.example",
      keys: [],
      keysets: [
        { id: "hx", unit: `hash_${KEY}_9`, active: true },
        { id: "hy", unit: "msat", active: true },
      ],
      info: { nuts: { 4: { methods: [{ method: "ehash", unit: "x" }] } } },
    };
    const mints = useMintsStore();
    mints.mints = [JSON.parse(JSON.stringify(mine)), hp];
    mints.activeMintUrl = MINE;
    mints.activeUnit = "tih";
    useUiStore().tab = "pools";
    useUiStore().hideBalance = false;
    useProofsStore().proofs = [{ id: "hx", amount: 7, secret: "e" }] as any;
    const store = usePoolAccountsStore();
    const card = {
      key: "auto:host:stratum.hashpool.example",
      auto: { name: "Hashpool", mintUrl: hp.url, provider: null },
      workers: [],
    };
    vi.spyOn(store, "shownCard", "get").mockReturnValue(card as any);
    useHashpoolStore().estimateMsat = vi.fn(() => 5000) as any;
    wrapper = await mountApp(BalanceView, { props: { setTab } });
    await settle();
    expect(wrapper.vm.poolPages.map((b: any) => b.kind)).toEqual([
      "pending-ehash",
    ]);
    expect(amount(wrapper)).toContain("7 ehash");
    expect(label(wrapper)).toMatch(/^Pending at Hashpool · ≈ /);
    useUiStore().hideBalance = true;
    await settle();
    expect(amount(wrapper)).toBe("****");
    expect(label(wrapper)).toBe("Pending at Hashpool · ≈ ****");
  });

  it("shows 0 ehash, not lifetime work, when nothing is held", async () => {
    const store = usePoolAccountsStore();
    const card = {
      key: "auto:host:stratum.hashpool.example",
      auto: {
        name: "Hashpool",
        mintUrl: "https://mint.hashpool.example",
        provider: null,
      },
      workers: [{ tih: 77600 }],
    };
    vi.spyOn(store, "shownCard", "get").mockReturnValue(card as any);
    useUiStore().hideBalance = false;
    const w = await mountAt(MINE, "tih", "pools");
    expect(w.vm.poolPages.map((b: any) => b.kind)).toEqual([
      "pending-ehash",
      "accepted",
    ]);
    expect(amount(w)).toBe("0 ehash");
    expect(label(w)).toBe("Pending at Hashpool");
  });

  it("labels accepted hashes as lifetime work, not as a balance", async () => {
    const store = usePoolAccountsStore();
    const card = {
      key: "auto:host:pool.example",
      auto: { name: "pool.example", provider: null },
      workers: [{ tih: 2048 }],
    };
    vi.spyOn(store, "shownCard", "get").mockReturnValue(card as any);
    useUiStore().hideBalance = false;
    const w = await mountAt(MINE, "tih", "pools");
    expect(w.vm.poolPages).toEqual([
      { kind: "unreported", name: "pool.example", reading: false },
      { kind: "accepted", name: "pool.example", tih: 2048 },
    ]);
    // on top: no number, since the pool reports none
    expect(amount(w)).toBe("—");
    expect(label(w)).toBe("Pending at pool.example · not reported");
    const lifetime = w.vm.poolPages[1];
    expect(w.vm.poolAmount(lifetime)).toMatch(/2,048|2 PiH/);
    expect(w.vm.poolLabel(lifetime)).toBe(
      "Lifetime work accepted by pool.example"
    );
    await w.findAll('[data-testid="pool-balance-dot"]')[1].trigger("click");
    await settle(2);
    expect(
      w
        .find('[data-kind="accepted"] [data-testid="pool-balance-amount"]')
        .classes()
    ).toContain("text-grey-6");
    // an account not read yet: plain "Pending at" while it loads
    expect(
      w.vm.poolLabel({ kind: "unreported", name: "OCEAN", reading: true })
    ).toBe("Pending at OCEAN");
  });
});
