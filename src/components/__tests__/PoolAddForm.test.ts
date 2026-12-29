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
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import { RIGLY_BLOCK_PARTY_PREFIX } from "src/js/hashu-redeem";
import {
  type PoolSetting,
  addedPassword,
  setDefaultPool,
  setSlotPassword,
} from "src/js/pool-accounts";
import { applyCardOrder, setCardWorker } from "src/js/pool-order";

const BRAIINS = "stratum+ssl://stratum.braiins.com:3443";
const OCEAN = "stratum+tcp://mine.ocean.xyz:3334";
const OWN = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
const ZPUB =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const A0 = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";

let Form: any;
let Page: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  Form = (await import("../PoolAddForm.vue")).default;
  Page = (await import("src/pages/CardSettingsPage.vue")).default;
});

function resetSettings() {
  const s = useSettingsStore() as any;
  s.hashuPoolId = "";
  s.hashuPoolUrl = "";
  s.hashuWorkerName = "";
  s.hashuWorkerPassword = "";
  s.hashuFallbackPools = [];
}

beforeEach(() => {
  localStorage.clear();
  const pools = usePoolAccountsStore();
  pools.addedWorkers = [];
  pools.accounts = [];
  pools.hiddenWorkers = [];
  pools.hiddenAuto = [];
  usePayoutXpubStore().xpub = "";
  resetSettings();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
});

async function mountForm(provider: string) {
  wrapper = await mountApp(Form, { props: { provider } });
  await settle();
  return wrapper;
}

const setting = (over: Partial<PoolSetting> = {}): PoolSetting => ({
  hashuPoolId: "",
  hashuPoolUrl: "",
  hashuWorkerName: "",
  hashuWorkerPassword: "",
  hashuFallbackPools: [],
  ...over,
});

describe("Add pool form", () => {
  it("adds a worker and password; the first becomes the primary pool", async () => {
    const w = await mountForm("braiins");
    expect(w.find('[data-testid="pool-add-submit"]').text()).toContain(
      "Braiins"
    );
    await w.find('[data-testid="pool-add-worker"]').setValue("asherp.phone");
    await w.find('[data-testid="pool-add-password"]').setValue(" pw ");
    await w.find('[data-testid="pool-add-submit"]').trigger("click");
    await settle();
    expect(usePoolAccountsStore().addedWorkers).toEqual([
      { poolUrl: BRAIINS, workerName: "asherp.phone", password: "pw" },
    ]);
    const s = useSettingsStore() as any;
    expect(s.hashuPoolId).toBe("braiins");
    expect(s.hashuWorkerName).toBe("asherp.phone");
    expect(s.hashuWorkerPassword).toBe("pw");
    expect(w.emitted("added")?.[0]).toEqual([
      { poolUrl: BRAIINS, workerName: "asherp.phone" },
    ]);
    // The field is cleared for the next one.
    expect(w.vm.worker).toBe("");
  });

  it("leaves the primary pool alone, but updates its password", async () => {
    const s = useSettingsStore() as any;
    s.hashuPoolId = "braiins";
    s.hashuWorkerName = "asherp.rig";
    const w = await mountForm("braiins");
    // Prefilled with the account last used there.
    expect(w.vm.worker).toBe("asherp.");
    w.vm.worker = "asherp.rig";
    w.vm.password = "new";
    w.vm.submit();
    expect(s.hashuWorkerName).toBe("asherp.rig");
    expect(s.hashuWorkerPassword).toBe("new");
    w.vm.worker = "asherp.other";
    w.vm.password = "";
    w.vm.submit();
    expect(s.hashuWorkerName).toBe("asherp.rig");
    expect(s.hashuWorkerPassword).toBe("new");
  });

  it("says why a worker can't be added", async () => {
    const w = await mountForm("braiins");
    w.vm.worker = "has space";
    w.vm.submit();
    await settle();
    expect(w.find('[data-testid="pool-add-error"]').text()).toBe("No spaces");
    // OCEAN pays the address before the dot.
    await w.setProps({ provider: "ocean" });
    await settle();
    expect(w.vm.error).toBe("");
    w.vm.worker = "notanaddress.rig";
    w.vm.submit();
    expect(w.vm.error).toBe("address");
    w.vm.worker = `${OWN}.rig`;
    w.vm.submit();
    expect(w.vm.error).toBe("");
    expect(usePoolAccountsStore().addedWorkers[0].workerName).toBe(
      `${OWN}.rig`
    );
  });

  it("takes Rigly's payout address and prefills from the xpub", async () => {
    usePayoutXpubStore().setXpub(ZPUB);
    const w = await mountForm("rigly");
    expect(w.vm.worker).toBe(A0);
    expect(w.vm.placeholder).toBe("bc1q…");
    w.vm.worker = "nope";
    w.vm.submit();
    expect(w.vm.error).toBe("address");
    w.vm.worker = OWN;
    w.vm.submit();
    expect(usePoolAccountsStore().addedWorkers[0].workerName).toBe(
      `${RIGLY_BLOCK_PARTY_PREFIX}.${OWN}`
    );
    // Next time: the address used there.
    w.unmount();
    wrapper = null;
    const w2 = await mountForm("rigly");
    expect(w2.vm.worker).toBe(OWN);
  });

  it("prefills an address pool from the xpub, else nothing", async () => {
    let w = await mountForm("public-pool");
    expect(w.vm.worker).toBe("");
    expect(w.vm.placeholder).toBe("bc1q….rig");
    w.unmount();
    usePayoutXpubStore().setXpub(ZPUB);
    w = await mountForm("ocean");
    expect(w.vm.worker).toBe(`${A0}.`);
    expect(w.vm.placeholder).toBe("bc1q….rig");
    w.unmount();
    wrapper = await mountForm("braiins");
    expect(wrapper.vm.placeholder).toBe("username.rig");
    expect(wrapper.vm.worker).toBe("");
  });
});

