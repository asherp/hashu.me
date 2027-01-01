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
import { usePriceStore } from "src/stores/price";
import { useSettingsStore } from "src/stores/settings";
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";
import { useUiStore } from "src/stores/ui";

const MINT = "https://mint.hashu.example";
const NPUB_HEX = "ab".repeat(32);

let Page: any;
let wrapper: VueWrapper<any> | null = null;
let push: ReturnType<typeof vi.fn>;

function mintRecord(extra: any = {}) {
  return {
    url: MINT,
    keys: [],
    keysets: [{ id: "00aa", unit: "tih", active: true, input_fee_ppk: 0 }],
    info: {
      name: "Hashu Example",
      version: "cdk/0.16",
      description: "Sells hashes",
      description_long: "A longer story",
      motd: "Maintenance tonight",
      icon_url: "https://example.com/icon.png",
      contact: [
        { method: "email", info: "ops@example.com" },
        { method: "twitter", info: "@hashu" },
      ],
      nuts: { 4: {}, 7: { supported: true }, 11: { supported: true }, 17: {} },
      ...extra,
    },
    ...extra.top,
  };
}

async function mountPage(query: any = { mintUrl: MINT }) {
  wrapper = await mountApp(Page, {
    global: {
      mocks: { $route: { query }, $router: { push } },
      stubs: { MintAuditInfo: true, MintNostrProfile: true, VueQrcode: true },
    },
  });
  await settle(5);
  return wrapper;
}

