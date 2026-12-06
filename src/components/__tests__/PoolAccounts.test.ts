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
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";

const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
const ZPUB =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const RIGLY_PRE = "3Gk1GfP3bHA6M2ZzK5mHdqbWN1iNsqAenH";
const OCEAN = "stratum+tcp://mine.ocean.xyz:3334";

// Two redemptions to OCEAN: one reported per pool, one finished unreported.
const wallet = vi.hoisted(() => ({ invoiceHistory: [] as any[] }));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));

function redemption(quote: string, extra: Record<string, unknown>) {
  const request = JSON.stringify({
    amount_tih: 2048,
    pool_url: OCEAN,
    worker_name: `${ADDR}.hashu`,
  });
  return {
    quote,
    type: "hashrate",
    request,
    amount: -1024,
    status: "paid",
    date: "2026-12-01 10:00:00",
    ...extra,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

function oceanFetch() {
  return vi.fn(async (url: string) => {
    if (url.includes("/user_hashrate_full/"))
      return json({
        result: { workers: { hashu: [{ hashrate_300s: "1500000000000" }] } },
      });
    if (url.includes("/user_hashrate/"))
      return json({
        result: {
          hashrate_300s: "2000000000000",
          lastest_share_ts: String(Math.floor(Date.now() / 1000) - 30),
        },
      });
    if (url.includes("/earnpay/"))
      return json({ result: { earnings: [{ satoshis_net_earned: 42 }] } });
    if (url.includes(`/statsnap/${ADDR}.hashu`))
      return json({ result: { shares_in_tides: "768000" } });
    if (url.includes("/api/client/") && url.endsWith("/hashu"))
      return json({ chartData: [{ data: (25600 * 2 ** 32) / 600 }] });
    if (url.includes("/statsnap/"))
      return json({ result: { shares_in_tides: "2560" } });
    if (url.includes("/api/client/"))
      return json({
        bestDifficulty: 5000,
        workers: [{ name: "hashu", hashRate: 1e12, lastSeen: "x" }],
      });
    if (url.includes("braiins")) return new Response("no", { status: 403 });
    if (url.includes("blockparty.rigly.io"))
      return json({
        status: "success",
        data: {
          overview: { hashrate5m: "420T", workers: 43 },
          workers: [
            {
              workername: `${RIGLY_PRE}.${ADDR}`,
              hashrate_5m_display: "5.58T",
              percentage: 0.5,
              reward_share_btc: 0.0157,
              lastshare: Math.floor(Date.now() / 1000) - 60,
              shares: 51200,
              bestever: 8273145419,
            },
          ],
        },
      });
    throw new Error(url);
  });
}

let PoolAccountsSection: any;
let PoolAccountForm: any;
let PoolDetailsPage: any;
let push: ReturnType<typeof vi.fn>;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolAccountsSection = (await import("../PoolAccountsSection.vue")).default;
  PoolAccountForm = (await import("../PoolAccountForm.vue")).default;
  PoolDetailsPage = (await import("src/pages/PoolDetailsPage.vue")).default;
});

