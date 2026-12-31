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
import { OTHER_POOL_ID } from "src/js/hashu-redeem";
import { cardRank } from "src/js/pool-order";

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

let AccountingPage: any;
let CardSettingsPage: any;
beforeAll(async () => {
  await bootApp();
  PoolAccountsSection = (await import("../PoolAccountsSection.vue")).default;
  PoolAccountForm = (await import("../PoolAccountForm.vue")).default;
  PoolDetailsPage = (await import("src/pages/PoolDetailsPage.vue")).default;
  AccountingPage = (await import("src/pages/AccountingPage.vue")).default;
  CardSettingsPage = (await import("src/pages/CardSettingsPage.vue")).default;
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
  useSettingsStore().hashuDisplayUnit = "TiH";
  useSettingsStore().hashuAutoScaleUnit = false;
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
    // Auto scale fits the pool's own amount, not the wallet balance
    useSettingsStore().hashuAutoScaleUnit = true;
    await settle();
    expect(card.find('[data-testid="pool-account-sent"]').text()).toContain(
      "2.953 PiH"
    );
    useSettingsStore().hashuAutoScaleUnit = false;
    await settle();
    // accepted work is a bare right-aligned amount: no word, no border
    const sent = card.find('[data-testid="pool-account-sent"]');
    expect(sent.text()).not.toContain("Accepted");
    expect(sent.classes()).toContain("accepted-amount");
    expect(sent.classes()).not.toContain("redeem-badge");
    expect(sent.attributes("aria-label")).toContain("Accepted");
    const chips = card.findAll(".row > .currency-unit-badge");
    expect(chips[chips.length - 1].attributes("data-testid")).toBe(
      "pool-account-sent"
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
    // the dots offer Settings (workers) and Details
    const menu = card.findComponent({ name: "CardMenu" });
    expect(menu.props("details")).toEqual({
      path: "/pooldetails",
      query: { id: a.id },
    });
    expect(menu.props("settings")).toEqual({
      path: "/cardsettings",
      query: { pool: a.id },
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
    // Difficulty 5,000 = 5,000 × 2^32 hashes ≈ 19.5 TiH of work.
    const best = wrapper!.find('[data-testid="pool-account-best"]').text();
    expect(best).toContain("≈ 19.5 TiH");
    expect(best).toContain("difficulty 5K");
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
    expect(ck.find('[data-testid="auto-pool-sent"]').text()).not.toContain(
      "Accepted"
    );
    expect(ck.find('[data-testid="auto-pool-sent"]').classes()).toContain(
      "accepted-amount"
    );
    // same compact card as a pool card: nothing but Sent (no stats icon
    // for a pool the wallet can't read)
    expect(ck.find('[data-testid="auto-pool-setup"]').exists()).toBe(false);
    expect(ck.text()).not.toContain("redemptions");
    const ocean = cards[1];
    expect(ocean.find('[data-testid="auto-pool-name"]').text()).toBe("OCEAN");
    expect(ocean.find('[data-testid="auto-pool-who"]').text()).toBe(
      `${ADDR.slice(0, 8)}…${ADDR.slice(-6)}`
    );
    const menu = ocean.findComponent({ name: "CardMenu" });
    expect(menu.props("details")).toEqual({
      path: "/pooldetails",
      query: { auto: `ocean:${ADDR}` },
    });
    expect(menu.props("settings")).toEqual({
      path: "/cardsettings",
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

  it("Hashpool's card: ehash per key, TiH sent per worker; all time on details", async () => {
    const HP_MINT = "https://mint.hashpool.dev";
    const HP = "stratum+tcp://stratum.hashpool.dev:34256";
    const K1 = "02" + "aa".repeat(32);
    const K2 = "02" + "bb".repeat(32);
    const D1 = `hash_${"cc".repeat(33)}_1`;
    const D2 = `hash_${"cc".repeat(33)}_2`;
    const { useMintsStore } = await import("src/stores/mints");
    const { useProofsStore } = await import("src/stores/proofs");
    const { useHashpoolStore } = await import("src/stores/hashpool");
    const { useHashpoolMinerStore } = await import("src/stores/hashpoolMiner");
    useHashpoolStore().refresh = vi.fn(async () => {}) as any;
    const miner = useHashpoolMinerStore();
    const refreshEarned = vi.fn(async () => {});
    miner.refreshEarned = refreshEarned as any;
    const autoSync = vi.fn(async () => {});
    miner.autoSync = autoSync as any;
    // D1 converted already; the wallet still holds D2
    miner.earned = {
      [HP_MINT]: { [K1]: { [D1]: 40, [D2]: 7 }, [K2]: { [D2]: 5 } },
    };
    const mints = useMintsStore();
    mints.mints = [
      {
        url: HP_MINT,
        keys: [],
        keysets: [{ id: "d2", unit: D2, active: true }],
        info: {
          nuts: { 4: { methods: [{ method: "ehash", unit: D2 }] } },
        },
      } as any,
    ];
    useProofsStore().proofs = [{ id: "d2", amount: 12, secret: "e" }] as any;
    wallet.invoiceHistory = [
      other("h1", HP, `${K1}.hashu`),
      other("h2", HP, `${K1}.hashuftw`),
      other("h3", HP, `${K2}.hashu`),
    ];
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(6);
    const card = () => wrapper!.find('[data-key="host:stratum.hashpool.dev"]');
    expect(card().find('[data-testid="auto-pool-sent"]').exists()).toBe(false);
    await card().trigger("click");
    await settle(2);
    expect(refreshEarned).toHaveBeenCalledWith(HP_MINT, [K1, K2]);
    // Opening the card collects too, so Pending keeps up.
    expect(autoSync).toHaveBeenCalledWith(HP_MINT);
    const workers = card().findAll('[data-testid="pool-card-worker-tih"]');
    expect(workers.map((w) => w.text())).toEqual([
      "1,500 TiH",
      "1,500 TiH",
      "1,500 TiH",
    ]);
    const keys = card().findAll('[data-testid="pool-card-account-ehash"]');
    expect(keys.map((k) => k.text())).toEqual(["7 ehash", "5 ehash"]);
    useUiStore().hideBalance = true;
    await settle();
    expect(card().find('[data-testid="pool-card-account-ehash"]').text()).toBe(
      "****"
    );
    useUiStore().hideBalance = false;
    wrapper!.unmount();

    const w = await mountAuto("host:stratum.hashpool.dev");
    expect(refreshEarned).toHaveBeenCalledTimes(2);
    expect(w.find('[data-testid="pool-details-sent-tih"]').text()).toContain(
      "4,500"
    );
    const groups = w.findAll('[data-testid="pool-details-sent-account"]');
    expect(groups).toHaveLength(2);
    expect(groups[0].text()).toContain("3,000");
    expect(groups[1].text()).toContain("1,500");
    const all = w.findAll('[data-testid="pool-details-key-ehash"]');
    expect(all.map((a) => a.text())).toEqual([
      "47 ehash earned",
      "5 ehash earned",
    ]);
    const rows = w.findAll('[data-testid="pool-details-sent-row"]');
    expect(rows.map((r) => r.text())).toEqual([
      expect.stringContaining("hashu"),
      expect.stringContaining("hashuftw"),
      expect.stringContaining("hashu"),
    ]);
    miner.earned = {};
    mints.mints = [];
    useProofsStore().proofs = [];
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

describe("default pool from pool cards", () => {
  const CK = "stratum+tcp://solo.ckpool.org:3333";
  const VIA = "stratum+tcp://btc.viabtc.io:3333";
  const sentTo = (
    quote: string,
    poolUrl: string,
    worker: string,
    tih = 1500
  ) => ({
    quote,
    type: "hashrate",
    request: JSON.stringify({
      amount_tih: 2048,
      pool_url: poolUrl,
      worker_name: worker,
    }),
    amount: -tih,
    status: "paid",
    date: "2026-12-02 10:00:00",
  });
  const mountCards = async () => {
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(6);
    return wrapper;
  };
  beforeEach(() => {
    const s = useSettingsStore();
    s.hashuPoolId = OTHER_POOL_ID;
    s.hashuPoolUrl = "";
    s.hashuWorkerName = "";
    s.hashuWorkerPassword = "";
    s.hashuFallbackPools = [];
  });

  it("a tap selects a card and opens its workers; it doesn't change the primary pool", async () => {
    wallet.invoiceHistory = [
      redemption("q1", {
        poolTih: [
          { pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 2000 },
          { pool_url: OCEAN, worker_name: `${ADDR}.rig2`, tih: 500 },
        ],
      }),
    ];
    addOcean();
    const w = await mountCards();
    const card = () => w.find('[data-testid="pool-account-card"]');
    expect(card().attributes("data-selected")).toBe("false");
    // closed: no workers yet, only the open chevron
    expect(card().find('[data-testid="pool-card-workers"]').exists()).toBe(
      false
    );
    expect(card().find('[data-testid="pool-account-expand"]').exists()).toBe(
      true
    );
    // the dots open details without selecting
    await card().find('[data-testid="pool-account-menu"]').trigger("click");
    expect(card().attributes("data-selected")).toBe("false");
    await card().trigger("click");
    await settle(2);
    const s = useSettingsStore();
    expect(card().attributes("data-selected")).toBe("true");
    expect(card().classes()).toContain("is-selected");
    // selecting is not choosing: where redemptions go stays as it was
    expect(s.hashuPoolId).toBe(OTHER_POOL_ID);
    expect(s.hashuWorkerName).toBe("");
    expect(card().attributes("data-default")).toBe("false");
    const rows = card().findAll('[data-testid="pool-card-worker"]');
    expect(
      rows.map((r) => r.find('[data-testid="pool-card-worker-label"]').text())
    ).toEqual(["hashu", "rig2"]);
    expect(
      rows[0].find('[data-testid="pool-card-worker-tih"]').text()
    ).toContain("2,000");
    // the card's own address isn't repeated as a heading
    expect(card().find('[data-testid="pool-card-account"]').exists()).toBe(
      false
    );
    // not the primary or a backup: worker rows pick nothing
    expect(rows[0].attributes("role")).toBeUndefined();
    await rows[1].trigger("click");
    expect(s.hashuWorkerName).toBe("");
    // a second tap closes it
    await card().trigger("click");
    await settle(2);
    expect(card().attributes("data-selected")).toBe("false");
    expect(card().find('[data-testid="pool-card-workers"]').exists()).toBe(
      false
    );
  });

  it("selects one card at a time, and a Braiins card without its username too", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    usePoolAccountsStore().add({ provider: "braiins", token: "tok-123456" });
    usePoolAccountsStore().add({ provider: "rigly", address: ADDR });
    const w = await mountCards();
    const cards = () => w.findAll('[data-testid="pool-account-card"]');
    await cards()[0].trigger("click");
    await settle(2);
    await cards()[1].trigger("click");
    await settle(2);
    expect(cards().map((c) => c.attributes("data-selected"))).toEqual([
      "false",
      "true",
    ]);
    expect(useSettingsStore().hashuPoolId).toBe(OTHER_POOL_ID);
    expect(push).not.toHaveBeenCalled();
  });

  it("worker rows on the primary and backup cards pick that slot's worker", async () => {
    wallet.invoiceHistory = [
      sentTo("q1", VIA, "alice.rig1", 3000),
      sentTo("q2", VIA, "alice.rig2", 1000),
      sentTo("q3", VIA, "bob.rig1", 2000),
      sentTo("q4", CK, `${RIGLY_PRE}.${ADDR}`, 1200),
    ];
    const s = useSettingsStore();
    s.hashuPoolId = "rigly-block-party";
    s.hashuWorkerName = `${RIGLY_PRE}.${ADDR}`;
    s.hashuWorkerPassword = "pw";
    s.hashuFallbackPools = [
      {
        poolId: "viabtc",
        poolUrl: "",
        workerName: "bob.rig1",
        workerPassword: "vp",
      },
    ];
    const w = await mountCards();
    const card = (key: string) => w.find(`[data-key="${key}"]`);
    const via = () => card("host:btc.viabtc.io");
    expect(via().find('[data-testid="pool-order-number"]').text()).toBe("2");
    await via().trigger("click");
    await settle(2);
    expect(
      via()
        .findAll('[data-testid="pool-card-account"]')
        .map((a) => a.text())
    ).toEqual([
      expect.stringMatching(/^alice\s*4,000/),
      expect.stringMatching(/^bob\s*2,000/),
    ]);
    // bob.rig1 is the backup's worker: checked
    const rows = () => via().findAll('[data-testid="pool-card-worker"]');
    expect(rows()[2].attributes("aria-pressed")).toBe("true");
    expect(rows()[0].attributes("aria-pressed")).toBe("false");
    // the dots and stats icon don't pick a pool
    await via().find('[data-testid="auto-pool-menu"]').trigger("click");
    await rows()[0].trigger("click");
    await settle(2);
    // the backup stays backup 1, now with alice.rig1, password kept
    expect(s.hashuFallbackPools).toEqual([
      {
        poolId: "viabtc",
        poolUrl: "",
        workerName: "alice.rig1",
        workerPassword: "vp",
      },
    ]);
    expect(s.hashuWorkerName).toBe(`${RIGLY_PRE}.${ADDR}`);
    expect(rows()[0].attributes("aria-pressed")).toBe("true");

    const rigly = card(`rigly:${ADDR}`);
    await rigly.trigger("click");
    await settle(2);
    const row = card(`rigly:${ADDR}`).find('[data-testid="pool-card-worker"]');
    // no label: the payout address stands for the worker
    expect(row.find('[data-testid="pool-card-worker-label"]').text()).toBe(
      `${ADDR.slice(0, 8)}…${ADDR.slice(-6)}`
    );
    expect(
      card(`rigly:${ADDR}`).find('[data-testid="pool-card-account"]').exists()
    ).toBe(false);
    expect(row.attributes("aria-pressed")).toBe("true");
    await row.trigger("click");
    await settle(2);
    // the primary keeps its place and password
    expect(s.hashuPoolId).toBe("rigly-block-party");
    expect(s.hashuWorkerPassword).toBe("pw");
    expect(s.hashuFallbackPools).toHaveLength(1);
  });

  it("marks a worker still being delivered", async () => {
    wallet.invoiceHistory = [
      {
        ...sentTo("q1", VIA, "alice.rig1"),
        status: "pending",
        poolTih: [{ pool_url: VIA, worker_name: "alice.rig1", tih: 700 }],
      },
    ];
    const w = await mountCards();
    await w.find('[data-testid="auto-pool-card"]').trigger("click");
    await settle(2);
    expect(w.find('[data-testid="pool-card-worker-active"]').exists()).toBe(
      true
    );
  });

  it("does nothing on an auto card with no rows", async () => {
    const AutoPoolCard = (await import("../AutoPoolCard.vue")).default;
    wrapper = await mountApp(AutoPoolCard, {
      props: {
        card: {
          key: "host:x",
          host: "x",
          poolUrl: "",
          name: "x",
          provider: null,
          owner: "",
          workers: [],
          tih: 0,
          redemptions: 0,
          active: false,
          sent: [],
          setup: null,
        },
      },
    });
    await wrapper.find('[data-testid="auto-pool-card"]').trigger("click");
    expect(useSettingsStore().hashuPoolId).toBe(OTHER_POOL_ID);
  });

  it("orders the cards: top card redeems, the next ones are backups", async () => {
    const HP = "stratum+tcp://stratum.hashpool.dev:34256";
    wallet.invoiceHistory = [
      sentTo("q1", CK, `${ADDR}.solo`),
      sentTo("q2", VIA, "me.via"),
      sentTo("q3", HP, "02ab.hashu"),
    ];
    const w = await mountCards();
    const keys = () =>
      w
        .findAll('[data-testid="pool-card-slot"]')
        .map((c) => c.attributes("data-card-key"));
    // each card's place in the order, by its up arrow
    const num = (key: string) =>
      w
        .find(
          `[data-card-key="${key}"] .more-vert-icon [data-testid="pool-order-number"]`
        )
        .text();
    expect(keys()).toEqual([
      "auto:host:solo.ckpool.org",
      "auto:host:btc.viabtc.io",
      "auto:host:stratum.hashpool.dev",
    ]);
    // the top card has no up arrow; the others do
    const up = (key: string) =>
      w.find(`[data-card-key="${key}"] [data-testid="auto-pool-up"]`);
    expect(up("auto:host:solo.ckpool.org").exists()).toBe(false);
    expect(up("auto:host:btc.viabtc.io").exists()).toBe(true);
    // a tap only selects; the up arrow moves hashpool up one place
    // without picking or opening the card
    await w
      .find(
        '[data-card-key="auto:host:btc.viabtc.io"] [data-testid="auto-pool-card"]'
      )
      .trigger("click");
    await settle(2);
    expect(useSettingsStore().hashuWorkerName).toBe("");
    const opened = usePoolAccountsStore().selectedCard;
    await up("auto:host:stratum.hashpool.dev").trigger("click");
    await settle(2);
    expect(usePoolAccountsStore().selectedCard).toBe(opened);
    expect(keys()).toEqual([
      "auto:host:solo.ckpool.org",
      "auto:host:stratum.hashpool.dev",
      "auto:host:btc.viabtc.io",
    ]);
    // once more and it's the primary, the cards under it backups, in order
    await up("auto:host:stratum.hashpool.dev").trigger("click");
    await settle(2);
    expect(up("auto:host:stratum.hashpool.dev").exists()).toBe(false);
    // it shows 1, no Primary chip
    expect(num("auto:host:stratum.hashpool.dev")).toBe("1");
    expect(w.text()).not.toContain("Primary");
    const s = useSettingsStore();
    expect(s.hashuWorkerName).toBe("02ab.hashu");
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual([
      `${ADDR}.solo`,
      "me.via",
    ]);
    expect(keys()).toEqual([
      "auto:host:stratum.hashpool.dev",
      "auto:host:solo.ckpool.org",
      "auto:host:btc.viabtc.io",
    ]);
    // the number sits right by the menu, the up arrow on its left
    const row = w.find(
      '[data-card-key="auto:host:solo.ckpool.org"] .more-vert-icon'
    ).element;
    const ids = Array.from(row.querySelectorAll("[data-testid]"))
      .map((e) => e.getAttribute("data-testid"))
      .filter((id) =>
        /auto-pool-up|pool-order-number|auto-pool-menu/.test(id!)
      );
    expect(ids.slice(0, 3)).toEqual([
      "auto-pool-up",
      "pool-order-number",
      "auto-pool-menu",
    ]);
    expect(num("auto:host:solo.ckpool.org")).toBe("2");
    expect(num("auto:host:btc.viabtc.io")).toBe("3");
    // moving the last card to the top: everything moves down one
    (w.vm as any).moveTo(2, 0);
    await settle(2);
    expect(s.hashuWorkerName).toBe("me.via");
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual([
      "02ab.hashu",
      `${ADDR}.solo`,
    ]);
    expect(keys()).toEqual([
      "auto:host:btc.viabtc.io",
      "auto:host:stratum.hashpool.dev",
      "auto:host:solo.ckpool.org",
    ]);
    expect(num("auto:host:btc.viabtc.io")).toBe("1");
    expect(num("auto:host:solo.ckpool.org")).toBe("3");
    expect(usePoolAccountsStore().cardOrder).toEqual(keys());
    // dropping a card where it was changes nothing
    (w.vm as any).moveTo(1, 1);
    expect(s.hashuWorkerName).toBe("me.via");
    // the top card can't move up
    (w.vm as any).moveUp(0);
    expect(s.hashuWorkerName).toBe("me.via");
  });

  it("shows a pool card's place in the order", async () => {
    const a = usePoolAccountsStore().add({ provider: "ocean", address: ADDR });
    useSettingsStore().hashuFallbackPools = [
      { poolId: "ocean", poolUrl: "", workerName: ADDR, workerPassword: "" },
    ];
    const PoolAccountCard = (await import("../PoolAccountCard.vue")).default;
    wrapper = await mountApp(PoolAccountCard, {
      props: { account: a, sent: [], backup: 1, position: 2 },
    });
    await settle(2);
    const n = wrapper.find('[data-testid="pool-order-number"]');
    expect(n.text()).toBe("2");
    expect(n.attributes("data-used")).toBe("true");
    expect(wrapper.text()).not.toContain("Backup");
    // past the last backup redemptions don't use it: grey
    await wrapper.setProps({ position: 5 });
    expect(n.attributes("data-used")).toBe("false");
    await wrapper.setProps({ position: 2 });
    // its up arrow asks to move up and doesn't pick the card
    await wrapper.find('[data-testid="pool-account-up"]').trigger("click");
    expect(wrapper.emitted("move-up")).toHaveLength(1);
    expect(wrapper.emitted("select")).toBeUndefined();
    expect(useSettingsStore().hashuPoolId).toBe(OTHER_POOL_ID);
    // the top card has none
    await wrapper.setProps({ top: true });
    expect(wrapper.find('[data-testid="pool-account-up"]').exists()).toBe(
      false
    );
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

describe("realized hash price", () => {
  const from = () =>
    Math.floor(new Date(2026, 11, 1, 10, 0, 0).getTime() / 1000);
  /** OCEAN with earnings since the first redemption (ranged earnpay). */
  function withEarnings(earned: number) {
    const base = oceanFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        /\/earnpay\/[^/]+\/\d+\/\d+$/.test(url)
          ? json({
              result: {
                earnings: [
                  // before the first redemption: not Hashu's
                  { ts: "2026-11-20T00:00:00", satoshis_net_earned: 999 },
                  ...(earned
                    ? [
                        {
                          ts: "2026-12-03T00:00:00",
                          satoshis_net_earned: earned,
                        },
                      ]
                    : []),
                ],
                payouts: [
                  {
                    ts: "2026-12-04T00:00:00",
                    on_chain_txid: "e".repeat(64),
                    total_satoshis_net_paid: 60,
                  },
                ],
              },
            })
          : base(url)
      )
    );
  }

  beforeEach(() => {
    const s = useSettingsStore();
    s.hashuDisplayUnit = "PiH";
    s.hashuAutoScaleUnit = false;
    wallet.invoiceHistory = [
      redemption("q1", {
        poolTih: [{ pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 2048 }],
      }),
    ];
  });

  it("shows sats credited since the first redemption per hash sent, in Accounting", async () => {
    withEarnings(100);
    addOcean();
    wrapper = await mountApp(AccountingPage);
    await settle(6);
    const row = wrapper.find('[data-testid="accounting-realized"]');
    expect(row.find('[data-testid="accounting-realized-price"]').text()).toBe(
      "50 sats/PiH"
    );
    expect(row.text()).toContain("OCEAN");
    expect(row.find('[data-testid="accounting-realized-note"]').text()).toBe(
      "100 sat since Dec 1 for 2 PiH, 60 sat paid out"
    );
    useUiStore().hideBalance = true;
    await settle();
    expect(row.find('[data-testid="accounting-realized-price"]').text()).toBe(
      "****"
    );
    expect(row.find('[data-testid="accounting-realized-note"]').text()).toBe(
      "**** since Dec 1 for 2 PiH, **** paid out"
    );
    expect(
      (fetch as any).mock.calls.some((c: any[]) =>
        String(c[0]).includes(`/earnpay/${ADDR}/${from()}/`)
      )
    ).toBe(true);
  });

  it("is not on the details view any more", async () => {
    withEarnings(100);
    const a = addOcean();
    const w = await mountDetails(a.id);
    expect(w.find('[data-testid="pool-details-stats"]').exists()).toBe(true);
    expect(w.find('[data-testid="pool-account-realized"]').exists()).toBe(
      false
    );
    expect(usePoolAccountsStore().byId[a.id].stats?.sinceSent?.earnedSats).toBe(
      100
    );
  });

  it("says not yet with nothing credited, and the card shows no price", async () => {
    withEarnings(0);
    addOcean();
    wrapper = await mountApp(AccountingPage);
    await settle(6);
    expect(
      wrapper.find('[data-testid="accounting-realized-price"]').text()
    ).toBe("Not yet");
    wrapper.unmount();
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(6);
    expect(wrapper.find('[data-testid="pool-account-realized"]').exists()).toBe(
      false
    );
  });

  it("asks again once the history loads after the view opened", async () => {
    const sent = wallet.invoiceHistory;
    wallet.invoiceHistory = [];
    withEarnings(100);
    const a = addOcean();
    const w = await mountDetails(a.id);
    expect(w.find('[data-testid="pool-account-realized"]').exists()).toBe(
      false
    );
    wallet.invoiceHistory = sent;
    (w.vm as any).$options.watch.since.call(w.vm, from(), undefined);
    await settle(6);
    expect(usePoolAccountsStore().byId[a.id].stats?.sinceSent?.earnedSats).toBe(
      100
    );
  });

  it("is left out with nothing sent to the address", async () => {
    wallet.invoiceHistory = [];
    withEarnings(100);
    const a = addOcean();
    const w = await mountDetails(a.id);
    expect(w.find('[data-testid="pool-account-realized"]').exists()).toBe(
      false
    );
  });
});

describe("Hashpool's stratum card", () => {
  const HP_MINT = "https://mint.hashpool.dev";
  const KEY = "02" + "ab".repeat(32);
  const DAY = `hash_${KEY}_9`;

  it("holds the mine's unconverted ehash, per day when opened", async () => {
    const { useMintsStore } = await import("src/stores/mints");
    const { useProofsStore } = await import("src/stores/proofs");
    const { useHashpoolStore } = await import("src/stores/hashpool");
    useHashpoolStore().refresh = vi.fn(async () => {}) as any;
    const mints = useMintsStore();
    mints.mints = [
      {
        url: HP_MINT,
        keys: [],
        keysets: [{ id: "hd", unit: DAY, active: true }],
        info: { nuts: { 4: { methods: [{ method: "ehash", unit: DAY }] } } },
      } as any,
    ];
    useProofsStore().proofs = [{ id: "hd", amount: 5, secret: "e" }] as any;
    const store = usePoolAccountsStore();
    expect(store.hashpoolStratums).toEqual([
      { mintUrl: HP_MINT, host: "stratum.hashpool.dev", port: 34256 },
    ]);
    // nothing sent there yet: the card is still there, with no Sent chip
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(6);
    const card = wrapper.find('[data-testid="auto-pool-card"]');
    expect(card.attributes("data-key")).toBe("host:stratum.hashpool.dev");
    expect(wrapper.find('[data-testid="auto-pool-name"]').text()).toBe(
      "Hashpool"
    );
    expect(wrapper.find('[data-testid="auto-pool-pending"]').text()).toContain(
      "5 ehash"
    );
    expect(wrapper.find('[data-testid="auto-pool-sent"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="hashpool-shares"]').exists()).toBe(
      false
    );
    // the balance shows the top card when none is selected
    expect(store.shownCard?.key).toBe("auto:host:stratum.hashpool.dev");
    await card.trigger("click");
    await settle(2);
    expect(wrapper.find('[data-testid="hashpool-shares"]').exists()).toBe(true);
    useUiStore().hideBalance = true;
    await settle();
    expect(wrapper.find('[data-testid="auto-pool-pending"]').text()).toContain(
      "****"
    );
    mints.mints = [];
  });
});

describe("Hashpool as the default main pool", () => {
  it("ranks its empty card as Primary while it is the main pool", async () => {
    const HP_MINT = "https://mint.hashpool.dev";
    const { useMintsStore } = await import("src/stores/mints");
    const mints = useMintsStore();
    mints.mints = [
      {
        url: HP_MINT,
        keys: [],
        keysets: [],
        info: {
          nuts: { 4: { methods: [{ method: "ehash", unit: "hash_x" }] } },
        },
      } as any,
    ];
    const settings = useSettingsStore();
    const store = usePoolAccountsStore();
    const card = () =>
      store.cards.find((c) => c.key === "auto:host:stratum.hashpool.dev")!;
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = "";
    expect(card().choice).toBeNull();
    settings.hashuPoolId = `hashpool:${HP_MINT}`;
    expect(card().choice).toBeNull();
    settings.hashuPoolUrl = "stratum+tcp://stratum.hashpool.dev:34256";
    settings.hashuWorkerName = "02ab.hashu";
    expect(card().choice).toEqual({
      poolId: `hashpool:${HP_MINT}`,
      poolUrl: "stratum+tcp://stratum.hashpool.dev:34256",
      workerName: "02ab.hashu",
    });
    expect(cardRank(card(), settings as any)).toBe(0);
    settings.hashuPoolId = "ocean";
    settings.hashuPoolUrl = "";
    settings.hashuWorkerName = "";
    mints.mints = [];
  });
});

describe("adding and removing workers on a pool card", () => {
  const VIA = "stratum+tcp://btc.viabtc.io:3333";
  const reported = (quote: string, poolUrl: string, worker: string) => ({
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
    poolTih: [{ pool_url: poolUrl, worker_name: worker, tih: 1500 }],
  });
  const mountCards = async () => {
    wrapper = await mountApp(PoolAccountsSection, {
      global: { mocks: { $router: { push } } },
    });
    await settle(6);
    return wrapper;
  };
  /** A card's settings page (its vertical dots > Settings). */
  const mountSettings = async (query: Record<string, string>) => {
    wrapper?.unmount();
    wrapper = await mountApp(CardSettingsPage, {
      global: { mocks: { $route: { query }, $router: { push } } },
    });
    await settle(6);
    return wrapper;
  };
  beforeEach(() => {
    const store = usePoolAccountsStore();
    store.addedWorkers = [];
    store.hiddenWorkers = [];
  });

  it("adds a worker that leads the pool's worker list, and removes one", async () => {
    wallet.invoiceHistory = [
      redemption("q1", {
        poolTih: [{ pool_url: OCEAN, worker_name: `${ADDR}.hashu`, tih: 2000 }],
      }),
    ];
    const a = addOcean();
    const store = usePoolAccountsStore();
    // the open card lists its workers but adds and removes none: that's
    // on its settings page
    const cards = await mountCards();
    const onCard = () => cards.find('[data-testid="pool-account-card"]');
    await onCard().trigger("click");
    await settle(2);
    expect(onCard().findAll('[data-testid="pool-card-worker"]')).toHaveLength(
      1
    );
    expect(onCard().find('[data-testid="pool-card-add-worker"]').exists()).toBe(
      false
    );
    expect(
      onCard().find('[data-testid="pool-card-worker-remove"]').exists()
    ).toBe(false);
    const w = await mountSettings({ pool: a.id });
    expect(w.text()).toContain("OCEAN");
    expect(w.find('[data-testid="card-settings-all-pools"]').exists()).toBe(
      true
    );
    const card = () => w.find('[data-testid="card-settings-workers"]');
    // the add button opens a field starting with the card's account
    await card().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    const input = () => card().find('[data-testid="pool-card-worker-input"]');
    expect((input().element as HTMLInputElement).value).toBe(`${ADDR}.`);
    await card().find('[data-testid="pool-card-worker-save"]').trigger("click");
    await settle();
    expect(card().text()).toContain("Enter a worker name");
    await input().setValue(`${ADDR}.rig 9`);
    await input().trigger("keyup", { key: "Enter" });
    await settle();
    expect(card().text()).toContain("No spaces");
    await input().setValue(`${ADDR}.rig9`);
    await input().trigger("keyup", { key: "Enter" });
    await settle(2);
    expect(card().find('[data-testid="pool-card-worker-input"]').exists()).toBe(
      false
    );
    const labels = () =>
      card()
        .findAll('[data-testid="pool-card-worker-label"]')
        .map((r) => r.text());
    expect(labels()).toEqual(["hashu", "rig9"]);
    expect(store.workersAt(OCEAN)[0]).toBe(`${ADDR}.rig9`);

    // removing a worker drops it from the card and the suggestions only
    await card()
      .findAll('[data-testid="pool-card-worker-remove"]')[0]
      .trigger("click");
    await settle(2);
    expect(labels()).toEqual(["rig9"]);
    expect(store.workersAt(OCEAN)).not.toContain(`${ADDR}.hashu`);
    expect(wallet.invoiceHistory).toHaveLength(1);
    // adding it again puts it back with its TiH
    await card().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    await input().setValue(`${ADDR}.hashu`);
    await input().trigger("keyup", { key: "Enter" });
    await settle(2);
    expect(labels()).toEqual(["hashu", "rig9"]);
    // cancel and Esc close the field without adding
    await card().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    await card()
      .find('[data-testid="pool-card-worker-cancel"]')
      .trigger("click");
    await settle();
    expect(card().find('[data-testid="pool-card-worker-input"]').exists()).toBe(
      false
    );
    await card().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    await input().trigger("keyup", { key: "Escape" });
    await settle();
    expect(card().find('[data-testid="pool-card-worker-input"]').exists()).toBe(
      false
    );
    // a removed added worker leaves the added list too
    await card()
      .findAll('[data-testid="pool-card-worker-remove"]')[1]
      .trigger("click");
    await settle(2);
    expect(store.addedWorkers.map((a) => a.workerName)).toEqual([
      `${ADDR}.hashu`,
    ]);
  });

  it("adds on an auto card, a payout address at Rigly, a new key at Hashpool", async () => {
    const HP = "stratum+tcp://stratum.hashpool.dev:34256";
    const ADDR2 = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
    wallet.invoiceHistory = [
      reported("q1", VIA, "alice.rig1"),
      reported("q2", HP, "02old.hashu"),
    ];
    usePoolAccountsStore().add({ provider: "rigly", address: ADDR });
    const { useMintsStore } = await import("src/stores/mints");
    const { useHashpoolStore } = await import("src/stores/hashpool");
    const { useHashpoolMinerStore } = await import("src/stores/hashpoolMiner");
    useHashpoolStore().refresh = vi.fn(async () => {}) as any;
    const miner = useHashpoolMinerStore();
    let user = "02cur.hashu";
    const stratum = vi
      .spyOn(miner, "stratum")
      .mockImplementation(async () => ({ user } as any));
    const rotate = vi.spyOn(miner, "rotateKey").mockImplementation(async () => {
      user = "02new.hashu";
      return 2;
    });
    const DAY = `hash_02${"ab".repeat(32)}_9`;
    useMintsStore().mints = [
      {
        url: "https://mint.hashpool.dev",
        keys: [],
        keysets: [{ id: "hd", unit: DAY, active: true }],
        info: { nuts: { 4: { methods: [{ method: "ehash", unit: DAY }] } } },
      } as any,
    ];
    const store = usePoolAccountsStore();
    store.addedWorkers = [{ poolUrl: HP, workerName: "02cur.hashu" }];
    // each card's workers are managed on its settings page
    let w = await mountSettings({ auto: "host:btc.viabtc.io" });
    const via = () => w.find('[data-testid="card-settings-workers"]');
    await via().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    const viaInput = via().find('[data-testid="pool-card-worker-input"]');
    expect((viaInput.element as HTMLInputElement).value).toBe("alice.");
    await viaInput.setValue("alice.rig2");
    await viaInput.trigger("keyup", { key: "Enter" });
    await settle(2);
    expect(store.addedWorkers[0]).toEqual({
      poolUrl: VIA,
      workerName: "alice.rig2",
    });
    expect(via().findAll('[data-testid="pool-card-worker"]')).toHaveLength(2);
    // not Hashpool: no auto-convert here
    expect(w.find('[data-testid="hashpool-autoswap"]').exists()).toBe(false);

    // Rigly: a worker is a payout address; a new one gets its own card
    w = await mountSettings({ pool: store.accounts[0].id });
    const rigly = () => w.find('[data-testid="card-settings-workers"]');
    await rigly().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    const rInput = () => rigly().find('[data-testid="pool-card-worker-input"]');
    expect((rInput().element as HTMLInputElement).value).toBe("");
    expect(rigly().text()).toContain("Payout address");
    await rInput().setValue("not-an-address");
    await rInput().trigger("keyup", { key: "Enter" });
    await settle();
    expect(rigly().text()).toContain("Not a Bitcoin address");
    await rInput().setValue(ADDR2);
    await rInput().trigger("keyup", { key: "Enter" });
    await settle(3);
    expect(store.addedWorkers[0].workerName).toBe(`${RIGLY_PRE}.${ADDR2}`);
    expect(store.autoCards.some((c) => c.key === `rigly:${ADDR2}`)).toBe(true);

    // Hashpool: adding switches to a new mining key; the current key stays
    w = await mountSettings({ auto: "host:stratum.hashpool.dev" });
    const hp = () => w.find('[data-testid="card-settings-workers"]');
    // and its paid ehash auto-converts to sats from here too
    expect(w.find('[data-testid="hashpool-autoswap"]').text()).toContain(
      "Auto-convert to sats"
    );
    const removeFor = (name: string) =>
      hp().find(
        `[data-worker="${name}"] [data-testid="pool-card-worker-remove"]`
      );
    expect(removeFor("02old.hashu").exists()).toBe(true);
    expect(removeFor("02cur.hashu").exists()).toBe(false);
    const add = hp().find('[data-testid="pool-card-add-worker"]');
    expect(add.text()).toContain("New mining key");
    await add.trigger("click");
    await settle(3);
    const ok = [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Switch key")
    ) as HTMLButtonElement;
    ok.click();
    await settle(6);
    expect(rotate).toHaveBeenCalledWith("https://mint.hashpool.dev");
    expect(store.addedWorkers[0]).toEqual({
      poolUrl: HP,
      workerName: "02new.hashu",
    });
    expect(removeFor("02cur.hashu").exists()).toBe(true);
    expect(removeFor("02new.hashu").exists()).toBe(false);
    // removing an old key keeps its TiH (the history stays)
    await removeFor("02old.hashu").trigger("click");
    await settle(2);
    expect(hp().find('[data-worker="02old.hashu"]').exists()).toBe(false);
    expect(wallet.invoiceHistory).toHaveLength(2);

    // a failed switch says why
    rotate.mockRejectedValueOnce(new Error("wallet has no seed words yet"));
    await hp().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle(3);
    (
      [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Switch key")
      ) as HTMLButtonElement
    ).click();
    await settle(6);
    expect(store.addedWorkers[0].workerName).toBe("02new.hashu");
    // a key that can't be read leaves every key in place
    stratum.mockRejectedValue(new Error("no seed"));
    w = await mountSettings({ auto: "host:stratum.hashpool.dev" });
    expect(w.find('[data-testid="pool-card-worker-remove"]').exists()).toBe(
      false
    );
    stratum.mockRestore();
    rotate.mockRestore();
    useMintsStore().mints = [];
  });

  it("starts a new worker with a fresh address from the payout xpub", async () => {
    const xpub = usePayoutXpubStore();
    xpub.setXpub(ZPUB);
    xpub.indexes = {};
    xpub.extra = {};
    const own = xpub.addressFor("ocean") as string;
    addOcean({ address: own });
    usePoolAccountsStore().add({ provider: "rigly", address: ADDR });
    const store = usePoolAccountsStore();
    let w = await mountSettings({ pool: store.accounts[0].id });
    const ocean = () => w.find('[data-testid="card-settings-workers"]');
    await ocean().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    const input = () => ocean().find('[data-testid="pool-card-worker-input"]');
    const fresh = (input().element as HTMLInputElement).value;
    expect(fresh).toMatch(/^bc1q/);
    expect(fresh).not.toBe(own);
    // cancelled: nothing handed out
    await input().trigger("keyup", { key: "Escape" });
    await settle();
    expect(xpub.nextIndex()).toBe(1);
    await ocean().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    expect((input().element as HTMLInputElement).value).toBe(fresh);
    await input().setValue(`${fresh}.rig2`);
    await input().trigger("keyup", { key: "Enter" });
    await settle(2);
    expect(xpub.ownsAddress(fresh)).toBe(true);
    expect(xpub.nextIndex()).toBe(2);

    w = await mountSettings({ pool: store.accounts[1].id });
    const rigly = () => w.find('[data-testid="card-settings-workers"]');
    await rigly().find('[data-testid="pool-card-add-worker"]').trigger("click");
    await settle();
    const rInput = rigly().find('[data-testid="pool-card-worker-input"]');
    const next = (rInput.element as HTMLInputElement).value;
    expect(next).toMatch(/^bc1q/);
    await rInput.trigger("keyup", { key: "Enter" });
    await settle(2);
    // Rigly had no xpub address yet: this one is now its own
    expect(xpub.addressFor("rigly")).toBe(next);
    expect(usePoolAccountsStore().addedWorkers[0].workerName).toBe(
      `${RIGLY_PRE}.${next}`
    );
    xpub.setXpub("");
  });

  it("refuses a worker with no pool to go to", () => {
    const store = usePoolAccountsStore();
    expect(store.addWorker("", "alice.rig1")).toBe("pool");
    expect(store.addWorker(VIA, " ")).toBe("empty");
    expect(store.addedWorkers).toEqual([]);
  });
});