describe("added worker passwords", () => {
  it("keeps a worker's password when it is added again without one", () => {
    const pools = usePoolAccountsStore();
    pools.addWorker(BRAIINS, "a.b", "pw");
    pools.addWorker(BRAIINS, "a.b");
    expect(pools.addedWorkers[0].password).toBe("pw");
    pools.addWorker(BRAIINS, "a.b", "");
    expect(pools.addedWorkers[0].password).toBeUndefined();
  });

  it("finds an added worker's password by host and name", () => {
    const added = [{ poolUrl: BRAIINS, workerName: "A.b", password: "pw" }];
    expect(addedPassword(added, BRAIINS, "a.B")).toBe("pw");
    expect(addedPassword(added, OCEAN, "a.b")).toBe("");
    expect(addedPassword(added, "", "a.b")).toBe("");
    expect(addedPassword(undefined, BRAIINS, "a.b")).toBe("");
  });

  it("sets the password on the slot that uses the worker", () => {
    const s = setting({
      hashuPoolId: "braiins",
      hashuWorkerName: "a.b",
      hashuFallbackPools: [
        { poolId: "ocean", poolUrl: "", workerName: "x", workerPassword: "" },
        {
          poolId: "braiins",
          poolUrl: "",
          workerName: "a.c",
          workerPassword: "",
        },
      ],
    });
    expect(setSlotPassword(s, BRAIINS, "a.b", "one")).toBe(true);
    expect(s.hashuWorkerPassword).toBe("one");
    expect(setSlotPassword(s, BRAIINS, "a.c", "two")).toBe(true);
    expect(s.hashuFallbackPools[1].workerPassword).toBe("two");
    expect(s.hashuFallbackPools[0].workerPassword).toBe("");
    expect(setSlotPassword(s, BRAIINS, "a.z", "three")).toBe(false);
  });

  it("setDefaultPool takes the worker's own password", () => {
    const s = setting({ hashuPoolId: "ocean", hashuWorkerName: `${OWN}.x` });
    setDefaultPool(
      s,
      { poolId: "braiins", poolUrl: "", workerName: "a.b" },
      "pw"
    );
    expect(s.hashuWorkerPassword).toBe("pw");
    setDefaultPool(s, { poolId: "ocean", poolUrl: "", workerName: "c" }, "");
    expect(s.hashuWorkerPassword).toBe("");
  });

  it("picking or moving up an added worker brings its password", () => {
    const added = [{ poolUrl: BRAIINS, workerName: "a.b", password: "pw" }];
    const card = {
      key: "auto:host:stratum.braiins.com",
      workers: [{ poolUrl: BRAIINS, workerName: "a.b" }],
      choice: { poolId: "braiins", poolUrl: "", workerName: "a.b" },
    };
    const s = setting();
    applyCardOrder([card], s, added);
    expect(s.hashuWorkerName).toBe("a.b");
    expect(s.hashuWorkerPassword).toBe("pw");
    // Main slot picks it on the card.
    s.hashuWorkerName = "a.c";
    s.hashuWorkerPassword = "";
    const card2 = {
      ...card,
      workers: [...card.workers, { poolUrl: BRAIINS, workerName: "a.c" }],
    };
    expect(
      setCardWorker(
        card2,
        { poolUrl: BRAIINS, workerName: "a.b" },
        s,
        [],
        added
      )
    ).toBe(true);
    expect(s.hashuWorkerPassword).toBe("pw");
    // A backup slot too.
    const b = setting({
      hashuPoolId: "ocean",
      hashuWorkerName: `${OWN}.x`,
      hashuFallbackPools: [
        {
          poolId: "braiins",
          poolUrl: "",
          workerName: "a.c",
          workerPassword: "old",
        },
      ],
    });
    setCardWorker(card2, { poolUrl: BRAIINS, workerName: "a.b" }, b, [], added);
    expect(b.hashuFallbackPools[0].workerPassword).toBe("pw");
  });
});

