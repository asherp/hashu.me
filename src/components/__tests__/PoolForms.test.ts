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
import { useSettingsStore } from "src/stores/settings";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useMintsStore } from "src/stores/mints";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { usePriceStore } from "src/stores/price";

const KEY = "02" + "ab".repeat(32);
const POOL = "https://pool.example";
const hashpoolMint = {
  url: POOL,
  keys: [],
  keysets: [],
  info: {
    nuts: { 4: { methods: [{ method: "ehash", unit: `hash_${KEY}_1` }] } },
  },
};

let PoolSettingsForm: any;
let FallbackPoolsForm: any;
let PoolSettings: any;
let WelcomePoolSetup: any;
let HashpoolMinerDialog: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PoolSettingsForm = (await import("../PoolSettingsForm.vue")).default;
  FallbackPoolsForm = (await import("../FallbackPoolsForm.vue")).default;
  PoolSettings = (await import("src/pages/settings/PoolSettings.vue")).default;
  WelcomePoolSetup = (await import("src/pages/welcome/WelcomePoolSetup.vue"))
    .default;
  HashpoolMinerDialog = (await import("../HashpoolMinerDialog.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function mountIt(c: any, props: any = {}) {
  wrapper = await mountApp(c, {
    props,
    global: { stubs: { RouterLink: true } },
  });
  await settle();
  return wrapper;
}

/** The explainer behind a "?" help chip. */
function helpText(w: VueWrapper<any>, testid: string): string {
  return w.findComponent(`[data-testid="${testid}"]`).props("text");
}

describe("pool form", () => {
  it("offers Hashpool mines, presets and another pool", async () => {
    useMintsStore().mints = [hashpoolMint as any];
    const w = await mountIt(PoolSettingsForm);
    expect(w.vm.poolOptions.map((o: any) => o.value)).toEqual(
      expect.arrayContaining([`hashpool:${POOL}`, "ocean", "braiins", "other"])
    );
    expect(w.vm.poolOptions[0].label).toMatch(/pool\.example/);
  });

  it("links a preset's setup guide on the redeeming mine", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    const w = await mountIt(PoolSettingsForm, {
      mintUrl: "https://mine.example/",
    });
    expect(w.vm.preset.name).toBe("OCEAN");
    expect(w.vm.guideUrl).toBe("https://mine.example/redeem/ocean.html");
    expect(w.vm.poolUrlValid).toBe(true);
    settings.hashuPoolId = "other";
    settings.hashuPoolUrl = "http://nope";
    await settle();
    expect(w.vm.guideUrl).toBe("");
    expect(w.vm.poolUrlValid).toBe(false);
    expect(w.find('[data-testid="pool-url"]').exists()).toBe(true);
  });

  it("fills in a Hashpool mine's login, and clears it when leaving", async () => {
    useMintsStore().mints = [hashpoolMint as any];
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "pool.example",
      port: 3333,
      user: "npub.rig",
      password: "x",
    })) as any;
    const settings = useSettingsStore();
    const w = await mountIt(PoolSettingsForm);
    settings.hashuPoolId = `hashpool:${POOL}`;
    await settle();
    expect(settings.hashuPoolUrl).toBe("stratum+tcp://pool.example:3333");
    expect(settings.hashuWorkerName).toBe("npub.rig");
    expect(w.vm.hashpoolHost).toBe("stratum.pool.example:34256");
    expect(w.text()).toContain("stratum.pool.example:34256");
    const opt = w.vm.poolOptions.find(
      (o: { value: string }) => o.value === `hashpool:${POOL}`
    );
    expect(opt.label).toContain("stratum.pool.example:34256");
    expect(opt.label).not.toContain("https://");
    expect(helpText(w, "pool-hashpool-note")).toContain(
      "stratum.pool.example:34256 under this wallet's key"
    );
    settings.hashuPoolId = "ocean";
    await settle();
    expect(settings.hashuPoolUrl).toBe("");
    expect(settings.hashuWorkerName).toBe("");
  });

  it("shows why a Hashpool login can't be made", async () => {
    useHashpoolMinerStore().stratum = vi.fn(async () => {
      throw new Error("no wallet key");
    }) as any;
    useSettingsStore().hashuPoolId = `hashpool:${POOL}`;
    const w = await mountIt(PoolSettingsForm);
    await settle();
    expect(w.vm.hashpoolError).toBe("no wallet key");
    expect(w.find('[data-testid="pool-hashpool-error"]').text()).toBe(
      "no wallet key"
    );
  });
});