beforeAll(async () => {
  await bootApp();
  Page = (await import("../MintDetailsPage.vue")).default;
});
beforeEach(() => {
  localStorage.clear();
  push = vi.fn();
  const mints = useMintsStore();
  mints.mints = [mintRecord()] as any;
  mints.fetchMintInfo = vi.fn(async () => ({
    ...mintRecord().info,
    version: "cdk/0.17",
  })) as any;
  usePriceStore().fetchHashuInfo = vi.fn(async () => undefined) as any;
  useMintRecommendationsStore().recommendations = [] as any;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false, json: async () => ({}) }))
  );
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn() },
    configurable: true,
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("MintDetailsPage", () => {
  it("sends the user home without a known mint", async () => {
    await mountPage({});
    expect(push).toHaveBeenCalledWith("/");
    wrapper!.unmount();
    push.mockReset();
    await mountPage({ mintUrl: "https://unknown.example" });
    expect(push).toHaveBeenCalledWith("/");
  });

  it("shows the mine by domain, its self-reported name, contacts, nuts and units", async () => {
    const w = await mountPage();
    const text = document.body.textContent!;
    expect(text).toContain("mint.hashu.example");
    expect(text).toContain("Hashu Example");
    expect(text).toContain("Sells hashes");
    expect(text).toContain("A longer story");
    expect(text).toContain("ops@example.com");
    expect(text).toContain("cdk/0.17"); // refreshed info replaces the stored one
    expect(useMintsStore().mints[0].info!.version).toBe("cdk/0.17");
    expect(usePriceStore().fetchHashuInfo).toHaveBeenCalledWith(MINT);
    // Nut list opens and closes.
    expect(w.vm.visibleNuts).toEqual({
      7: "Token state check",
      11: "Pay-To-Pubkey (P2PK)",
      17: "WebSocket subscriptions",
    });
    w.vm.showAllNuts = true;
    await settle();
    expect(document.body.textContent).toContain("Pay-To-Pubkey (P2PK)");
    // QR code toggles.
    w.vm.showQrCode = true;
    await settle();
    expect(document.querySelector(".qr-code-section")).not.toBeNull();
    expect(w.vm.mintUnits).toEqual(["tih"]);
    expect(w.vm.shortenText("abcdefgh", 3)).toBe("abc...");
    expect(w.vm.shortenText("ab", 3)).toBe("ab");
    expect(w.vm.formatDate(0)).toMatch(/1970|1969/);
  });

  it("copies the URL, opens edit/remove dialogs and navigates to reviews", async () => {
    const w = await mountPage();
    w.vm.copyText(MINT);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(MINT);
    w.vm.openEditMintDialog();
    expect(w.vm.mintToEdit.url).toBe(MINT);
    expect(useMintsStore().showEditMintDialog).toBe(true);
    w.vm.openRemoveMintDialog();
    expect(w.vm.mintToRemove.url).toBe(MINT);
    expect(useMintsStore().showRemoveMintDialog).toBe(true);
    w.vm.openReviews();
    expect(push).toHaveBeenCalledWith({
      path: "/mintratings",
      query: { mintUrl: MINT, allowCreateReview: "true" },
    });
    w.vm.openCreateReviewDialog();
    expect(push).toHaveBeenCalledWith({
      path: "/createreview",
      query: { mintUrl: MINT },
    });
    w.vm.dismissMotd();
    expect(w.vm.motdDismissed).toBe(true);
  });

  it("keeps the stored info when the refresh fails", async () => {
    useMintsStore().fetchMintInfo = vi.fn(async () => {
      throw new Error("offline");
    }) as any;
    await mountPage();
    expect(document.body.textContent).toContain("cdk/0.16");
  });

  it("shows a Hashu mine's hashrate, price, ETA and reliability record", async () => {
    const price = usePriceStore();
    price.hashuDelivery = {
      [MINT]: {
        hashrate_hs: 7e12,
        window_s: 300,
        open_redemptions: 2,
        queue_tih: 5000,
        updated: Date.now(),
      },
    } as any;
    price.hashuPrices = {
      [MINT]: { msatPerPih: 600, updated: Date.now() },
    } as any;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        expect(url).toBe(`${MINT}/v1/hashu/reliability?limit=24`);
        return {
          ok: true,
          json: async () => ({
            totals: {
              hours_published: 20,
              hours_since_first: 24,
              since: 1_700_000_000,
              work_tih: 123_456,
              redemptions_completed: 3,
              blocks: 0,
            },
            messages: { pubkey: NPUB_HEX, npub: "npub1example" },
          }),
        };
      })
    );
    const w = await mountPage();
    expect(w.vm.isHashuMint).toBe(true);
    expect(w.find('[data-testid="mint-details-hashrate"]').exists()).toBe(true);
    expect(w.find('[data-testid="mint-details-hashrate"]').text()).toMatch(
      /Shared by 2/
    );
    expect(w.find('[data-testid="mint-reliability"]').text()).toMatch(/Owed/i);
    // Newer mines keep what's owed and how many are open private: no row
    // or caption, rather than a wrong "idle".
    price.hashuDelivery = {
      [MINT]: {
        ...price.hashuDelivery[MINT],
        open_redemptions: null,
        queue_tih: null,
      },
    } as any;
    await settle();
    expect(w.find('[data-testid="mint-details-hashrate"]').text()).not.toMatch(
      /Shared by|Available now/
    );
    price.hashuDelivery = {
      [MINT]: {
        ...price.hashuDelivery[MINT],
        open_redemptions: 2,
        queue_tih: 5000,
      },
    } as any;
    await settle();
    expect(w.find('[data-testid="mint-details-price"]').text()).toContain(
      "600"
    );
    expect(w.find('[data-testid="mint-details-price-tiers"]').exists()).toBe(
      false
    );
    // Priced by size: a row per tier.
    price.hashuPrices = {
      [MINT]: {
        msatPerPih: 600,
        tiers: [
          { upToTih: 65_536, msatPerPih: 1_500 },
          { upToTih: null, msatPerPih: 600 },
        ],
        updated: Date.now(),
      },
    } as any;
    await settle();
    const tiers = w.find('[data-testid="mint-details-price-tiers"]');
    expect(tiers.findAll("div")).toHaveLength(2);
    // Every row in the cheapest tier's unit.
    const units = tiers.findAll("div").map((d) => d.text().split("/").pop());
    expect(units[0]).toBe(units[1]);
    expect(w.vm.tierLabel(0)).toMatch(/^Up to /);
    expect(w.vm.tierLabel(1)).toMatch(/^Above /);
    expect(w.vm.tierLabel(1)).toContain(
      w.vm.tierLabel(0).replace("Up to ", "")
    );
    price.hashuPrices = {
      [MINT]: { msatPerPih: 600, updated: Date.now() },
    } as any;
    await settle();
    expect(w.find('[data-testid="mint-record-work"]').exists()).toBe(true);
    expect(w.vm.reliabilityPageUrl).toBe(`${MINT}/reliability/`);
    expect(w.vm.messageTarget.pubkey).toBe(NPUB_HEX);
    expect(w.vm.mintEta.kind).toBe("empty"); // no TiH held here
  });

  it("shows power and hashcost rows when the mine states its efficiency", async () => {
    const price = usePriceStore();
    price.hashuDelivery = {
      [MINT]: {
        hashrate_hs: 7.2e12,
        window_s: 300,
        open_redemptions: 1,
        queue_tih: 0,
        updated: Date.now(),
      },
    } as any;
    price.hashuPrices = {
      [MINT]: { msatPerPih: 600, updated: Date.now() },
    } as any;
    price.hashuEfficiency = {};
    const settings = useSettingsStore();
    settings.hashuDisplayUnit = "KWH";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    );
    const w = await mountPage();
    // None stated: hashes only, no power or hashcost.
    expect(w.vm.mintHashrateText).toBe("7.2 TH/s");
    price.hashuDelivery = {
      [MINT]: {
        ...price.hashuDelivery[MINT],
        available_hashrate_hs: 107e12,
      },
    } as any;
    await settle();
    expect(w.vm.mintHashrateText).toMatch(/^7\.2 TH\/s \(.* available\)$/);
    price.hashuDelivery = {
      [MINT]: { ...price.hashuDelivery[MINT], available_hashrate_hs: null },
    } as any;
    await settle();
    expect(w.find('[data-testid="mint-details-power"]').exists()).toBe(false);
    expect(w.find('[data-testid="mint-details-hashcost"]').exists()).toBe(
      false
    );
    price.hashuEfficiency = { [MINT]: { jPerTh: 20, watts: 144 } } as any;
    await settle();
    // Hashrate stays base-10 hashes; power gets its own row.
    expect(w.vm.mintHashrateText).toBe("7.2 TH/s");
    expect(w.find('[data-testid="mint-details-power"]').text()).toContain(
      "144 W"
    );
    expect(w.find('[data-testid="mint-details-power"]').text()).toContain(
      "20 J/TH"
    );
    // Price is per hash (auto scaled to at least 1); hashcost = price ÷
    // efficiency, per kWh.
    expect(w.find('[data-testid="mint-details-price"]').text()).toContain(
      "614 sats/EiH"
    );
    expect(w.find('[data-testid="mint-details-hashcost"]').text()).toContain(
      "96 sats/kWh"
    );
    // A hash speed unit is kept as chosen.
    settings.hashuDisplayUnit = "PiH";
    await settle();
    expect(w.vm.mintHashrateText).toMatch(/TiH\/s$/);
  });

  it("shows power and hashcost at the assumed J/TH, marked assumed", async () => {
    const { setAssumedEfficiency } = await import("src/js/hashu");
    const price = usePriceStore();
    price.hashuDelivery = {
      [MINT]: {
        hashrate_hs: 7.2e12,
        window_s: 300,
        open_redemptions: 1,
        queue_tih: 0,
        updated: Date.now(),
      },
    } as any;
    price.hashuPrices = {
      [MINT]: { msatPerPih: 600, updated: Date.now() },
    } as any;
    price.hashuEfficiency = {};
    useSettingsStore().hashuDisplayUnit = "KWH";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    );
    setAssumedEfficiency(20);
    try {
      const w = await mountPage();
      const power = w.find('[data-testid="mint-details-power"]').text();
      expect(power).toContain("144 W ");
      expect(power).toContain("20 J/TH*, assumed");
      const cost = w.find('[data-testid="mint-details-hashcost"]').text();
      expect(cost).toContain("96 sats/kWh");
      expect(cost).not.toContain("kWh*");
      expect(cost).toContain("assumed");
    } finally {
      setAssumedEfficiency(null);
      useSettingsStore().hashuDisplayUnit = "TiH";
    }
  });

  it("explains a Hashu mine without a published record and its first hour", async () => {
    usePriceStore().hashuDelivery = {
      [MINT]: {
        hashrate_hs: 0,
        window_s: 300,
        open_redemptions: 0,
        queue_tih: 0,
        updated: Date.now(),
      },
    } as any;
    const w = await mountPage();
    expect(w.find('[data-testid="mint-record"]').exists()).toBe(true);
    w.vm.reliability = { totals: { hours_published: 0 } };
    await settle();
    expect(w.find('[data-testid="mint-record-check"]').exists()).toBe(true);
    expect(w.find('[data-testid="mint-record-work"]').exists()).toBe(false);
  });

  it("shows nostr contacts, rating and the auditor for a plain Cashu mint", async () => {
    useSettingsStore().auditorEnabled = true;
    useUiStore().hideBalance = true;
    const npub = "npub1" + "q".repeat(58);
    useMintsStore().mints = [
      mintRecord({ contact: [{ method: "nostr", info: npub }] }),
    ] as any;
    useMintRecommendationsStore().recommendations = [
      { url: MINT, averageRating: 4.5, reviewsCount: 2 },
    ] as any;
    const w = await mountPage();
    expect(w.vm.isHashuMint).toBe(false);
    expect(w.vm.recommendation.averageRating).toBe(4.5);
    expect(w.vm.excludedFromReviews).toBe(false);
    expect(w.vm.mintNostrRelays).toEqual(w.vm.mintNostr?.relays || []);
    expect(w.vm.isNostrProfileRow({ method: "email", info: "x" })).toBe(false);
  });

  it("hides reviews for local test mints", async () => {
    const local = "http://localhost:3338";
    useMintsStore().mints = [{ ...mintRecord(), url: local }] as any;
    const w = await mountPage({ mintUrl: local });
    expect(w.vm.excludedFromReviews).toBe(true);
  });

  it("shows the mine's .onion route: in use, clearnet only, or turned off", async () => {
    const onion = `http://${"d".repeat(52)}2345.onion`;
    const { mineRoutes, resetRoutes } = await import("src/js/mine-routes");
    resetRoutes();
    const info = { ...mintRecord().info, urls: [MINT, onion] };
    useMintsStore().mints = [{ ...mintRecord(), info }] as any;
    useMintsStore().fetchMintInfo = vi.fn(async () => info) as any;
    const w = await mountPage();
    const row = () =>
      document.querySelector("[data-test=mine-tor]")!.textContent!;
    expect(w.vm.mintOnionState).toBe("clearnet");
    expect(row()).toContain("Has a .onion address");
    expect(document.querySelector("[data-test=mine-onion-chip]")).toBeNull();
    expect(row()).toContain("dddddddd…dd2345.onion");
    mineRoutes.routes[MINT] = onion;
    await settle();
    expect(row()).toContain("Connected over .onion");
    expect(
      document.querySelector("[data-test=mine-onion-chip]")
    ).not.toBeNull();
    useSettingsStore().mineOnionRoutes = false;
    await settle();
    expect(row()).toContain("Clearnet only");
    useSettingsStore().mineOnionRoutes = true;
    resetRoutes();
  });

  it("has no Tor row for a mine without an onion", async () => {
    await mountPage();
    expect(document.querySelector("[data-test=mine-tor]")).toBeNull();
  });
});