beforeEach(() => {
  localStorage.clear();
  wallet.invoiceHistory = [];
  push = vi.fn();
  const store = usePoolAccountsStore();
  store.accounts = [];
  store.hiddenAuto = [];
  store.byId = {};
  useUiStore().hideBalance = false;
  vi.stubGlobal("fetch", oceanFetch());
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

describe("pool accounts store", () => {
  it("adds, refuses bad or duplicate accounts, and removes", () => {
    const store = usePoolAccountsStore();
    expect(store.add({ provider: "ocean", address: "nope" })).toBe("address");
    const a = store.add({
      provider: "ocean",
      address: ADDR,
      worker: " hashu ",
    });
    expect(typeof a).toBe("object");
    expect((a as any).worker).toBe("hashu");
    expect(store.add({ provider: "ocean", address: ADDR })).toBe("duplicate");
    expect(
      store.add({ provider: "braiins", token: "tok-123456" })
    ).toMatchObject({ provider: "braiins", token: "tok-123456" });
    expect(store.add({ provider: "braiins", token: "tok-123456" })).toBe(
      "duplicate"
    );
    store.byId = { [(a as any).id]: { loading: false } };
    store.remove((a as any).id);
    expect(store.accounts).toHaveLength(1);
    expect(store.byId).toEqual({});
  });

  it("fetches once per interval unless forced, and records errors", async () => {
    const store = usePoolAccountsStore();
    const a = store.add({ provider: "ocean", address: ADDR }) as any;
    const b = store.add({ provider: "braiins", token: "tok-123456" }) as any;
    await store.refreshAll();
    expect(store.byId[a.id].stats?.hashrate).toBe(2e12);
    expect(store.byId[b.id].error).toBe("auth");
    const calls = (fetch as any).mock.calls.length;
    await store.refresh(a.id);
    expect((fetch as any).mock.calls.length).toBe(calls);
    await store.refresh(a.id, true);
    expect((fetch as any).mock.calls.length).toBeGreaterThan(calls);
    await store.refresh("missing");
  });

  it("calls a thrown non-API error a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("blocked");
      })
    );
    const store = usePoolAccountsStore();
    const a = store.add({ provider: "public-pool", address: ADDR }) as any;
    await store.refresh(a.id);
    expect(store.byId[a.id].error).toBe("network");
  });
});

/** Mounts a pool card's detailed view, as the card's dots open it. */
async function mountDetails(id: string) {
  wrapper = await mountApp(PoolDetailsPage, {
    global: { mocks: { $route: { query: { id } }, $router: { push } } },
  });
  await settle(6);
  return wrapper;
}

const addOcean = (extra: Record<string, unknown> = {}) =>
  usePoolAccountsStore().add({
    provider: "ocean",
    address: ADDR,
    worker: "hashu",
    ...extra,
  }) as any;

describe("pool cards", () => {
  it("stays compact: name, account, Sent and hashrate; dots open details", async () => {
    wallet.invoiceHistory = [
      redemption("q1", {
        poolTih: [{ pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 2000 }],
      }),
      redemption("q2", {}),
    ];
    const a = addOcean();
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(6);
    const card = wrapper.find('[data-testid="pool-account-card"]');
    expect(card.attributes("data-provider")).toBe("ocean");
    expect(card.find('[data-testid="pool-account-name"]').text()).toBe("OCEAN");
    expect(card.find('[data-testid="pool-account-sent"]').text()).toContain(
      "3,024"
    );
    expect(card.find('[data-testid="pool-account-rate"]').exists()).toBe(true);
    // the details moved to the detailed view
    for (const id of [
      "pool-account-counted",
      "pool-account-earned",
      "pool-account-worker-list",
      "pool-account-error",
    ]) {
      expect(card.find(`[data-testid="${id}"]`).exists()).toBe(false);
    }
    expect(wrapper.text()).not.toContain("sent to pools");
    await card.find('[data-testid="pool-account-menu"]').trigger("click");
    expect(push).toHaveBeenCalledWith({
      path: "/pooldetails",
      query: { id: a.id },
    });
  });

  it("shows no explanation on a Braiins card, only what was sent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    wallet.invoiceHistory = [
      redemption("qb", {
        request: JSON.stringify({
          amount_tih: 2048,
          pool_url: "stratum+tcp://stratum.braiins.com:3333",
          worker_name: "asher.hashu",
        }),
      }),
    ];
    usePoolAccountsStore().add({ provider: "braiins", token: "tok-123456" });
    wrapper = await mountApp(PoolAccountsSection);
    await settle(6);
    expect(wrapper.text()).not.toContain("browser wallets");
    expect(wrapper.find('[data-testid="pool-account-who"]').text()).toBe(
      "Braiins account"
    );
    expect(wrapper.find('[data-testid="pool-account-sent"]').text()).toContain(
      "1,024"
    );
    expect(wrapper.find('[data-testid="pool-account-rate"]').exists()).toBe(
      false
    );
  });
});