describe("worker from the pool card", () => {
  const BRAIINS = "stratum+ssl://stratum.braiins.com:3443";
  async function addCard(workerName: string, password?: string) {
    const { usePoolAccountsStore } = await import("src/stores/poolAccounts");
    usePoolAccountsStore().addedWorkers = [
      { poolUrl: BRAIINS, workerName, password },
    ];
  }

  it("fills an empty worker from the pool's card", async () => {
    await addCard("alice.rig", "pw");
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    settings.hashuWorkerName = "";
    await mountIt(PoolSettingsForm);
    expect(settings.hashuWorkerName).toBe("alice.rig");
    expect(settings.hashuWorkerPassword).toBe("pw");
  });

  it("keeps a worker already set", async () => {
    await addCard("alice.rig");
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    settings.hashuWorkerName = "bob";
    settings.hashuWorkerPassword = "old";
    await mountIt(PoolSettingsForm);
    expect(settings.hashuWorkerName).toBe("bob");
    expect(settings.hashuWorkerPassword).toBe("old");
  });

  it("takes the card's worker when another pool is picked", async () => {
    await addCard("alice.rig");
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = "bc1qold";
    settings.hashuWorkerPassword = "old";
    const w = await mountIt(PoolSettingsForm);
    w.vm.selectedPool = "braiins";
    await settle();
    expect(settings.hashuWorkerName).toBe("alice.rig");
    expect(settings.hashuWorkerPassword).toBe("");
    // A pool without a card leaves the worker alone.
    w.vm.selectedPool = "other";
    await settle();
    expect(settings.hashuWorkerName).toBe("alice.rig");
  });
});

describe("redeem settings follow the pool cards", () => {
  const BRAIINS = "stratum+ssl://stratum.braiins.com:3443";
  const OCEAN_URL = "stratum+tcp://mine.ocean.xyz:3334";
  async function store() {
    const { usePoolAccountsStore } = await import("src/stores/poolAccounts");
    const { useWalletStore } = await import("src/stores/wallet");
    // The wallet store needs a component to start in.
    await mountIt({ setup: () => (useWalletStore(), () => null) });
    const pools = usePoolAccountsStore();
    pools.addedWorkers = [
      { poolUrl: BRAIINS, workerName: "alice.rig" },
      { poolUrl: OCEAN_URL, workerName: "bc1qabc" },
    ];
    return pools;
  }

  it("makes the cards after the main one its backups", async () => {
    const pools = await store();
    const s = useSettingsStore();
    s.hashuPoolId = "braiins";
    s.hashuWorkerName = "alice.rig";
    s.hashuFallbackPools = [
      {
        poolId: "braiins",
        poolUrl: "",
        workerName: "alice.rig",
        workerPassword: "x",
      },
    ];
    pools.followCards();
    expect(s.hashuWorkerName).toBe("alice.rig");
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual(["bc1qabc"]);
  });

  it("fills an empty main worker from its card first", async () => {
    const pools = await store();
    const s = useSettingsStore();
    s.hashuPoolId = "braiins";
    s.hashuWorkerName = "";
    s.hashuFallbackPools = [];
    pools.followCards();
    expect(s.hashuWorkerName).toBe("alice.rig");
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual(["bc1qabc"]);
  });

  it("changes nothing when the main pool has no card", async () => {
    const pools = await store();
    const s = useSettingsStore();
    s.hashuPoolId = "other";
    s.hashuPoolUrl = "stratum+tcp://typed.example:3333";
    s.hashuWorkerName = "";
    s.hashuFallbackPools = [];
    pools.followCards();
    expect(s.hashuWorkerName).toBe("");
    s.hashuWorkerName = "me";
    pools.followCards();
    expect(s.hashuPoolUrl).toBe("stratum+tcp://typed.example:3333");
    expect(s.hashuFallbackPools).toEqual([]);
  });
});

