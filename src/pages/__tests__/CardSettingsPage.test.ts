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
import { useEpochsStore } from "src/stores/epochs";
import { useSettingsStore } from "src/stores/settings";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import {
  autoPoolSettingsRoute,
  cardSettingsWorkers,
  mintSettingsRoute,
  poolSettingsRoute,
} from "src/js/card-settings";

const MINE = "https://mine.hashu.example";
const HASHPOOL = "https://mint.hashpool.dev";
const SATS = "https://sats.example";
const MINT_KEY = MINE;

let Page: any;
let CardMenu: any;
let wrapper: VueWrapper<any> | null = null;
let push: ReturnType<typeof vi.fn>;

const epochIndex = () =>
  ({
    tip_height: 470 * 2016,
    epoch: 470,
    blocks_left: 2016,
    ends_at: Date.now() / 1000 + 1e6,
    horizon_hours: 336,
    epochs: [],
  } as any);

async function mountPage(query: Record<string, string>) {
  wrapper = await mountApp(Page, {
    global: { mocks: { $route: { query }, $router: { push } } },
  });
  await settle(4);
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Page = (await import("src/pages/CardSettingsPage.vue")).default;
  CardMenu = (await import("src/components/CardMenu.vue")).default;
});

beforeEach(() => {
  localStorage.clear();
  push = vi.fn();
  useMintsStore().mints = [
    {
      url: MINE,
      keys: [],
      keysets: [],
      info: { name: "Hashu" },
      nickname: "",
    },
    {
      url: HASHPOOL,
      keys: [],
      keysets: [],
      info: { nuts: { 4: { methods: [{ method: "ehash", unit: "x" }] } } },
    },
    { url: SATS, keys: [], keysets: [], info: {} },
  ] as any;
  useEpochsStore().indexes = {
    [MINE]: { index: epochIndex(), fetchedAt: Date.now() },
  };
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  useMintsStore().mints = [];
  useEpochsStore().indexes = {};
  useSettingsStore().hashuExpiredModes = {};
});

describe("card settings page", () => {
  it("sets what happens to this mine's expired epochs, for it alone", async () => {
    const settings = useSettingsStore();
    const w = await mountPage({ mint: MINE });
    expect(w.text()).toContain("Hashu");
    expect(w.text()).toContain("mine.hashu.example");
    const item = w.find('[data-testid="epoch-expired-mode"]');
    expect(item.text()).toContain("Expired epochs");
    expect(item.text()).toContain("Decide later");
    expect(w.text()).toContain("For this mine only");
    expect(w.vm.modeOptions.map((o: any) => o.label)).toEqual([
      "Decide later",
      "Auto-claim ehash",
      "Auto roll forward 1:1",
    ]);
    w.vm.expiredMode = "roll";
    await settle();
    expect(item.text()).toContain("Auto roll forward 1:1");
    expect(settings.hashuExpiredModes).toEqual({ [MINT_KEY]: "roll" });
    // other mines and the old app-wide choice are untouched
    expect(settings.expiredModeFor("https://other.example")).toBe("later");
    expect(settings.hashuExpiredMode).toBe("later");
    // no pool sections on a mine
    expect(w.find('[data-testid="card-settings-workers"]').exists()).toBe(
      false
    );
    expect(w.find('[data-testid="hashpool-autoswap"]').exists()).toBe(false);
  });

  it("uses the mine's nickname, else its host, as the title", async () => {
    useMintsStore().mints[0].nickname = "My mine";
    let w = await mountPage({ mint: MINE });
    expect(w.text()).toContain("My mine");
    w.unmount();
    useMintsStore().mints[0].nickname = "";
    (useMintsStore().mints[0] as any).info = {};
    w = await mountPage({ mint: MINE });
    expect(w.find(".text-h5").text()).toBe("mine.hashu.example");
  });

  it("shows Decide later where there is no mine", async () => {
    const w = await mountPage({ pool: "nope" });
    expect(w.vm.expiredMode).toBe("later");
    w.vm.expiredMode = "roll";
    expect(useSettingsStore().hashuExpiredModes).toEqual({});
  });

  it("puts Hashpool's auto-convert on its mint's page: the Settings > Pool one", async () => {
    const s = useSettingsStore();
    s.hashpoolAutoConvert = true;
    const w = await mountPage({ mint: HASHPOOL });
    expect(w.find('[data-testid="epoch-expired-mode"]').exists()).toBe(false);
    const toggle = w.find('[data-testid="hashpool-autoswap-toggle"]');
    expect(toggle.attributes("aria-checked")).toBe("true");
    await toggle.trigger("click");
    await settle();
    expect(s.hashpoolAutoConvert).toBe(false);
  });

  it("says when the card is gone", async () => {
    const w = await mountPage({ pool: "nope" });
    expect(w.find('[data-testid="card-settings-missing"]').exists()).toBe(true);
    expect(w.find(".text-h5").text()).toBe("Card settings");
    w.unmount();
    const w2 = await mountPage({});
    expect(w2.find('[data-testid="card-settings-missing"]').exists()).toBe(
      true
    );
  });

  it("titles a pool account's page by pool and account", async () => {
    const store = usePoolAccountsStore();
    const a = store.add({
      provider: "braiins",
      token: "tok-12345678",
    } as any) as any;
    const w = await mountPage({ pool: a.id });
    expect(w.text()).toContain("Braiins");
    expect(w.text()).toContain("Braiins account");
    expect(w.find('[data-testid="card-settings-all-pools"]').exists()).toBe(
      true
    );
    store.remove(a.id);
  });
});

