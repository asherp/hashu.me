import { knownMintLogo } from "src/js/pool-logos";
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
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useProofsStore } from "src/stores/proofs";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";
import { useEpochsStore } from "src/stores/epochs";
import { useAutoMineStore } from "src/stores/autoMine";
import { useSettingsStore } from "src/stores/settings";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";
import { EventBus } from "src/js/eventBus";

// The wallet store needs the whole app; the Accounts tab only maps two
// of its actions.
const wallet = vi.hoisted(() => ({
  decodeRequest: vi.fn(),
  mintOnPaid: vi.fn(),
  checkOutgoingInvoice: vi.fn(async () => {}),
  invoiceHistory: [] as any[],
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet }));

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("axios", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, default: { ...actual.default, get: http.get } };
});
vi.mock("src/stores/walletHashrate", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  rememberPoolTih: async () => {},
  rememberBackup: async () => {},
}));

const notify = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("src/js/notify", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  notifyError: notify.error,
}));

const KEY = "02" + "ab".repeat(32);
const SHARE = `hash_${KEY}_1883276439067173`;
const MINE = "https://mine.example";
const POOL = "https://pool.example";
const CASHU = "https://cashu.example";

const mine = {
  url: MINE,
  nickname: "",
  keys: [],
  keysets: [{ id: "kt", unit: "tih", active: true }],
  info: {
    name: "Hashu",
    nuts: {
      4: { methods: [{ method: "bolt11", unit: "tih" }] },
      5: { methods: [{ method: "hashrate", unit: "tih" }] },
    },
  },
};
const pool = {
  url: POOL,
  keys: [],
  keysets: [
    { id: "ks", unit: SHARE, active: true },
    { id: "km", unit: "msat", active: true },
  ],
  info: { nuts: { 4: { methods: [{ method: "ehash", unit: SHARE }] } } },
};
const cashu = {
  url: CASHU,
  keys: [],
  keysets: [
    { id: "kc", unit: "sat", active: true },
    { id: "ku", unit: "usd", active: true },
  ],
  info: { name: "Cashu", contact: [] },
};

let MintSettings: any;
let wrapper: VueWrapper<any> | null = null;
const push = vi.fn();

beforeAll(async () => {
  await bootApp();
  MintSettings = (await import("../MintSettings.vue")).default;
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  wallet.invoiceHistory = [];
  http.get.mockResolvedValue({
    data: { state: "active", amount_tih: 4096, filled_tih: 1024 },
  });
  // Reliability: the mine answers, the others are not Hashu mines.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.startsWith(MINE) && url.includes("/reliability")
        ? new Response(
            JSON.stringify({
              totals: {},
              messages: { pubkey: "ab".repeat(32), npub: "npub1x" },
            })
          )
        : new Response("", { status: 404 })
    )
  );
  usePriceStore().fetchHashuInfo = vi.fn(async () => {}) as any;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mountTab(list: any[] = [mine, pool, cashu], props: any = {}) {
  const mints = useMintsStore();
  mints.mints = list.map((m) => JSON.parse(JSON.stringify(m)));
  mints.activeMintUrl = list[0]?.url ?? "";
  wrapper = await mountApp(MintSettings, {
    props,
    global: {
      mocks: { $router: { push } },
      stubs: { MintMessagesDialog: true, AddMintDialog: true },
    },
  });
  await settle();
  useProofsStore().proofs = [
    { id: "kt", amount: 4096, secret: "t" },
    { id: "ks", amount: 12, secret: "s" },
    { id: "km", amount: 5000, secret: "m" },
    { id: "ku", amount: 250, secret: "u" },
  ] as any;
  await settle();
  return wrapper;
}

