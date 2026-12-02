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
import { useEpochsStore } from "src/stores/epochs";
import { useHashpoolStore } from "src/stores/hashpool";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useTokensStore } from "src/stores/tokens";

vi.mock("src/stores/wallet", () => ({
  useWalletStore: () => ({ checkPendingTokens: vi.fn() }),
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

async function mountAt(url: string, unit = "sat") {
  const mints = useMintsStore();
  mints.mints = [mine, pool, cashu].map((m) => JSON.parse(JSON.stringify(m)));
  mints.activeMintUrl = url;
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

  it("lists sats then shares, newest epoch first, on a pool", async () => {
    const pools = useHashpoolStore();
    pools.describe = vi.fn(
      (_u: string, unit: string) => `Epoch ${unit.slice(-1)}`
    ) as any;
    pools.estimateMsat = vi.fn(() => 6000) as any;
    const w = await mountAt(POOL, "sat");
    expect(w.vm.balanceUnits).toEqual(["sat", SHARE2, SHARE1]);
    expect(w.vm.balancesOptions[1].label).toBe("Epoch 2");
    expect(w.vm.unitLabel("sat")).toBe("BTC");
    expect(w.vm.isShareUnit(SHARE1)).toBe(true);
    expect(w.vm.showSecondaryBalance(SHARE1)).toBe(true);
    expect(w.vm.secondaryBalanceValue(SHARE1)).toBe(6);
    expect(w.vm.formatSecondary(0, SHARE1)).toBe("Epoch 1");
    expect(w.vm.formatSecondary(6, SHARE1)).toMatch(/^Epoch 1 · ≈ /);
    useUiStore().hideBalance = true;
    expect(w.vm.formatSecondary(6, SHARE1)).toBe("Epoch 1 · ≈ ****");
    useUiStore().hideBalance = false;
    w.vm.setActiveUnit(SHARE1);
    expect(useMintsStore().activeUnit).toBe(SHARE1);
    expect(w.vm.toggleUnit()).toBeTruthy();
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
    expect(w.vm.secondaryBalanceValue("sat")).toBeCloseTo(1.1);
    expect(w.vm.secondaryBalanceValue("usd")).toBe(2500);
    expect(w.vm.formatSecondary(2500, "usd")).toBeTruthy();
    expect(w.vm.activeBalanceForUnit("usd")).toBe(250);
    expect(w.vm.balanceFontStyle("sat")).toEqual({});
    expect(w.vm.getBalance).toBeGreaterThanOrEqual(0);
    expect(w.vm.getTotalBalance).toBeDefined();
    expect(w.vm.getActiveBalance).toBeDefined();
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
    // One sats page, then shares; Send spends msat, which holds the sats.
    expect(w.vm.balanceUnits).toEqual(["sat", SHARE]);
    expect(w.vm.activePage).toBe("sat");
    expect(useMintsStore().activeUnit).toBe("msat");
    expect(w.vm.displayUnit("msat")).toBe("msat");
    expect(w.vm.unitLabel("msat")).toBe("BTC");
    expect(w.vm.totalBalanceForUnit("msat")).toBe(10_740);
    expect(w.vm.getActiveBalance).toBe(10_740);
    expect(w.vm.formatBalance(10_740, w.vm.displayUnit("msat"), true)).toBe(
      "10.74 sat"
    );
    // msat gets its fiat value like sat: 10.74 sat at $100k.
    expect(w.vm.showSecondaryBalance("msat")).toBe(true);
    expect(w.vm.secondaryBalanceValue("msat")).toBeCloseTo(0.010_74);
    expect(w.findAll(".balance-unit-dot").length).toBe(2);

    // Sats arrive and now hold more: the page moves to sat, total in msat.
    useProofsStore().proofs = [
      { id: "hm", amount: 10_740, secret: "a" },
      { id: "hs", amount: 20, secret: "b" },
    ] as any;
    await settle();
    expect(w.vm.balanceUnits).toEqual(["sat", SHARE]);
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(30_740);
    // Going to the shares page and back picks the unit holding more.
    w.vm.setActiveUnit(SHARE);
    expect(useMintsStore().activeUnit).toBe(SHARE);
    expect(w.vm.activePage).toBe(SHARE);
    w.vm.setActiveUnit("sat");
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.getActiveBalance).toBe(30_740);
    expect(w.vm.secondaryBalanceValue("sat")).toBeCloseTo(0.030_74);
  });

  it("opens on sat when the pool holds nothing", async () => {
    const w = await mountHashpool([], "msat");
    expect(w.vm.balanceUnits).toEqual(["sat", SHARE]);
    expect(useMintsStore().activeUnit).toBe("sat");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(0);
  });

  it("leaves a sat-only mint's page as it was", async () => {
    const w = await mountAt(CASHU, "sat");
    expect(w.vm.satsMerged).toBe(false);
    expect(w.vm.displayUnit("sat")).toBe("sat");
    expect(w.vm.totalBalanceForUnit("sat")).toBe(1100);
  });
});
