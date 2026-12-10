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
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import { RIGLY_BLOCK_PARTY_PREFIX } from "src/js/hashu-redeem";

// BIP-84 / BIP-44 test vectors ("abandon ... about", account 0).
const ZPUB =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const A0 = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";
const A1 = "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g";
const XPUB =
  "xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj";
const VPUB =
  "vpub5Y6cjg78GGuNLsaPhmYsiw4gYX3HoQiRBiSwDaBXKUafCt9bNwWQiitDk5VZ5BVxYnQdwoTyXSs2JHRPAgjAvtbBrf8ZhDYe2jWAqvZVnsc";
const OWN = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";

let PayoutXpubForm: any;
let PoolSettingsForm: any;
let PoolAccountForm: any;
let wrapper: VueWrapper<any> | null = null;

beforeAll(async () => {
  await bootApp();
  PayoutXpubForm = (await import("../PayoutXpubForm.vue")).default;
  PoolSettingsForm = (await import("../PoolSettingsForm.vue")).default;
  PoolAccountForm = (await import("../PoolAccountForm.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  const s = usePayoutXpubStore();
  s.xpub = "";
  s.addressType = "p2wpkh";
  s.indexes = {};
  s.extra = {};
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

describe("payout xpub store", () => {
  it("hands each pool the next index, once", () => {
    const s = usePayoutXpubStore();
    expect(s.addressFor("ocean")).toBeNull();
    expect(s.indexFor("ocean")).toBeNull();
    expect(s.setXpub("xprv-nope")).toBe("private");
    expect(s.setXpub("nope")).toBe("prefix");
    expect(s.xpub).toBe("");
    expect(s.setXpub(` ${ZPUB} `)).toBeNull();
    expect(s.xpub).toBe(ZPUB);
    expect(s.addressFor("ocean")).toBe(A0);
    expect(s.addressFor("rigly")).toBe(A1);
    expect(s.addressFor("rigly-block-party")).toBe(A1);
    expect(s.addressFor("ocean")).toBe(A0);
    expect(s.addressFor("braiins")).toBeNull();
    expect(s.indexFor("braiins")).toBeNull();
    expect(s.addresses).toEqual([
      { pool: "ocean", index: 0, address: A0 },
      { pool: "rigly-block-party", index: 1, address: A1 },
    ]);
    expect(s.isDerived("ocean", A0)).toBe(true);
    expect(s.isDerived("ocean", A1)).toBe(false);
    expect(s.isDerived("public-pool", A0)).toBe(false);
    expect(s.ownsAddress(A1)).toBe(true);
    expect(s.ownsAddress(OWN)).toBe(false);
    expect(s.ownsAddress("")).toBe(false);
  });

  it("offers a fresh address for a new worker, handed out once claimed", () => {
    const s = usePayoutXpubStore();
    expect(s.nextIndex()).toBe(-1);
    expect(s.peekNewAddress("ocean")).toBeNull();
    expect(s.claimNewAddress("ocean", A0)).toBe(false);
    s.setXpub(ZPUB);
    expect(s.peekNewAddress("braiins")).toBeNull();
    expect(s.claimNewAddress("braiins", A0)).toBe(false);
    // a pool with no address yet gets the new one as its own
    expect(s.peekNewAddress("rigly")).toBe(A0);
    expect(s.peekNewAddress("rigly")).toBe(A0);
    expect(s.claimNewAddress("rigly", OWN)).toBe(false);
    expect(s.claimNewAddress("rigly", A0)).toBe(true);
    expect(s.addressFor("rigly")).toBe(A0);
    // a second one is kept as an extra, still known as the user's
    expect(s.peekNewAddress("rigly")).toBe(A1);
    expect(s.claimNewAddress("rigly", A1)).toBe(true);
    expect(s.addressFor("rigly")).toBe(A0);
    expect(s.ownsAddress(A1)).toBe(true);
    expect(s.nextIndex()).toBe(2);
    expect(s.addressFor("ocean")).not.toBe(A1);
    // Settings lists every address handed out, extras included
    expect(s.addresses.map((a) => [a.pool, a.index])).toEqual([
      ["rigly-block-party", 0],
      ["rigly-block-party", 1],
      ["ocean", 2],
    ]);
  });

  it("keeps indexes per key and clears", () => {
    const s = usePayoutXpubStore();
    s.setXpub(ZPUB);
    s.addressFor("ocean");
    s.setXpub(XPUB);
    expect(s.addresses).toEqual([]);
    expect(s.addressFor("public-pool")).toMatch(/^bc1q/);
    s.addressType = "p2pkh";
    expect(s.effectiveType).toBe("p2pkh");
    expect(s.addresses[0].address).toBe("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA");
    s.addressType = "bogus" as any;
    expect(s.effectiveType).toBe("p2wpkh");
    s.setXpub(ZPUB);
    expect(s.addresses[0]).toMatchObject({ pool: "ocean", address: A0 });
    expect(s.setXpub("")).toBeNull();
    expect(s.parsed).toBeNull();
    expect(s.addresses).toEqual([]);
    expect(s.ownsAddress(A0)).toBe(false);
    expect(s.isDerived("ocean", A0)).toBe(false);
    expect(s.effectiveType).toBe("p2wpkh");
  });

  it("reports a bad saved key", () => {
    const s = usePayoutXpubStore();
    expect(s.error).toBe("");
    s.xpub = `${ZPUB.slice(0, -1)}t`;
    expect(s.error).toBe("invalid");
    expect(s.parsed).toBeNull();
  });
});

describe("payout xpub form", () => {
  it("saves a good key, refuses a private one, lists addresses", async () => {
    const w = await mountIt(PayoutXpubForm);
    const s = usePayoutXpubStore();
    expect(w.find('[data-testid="payout-xpub-given"]').exists()).toBe(false);
    await w.find("textarea").setValue("xprv9s21ZrQH143K3GJpoapnV8S");
    await settle();
    expect(w.text()).toContain("That's a private key");
    expect(s.xpub).toBe("");
    await w.find("textarea").setValue(ZPUB);
    await settle();
    expect(s.xpub).toBe(ZPUB);
    expect(w.find('[data-testid="payout-xpub-type"]').exists()).toBe(false);
    expect(w.find('[data-testid="payout-xpub-none"]').exists()).toBe(true);
    s.addressFor("ocean");
    s.addressFor("ckpool-solo");
    s.addressFor("unknown-pool");
    await settle();
    const rows = w.findAll('[data-testid="payout-xpub-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("OCEAN");
    expect(rows[0].text()).toContain(A0);
    expect(rows[0].text()).toContain("#0");
    expect(rows[1].text()).toContain("solo.ckpool.org");
    expect(w.vm.poolLabel("mystery")).toBe("mystery");
    const copy = vi.spyOn(w.vm, "copyText").mockImplementation(() => {});
    await rows[0].trigger("click");
    expect(copy).toHaveBeenCalledWith(A0);
    expect(w.find('[data-testid="payout-xpub-gap"]').exists()).toBe(false);
    await w.find('[data-testid="payout-xpub-clear"]').trigger("click");
    await settle();
    expect(s.xpub).toBe("");
    expect(w.vm.draft).toBe("");
  });

  it("asks the address type for a plain xpub, warns on testnet and gaps", async () => {
    const s = usePayoutXpubStore();
    s.setXpub(XPUB);
    const w = await mountIt(PayoutXpubForm);
    expect(w.vm.draft).toBe(XPUB);
    expect(w.find('[data-testid="payout-xpub-type"]').exists()).toBe(true);
    expect(w.vm.typeOptions.map((o: any) => o.value)).toEqual([
      "p2wpkh",
      "p2sh-p2wpkh",
      "p2pkh",
    ]);
    s.setXpub(VPUB);
    await settle();
    expect(w.find('[data-testid="payout-xpub-testnet"]').exists()).toBe(true);
    const parsed = s.parsed!;
    const map: Record<string, number> = {};
    for (let i = 0; i < 21; i++) map[`p${i}`] = i;
    s.indexes = { [parsed.id]: map };
    await settle();
    expect(w.find('[data-testid="payout-xpub-gap"]').exists()).toBe(true);
    // Emptying the field leaves the saved key alone.
    await w.find("textarea").setValue("");
    await settle();
    expect(s.xpub).toBe(VPUB);
  });
});

describe("pool setup autofill", () => {
  it("fills an address pool's worker from the xpub, and switches pools", async () => {
    usePayoutXpubStore().setXpub(ZPUB);
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = "";
    const w = await mountIt(PoolSettingsForm);
    expect(settings.hashuWorkerName).toBe(A0);
    expect(w.find('[data-testid="pool-worker-from-xpub"]').text()).toContain(
      "address #0"
    );
    // Rigly: the address alone, after Rigly's prefix.
    settings.hashuPoolId = "rigly-block-party";
    await settle();
    expect(settings.hashuWorkerName).toBe(`${RIGLY_BLOCK_PARTY_PREFIX}.${A1}`);
    // Back to OCEAN keeps its own address; a label the user set stays.
    settings.hashuWorkerName = `${A1}.rig7`;
    settings.hashuPoolId = "public-pool";
    await settle();
    expect(settings.hashuWorkerName).toMatch(/\.rig7$/);
    expect(settings.hashuWorkerName).not.toContain(A1);
    // Braiins isn't paid to an address: left alone.
    settings.hashuPoolId = "braiins";
    await settle();
    expect(w.find('[data-testid="pool-worker-use-xpub"]').exists()).toBe(false);
  });

  it("never overwrites an address the user typed, but offers the xpub one", async () => {
    usePayoutXpubStore().setXpub(ZPUB);
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = `${OWN}.hashu`;
    const w = await mountIt(PoolSettingsForm);
    expect(settings.hashuWorkerName).toBe(`${OWN}.hashu`);
    expect(w.find('[data-testid="pool-worker-from-xpub"]').exists()).toBe(
      false
    );
    await w.find('[data-testid="pool-worker-use-xpub"]').trigger("click");
    await settle();
    expect(settings.hashuWorkerName).toBe(`${A0}.hashu`);
    // Already the one: nothing changes.
    w.vm.autofillPayout(true);
    expect(settings.hashuWorkerName).toBe(`${A0}.hashu`);
  });

  it("fills in when a key is pasted after the pool was picked", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "ckpool-solo";
    settings.hashuWorkerName = "";
    const w = await mountIt(PoolSettingsForm);
    expect(settings.hashuWorkerName).toBe("");
    expect(w.vm.payoutIndex).toBeNull();
    usePayoutXpubStore().setXpub(XPUB);
    await settle();
    expect(settings.hashuWorkerName).toMatch(/^bc1q[02-9ac-hj-np-z]+$/);
    usePayoutXpubStore().addressType = "p2pkh";
    await settle();
    expect(settings.hashuWorkerName).toBe("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA");
  });

  it("prefills a pool card's address from the xpub", async () => {
    usePayoutXpubStore().setXpub(ZPUB);
    const w = await mountIt(PoolAccountForm, { provider: "public-pool" });
    const input = w.find('[data-testid="pool-account-address"]');
    expect((input.element as HTMLInputElement).value).toBe(A0);
    expect(w.find('[data-testid="pool-account-from-xpub"]').text()).toContain(
      "#0"
    );
    await input.setValue(OWN);
    await settle();
    expect(w.find('[data-testid="pool-account-from-xpub"]').exists()).toBe(
      false
    );
  });

  it("prefers the redemption setting, and leaves Braiins alone", async () => {
    usePayoutXpubStore().setXpub(ZPUB);
    const settings = useSettingsStore();
    settings.hashuPoolId = "ocean";
    settings.hashuWorkerName = `${OWN}.hashu`;
    let w = await mountIt(PoolAccountForm, { provider: "ocean" });
    expect(
      (w.find('[data-testid="pool-account-address"]').element as any).value
    ).toBe(OWN);
    w.unmount();
    w = await mountIt(PoolAccountForm, { provider: "braiins" });
    expect(w.vm.payoutIndex).toBeNull();
    expect(usePayoutXpubStore().addresses).toEqual([]);
  });
});