describe("mine with a pool list", () => {
  const MINE = "https://mine.example";

  it("offers only listed pools, keeps the chosen one, and says it's refused", async () => {
    useMintsStore().mints = [hashpoolMint as any];
    usePriceStore().hashuRedeemPools = {
      [MINE]: ["mine.ocean.xyz", "stratum.pool.example:34256"],
    };
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    const w = await mountIt(PoolSettingsForm, { mintUrl: MINE });
    expect(w.vm.poolOptions.map((o: any) => o.value)).toEqual([
      `hashpool:${POOL}`,
      "ocean",
      "other",
    ]);
    expect(w.find('[data-testid="pool-unlisted"]').exists()).toBe(false);

    settings.hashuPoolId = "other";
    settings.hashuPoolUrl = "stratum+tcp://mine.hashu.io:3333";
    await settle();
    expect(w.vm.unlisted).toBe("mine.hashu.io");
    expect(w.find('[data-testid="pool-unlisted"]').text()).toMatch(
      /doesn't redeem to mine\.hashu\.io/
    );

    // A preset the mine doesn't list stays in the picker while chosen.
    settings.hashuPoolId = "viabtc";
    await settle();
    expect(w.vm.poolOptions.map((o: any) => o.value)).toContain("viabtc");
    expect(w.vm.unlisted).toBe("btc.viabtc.io");
  });

  it("offers every pool without a list or a mine", async () => {
    usePriceStore().hashuRedeemPools = { [MINE]: ["mine.ocean.xyz"] };
    const w = await mountIt(PoolSettingsForm);
    expect(w.vm.poolOptions.map((o: any) => o.value)).toContain("viabtc");
    expect(w.vm.unlisted).toBe("");
  });
});