describe("pool details view", () => {
  it("shows what was sent and what the pool reports, by section", async () => {
    wallet.invoiceHistory = [
      redemption("q1", {
        poolTih: [{ pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 2000 }],
      }),
      redemption("q2", {}),
    ];
    const a = addOcean();
    await mountDetails(a.id);
    const w = wrapper!;
    expect(w.find('[data-testid="pool-details-name"]').text()).toBe("OCEAN");
    expect(w.find('[data-testid="pool-details-sent-tih"]').text()).toContain(
      "3,024"
    );
    expect(w.find('[data-testid="pool-details-sent"]').text()).toContain(
      "2 redemptions"
    );
    expect(w.find('[data-testid="pool-account-counted"]').text()).toContain(
      "3,000"
    );
    expect(w.find('[data-testid="pool-account-counted"]').text()).toContain(
      "worker hashu"
    );
    expect(w.find('[data-testid="pool-account-counted"]').text()).toContain(
      "TIDES"
    );
    expect(w.find('[data-testid="pool-account-worker-rate"]').text()).toContain(
      "Worker hashu"
    );
    expect(w.find('[data-testid="pool-account-earned"]').exists()).toBe(true);
    expect(w.find('[data-testid="pool-account-last-share"]').exists()).toBe(
      true
    );
    expect(w.find('[data-testid="pool-details-checked"]').exists()).toBe(true);
    expect(w.find('[data-testid="pool-details-address"]').text()).toContain(
      "bc1qxy2k"
    );
    expect(w.find('[data-testid="pool-account-open"]').attributes("href")).toBe(
      `https://ocean.xyz/stats/${ADDR}`
    );
    const vm: any = w.vm;
    vm.copyText = vi.fn();
    await w.find('[data-testid="pool-account-copy"]').trigger("click");
    expect(vm.copyText).toHaveBeenCalledWith(ADDR);
    const calls = (fetch as any).mock.calls.length;
    await w.find('[data-testid="pool-account-refresh"]').trigger("click");
    await settle(6);
    expect((fetch as any).mock.calls.length).toBeGreaterThan(calls);
    await w.find('[data-testid="pool-account-remove"]').trigger("click");
    expect(usePoolAccountsStore().accounts).toHaveLength(0);
    expect(push).toHaveBeenCalledWith("/");
    await settle();
    expect(w.find('[data-testid="pool-details-missing"]').exists()).toBe(true);
    vm.remove();
  });

  it("splits sent by worker and says when delivery is still running", async () => {
    wallet.invoiceHistory = [
      redemption("q1", {
        status: "pending",
        poolTih: [{ pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 500 }],
      }),
      redemption("q2", {
        request: JSON.stringify({
          amount_tih: 2048,
          pool_url: OCEAN,
          worker_name: `${ADDR}.rig2`,
        }),
        poolTih: [{ pool_url: OCEAN, worker_name: `${ADDR}.rig2`, tih: 700 }],
      }),
    ];
    const a = addOcean();
    await mountDetails(a.id);
    const rows = wrapper!.findAll('[data-testid="pool-details-sent-row"]');
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.text()).join(" ")).toContain("rig2");
    const vm: any = wrapper!.vm;
    expect(vm.workerLabel(ADDR)).toBe("—");
  });

  it("masks sats when the balance is hidden, lists workers and best share", async () => {
    useUiStore().hideBalance = true;
    const p = usePoolAccountsStore().add({
      provider: "public-pool",
      address: ADDR,
      worker: "hashu",
    }) as any;
    await mountDetails(p.id);
    expect(
      wrapper!.find('[data-testid="pool-account-counted"]').text()
    ).toContain("100");
    expect(wrapper!.find('[data-testid="pool-account-best"]').text()).toContain(
      "5K"
    );
    expect(
      wrapper!.find('[data-testid="pool-account-worker-list"]').text()
    ).toContain("hashu");
    wrapper!.unmount();
    const o = addOcean({ worker: undefined });
    await mountDetails(o.id);
    expect(
      wrapper!.find('[data-testid="pool-account-earned"]').text()
    ).toContain("****");
  });

  it("explains here that Braiins blocks browsers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    const b = usePoolAccountsStore().add({
      provider: "braiins",
      token: "tok-123456",
    }) as any;
    await mountDetails(b.id);
    const err = wrapper!.find('[data-testid="pool-details-error"]');
    expect(err.text()).toContain("doesn't let browser wallets read its stats");
    expect(err.classes()).toContain("text-grey-5");
    expect(wrapper!.find('[data-testid="pool-account-open"]').text()).toBe(
      "Open Braiins Pool"
    );
    expect(wrapper!.find('[data-testid="pool-details-who"]').text()).toBe(
      "Braiins account"
    );
    expect(wrapper!.text()).toContain("Read-only token");
    expect(wrapper!.find('[data-testid="pool-account-copy"]').exists()).toBe(
      false
    );
  });

  it("explains a refused token and a Braiins count over days", async () => {
    const b = usePoolAccountsStore().add({
      provider: "braiins",
      token: "tok-123456",
    }) as any;
    await mountDetails(b.id);
    const vm: any = wrapper!.vm;
    expect(
      wrapper!.find('[data-testid="pool-details-error"]').text()
    ).toContain("refused the token");
    expect(vm.countedTooltip).toBe("");
    usePoolAccountsStore().byId[b.id] = {
      stats: {
        hashrate: 0,
        username: "asher",
        workers: [],
        counted: { tih: 1, scope: "account", window: "days", days: 3 },
      },
    };
    await settle();
    expect(vm.countedTooltip).toContain("all workers over the last 3 days");
    expect(wrapper!.find('[data-testid="pool-details-who"]').text()).toBe(
      "asher"
    );
  });

  it("shows an empty state for an address the pool hasn't seen", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: "No such user" }))
    );
    const a = addOcean();
    await mountDetails(a.id);
    expect(wrapper!.find('[data-testid="pool-details-empty"]').exists()).toBe(
      true
    );
    expect(wrapper!.find('[data-testid="pool-details-stats"]').exists()).toBe(
      false
    );
  });

  it("says when the card no longer exists", async () => {
    await mountDetails("gone");
    expect(wrapper!.find('[data-testid="pool-details-missing"]').exists()).toBe(
      true
    );
  });
});

