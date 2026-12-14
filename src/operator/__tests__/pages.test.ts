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
import { createRouter, createMemoryHistory } from "vue-router";
import { bootApp, mountApp, settle } from "app/test/vitest/helpers/mountApp";
import { h } from "vue";
import { useOperatorStore } from "src/operator/store";

const Blank = { render: () => null };
/** QPage needs a QLayout around it; the pages are tested on their own. */
const QPage = {
  setup:
    (_: any, { slots }: any) =>
    () =>
      h("div", slots.default?.()),
};

const call = vi.fn();
vi.mock("src/operator/api", async (orig) => ({
  ...(await orig<any>()),
  call: (...a: any[]) => call(...a),
}));

const NOW = Date.now();
const op = {
  id: "m1",
  kind: "operator" as const,
  label: "Test mine",
  api: "https://mint.example/operator",
  mintUrl: "https://mint.example",
  user: "operator",
  token: "t",
  addedMs: NOW,
};
const sup = {
  id: "s1",
  kind: "supplier" as const,
  label: "alice",
  api: "https://alice.example",
  mintUrl: "http://alice.example",
  key: "k",
  addedMs: NOW,
};

const P: Record<string, any> = {};
let wrapper: VueWrapper<any> | null = null;
let router: any;

beforeAll(async () => {
  await bootApp();
  for (const n of ["HomePage", "MintPage", "SettingsPage", "SignInPage"])
    P[n] = (await import(`../pages/${n}.vue`)).default;
  P.Layout = (await import("../OperatorLayout.vue")).default;
});
beforeEach(async () => {
  localStorage.clear();
  call.mockReset();
  call.mockResolvedValue({});
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/mint/:id", component: Blank },
      { path: "/:p(.*)*", component: Blank },
    ],
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

async function mountAt(c: any, path: string) {
  await router.push(path);
  wrapper = await mountApp(c, {
    global: { plugins: [router], stubs: { QPage } },
  });
  await settle();
  return wrapper;
}

describe("routes", () => {
  it("lists the operator app's pages", async () => {
    const routes = (await import("../routes.js")).default as any[];
    const kids = routes[0].children.map((r: any) => r.path);
    expect(kids).toEqual(["", "add", "mint/:id", "settings"]);
    await Promise.all(
      [routes[0], ...routes[0].children].map((r: any) => r.component())
    );
  });
});

describe("HomePage", () => {
  it("asks to sign in when there are no mines", async () => {
    const w = await mountAt(P.HomePage, "/");
    expect(w.find('[data-testid="add-first-mint"]').exists()).toBe(true);
  });

  it("shows a card per mine with tiles and warnings", async () => {
    const store = useOperatorStore();
    store.mints = [{ ...op, mintUrl: "https://mint.example" }, sup];
    store.snapshots = {
      m1: {
        op: {
          proxy: { hashrate_hs: 7e12 },
          capacity: { available_tih: 2048 },
          redemptions: [{ state: "active" }, { state: "completed" }],
        },
        hashrate: { sessions: [{ rig: "op.a", start_ms: NOW }] },
        error: "boom",
      },
      s1: {
        supplier: {
          capacity: { available_tih: 1024, hashrate_ths: 3 },
          ask_sats_per_eih: 90,
        },
      },
    };
    const w = await mountAt(P.HomePage, "/");
    const cards = w.findAll('[data-testid="mint-card"]');
    expect(cards.length).toBe(2);
    // Cards sit in a grid, not a flex column: a flex column sized each card
    // from its tiles stacked one per row, leaving empty space below them.
    const list = w.get('[data-testid="mint-list"]');
    expect(list.classes()).toContain("op-mine-list");
    expect(list.classes()).not.toContain("column");
    expect(w.text()).toContain("90 sats/EiH");
    expect(w.vm.host("https://mint.example/x")).toBe("mint.example");
    expect(w.vm.host("not a url")).toBe("not a url");
    expect(w.vm.iconOf(op)).toBe("https://mint.example/nostr/avatar.png");
    expect(w.vm.iconOf(sup)).toBeUndefined();
    w.vm.broken.m1 = true;
    expect(w.vm.iconOf(op)).toBeUndefined();
    expect(w.vm.warnings("m1")).toBeGreaterThan(0);
    const tiles = w.vm.tiles(op);
    expect(tiles.find((t: any) => t.label === "Open redemptions").value).toBe(
      "1"
    );
    expect(w.vm.tiles({ ...op, id: "none" })[0].value).toBe("–");
    expect(w.vm.tiles({ ...sup, id: "none" })[2].value).toBe("–");
    await cards[0].trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/mint/m1");
  });
});

describe("SignInPage", () => {
  it("signs into an operator mine and opens it", async () => {
    const store = useOperatorStore();
    const add = vi
      .spyOn(store, "addOperatorMint")
      .mockResolvedValue({ id: "new" } as any);
    const w = await mountAt(
      P.SignInPage,
      "/add?url=https://mint.example&user=bob"
    );
    expect(w.vm.kind).toBe("operator");
    expect(w.vm.user).toBe("bob");
    w.vm.password = "pw";
    await w.vm.submit();
    await settle();
    expect(add).toHaveBeenCalledWith("https://mint.example", "bob", "pw");
    expect(w.vm.password).toBe("");
    expect(router.currentRoute.value.path).toBe("/mint/new");
  });

  it("signs into a supplier mine, and shows errors", async () => {
    const store = useOperatorStore();
    const add = vi
      .spyOn(store, "addSupplierMint")
      .mockRejectedValue(new Error("bad key"));
    const w = await mountAt(P.SignInPage, "/add?kind=supplier");
    expect(w.vm.kind).toBe("supplier");
    await w.vm.submit();
    expect(add).not.toHaveBeenCalled();
    w.vm.url = "https://alice.example";
    w.vm.key = "k";
    await w.vm.submit();
    expect(add).toHaveBeenCalledWith("https://alice.example", "k");
    expect(w.vm.error).toBe("bad key");
    expect(w.vm.busy).toBe(false);
  });
});

describe("SettingsPage", () => {
  it("lists units and turns notifications on when allowed", async () => {
    const N: any = { permission: "default" };
    N.requestPermission = vi.fn(async () => "granted");
    vi.stubGlobal("Notification", N);
    const w = await mountAt(P.SettingsPage, "/settings");
    expect(w.vm.unitOptions.length).toBeGreaterThan(3);
    // ehash has no size without a Hashpool day, so it isn't offered.
    const { setEhashShareScale } = await import("src/js/hashu");
    setEhashShareScale(null);
    expect(w.vm.unitOptions.map((o: any) => o.value)).not.toContain("EHASH");
    setEhashShareScale(13);
    expect(w.vm.unitOptions.map((o: any) => o.value)).toContain("EHASH");
    setEhashShareScale(null);
    expect(w.vm.commit).toBeTruthy();
    await w.vm.setNotify(true);
    expect(N.requestPermission).toHaveBeenCalled();
    expect(useOperatorStore().notify).toBe(true);
    await w.vm.setNotify(false);
    expect(useOperatorStore().notify).toBe(false);
    vi.unstubAllGlobals();
  });

  it("keeps notifications off when refused", async () => {
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission: async () => "denied",
    });
    const w = await mountAt(P.SettingsPage, "/settings");
    await w.vm.setNotify(true);
    expect(useOperatorStore().notify).toBe(false);
    vi.unstubAllGlobals();
  });

  it("shows the calendar version with its commit", async () => {
    vi.stubGlobal("APP_VERSION", "2026.12.14.3");
    vi.stubGlobal("GIT_COMMIT", "cfcb972");
    const w = await mountAt(P.SettingsPage, "/settings");
    expect(w.find('[data-testid="op-version"]').text()).toBe(
      "2026.12.14.3 (cfcb972)"
    );
    vi.unstubAllGlobals();
  });
});