describe("Hashpool saved as a typed-in URL", () => {
  const HP_URL = "stratum+tcp://stratum.pool.example:34256";
  function mockStratum() {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "stratum.pool.example",
      port: 34256,
      user: `${KEY}.hashu`,
      password: "x",
    })) as any;
    return miner;
  }

  it("shows the main pool as Hashpool and saves it as that mine", async () => {
    useMintsStore().mints = [hashpoolMint as any];
    const miner = mockStratum();
    const settings = useSettingsStore();
    settings.hashuPoolId = "other";
    settings.hashuPoolUrl = HP_URL;
    settings.hashuWorkerName = `${KEY}.hashu`;
    const w = await mountIt(PoolSettingsForm);
    await settle();
    expect(w.vm.selectedPool).toBe(`hashpool:${POOL}`);
    expect(settings.hashuPoolId).toBe(`hashpool:${POOL}`);
    expect(settings.hashuPoolUrl).toBe(HP_URL);
    expect(miner.stratum).toHaveBeenCalledWith(POOL);
    expect(w.find('[data-testid="pool-url"]').exists()).toBe(false);
    expect(w.find('[data-testid="pool-hashpool-note"]').exists()).toBe(true);
    // another URL stays "Other pool"
    settings.hashuPoolId = "other";
    settings.hashuPoolUrl = "stratum+tcp://pool.other:3333";
    await settle();
    expect(w.vm.selectedPool).toBe("other");
    expect(w.find('[data-testid="pool-url"]').exists()).toBe(true);
  });

  it("offers Hashpool for backups and fills in its login", async () => {
    useMintsStore().mints = [hashpoolMint as any];
    mockStratum();
    const settings = useSettingsStore();
    settings.hashuFallbackPools = [
      {
        poolId: "other",
        poolUrl: HP_URL,
        workerName: `${KEY}.old`,
        workerPassword: "",
      },
    ];
    const w = await mountIt(FallbackPoolsForm);
    expect(w.vm.poolOptions[0]).toEqual({
      label: expect.stringContaining("stratum.pool.example:34256"),
      value: `hashpool:${POOL}`,
    });
    expect(w.vm.shownId(settings.hashuFallbackPools[0])).toBe(
      `hashpool:${POOL}`
    );
    expect(w.find('[data-testid="fallback-url-0"]').exists()).toBe(false);
    // leaving Hashpool clears its mining login
    await w.vm.pick(0, "ocean");
    expect(settings.hashuFallbackPools[0]).toEqual({
      poolId: "ocean",
      poolUrl: "",
      workerName: "",
      workerPassword: "",
    });
    await w.vm.pick(0, `hashpool:${POOL}`);
    expect(settings.hashuFallbackPools[0]).toEqual({
      poolId: `hashpool:${POOL}`,
      poolUrl: HP_URL,
      workerName: `${KEY}.hashu`,
      workerPassword: "x",
    });
    // between other pools, the rest of the backup stays
    settings.hashuFallbackPools = [
      { poolId: "ocean", poolUrl: "", workerName: "bc1q", workerPassword: "" },
    ];
    await w.vm.pick(0, "braiins");
    expect(settings.hashuFallbackPools[0].workerName).toBe("bc1q");
    expect(w.vm.shownId(settings.hashuFallbackPools[0])).toBe("braiins");
  });

  it("drops a Hashpool login picked away before it arrives", async () => {
    useMintsStore().mints = [hashpoolMint as any];
    const miner = useHashpoolMinerStore();
    let done: (v: any) => void = () => {};
    miner.stratum = vi.fn(() => new Promise((r) => (done = r))) as any;
    const settings = useSettingsStore();
    settings.hashuFallbackPools = [
      { poolId: "ocean", poolUrl: "", workerName: "", workerPassword: "" },
    ];
    const w = await mountIt(FallbackPoolsForm);
    const p = w.vm.pick(0, `hashpool:${POOL}`);
    await w.vm.pick(0, "braiins");
    done({ host: "h", port: 1, user: "u", password: "x" });
    await p;
    expect(settings.hashuFallbackPools[0].poolId).toBe("braiins");
    expect(settings.hashuFallbackPools[0].workerName).toBe("");
  });
});

describe("worker name help", () => {
  it("sits behind a ? chip, not under the field", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    const w = await mountIt(PoolSettingsForm);
    expect(helpText(w, "pool-worker-help")).toContain(
      "Braiins account username"
    );
    expect(w.text()).not.toContain("Braiins account username");
  });

  it("does the same for a backup pool", async () => {
    const w = await mountIt(FallbackPoolsForm);
    w.vm.add();
    w.vm.update(0, { poolId: "braiins" });
    await settle();
    expect(helpText(w, "fallback-worker-help-0")).toContain(
      "Braiins account username"
    );
    expect(w.text()).not.toContain("Braiins account username");
  });
});