describe("Rigly Block Party details", () => {
  it("shows the party, this address's share and what was sent", async () => {
    wallet.invoiceHistory = [
      {
        quote: "qr",
        type: "hashrate",
        request: JSON.stringify({
          amount_tih: 2048,
          pool_url: "stratum+tcp://solo.ckpool.org:3333",
          worker_name: `${RIGLY_PRE}.${ADDR}`,
        }),
        amount: -1500,
        status: "paid",
        date: "2026-12-01 10:00:00",
      },
    ];
    const r = usePoolAccountsStore().add({
      provider: "rigly",
      address: ADDR,
    }) as any;
    wrapper = await mountApp(PoolAccountsSection);
    await settle(6);
    const card = wrapper.find('[data-testid="pool-account-card"]');
    expect(card.attributes("data-provider")).toBe("rigly");
    expect(card.find('[data-testid="pool-account-rigly-logo"]').exists()).toBe(
      true
    );
    expect(card.find('[data-testid="pool-account-sent"]').text()).toContain(
      "1,500"
    );
    wrapper.unmount();
    const w = await mountDetails(r.id);
    expect(w.find('[data-testid="pool-details-name"]').text()).toBe(
      "Rigly Block Party"
    );
    expect(w.find('[data-testid="pool-account-counted"]').text()).toContain(
      "200"
    );
    expect(w.find('[data-testid="pool-account-party"]').text()).toContain(
      "43 miners"
    );
    const share = w.find('[data-testid="pool-account-party-share"]').text();
    expect(share).toContain("0.5%");
    expect(share).toContain("if a block is found");
    expect(w.find('[data-testid="pool-account-worker-rate"]').exists()).toBe(
      false
    );
    expect(w.find('[data-testid="pool-account-worker-list"]').exists()).toBe(
      false
    );
    const vm: any = w.vm;
    expect(vm.countedTooltip).toContain("solo.ckpool.org");
    expect(vm.pct(12.345)).toBe("12.3%");
    expect(vm.pct(0.5)).toBe("0.5%");
  });

  it("hides the share row when this address has no part yet", async () => {
    const r = usePoolAccountsStore().add({
      provider: "rigly",
      address: ADDR,
    }) as any;
    await mountDetails(r.id);
    usePoolAccountsStore().byId[r.id] = {
      stats: {
        hashrate: 0,
        workers: [],
        party: { hashrate: 1e15, miners: 9, sharePct: 0, rewardSats: 0 },
      },
    };
    await settle();
    expect(wrapper!.find('[data-testid="pool-account-party"]').exists()).toBe(
      true
    );
    expect(
      wrapper!.find('[data-testid="pool-account-party-share"]').exists()
    ).toBe(false);
  });
});

