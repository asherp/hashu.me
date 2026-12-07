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
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useUiStore } from "src/stores/ui";
import { redemptionEntries } from "src/js/hashu-redeem";
import {
  autoPoolCards,
  poolCardForRedemption,
  redemptionPoolRow,
  tihSentByPool,
} from "src/js/pool-accounts";

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("axios", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, default: { ...actual.default, get: http.get } };
});

const wallet = vi.hoisted(() => ({
  invoiceHistory: [] as any[],
  checkOutgoingInvoice: async () => undefined as any,
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));
vi.mock("src/stores/walletHashrate", () => ({
  rememberPoolTih: async () => {},
}));

const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
const OCEAN = "stratum+tcp://mine.ocean.xyz:3334";
const CK = "stratum+tcp://solo.ckpool.org:3333";
const BRAIINS = "stratum+ssl://stratum.braiins.com:3443";

function redemption(
  quote: string,
  poolUrl: string,
  worker: string,
  status: "pending" | "paid",
  extra: Record<string, unknown> = {}
) {
  return {
    quote,
    type: "hashrate",
    mint: "https://mine.example",
    request: JSON.stringify({
      amount_tih: 2048,
      pool_url: poolUrl,
      worker_name: worker,
      nonce: quote,
    }),
    amount: status === "paid" ? -1500 : -2048,
    status,
    date: `2026-12-06 1${quote.length}:00:00`,
    ...extra,
  };
}

const entries = () => redemptionEntries(wallet.invoiceHistory);
/** The open redemptions Braiins, OCEAN and ckpool, in that order. */
const open3 = () => {
  const byQuote = new Map(entries().map((e) => [e.quote, e]));
  return ["b", "oo", "ccc"].map((q) => byQuote.get(q)!);
};

let PoolDetailsPage: any;
let RedemptionsTable: any;
let push: ReturnType<typeof vi.fn>;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolDetailsPage = (await import("src/pages/PoolDetailsPage.vue")).default;
  RedemptionsTable = (await import("../RedemptionsTable.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  http.get.mockReset();
  http.get.mockResolvedValue({
    data: { state: "active", amount_tih: 2048, filled_tih: 512 },
  });
  push = vi.fn();
  const store = usePoolAccountsStore();
  store.accounts = [];
  store.hiddenAuto = [];
  store.byId = {};
  useUiStore().listSheet = "";
  useUiStore().showRedeemPoolDialog = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("no", { status: 500 }))
  );
  // Open: Braiins (a pool card covers it once it has sent hashes), OCEAN
  // with nothing sent yet, and ckpool (an earlier finished one made its
  // auto card).
  wallet.invoiceHistory = [
    redemption("b", BRAIINS, "asherp.wallet", "pending", {
      poolTih: [{ pool_url: BRAIINS, worker_name: "asherp.wallet", tih: 1408 }],
    }),
    redemption("oo", OCEAN, `${ADDR}.hashu`, "pending"),
    redemption("ccc", CK, `${ADDR}.solo`, "pending"),
    redemption("cccc", CK, `${ADDR}.solo`, "paid"),
  ];
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

async function mountDetails(query: Record<string, string>) {
  wrapper = await mountApp(PoolDetailsPage, {
    global: { mocks: { $route: { query }, $router: { push } } },
  });
  await settle(6);
  return wrapper;
}

describe("which pool card shows an open redemption", () => {
  it("uses the last pool the mine reported, else the requested one", () => {
    const [b, , c] = open3();
    expect(redemptionPoolRow(b)).toMatchObject({
      host: "stratum.braiins.com",
      workerName: "asherp.wallet",
      active: true,
    });
    const moved = {
      ...b,
      poolTih: [
        ...b.poolTih,
        { pool_url: OCEAN, worker_name: `${ADDR}.x`, tih: 0 },
      ],
    };
    expect(redemptionPoolRow(moved).host).toBe("mine.ocean.xyz");
    expect(redemptionPoolRow(c).poolUrl).toBe(CK);
  });

  it("prefers a card the user added, then an auto card, else none", () => {
    const all = entries();
    const [b, o, c] = open3();
    const auto = autoPoolCards(tihSentByPool(all), []);
    expect(poolCardForRedemption(b, [], auto)).toEqual({
      auto: "host:stratum.braiins.com",
    });
    expect(poolCardForRedemption(c, [], auto)).toEqual({
      auto: "host:solo.ckpool.org",
    });
    // Nothing sent to OCEAN yet and no OCEAN card: no card shows it.
    expect(poolCardForRedemption(o, [], auto)).toBeNull();
    const ocean = { id: "o1", provider: "ocean" as const, address: ADDR };
    expect(poolCardForRedemption(o, [ocean], auto)).toEqual({ id: "o1" });
    // A Braiins card for another account doesn't take it.
    const other = { id: "b1", provider: "braiins" as const, token: "t" };
    expect(poolCardForRedemption(b, [other], auto, { b1: "someone" })).toEqual({
      auto: "host:stratum.braiins.com",
    });
    expect(poolCardForRedemption(b, [other], auto, { b1: "asherp" })).toEqual({
      id: "b1",
    });
  });
});

describe("open redemptions on a pool's details", () => {
  it("shows the auto card's open redemptions with their share bars", async () => {
    const w = await mountDetails({ auto: "host:stratum.braiins.com" });
    expect(w.vm.activeHere.map((e: any) => e.quote)).toEqual(["b"]);
    const rows = w.findAll('[data-testid="redemption-active"]');
    expect(rows).toHaveLength(1);
    expect(w.text()).toContain("Redeeming now");
    expect(w.find('[data-testid="share-transfer"]').exists()).toBe(true);
    expect(w.text()).toMatch(/512 TiH of 2,048 TiH delivered/);
  });

  it("opens the redemption's sheet when tapped", async () => {
    const w = await mountDetails({ auto: "host:solo.ckpool.org" });
    expect(w.vm.activeHere.map((e: any) => e.quote)).toEqual(["ccc"]);
    await w.find('[data-testid="redemption-active"]').trigger("click");
    expect(useUiStore().redeemPoolQuote).toBe("ccc");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
  });

  it("shows a user card's open redemption, and none elsewhere", async () => {
    const a = usePoolAccountsStore().add({
      provider: "ocean",
      address: ADDR,
      worker: "hashu",
    }) as any;
    const w = await mountDetails({ id: a.id });
    expect(w.vm.activeHere.map((e: any) => e.quote)).toEqual(["oo"]);
    w.unmount();
    wrapper = null;
    const none = await mountDetails({ id: "gone" });
    expect(none.vm.activeHere).toEqual([]);
    expect(none.find('[data-testid="pool-details-active"]').exists()).toBe(
      false
    );
  });
});

describe("Redemptions list", () => {
  it("links open redemptions to their pool card and keeps the rest", async () => {
    wrapper = await mountApp(RedemptionsTable, {
      global: { mocks: { $router: { push } } },
    });
    await settle(5);
    const w = wrapper;
    expect(w.vm.unplaced.map((e: any) => e.quote)).toEqual(["oo"]);
    expect(w.vm.onCards.map((e: any) => e.quote).sort()).toEqual(["b", "ccc"]);
    const links = w.findAll('[data-testid="redemptions-on-card"]');
    expect(links).toHaveLength(2);
    expect(w.text()).toContain("1 open on your Braiins Pool card");
    expect(w.text()).toContain("1 open on your solo.ckpool.org card");
    expect(w.text().match(/Active/g)).toHaveLength(1);
    const braiins = links.find((l) => l.text().includes("Braiins"))!;
    await braiins.trigger("click");
    expect(push).toHaveBeenCalledWith({
      path: "/pooldetails",
      query: { auto: "host:stratum.braiins.com" },
    });
  });

  it("names a user card and counts several redemptions on it", async () => {
    wallet.invoiceHistory = [
      redemption("o1", OCEAN, `${ADDR}.hashu`, "pending"),
      redemption("o22", OCEAN, `${ADDR}.hashu`, "pending"),
    ];
    const a = usePoolAccountsStore().add({
      provider: "ocean",
      address: ADDR,
    }) as any;
    wrapper = await mountApp(RedemptionsTable, {
      global: { mocks: { $router: { push } } },
    });
    await settle(5);
    expect(wrapper.vm.unplaced).toEqual([]);
    expect(wrapper.vm.cardLinks).toEqual([
      expect.objectContaining({ n: 2, name: "OCEAN", query: { id: a.id } }),
    ]);
    // The section still says Active with only links in it.
    expect(wrapper.text()).toContain("Active");
    expect(wrapper.text()).toContain("2 open on your OCEAN card");
  });
});