describe("redeem sheet: password and guide live with the cards", () => {
  const BK = "stratum+ssl://stratum.braiins.com:3443";
  function cards() {
    usePoolAccountsStore().addedWorkers = [
      { poolUrl: BK, workerName: "alice.rig", password: "pw" },
      { poolUrl: BK, workerName: "bob.rig" },
    ];
  }

  it("hides password + guide and sends the card's password", async () => {
    cards();
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    settings.hashuWorkerName = "bob.rig";
    settings.hashuWorkerPassword = "";
    const w = await mountIt(PoolSettingsForm, { onRedeem: true });
    expect(w.find('[data-testid="pool-password"]').exists()).toBe(false);
    expect(w.text()).not.toContain("Pool setup guide");
    w.vm.workerInput = "alice.rig";
    expect(settings.hashuWorkerPassword).toBe("pw");
    w.vm.workerInput = "carol";
    expect(settings.hashuWorkerPassword).toBe("");
  });

  it("keeps both off the redeem sheet only", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    const w = await mountIt(PoolSettingsForm);
    expect(w.find('[data-testid="pool-password"]').exists()).toBe(true);
    expect(w.text()).toContain("Pool setup guide");
    settings.hashuWorkerPassword = "mine";
    w.vm.workerInput = "carol";
    expect(settings.hashuWorkerPassword).toBe("mine");
  });

  it("backups take the card's password, no password field", async () => {
    cards();
    const settings = useSettingsStore();
    settings.hashuFallbackPools = [
      { poolId: "braiins", poolUrl: "", workerName: "", workerPassword: "" },
    ];
    const w = await mountIt(FallbackPoolsForm);
    expect(w.find('[data-testid="fallback-password-0"]').exists()).toBe(false);
    await w.find('[data-testid="fallback-worker-0"]').setValue("alice.rig");
    await settle();
    expect(settings.hashuFallbackPools[0].workerPassword).toBe("pw");
    expect(
      w.vm.cardPassword(
        {
          poolId: `hashpool:${POOL}`,
          poolUrl: "",
          workerName: "k",
          workerPassword: "hp",
        },
        "k"
      )
    ).toBe("hp");
  });
});

describe("Rigly Block Party worker", () => {
  const PRE = "3Gk1GfP3bHA6M2ZzK5mHdqbWN1iNsqAenH";
  const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";

  it("takes the payout address and saves Rigly's worker name", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "rigly-block-party";
    const w = await mountIt(PoolSettingsForm);
    expect(w.vm.shortPrefix).toBe("3Gk1GfP3…sqAenH");
    expect(helpText(w, "pool-worker-prefix")).toContain(
      "3Gk1GfP3…sqAenH.<your address>"
    );
    expect(w.text()).toContain("Your BTC payout address");
    await w.find('[data-testid="pool-worker"]').setValue(ADDR);
    await settle();
    expect(settings.hashuWorkerName).toBe(`${PRE}.${ADDR}`);
    expect(w.vm.workerInput).toBe(ADDR);
    expect(w.vm.workerValid).toBe(true);
    expect(w.vm.guideUrl).toMatch(/\/redeem\/rigly-block-party\.html$/);
    await w.find('[data-testid="pool-worker"]').setValue(`${ADDR}.rig`);
    await settle();
    expect(w.vm.workerValid).toBe(false);
    expect(w.text()).toContain("only your BTC payout address");
  });

  it("works the same for a backup pool", async () => {
    const settings = useSettingsStore();
    const w = await mountIt(FallbackPoolsForm);
    w.vm.add();
    w.vm.update(0, { poolId: "rigly-block-party" });
    await settle();
    expect(helpText(w, "fallback-worker-prefix-0")).toContain(
      "3Gk1GfP3…sqAenH."
    );
    expect(helpText(w, "fallback-help")).toContain("next backup");
    await w.find('[data-testid="fallback-worker-0"]').setValue("nope");
    await settle();
    expect(settings.hashuFallbackPools[0].workerName).toBe(`${PRE}.nope`);
    expect(w.vm.workerInput(settings.hashuFallbackPools[0])).toBe("nope");
    expect(w.vm.workerValid(settings.hashuFallbackPools[0])).toBe(false);
    expect(w.text()).toContain("only your BTC payout address");
    await w.find('[data-testid="fallback-worker-0"]').setValue(ADDR);
    expect(w.vm.workerValid(settings.hashuFallbackPools[0])).toBe(true);
  });
});