describe("pool card form", () => {
  it("prefills a Block Party address and adds a card with no worker label", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "rigly-block-party";
    settings.hashuWorkerName = `${RIGLY_PRE}.${ADDR}`;
    wrapper = await mountApp(PoolAccountForm, { props: { provider: "rigly" } });
    await settle();
    const input = wrapper.find('[data-testid="pool-account-address"]');
    expect((input.element as HTMLInputElement).value).toBe(ADDR);
    expect(wrapper.find('[data-testid="pool-account-worker"]').exists()).toBe(
      false
    );
    expect(wrapper.text()).toContain("asks Rigly directly");
    await wrapper.find('[data-testid="pool-account-add"]').trigger("click");
    await settle();
    expect(usePoolAccountsStore().accounts[0]).toEqual({
      id: expect.any(String),
      provider: "rigly",
      address: ADDR,
    });
  });

  it("prefills the redemption address and adds an OCEAN card", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = `${ADDR}.rig`;
    wrapper = await mountApp(PoolAccountForm, { props: { provider: "ocean" } });
    await settle();
    const input = wrapper.find('[data-testid="pool-account-address"]');
    expect((input.element as HTMLInputElement).value).toBe(ADDR);
    await wrapper.find('[data-testid="pool-account-add"]').trigger("click");
    await settle();
    expect(usePoolAccountsStore().accounts[0]).toMatchObject({
      provider: "ocean",
      address: ADDR,
      worker: "rig",
    });
    expect(wrapper.emitted("added")).toHaveLength(1);
  });

  it("shows why an account can't be added", async () => {
    wrapper = await mountApp(PoolAccountForm, {
      props: { provider: "public-pool" },
    });
    await wrapper
      .find('[data-testid="pool-account-address"]')
      .setValue("not-an-address");
    await wrapper.find('[data-testid="pool-account-add"]').trigger("click");
    await settle();
    expect(
      wrapper.find('[data-testid="pool-account-form-error"]').text()
    ).toContain("doesn't look like a BTC address");
  });

  it("takes a Braiins token with its read-only hint", async () => {
    wrapper = await mountApp(PoolAccountForm, {
      props: { provider: "braiins" },
    });
    expect(wrapper.find('[data-testid="token-hint"]').text()).toContain(
      "monitoring"
    );
    await wrapper
      .find('[data-testid="pool-account-token"]')
      .setValue("tok-123456");
    await wrapper.find('[data-testid="pool-account-add"]').trigger("click");
    await settle();
    expect(usePoolAccountsStore().accounts[0]).toMatchObject({
      provider: "braiins",
      token: "tok-123456",
      worker: "hashu",
    });
  });
});