describe("pool stats on the card's settings page", () => {
  it("asks a Braiins card for its read-only token there", async () => {
    const pools = usePoolAccountsStore();
    pools.addWorker(BRAIINS, "asherp.phone");
    const key = "host:stratum.braiins.com";
    const replace = vi.fn();
    wrapper = await mountApp(Page, {
      global: {
        mocks: { $route: { query: { auto: key } }, $router: { replace } },
      },
    });
    await settle(4);
    expect(wrapper.find('[data-testid="card-settings-stats"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="pool-account-add"]').text()).toContain(
      "Save"
    );
    await wrapper
      .find('[data-testid="pool-account-token"]')
      .setValue("tok-12345678");
    await wrapper.find('[data-testid="pool-account-add"]').trigger("click");
    await settle();
    const id = pools.accounts[0].id;
    expect(replace).toHaveBeenCalledWith({
      path: "/cardsettings",
      query: { pool: id },
    });
  });

  it("has no stats section for a pool it can't read", async () => {
    const pools = usePoolAccountsStore();
    pools.addCustomPool("stratum+tcp://pool.example:3333");
    wrapper = await mountApp(Page, {
      global: {
        mocks: {
          $route: { query: { auto: "host:pool.example" } },
          $router: {},
        },
      },
    });
    await settle(4);
    expect(wrapper.find('[data-testid="card-settings-stats"]').exists()).toBe(
      false
    );
  });
});

describe("setup guide", () => {
  it("links the pool's guide on the active mine, else the default", async () => {
    const { useMintsStore } = await import("src/stores/mints");
    const mints = useMintsStore();
    mints.activeMintUrl = "https://mine.example/";
    mints.activeUnit = "tih";
    let w = await mountForm("braiins");
    expect(w.find('[data-testid="pool-add-guide"]').attributes("href")).toBe(
      "https://mine.example/redeem/braiins.html"
    );
    w.unmount();
    mints.activeUnit = "sat";
    w = await mountForm("rigly");
    expect(w.vm.guideUrl).toBe(
      "https://mine.hashu.io/redeem/rigly-block-party.html"
    );
  });
});