describe("backup pools", () => {
  it("adds up to three, edits and removes them", async () => {
    const settings = useSettingsStore();
    const w = await mountIt(FallbackPoolsForm);
    for (let i = 0; i < 4; i++) w.vm.add();
    await settle();
    expect(settings.hashuFallbackPools).toHaveLength(3);
    expect(w.find('[data-testid="fallback-add"]').exists()).toBe(false);
    w.vm.update(0, { poolId: "other", poolUrl: "stratum+tcp://b.example:1" });
    expect(w.vm.urlValid(settings.hashuFallbackPools[0])).toBe(true);
    w.vm.update(1, { poolId: "ocean" });
    expect(w.vm.preset(settings.hashuFallbackPools[1]).name).toBe("OCEAN");
    await settle();
    await w.find('[data-testid="fallback-remove-2"]').trigger("click");
    expect(settings.hashuFallbackPools).toHaveLength(2);
    expect(w.vm.poolOptions.at(-1).value).toBe("other");
  });
});

describe("pool settings pages", () => {
  it("shows Hashpool switches only with a Hashpool mine", async () => {
    let w = await mountIt(PoolSettings);
    expect(w.vm.hasHashpoolMine).toBe(false);
    expect(w.find('[data-testid="hashpool-auto-collect"]').exists()).toBe(
      false
    );
    w.unmount();
    useMintsStore().mints = [hashpoolMint as any];
    w = await mountIt(PoolSettings);
    expect(w.find('[data-testid="hashpool-auto-collect"]').exists()).toBe(true);
    const settings = useSettingsStore();
    const before = settings.hashpoolAutoConvert;
    await w.find('[data-testid="hashpool-auto-convert"]').trigger("click");
    expect(settings.hashpoolAutoConvert).toBe(!before);
  });

  it("picks what happens with unencrypted pools", async () => {
    const w = await mountIt(PoolSettings);
    const settings = useSettingsStore();
    expect(settings.hashuPlainPools).toBe("block");
    expect(w.find('[data-testid="plain-pools-help"]').text()).toMatch(
      /Redeem anyway/
    );
    const buttons = w.findAll('[data-testid="plain-pools"] button');
    expect(buttons.map((b) => b.text())).toEqual(["Allow", "Warn", "Block"]);
    await buttons[1].trigger("click");
    expect(settings.hashuPlainPools).toBe("warn");
    expect(w.find('[data-testid="plain-pools-help"]').text()).toMatch(
      /Auto mine goes ahead/
    );
    settings.hashuPlainPools = "block";
  });

  it("sends primary and backup pools to the pool cards", async () => {
    const push = vi.fn();
    wrapper = await mountApp(PoolSettings, {
      global: { stubs: { RouterLink: true }, mocks: { $router: { push } } },
    });
    await settle();
    const w = wrapper;
    // the forms live on the pool cards (and the Redeem sheet) now
    expect(w.find('[data-testid="pool-select"]').exists()).toBe(false);
    expect(w.find('[data-testid="fallback-add"]').exists()).toBe(false);
    const row = w.find('[data-testid="pool-settings-cards"]');
    expect(row.text()).toContain("Primary and backup pools");
    await row.trigger("click");
    const { useUiStore } = await import("src/stores/ui");
    expect(useUiStore().tab).toBe("pools");
    expect(push).toHaveBeenCalledWith("/");
  });

  it("shows the pool form during onboarding", async () => {
    const w = await mountIt(WelcomePoolSetup);
    expect(w.find('[data-testid="pool-select"]').exists()).toBe(true);
  });
});