describe("auto pool cards", () => {
  const CK = "stratum+tcp://solo.ckpool.org:3333";
  const other = (quote: string, poolUrl: string, worker: string) => ({
    quote,
    type: "hashrate",
    request: JSON.stringify({
      amount_tih: 2048,
      pool_url: poolUrl,
      worker_name: worker,
    }),
    amount: -1500,
    status: "paid",
    date: "2026-12-02 10:00:00",
  });
  const mountAuto = async (key: string, extra: Record<string, string> = {}) => {
    wrapper = await mountApp(PoolDetailsPage, {
      global: {
        mocks: {
          $route: { query: { auto: key, ...extra } },
          $router: { push, replace },
        },
      },
    });
    await settle(4);
    return wrapper;
  };
  let replace: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    replace = vi.fn();
  });

  it("adds a compact card for each pool the wallet mined to, calling no pool", async () => {
    wallet.invoiceHistory = [
      redemption("q1", {}),
      other("q2", CK, `${ADDR}.solo`),
      other("q3", CK, `${ADDR}.solo2`),
    ];
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(4);
    const cards = wrapper.findAll('[data-testid="auto-pool-card"]');
    expect(cards.map((c) => c.attributes("data-key"))).toEqual([
      "host:solo.ckpool.org",
      `ocean:${ADDR}`,
    ]);
    expect(fetch).not.toHaveBeenCalled();
    const ck = cards[0];
    expect(ck.find('[data-testid="auto-pool-name"]').text()).toBe(
      "solo.ckpool.org"
    );
    expect(ck.find('[data-testid="auto-pool-who"]').text()).toContain(
      "and 1 more"
    );
    expect(ck.find('[data-testid="auto-pool-sent"]').text()).toContain("3,000");
    // same compact card as a pool card: nothing but Sent (no stats icon
    // for a pool the wallet can't read)
    expect(ck.find('[data-testid="auto-pool-setup"]').exists()).toBe(false);
    expect(ck.text()).not.toContain("redemptions");
    const ocean = cards[1];
    expect(ocean.find('[data-testid="auto-pool-name"]').text()).toBe("OCEAN");
    expect(ocean.find('[data-testid="auto-pool-who"]').text()).toBe(
      `${ADDR.slice(0, 8)}…${ADDR.slice(-6)}`
    );
    await ocean.find('[data-testid="auto-pool-menu"]').trigger("click");
    expect(push).toHaveBeenCalledWith({
      path: "/pooldetails",
      query: { auto: `ocean:${ADDR}` },
    });
    // the stats icon beside the dots opens it with the setup form open
    const icon = ocean.find('[data-testid="auto-pool-setup"]');
    expect(icon.text()).not.toContain("Show");
    expect(icon.attributes("aria-label")).toBe("Show OCEAN stats");
    await icon.trigger("click");
    expect(push).toHaveBeenCalledWith({
      path: "/pooldetails",
      query: { auto: `ocean:${ADDR}`, setup: "1" },
    });
  });

  it("shows an auto card's details: sent per worker, workers, no pool calls", async () => {
    wallet.invoiceHistory = [
      other("q2", CK, `${ADDR}.solo`),
      other("q3", CK, `${ADDR}.solo2`),
    ];
    const w = await mountAuto("host:solo.ckpool.org");
    expect(fetch).not.toHaveBeenCalled();
    expect(w.find('[data-testid="pool-details-name"]').text()).toBe(
      "solo.ckpool.org"
    );
    expect(w.find('[data-testid="pool-details-sent-tih"]').text()).toContain(
      "3,000"
    );
    expect(w.find('[data-testid="pool-details-sent"]').text()).toContain(
      "2 redemptions"
    );
    expect(w.findAll('[data-testid="pool-details-sent-row"]')).toHaveLength(2);
    expect(w.find('[data-testid="pool-details-workers"]').text()).toContain(
      "bc1qxy2k"
    );
    expect(w.text()).toContain(CK);
    expect(w.find('[data-testid="pool-details-stats"]').exists()).toBe(false);
    expect(w.find('[data-testid="pool-account-open"]').exists()).toBe(false);
    expect(w.find('[data-testid="pool-account-refresh"]').exists()).toBe(false);
    expect(w.find('[data-testid="auto-pool-setup"]').exists()).toBe(false);
    expect(w.find('[data-testid="pool-details-address"]').exists()).toBe(false);
  });

  it("sets an auto card up as a full pool card, prefilled, from its details", async () => {
    wallet.invoiceHistory = [redemption("q1", { status: "pending" })];
    wallet.invoiceHistory[0].poolTih = [
      { pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 10 },
    ];
    const w = await mountAuto(`ocean:${ADDR}`, { setup: "1" });
    expect(w.find('[data-testid="pool-details-sent"]').text()).toContain(
      "still delivering"
    );
    // opened from the card's stats icon: the form is already open
    expect(w.find('[data-testid="auto-pool-form"]').exists()).toBe(true);
    await w.find('[data-testid="auto-pool-setup"]').trigger("click");
    await settle(1);
    expect(w.find('[data-testid="auto-pool-form"]').exists()).toBe(false);
    expect(w.find('[data-testid="pool-details-address"]').exists()).toBe(true);
    expect(w.find('[data-testid="pool-account-open"]').attributes("href")).toBe(
      `https://ocean.xyz/stats/${ADDR}`
    );
    const setup = w.find('[data-testid="auto-pool-setup"]');
    expect(setup.text()).toBe("Show OCEAN stats");
    await setup.trigger("click");
    await settle(2);
    const form = w.findComponent({ name: "PoolAccountForm" });
    expect((form.vm as any).address).toBe(ADDR);
    expect((form.vm as any).worker).toBe("hashu");
    await w.find('[data-testid="pool-account-add"]').trigger("click");
    await settle(4);
    const store = usePoolAccountsStore();
    expect(store.accounts).toHaveLength(1);
    expect(store.accounts[0]).toMatchObject({
      provider: "ocean",
      address: ADDR,
      worker: "hashu",
    });
    expect(replace).toHaveBeenCalledWith({
      path: "/pooldetails",
      query: { id: store.accounts[0].id },
    });
  });

  it("names the Braiins account an auto card mined to", async () => {
    wallet.invoiceHistory = [
      other("qb", "stratum+tcp://stratum.braiins.com:3333", "asher.hashu"),
    ];
    const w = await mountAuto("host:stratum.braiins.com");
    expect(w.find('[data-testid="pool-details-who"]').text()).toBe("asher");
    expect(w.text()).toContain("asher");
    expect(w.find('[data-testid="pool-details-address"]').exists()).toBe(false);
  });

  it("hides an auto card for good from its details", async () => {
    wallet.invoiceHistory = [redemption("q1", {})];
    const w = await mountAuto(`ocean:${ADDR}`);
    await w.find('[data-testid="auto-pool-hide"]').trigger("click");
    const store = usePoolAccountsStore();
    expect(store.hiddenAuto).toEqual([`ocean:${ADDR}`]);
    expect(push).toHaveBeenCalledWith("/");
    store.hideAuto(`ocean:${ADDR}`);
    expect(store.hiddenAuto).toEqual([`ocean:${ADDR}`]);
    await settle(2);
    expect(w.find('[data-testid="pool-details-missing"]').exists()).toBe(true);
    (w.vm as any).hide();
  });
});

