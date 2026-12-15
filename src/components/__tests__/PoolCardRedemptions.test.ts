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
  rememberBackup: async () => {},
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

let PoolCardRedemptions: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolCardRedemptions = (await import("../PoolCardRedemptions.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  http.get.mockReset();
  http.get.mockResolvedValue({
    data: { state: "active", amount_tih: 2048, filled_tih: 512 },
  });
  const store = usePoolAccountsStore();
  store.accounts = [];
  store.hiddenAuto = [];
  store.byId = {};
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

describe("open redemptions on pool cards", () => {
  const mountCard = async (props: Record<string, unknown>) => {
    wrapper = await mountApp(PoolCardRedemptions, { props });
    await settle(6);
    return wrapper;
  };
  const autoCard = (key: string) =>
    autoPoolCards(tihSentByPool(entries()), []).find((c) => c.key === key)!;

  it("shows an auto card's open redemptions with their share bars", async () => {
    const w = await mountCard({
      autoCard: autoCard("host:stratum.braiins.com"),
    });
    expect(w.vm.entries.map((e: any) => e.quote)).toEqual(["b"]);
    const rows = w.findAll('[data-testid="redemption-active"]');
    expect(rows).toHaveLength(1);
    expect(w.find('[data-testid="share-transfer"]').exists()).toBe(true);
    expect(w.text()).toMatch(/512 TiH of 2,048 TiH delivered/);
    // The card already names the pool: the row names the mine.
    expect(w.text()).toContain("mine.example");
    expect(w.text()).not.toContain("stratum.braiins.com");
  });

  it("opens the redemption's sheet when tapped", async () => {
    const w = await mountCard({ autoCard: autoCard("host:solo.ckpool.org") });
    expect(w.vm.entries.map((e: any) => e.quote)).toEqual(["ccc"]);
    await w.find('[data-testid="redemption-active"]').trigger("click");
    expect(useUiStore().redeemPoolQuote).toBe("ccc");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
  });

  it("shows a user card's open redemption, and nothing elsewhere", async () => {
    const a = usePoolAccountsStore().add({
      provider: "ocean",
      address: ADDR,
      worker: "hashu",
    }) as any;
    const w = await mountCard({ accountId: a.id });
    expect(w.vm.entries.map((e: any) => e.quote)).toEqual(["oo"]);
    w.unmount();
    wrapper = null;
    const none = await mountCard({ accountId: "gone" });
    expect(none.vm.entries).toEqual([]);
    expect(none.find('[data-testid="pool-card-redemptions"]').exists()).toBe(
      false
    );
  });
});