describe("Hashpool miner dialog", () => {
  async function openFor(mint: string) {
    const miner = useHashpoolMinerStore();
    miner.dialogMint = mint;
    miner.showDialog = false;
    const w = await mountIt(HashpoolMinerDialog);
    miner.showDialog = true;
    await settle();
    return w;
  }

  it("shows the stratum login to point a miner at", async () => {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "pool.example",
      port: 3333,
      user: "npub.rig",
      password: "x",
    })) as any;
    const w = await openFor(POOL);
    expect(w.vm.host).toBe("pool.example");
    expect(w.vm.fields.map((f: any) => [f.id, f.value])).toEqual([
      ["host", "pool.example"],
      ["port", 3333],
      ["user", "npub.rig"],
      ["password", "x"],
    ]);
    expect(document.querySelector('[data-testid="miner-user"]')).not.toBeNull();
  });

  it("saves the worker name and reloads the login", async () => {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "h",
      port: 1,
      user: "u",
      password: "p",
    })) as any;
    const w = await openFor(POOL);
    w.vm.worker = "rig2";
    w.vm.saveWorker();
    await settle();
    expect(miner.minerSettings(POOL).worker).toBe("rig2");
    expect(miner.stratum).toHaveBeenCalledTimes(2);
  });

  it("says why there's no login", async () => {
    useHashpoolMinerStore().stratum = vi.fn(async () => {
      throw new Error("no key yet");
    }) as any;
    const w = await openFor(POOL);
    expect(w.vm.keyError).toBe("no key yet");
    expect(w.vm.fields).toEqual([]);
  });

  it("does nothing without a mine", async () => {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn() as any;
    const w = await openFor("");
    expect(w.vm.host).toBe("");
    expect(miner.stratum).not.toHaveBeenCalled();
  });

  it("sums up the last collect and convert", async () => {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "h",
      port: 1,
      user: "u",
      password: "p",
    })) as any;
    const w = await openFor(POOL);
    expect(w.vm.summary).toBe("");
    miner.lastCollect = { minted: 0 } as any;
    expect(w.vm.summary).toMatch(/nothing new|No new/i);
    miner.lastCollect = { minted: 12 } as any;
    miner.lastConvert = { msat: 5000 } as any;
    expect(w.vm.summary.split(". ").length).toBeGreaterThan(1);
    await settle();
    expect(
      document.querySelector('[data-testid="miner-summary"]')
    ).not.toBeNull();
  });

  it("switches to a new mining key after asking", async () => {
    const miner = useHashpoolMinerStore();
    miner.stratum = vi.fn(async () => ({
      host: "h",
      port: 1,
      user: "u",
      password: "p",
    })) as any;
    miner.rotateKey = vi.fn(async () => {
      miner.saveSettings(POOL, { keyIndex: 1 });
      return 1;
    }) as any;
    const w = await openFor(POOL);
    expect(w.vm.keyIndex).toBe(0);
    expect(
      document.querySelector('[data-testid="miner-key-note"]')?.textContent
    ).toMatch(/Hashpool wallet/);
    let ok: any;
    const dialog = vi
      .spyOn(w.vm.$q, "dialog")
      .mockReturnValue({ onOk: (f: any) => (ok = f) } as any);
    w.vm.confirmNewKey();
    expect(dialog.mock.calls[0][0].message).toMatch(/5 minutes/);
    expect(miner.rotateKey).not.toHaveBeenCalled();
    const success = vi
      .spyOn(w.vm, "notifySuccess")
      .mockImplementation(() => {});
    ok();
    await settle();
    expect(miner.rotateKey).toHaveBeenCalledWith(POOL);
    expect(success).toHaveBeenCalled();
    expect(w.vm.keyIndex).toBe(1);
    await settle();
    expect(
      document.querySelector('[data-testid="miner-key-note"]')?.textContent
    ).toMatch(/key 2/);

    miner.rotateKey = vi.fn(async () => {
      throw new Error("no more mining keys");
    }) as any;
    const fail = vi.spyOn(w.vm, "notifyError").mockImplementation(() => {});
    await w.vm.newKey();
    expect(fail).toHaveBeenCalledWith("no more mining keys");
  });
});