describe("Mines, Pools and Mints tabs", () => {
  it("groups mines, pools and mints, each with Add and Discover", async () => {
    const w = await mountTab();
    // Hashpool's ehash mint is a mint; Pools holds only pool cards.
    expect(
      w.vm.mintGroups.map((g: any) => [g.key, g.mints.map((m: any) => m.url)])
    ).toEqual([
      ["mines", [MINE]],
      ["pools", []],
      ["mints", [POOL, CASHU]],
    ]);
    for (const k of ["mines", "pools", "mints"]) {
      expect(w.find(`[data-testid="mint-group-${k}"]`).exists()).toBe(true);
      expect(w.find(`[data-testid="add-account-${k}"]`).exists()).toBe(true);
    }
    expect(w.findAll('[data-testid="mint-card"]')).toHaveLength(3);
    // Pools are cards, not mints: no Discover there.
    expect(w.find('[data-testid="discover-account-pools"]').exists()).toBe(
      false
    );
    await w.find('[data-testid="discover-account-mints"]').trigger("click");
    expect(push).toHaveBeenCalled();
  });

  it("shows one kind, without a group header, on its own tab", async () => {
    const w = await mountTab([mine, pool, cashu], { kind: "mints" });
    expect(w.vm.mintGroups.map((g: any) => g.key)).toEqual(["mints"]);
    expect(w.find('[data-testid="mint-group-mints"]').exists()).toBe(false);
    expect(w.find('[data-testid="add-account-mints"]').exists()).toBe(true);
    expect(w.find('[data-testid="add-account-mines"]').exists()).toBe(false);
    expect(w.findAll('[data-testid="mint-card"]')).toHaveLength(2);
  });

  it("shows empty sections", async () => {
    const w = await mountTab([]);
    for (const k of ["mines", "pools", "mints"]) {
      expect(w.find(`[data-testid="mint-group-empty-${k}"]`).exists()).toBe(
        true
      );
    }
  });

  it("shows each card's balances, leaving Hashpool ehash to its pool card", async () => {
    const w = await mountTab();
    const chips = (m: any) => w.vm.balanceChips(m).map((c: any) => c.key);
    expect(chips(mine)).toEqual(["tih"]);
    expect(chips(pool)).toEqual(["msat"]);
    expect(chips(cashu)).toEqual(["usd"]);
  });

  it("shows hashes dated to a future epoch as their own chip", async () => {
    const dated = {
      ...mine,
      keysets: [...mine.keysets, { id: "kf", unit: "tih", active: false }],
    };
    const w = await mountTab([dated, pool, cashu]);
    const now = Date.now() / 1000;
    useEpochsStore().indexes = {
      [MINE]: {
        index: {
          epoch: 485,
          ends_at: now + 86400,
          keysets: { kt: { epoch: 485, active: true, perpetual: false } },
          epochs: [{ epoch: 486, keyset_id: "kf", starts_at: now + 86400 }],
        } as any,
        fetchedAt: Date.now(),
      },
    };
    useProofsStore().proofs = [
      ...useProofsStore().proofs,
      { id: "kf", amount: 8192, secret: "f1" },
      { id: "kf", amount: 2048, secret: "f2" },
    ] as any;
    await settle();
    const chips = w.vm.balanceChips(dated);
    const future = chips.find((c: any) => c.key === "future-486");
    expect(future.text).toBe(w.vm.formatBalance(10240, "tih"));
    expect(future.icon).toBe("schedule");
    expect(future.tooltip).toContain("epoch 486");
    // Not counted in the spendable chip.
    const tih = chips.find((c: any) => c.key === "tih");
    expect(tih.text).not.toBe(w.vm.formatBalance(10240, "tih"));
    expect(w.find('[data-testid="mint-balance-future-486"]').exists()).toBe(
      true
    );
  });

  it("shows a pool's sat and msat as one sats chip", async () => {
    const both = {
      ...pool,
      keysets: [...pool.keysets, { id: "kps", unit: "sat", active: true }],
    };
    const w = await mountTab([mine, both, cashu]);
    useProofsStore().proofs = [
      ...useProofsStore().proofs,
      { id: "kps", amount: 3, secret: "ps" },
    ] as any;
    await settle();
    const chips = w.vm.balanceChips(both);
    expect(chips.map((c: any) => c.key)).toEqual(["msat"]);
    // 5,000 msat + 3 sat
    expect(chips[0].text).toBe(w.vm.formatBalance(8000, "msat"));
    expect(chips[0].text).toBe("8 sat");
    // A sat-only balance keeps its own format.
    expect(w.vm.balanceChips(cashu)[0].text).toBe(
      w.vm.formatBalance(250, "usd")
    );
  });

  it("shows a mine's hashrate, price and time to redeem", async () => {
    const price = usePriceStore();
    price.hashuDelivery = {
      [MINE]: { hashrate_hs: 2 ** 40, queue_tih: 0 } as any,
    };
    price.hashuPrices = {
      [MINE]: { msatPerPih: 600, minRedeemTih: 1024 } as any,
    };
    const w = await mountTab();
    expect(w.vm.mintHashrate(MINE)).toBe(2 ** 40);
    expect(w.vm.mintHashrate(CASHU)).toBeNull();
    expect(w.vm.mintHashprice(MINE)).not.toBe("");
    expect(w.vm.mintHashprice(CASHU)).toBe("");
    expect(w.vm.mintEta(mine)).toEqual({ kind: "eta", seconds: 4096 });
    expect(w.vm.mintEta(cashu)).toEqual({ kind: "empty" });
    expect(w.find('[data-testid="mint-hashrate"]').exists()).toBe(true);
    expect(w.find('[data-testid="mint-hashprice"]').exists()).toBe(true);
    expect(w.vm.mintPriceTiered(MINE)).toBe(false);
    // Priced by size: the cheapest tier, "from".
    const one = w.vm.mintHashprice(MINE);
    price.hashuPrices = {
      [MINE]: {
        msatPerPih: 900,
        tiers: [
          { upToTih: 1024, msatPerPih: 1200 },
          { upToTih: null, msatPerPih: 600 },
        ],
      } as any,
    };
    await w.vm.$nextTick();
    expect(w.vm.mintPriceTiered(MINE)).toBe(true);
    expect(w.vm.mintHashprice(MINE)).toBe(`from ${one}`);
    expect(w.find('[data-testid="mint-redeem-eta"]').exists()).toBe(true);
  });

  it("shows each mine in energy at its own stated J/TH, else in hashes", async () => {
    const { setEnergyEfficiency } = await import("src/js/hashu");
    const price = usePriceStore();
    const settings = useSettingsStore();
    price.hashuDelivery = {
      [MINE]: { hashrate_hs: 7.2e12, queue_tih: 0 } as any,
    };
    price.hashuPrices = { [MINE]: { msatPerPih: 600_000 } as any };
    price.hashuEfficiency = {};
    setEnergyEfficiency(null);
    settings.hashuDisplayUnit = "WH";
    settings.hashuAutoScaleUnit = false;
    const w = await mountTab();
    const tih = (w.vm.balanceChips(mine)[0].text as string).split(" ")[1];
    // No stated figure: hashes, never a guess.
    expect(tih).toBe("PiH");
    expect(w.vm.mintHashrateText(MINE)).toBe("7.2 TH/s");
    // With what its rental budget would add (Auto purchase).
    price.hashuDelivery = {
      [MINE]: {
        hashrate_hs: 7.2e12,
        queue_tih: 0,
        available_hashrate_hs: 107e12,
      } as any,
    };
    await settle();
    expect(w.vm.mintHashrateText(MINE)).toMatch(
      /^7\.2 TH\/s \(107(\.0)? TH\/s available\)$/
    );
    price.hashuDelivery = {
      [MINE]: { hashrate_hs: 7.2e12, queue_tih: 0 } as any,
    };
    await settle();
    expect(w.vm.mineJPerTh(MINE)).toBeNull();
    price.hashuEfficiency = { [MINE]: { jPerTh: 20, watts: 144 } };
    await settle();
    // 4096 TiH at 20 J/TH ≈ 25.02 Wh; 7.2 TH/s draws 144 W.
    expect(w.vm.balanceChips(mine)[0].text).toBe("25.02 Wh");
    expect(w.vm.mintHashrateText(MINE)).toBe("144 W");
    // Hashprice per TiH; hashcost (÷ efficiency) per kWh, Wh being chosen.
    // Auto scaled up until the price reaches 1 (sat).
    expect(w.vm.mintHashprice(MINE)).toBe("600 sats/PiH");
    expect(w.vm.mintHashcost(MINE)).toBe("95,923 sats/kWh");
    expect(w.find('[data-testid="mint-hashcost"]').text()).toContain(
      "sats/kWh"
    );
    expect(w.find('[data-testid="mint-hashrate"]').text()).toContain("144 W");
    // Its stated efficiency: per TH here (Wh chosen), per TiH with TiH.
    expect(w.vm.mintEfficiency(MINE)).toBe("5.56 mWh/TH");
    expect(w.find('[data-testid="mint-efficiency"]').text()).toContain(
      "mWh/TH"
    );
    settings.hashuDisplayUnit = "PiH";
    expect(w.vm.mintEfficiency(MINE)).toBe("22 J/TiH");
    // Hash units: no hashcost chip.
    expect(w.vm.mintHashcost(MINE)).toBe("");
    expect(w.vm.mintEfficiency(CASHU)).toBe("");
    settings.hashuDisplayUnit = "TiH";
    settings.hashuAutoScaleUnit = true;
  });

  it("uses the assumed J/TH where a mine states none, marking only the efficiency", async () => {
    const { setEnergyEfficiency, setAssumedEfficiency } = await import(
      "src/js/hashu"
    );
    const price = usePriceStore();
    const settings = useSettingsStore();
    price.hashuDelivery = {
      [MINE]: { hashrate_hs: 7.2e12, queue_tih: 0 } as any,
    };
    price.hashuPrices = { [MINE]: { msatPerPih: 600_000 } as any };
    price.hashuEfficiency = {};
    setEnergyEfficiency(null);
    setAssumedEfficiency(20);
    settings.hashuDisplayUnit = "WH";
    settings.hashuAutoScaleUnit = false;
    try {
      const w = await mountTab();
      const mine = useMintsStore().mints.find((m) => m.url === MINE)!;
      expect(w.vm.mineJPerTh(MINE)).toBeNull();
      // Amounts and power unmarked; only the efficiency gets "*".
      expect(w.vm.balanceChips(mine)[0].text).toBe("25.02 Wh");
      expect(w.vm.mintHashrateText(MINE)).toBe("144 W");
      expect(w.vm.mintEfficiency(MINE)).toBe("5.56 mWh/TH*");
      expect(w.find('[data-testid="mint-efficiency"]').text()).toContain(
        "mWh/TH*"
      );
      // Tap: says so, links to Units.
      await w.find('[data-testid="mint-efficiency"]').trigger("click");
      await settle();
      const note = document.querySelector(
        '[data-testid="mint-efficiency-assumed"]'
      );
      expect(note?.textContent).toContain("This mine states no efficiency");
      push.mockClear();
      (
        document.querySelector(
          '[data-testid="mint-efficiency-units"]'
        ) as HTMLElement
      ).click();
      expect(push).toHaveBeenCalledWith("/settings/units");
      // Stated: no mark.
      price.hashuEfficiency = { [MINE]: { jPerTh: 20, watts: 144 } };
      await settle();
      expect(w.vm.mintEfficiency(MINE)).toBe("5.56 mWh/TH");
      expect(w.vm.balanceChips(mine)[0].text).toBe("25.02 Wh");
    } finally {
      setAssumedEfficiency(null);
      settings.hashuDisplayUnit = "TiH";
      settings.hashuAutoScaleUnit = true;
    }
  });

  it("shows the .onion chip only while the mine is reached over its onion", async () => {
    const { mineRoutes, resetRoutes } = await import("src/js/mine-routes");
    resetRoutes();
    const w = await mountTab();
    expect(w.find('[data-testid="mint-onion"]').exists()).toBe(false);
    mineRoutes.routes[MINE] = `http://${"e".repeat(56)}.onion`;
    await settle();
    expect(w.findAll('[data-testid="mint-onion"]')).toHaveLength(1);
    expect(w.vm.mintOnion(CASHU)).toBe(false);
    resetRoutes(); // fell back to clearnet
    await settle();
    expect(w.find('[data-testid="mint-onion"]').exists()).toBe(false);
  });

  it("redeems from a mine with spendable vouchers", async () => {
    const w = await mountTab();
    expect(w.vm.canRedeemAt(mine)).toBe(true);
    expect(w.vm.canRedeemAt(cashu)).toBe(false);
    await w.find('[data-testid="mint-redeem"]').trigger("click");
    await settle();
    const ui = useUiStore();
    expect(ui.showRedeemPoolDialog).toBe(true);
    expect(ui.redeemPoolQuote).toBe("");
    expect(useMintsStore().activeUnit).toBe("tih");
  });

  it("switches auto mine per mine card", async () => {
    const w = await mountTab();
    const toggles = w.findAll('[data-testid="mint-auto-mine"]');
    expect(toggles).toHaveLength(1);
    expect(w.vm.canAutoMine(mine)).toBe(true);
    expect(w.vm.canAutoMine(cashu)).toBe(false);
    expect(w.vm.autoMineOn(MINE)).toBe(false);
    const auto = useAutoMineStore();
    // No Primary pool yet: stays off.
    await w.vm.setAutoMine(MINE, true);
    expect(auto.isOn(MINE)).toBe(false);
    const s = useSettingsStore();
    s.hashuPoolId = "other";
    s.hashuPoolUrl = "stratum+tcp://pool.example:3333";
    s.hashuWorkerName = "me.rig";
    await toggles[0].trigger("click");
    await settle();
    expect(auto.isOn(MINE)).toBe(true);
    expect(w.vm.autoMineOn(MINE)).toBe(true);
    // A tap on the switch doesn't open or select the card.
    expect(useUiStore().showRedeemPoolDialog).toBe(false);
    await w.vm.setAutoMine(MINE, false);
    expect(auto.isOn(MINE)).toBe(false);
  });

  it("switches to another mine before redeeming there", async () => {
    const w = await mountTab([cashu, mine]);
    const mints = useMintsStore();
    mints.activateMintUrl = vi.fn(async (url: string) => {
      mints.activeMintUrl = url;
    }) as any;
    await w.vm.redeemAt(mine);
    expect(mints.activateMintUrl).toHaveBeenCalledWith(MINE, false, true);
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
    // If switching fails, nothing opens.
    useUiStore().showRedeemPoolDialog = false;
    mints.activateMintUrl = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    vi.spyOn(console, "log").mockImplementation(() => {});
    await w.vm.redeemAt(cashu);
    expect(useUiStore().showRedeemPoolDialog).toBe(false);
  });

  it("offers a message to a mine that names its Nostr inbox", async () => {
    const w = await mountTab();
    await settle();
    expect(w.vm.messageTargetFor(mine)?.npub).toBe("npub1x");
    expect(w.vm.messageTargetFor(cashu)).toBeNull();
    expect(w.vm.messageUnread(cashu)).toBe(0);
    w.vm.openMessages(mine);
    await settle();
    expect(w.vm.showMessages).toBe(true);
    // Each mint is asked only once.
    await w.vm.loadReliability(MINE);
    expect(
      (fetch as any).mock.calls.filter((c: any[]) =>
        c[0].startsWith(`${MINE}/v1/hashu/reliability`)
      )
    ).toHaveLength(1);
  });

  it("opens a card's epoch breakdown on a second click", async () => {
    const w = await mountTab();
    const epochs = useEpochsStore();
    epochs.indexes = {
      [MINE]: {
        index: { epoch: 470, epochs: [], keysets: {}, ends_at: 0 } as any,
        fetchedAt: Date.now(),
      },
    };
    expect(w.vm.hasEpochs(mine)).toBe(true);
    // A Hashpool mine's days are on its stratum's pool card now.
    expect(w.vm.hasEpochs(pool)).toBe(false);
    expect(w.vm.hasEpochs(cashu)).toBe(false);
    await w.vm.onCardClick(mine);
    expect(w.vm.expandedMintUrl).toBe(MINE);
    await w.vm.onCardClick(mine);
    expect(w.vm.expandedMintUrl).toBe("");
    const mints = useMintsStore();
    mints.activateMintUrl = vi.fn(async (url: string) => {
      mints.activeMintUrl = url;
    }) as any;
    await w.vm.onCardClick(cashu);
    expect(mints.activeMintUrl).toBe(CASHU);
    expect(w.vm.expandedMintUrl).toBe("");
  });

  it("shows a mine's open redemptions on the closed card", async () => {
    const redemption = (quote: string, mint: string, status: string) => ({
      type: "hashrate",
      quote,
      mint,
      request: JSON.stringify({
        pool_url: "stratum+ssl://stratum.braiins.com:3443",
        worker_name: "me.wallet",
        amount_tih: 4096,
        nonce: quote,
      }),
      amount: -4096,
      status,
      date: "2026-12-06T10:00:00Z",
    });
    wallet.invoiceHistory = [
      redemption("open", `${MINE}/`, "pending"),
      redemption("done", MINE, "paid"),
      redemption("elsewhere", POOL, "pending"),
    ];
    const w = await mountTab([mine, cashu]);
    expect(w.vm.hasEpochs(mine)).toBe(false);
    expect(w.vm.activeAt(mine).map((e: any) => e.quote)).toEqual(["open"]);
    // Open redemptions don't hide behind the card's toggle (Auto mine).
    expect(w.vm.expandable(mine)).toBe(false);
    expect(w.vm.expandable(cashu)).toBe(false);
    expect(w.vm.expandedMintUrl).toBe("");
    await settle(4);
    const rows = w.findAll(
      '[data-testid="mint-active-redemptions"] [data-testid="redemption-active"]'
    );
    expect(rows).toHaveLength(1);
    expect(w.text()).not.toContain("Redeeming now");
    expect(w.find('[data-testid="share-transfer"]').exists()).toBe(true);
    expect(w.text()).toMatch(/1 PiH of 4 PiH delivered/);
    // A tap opens the Redeem to pool sheet, not the card's toggle.
    await rows[0].trigger("click");
    expect(useUiStore().redeemPoolQuote).toBe("open");
    expect(useUiStore().showRedeemPoolDialog).toBe(true);
    expect(w.vm.expandedMintUrl).toBe("");
    expect(w.findAll('[data-testid="mint-epochs-toggle"]')).toHaveLength(0);
  });

  it("adds a mine through the trust dialog, with a clean address", async () => {
    const w = await mountTab([]);
    await w.find('[data-testid="add-account-mines"]').trigger("click");
    await settle();
    const mints = useMintsStore();
    mints.addMintData = { url: "Mine.Example/", nickname: "" };
    w.vm.sanitizeMintUrlAndShowAddDialog();
    expect(mints.addMintData.url).toBe("https://mine.example");
    expect(mints.showAddMintDialog).toBe(true);
    mints.addMintData = { url: "https://bad url", nickname: "" };
    w.vm.sanitizeMintUrlAndShowAddDialog();
    expect(notify.error).toHaveBeenCalled();
    mints.addMint = vi.fn() as any;
    w.vm.addMintInternal({ url: MINE }, true);
    expect(mints.addMint).toHaveBeenCalledWith({ url: MINE }, true);
    expect(mints.addMintData).toEqual({ url: "", nickname: "" });
    expect(w.vm.addingKind).toBe("");
  });

  it("adds a pool or a Cashu mint with its own dialog data", async () => {
    const w = await mountTab([]);
    w.vm.otherMintUrl = "Pool.Example";
    w.vm.addOtherMint("pools");
    expect(w.vm.cashuDialogData).toEqual({
      url: "https://pool.example",
      nickname: "",
      kind: "pool",
    });
    expect(w.vm.otherMintUrl).toBe("");
    w.vm.otherMintUrl = "http://bad url";
    w.vm.addOtherMint("mints");
    expect(notify.error).toHaveBeenCalled();
    w.vm.otherMintUrl = "cashu.example";
    w.vm.addOtherMint("mints");
    expect(w.vm.cashuDialogData.kind).toBe("cashu");
    // Closing the dialog drops its data.
    await settle();
    useMintsStore().showAddMintDialog = false;
    await settle();
    expect(w.vm.cashuDialogData).toBeNull();
  });

  it("adds a pool card from the Pools Add form", async () => {
    const w = await mountTab([]);
    expect(w.find('[data-testid="mint-group-empty-pools"]').exists()).toBe(
      true
    );
    w.vm.openAddForm("pools");
    await settle();
    expect(w.find('[data-testid="pool-add-kind"]').exists()).toBe(true);
    // Pools opens on Hashpool; Custom takes any pool.
    expect(w.vm.poolAddKind).toBe("hashpool");
    expect(w.vm.poolAddOptions.map((o: any) => o.value)).toEqual([
      "hashpool",
      "ocean",
      "public-pool",
      "braiins",
      "rigly",
      "custom",
    ]);
    w.vm.poolAddKind = "braiins";
    await settle();
    expect(w.find('[data-testid="add-pool-url"]').exists()).toBe(false);
    // A worker and password, like a miner's pool settings; no token.
    expect(w.find('[data-testid="pool-account-token"]').exists()).toBe(false);
    await w.find('[data-testid="pool-add-worker"]').setValue("asherp.phone");
    await w.find('[data-testid="pool-add-password"]').setValue("x");
    await w.find('[data-testid="pool-add-submit"]').trigger("click");
    await settle();
    expect(w.vm.addingKind).toBe("");
    expect(usePoolAccountsStore().addedWorkers[0]).toMatchObject({
      workerName: "asherp.phone",
      password: "x",
    });
    expect(w.find('[data-testid="auto-pool-card"]').exists()).toBe(true);
    expect(w.find('[data-testid="mint-group-empty-pools"]').exists()).toBe(
      false
    );
  });

  it("adds Hashpool from the Pools Add form by its hosted mint", async () => {
    const w = await mountTab([]);
    w.vm.openAddForm("pools");
    await settle();
    expect(w.find('[data-testid="add-pool-url"]').exists()).toBe(true);
    expect(w.vm.otherMintUrl).toBe("https://mint.hashpool.dev");
    expect(w.find('[data-testid="add-pool-url-hint"]').text()).toContain(
      "Mints"
    );
    await w.find('[data-testid="add-pool"]').trigger("click");
    expect(w.vm.cashuDialogData).toEqual({
      url: "https://mint.hashpool.dev",
      nickname: "",
      kind: "pool",
    });
    // Adding it shows its stratum card again if it was hidden.
    const pools = usePoolAccountsStore();
    pools.hideAuto("host:stratum.hashpool.dev");
    const mints = useMintsStore();
    mints.addMint = vi.fn() as any;
    w.vm.addMintInternal(w.vm.cashuDialogData, true);
    expect(mints.addMint).toHaveBeenCalled();
    expect(pools.hiddenAuto).not.toContain("host:stratum.hashpool.dev");
  });

  it("re-shows the card of a pool mint the wallet already has", async () => {
    const w = await mountTab([mine, pool]);
    const pools = usePoolAccountsStore();
    const key = `host:${pools.hashpoolStratums[0].host}`;
    pools.hideAuto(key);
    w.vm.openAddForm("pools");
    w.vm.otherMintUrl = POOL;
    w.vm.addPoolByUrl();
    expect(w.vm.cashuDialogData).toBeNull();
    expect(w.vm.addingKind).toBe("");
    expect(pools.hiddenAuto).not.toContain(key);
  });

  it("adds any pool by its stratum URL under Custom", async () => {
    const w = await mountTab([]);
    w.vm.openAddForm("pools");
    w.vm.poolAddKind = "custom";
    await settle();
    expect(w.vm.otherMintUrl).toBe("");
    w.vm.otherMintUrl = "stratum+tcp://pool";
    w.vm.addPoolByUrl();
    expect(notify.error).toHaveBeenCalled();
    w.vm.otherMintUrl = "stratum+tcp://pool.example:3333";
    w.vm.addPoolByUrl();
    await settle();
    const pools = usePoolAccountsStore();
    expect(pools.customPools).toEqual(["stratum+tcp://pool.example:3333"]);
    expect(w.vm.addingKind).toBe("");
    expect(pools.autoCards.some((c: any) => c.host === "pool.example")).toBe(
      true
    );
    // The same pool again doesn't add a second one.
    pools.addCustomPool("stratum+ssl://pool.example:4333");
    expect(pools.customPools).toHaveLength(1);
    // Switching back to Hashpool refills its mint.
    w.vm.poolAddKind = "hashpool";
    await settle();
    expect(w.vm.otherMintUrl).toBe("https://mint.hashpool.dev");
    w.vm.poolAddKind = "custom";
    await settle();
    expect(w.vm.otherMintUrl).toBe("");
    // A mint URL under Custom adds that pool's mint.
    w.vm.otherMintUrl = "other-pool.example";
    w.vm.addPoolByUrl();
    expect(w.vm.cashuDialogData.kind).toBe("pool");
  });

  it("opens the Add forms from the no-mine banner", async () => {
    const w = await mountTab([]);
    EventBus.emit("scrollToAddCashuMintDiv");
    expect(w.vm.addingKind).toBe("mints");
    EventBus.emit("scrollToAddMintDiv");
    expect(w.vm.addingKind).toBe("mines");
  });

  it("lists discovered mints it doesn't have, with their info", async () => {
    const w = await mountTab([mine]);
    const recs = useMintRecommendationsStore();
    recs.recommendations = [{ url: MINE }, { url: CASHU }] as any;
    expect(w.vm.discoverList.map((r: any) => r.url)).toEqual([CASHU]);
    w.vm.mintInfoCache.set(CASHU, { name: "Cashu", icon_url: "i.png" });
    expect(w.vm.getMintDisplayName(CASHU)).toBe("Cashu");
    expect(w.vm.getMintIconUrlUrl(CASHU)).toBe("i.png");
    expect(w.vm.getMintDisplayName("https://x.example")).toBe("x.example");
    expect(w.vm.getMintIconUrlUrl("https://x.example")).toBeNull();
    expect(w.vm.getMintIconUrl({ info: { icon_url: "a" } })).toBe("a");
    expect(w.vm.getMintIconUrl({ info: {} })).toBeUndefined();
    expect(w.vm.getMintIconUrl({})).toBeUndefined();
    // Hashpool's mint has no icon of its own: the bundled logo, by domain.
    expect(
      w.vm.getMintIconUrl({ url: "https://mint.hashpool.dev", info: {} })
    ).toBe(knownMintLogo("https://mint.hashpool.dev"));
    w.vm.mintInfoCache.clear();
    w.vm.fetchMintInfoForDiscoverList();
    expect(w.vm.isFetchingMintInfo(CASHU)).toBe(true);
    await settle(5);
    expect(w.vm.isFetchingMintInfo(CASHU)).toBe(false);
    const mints = useMintsStore();
    mints.addMint = vi.fn(async () => {
      throw new Error("no");
    }) as any;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await w.vm.addDiscoveredMint(CASHU);
    expect(mints.addMint).toHaveBeenCalledWith({ url: CASHU }, true);
  });

  it("dots open a mint's details, and its settings when it has any", async () => {
    const w = await mountTab();
    const menu = w.findComponent({ name: "CardMenu" });
    expect(menu.props("details")).toEqual({
      path: "/mintdetails",
      query: { mintUrl: expect.any(String) },
    });
    // a plain sat mint has nothing to set
    expect(w.vm.settingsRoute({ url: CASHU, info: {} })).toBeNull();
    // Hashpool's mint: auto-convert to sats
    expect(
      w.vm.settingsRoute({
        url: "https://mint.hashpool.dev",
        info: { nuts: { 4: { methods: [{ method: "ehash", unit: "x" }] } } },
      })
    ).toEqual({
      path: "/cardsettings",
      query: { mint: "https://mint.hashpool.dev" },
    });
  });
});