describe("MintPage", () => {
  it("polls the mine, switches tabs, re-signs in and signs out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const store = useOperatorStore();
    store.mints = [op];
    store.snapshots = { m1: { updatedMs: NOW } };
    const refresh = vi.spyOn(store, "refresh").mockResolvedValue();
    const w = await mountAt(P.MintPage, "/mint/m1?tab=stock");
    expect(w.vm.tab).toBe("stock");
    expect(w.vm.mint.id).toBe("m1");
    expect(w.vm.dashboardUrl).toBe("https://mint.example/operator/");
    expect(w.vm.ago).toBeTruthy();
    expect(refresh).toHaveBeenCalledWith("m1");
    vi.advanceTimersByTime(5_000);
    expect(refresh).toHaveBeenCalledTimes(2);

    w.vm.tab = "messages";
    await settle();
    expect(router.currentRoute.value.query.tab).toBe("messages");

    let ok: any;
    vi.spyOn(w.vm.$q, "dialog").mockReturnValue({
      onOk: (f: any) => (ok = f),
    } as any);
    const out = vi.spyOn(store, "signOut").mockResolvedValue();
    w.vm.signOut();
    await ok();
    await settle();
    expect(out).toHaveBeenCalledWith("m1");
    expect(router.currentRoute.value.path).toBe("/");
    await router.push("/mint/m1");

    w.vm.reSignIn();
    await settle();
    expect(router.currentRoute.value.path).toBe("/add");
    expect(router.currentRoute.value.query).toMatchObject({
      kind: "operator",
      url: "https://mint.example",
    });
  });

  it("shows a missing mine and a supplier dashboard", async () => {
    const store = useOperatorStore();
    vi.spyOn(store, "refresh").mockResolvedValue();
    const w = await mountAt(P.MintPage, "/mint/gone");
    expect(w.vm.mint).toBeUndefined();
    expect(w.vm.dashboardUrl).toBe("");
    w.vm.reSignIn();
    wrapper!.unmount();
    store.mints = [sup];
    store.snapshots = { s1: { supplier: { name: "alice" }, settings: {} } };
    const w2 = await mountAt(P.MintPage, "/mint/s1");
    wrapper = w2;
    expect(w2.vm.mint.kind).toBe("supplier");
  });
});

describe("OperatorLayout", () => {
  it("polls every mine, titles each page and goes back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const store = useOperatorStore();
    store.mints = [op];
    const all = vi.spyOn(store, "refreshAll").mockResolvedValue();
    const w = await mountAt(P.Layout, "/add");
    expect(document.title).toBe("Hashu Operator");
    expect(all).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(20_000);
    expect(all).toHaveBeenCalledTimes(2);
    expect(w.vm.title).toBe("Sign into a mine");
    await router.push("/settings");
    expect(w.vm.title).toBe("Settings");
    await router.push("/");
    expect(w.vm.title).toBe("");
    w.vm.back();
    await settle();
    expect(router.currentRoute.value.path).toBe("/");
  });

  it("titles a mine page with the mine's name", async () => {
    const store = useOperatorStore();
    store.mints = [op];
    vi.spyOn(store, "refreshAll").mockResolvedValue();
    const r = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: "/mint/:id", component: { render: () => null } }],
    });
    await r.push("/mint/m1");
    wrapper = await mountApp(P.Layout, { global: { plugins: [r] } });
    expect(wrapper.vm.title).toBe("Test mine");
  });
});