describe("pool payouts", () => {
  const TX = (c: string) => c.repeat(64);
  it("lists the payouts the pool reports, and the xpub address", async () => {
    const base = oceanFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("/earnpay/")
          ? json({
              result: {
                earnings: [{ satoshis_net_earned: 42 }],
                payouts: Array.from({ length: 7 }, (_, i) => ({
                  ts: `2026-12-0${i + 1}T12:00:00`,
                  on_chain_txid: TX(String(i)),
                  total_satoshis_net_paid: 1000 + i,
                })),
              },
            })
          : base(url)
      )
    );
    const xpub = usePayoutXpubStore();
    xpub.setXpub(ZPUB);
    const derived = xpub.addressFor("ocean") as string;
    const a = usePoolAccountsStore().add({
      provider: "ocean",
      address: derived,
      worker: "hashu",
    }) as any;
    const w = await mountDetails(a.id);
    const paid = w.find('[data-testid="pool-account-payouts"]').text();
    expect(paid).toContain("7,021");
    expect(paid).toContain("7 payouts to this address, as OCEAN reports");
    expect(paid).toContain("Not checked on chain");
    const rows = w.findAll('[data-testid="pool-account-payout"]');
    expect(rows).toHaveLength(5);
    expect(rows[0].text()).toContain("Dec 7");
    expect(rows[0].text()).toContain("66666666…");
    expect(
      w.find('[data-testid="pool-account-payouts-more"]').text()
    ).toContain("2");
    expect(w.find('[data-testid="pool-details-from-xpub"]').text()).toContain(
      "#0"
    );
    xpub.setXpub("");
  });

  it("shows no payout rows for pools that don't report them", async () => {
    const a = addOcean();
    const w = await mountDetails(a.id);
    expect(w.find('[data-testid="pool-account-payouts"]').text()).toContain(
      "0 payouts"
    );
    expect(w.findAll('[data-testid="pool-account-payout"]')).toHaveLength(0);
    expect(w.find('[data-testid="pool-details-from-xpub"]').exists()).toBe(
      false
    );
  });
});