describe("card settings routes", () => {
  it("gives a mint a page only when it has something to set", () => {
    expect(mintSettingsRoute(SATS, { epochs: false, hashpool: false })).toBe(
      null
    );
    expect(mintSettingsRoute(MINE, { epochs: true, hashpool: false })).toEqual({
      path: "/cardsettings",
      query: { mint: MINE },
    });
    expect(poolSettingsRoute("a1").query).toEqual({ pool: "a1" });
    expect(autoPoolSettingsRoute("host:x").query).toEqual({ auto: "host:x" });
  });

  it("knows what a worker is at each pool", () => {
    const base = { rows: [], owner: "", poolUrl: "" };
    expect(cardSettingsWorkers({ ...base, provider: "ocean" }).kind).toBe("");
    expect(cardSettingsWorkers({ ...base, provider: "rigly" }).kind).toBe(
      "rigly"
    );
    expect(
      cardSettingsWorkers({
        ...base,
        provider: "",
        host: "r.example",
        riglyHost: "r.example",
      }).kind
    ).toBe("rigly");
    const hp = cardSettingsWorkers({
      ...base,
      provider: "",
      mintUrl: HASHPOOL,
    });
    expect(hp.kind).toBe("hashpool");
    expect(hp.mintUrl).toBe(HASHPOOL);
  });
});

describe("card menu", () => {
  const details = { path: "/pooldetails", query: { id: "a" } };
  const settings = { path: "/cardsettings", query: { pool: "a" } };

  it("goes straight to details when the card has no settings", async () => {
    wrapper = await mountApp(CardMenu, {
      props: { details, testid: "m" },
      global: { mocks: { $router: { push } } },
    });
    await wrapper.find('[data-testid="m"]').trigger("click");
    expect(push).toHaveBeenCalledWith(details);
  });

  it("offers Settings and Details when it has settings", async () => {
    wrapper = await mountApp(CardMenu, {
      props: { details, settings, testid: "m", label: "Pool card details" },
      global: { mocks: { $router: { push } } },
    });
    const btn = wrapper.find('[data-testid="m"]');
    expect(btn.attributes("aria-label")).toBe("Pool card details");
    await btn.trigger("click");
    await settle(3);
    expect(push).not.toHaveBeenCalled();
    const item = (id: string) =>
      document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
    expect(item("card-menu-settings").textContent).toContain("Settings");
    expect(item("card-menu-details").textContent).toContain("Details");
    item("card-menu-settings").click();
    await settle();
    expect(push).toHaveBeenCalledWith(settings);
    wrapper.vm.open = true;
    await settle(3);
    item("card-menu-details").click();
    await settle();
    expect(push).toHaveBeenLastCalledWith(details);
  });
});
