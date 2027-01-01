// The price store (axios faked): the Bitcoin price feed with its refresh
// interval and off switch, and a Hashu mine's info (price, stock,
// delivery, on-chain rail, redeemer options) read defensively.
import { beforeEach, describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("axios", () => ({ default: { get: http.get } }));

const { usePriceStore } = await import("src/stores/price");
const { useSettingsStore } = await import("src/stores/settings");
const { hashuInfoUrl, hashpriceUrl } = await import("src/js/hashu");

const MINT = "https://mint.example";

beforeEach(() => {
  http.get.mockReset();
  localStorage.clear();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

describe("the Bitcoin price", () => {
  it("fetches rates, picks the chosen currency, and waits between fetches", async () => {
    const settings = useSettingsStore();
    settings.getBitcoinPrice = true;
    settings.bitcoinPriceCurrency = "EUR";
    const price = usePriceStore();
    price.bitcoinPriceLastUpdated = 0;
    http.get.mockResolvedValue({
      data: { data: { rates: { USD: 100_000, EUR: 90_000 } } },
    });
    await price.fetchBitcoinPrice();
    expect(price.bitcoinPrice).toBe(90_000);
    await price.fetchBitcoinPrice(); // too soon: no second request
    expect(http.get).toHaveBeenCalledTimes(1);

    settings.bitcoinPriceCurrency = "USD";
    price.updateBitcoinPriceForCurrentCurrency();
    expect(price.bitcoinPrice).toBe(100_000);
    settings.bitcoinPriceCurrency = "XYZ";
    price.updateBitcoinPriceForCurrentCurrency();
    expect(price.bitcoinPrice).toBe(100_000);

    price.bitcoinPriceLastUpdated = 0;
    http.get.mockRejectedValueOnce(new Error("offline"));
    await price.fetchBitcoinPrice();
    expect(price.bitcoinPrice).toBe(100_000);

    settings.getBitcoinPrice = false;
    await price.fetchBitcoinPrice();
    expect(price.bitcoinPrice).toBe(0);
    expect(price.bitcoinPrices).toEqual({});
  });
});

describe("a Hashu mine's info", () => {
  it("reads price, stock, delivery, on-chain rail and redeemer options", async () => {
    const price = usePriceStore();
    http.get.mockResolvedValueOnce({
      data: {
        msat_per_pih: 600,
        min_redeem_tih: 1024,
        usdt_per_pih: 0.42,
        available_tih: 5000.7,
        max_tih: 9000,
        min_buy_tih: 1024,
        redeemer_controls: true,
        pool_check: true,
        max_fallback_pools: 2.9,
        ehash_sweep: ["https://mint.hashpool.dev", 3],
        redeem_pools: ["mine.ocean.xyz", 7],
        onchain: { network: "bitcoin", confirmations: 0, min_sats: "2500" },
        delivery: {
          hashrate_hs: "7e12",
          window_s: 3600,
          queue_tih: 10,
          open_redemptions: 1,
          rigs: 2,
          start_in_s: -5,
          min_run_s: "300",
          rigs_down_since_ms: "7200000",
          available_hashrate_hs: 107e12,
        },
      },
    });
    // Then its price per epoch.
    http.get.mockResolvedValueOnce({
      data: {
        rates: [
          { epoch: 486, current: true, msat_per_pih: 600 },
          { epoch: 487, current: false, msat_per_pih: 540 },
        ],
      },
    });
    await price.fetchHashuPrice(MINT);
    expect(http.get.mock.calls[0][0]).toBe(hashuInfoUrl(MINT));
    expect(http.get.mock.calls[1][0]).toBe(hashpriceUrl(MINT));
    expect(price.hashuEpochPrices[MINT]).toEqual({ 486: 600, 487: 540 });
    expect(price.msatPerPihFor(MINT, 487)).toBe(540);
    // An epoch it doesn't price, or none: the mine's one price.
    expect(price.msatPerPihFor(MINT, 999)).toBe(600);
    expect(price.msatPerPihFor(MINT, null)).toBe(600);
    expect(price.msatPerPihForMint(MINT)).toBe(600);
    expect(price.hashuPrices[MINT]).toMatchObject({
      minRedeemTih: 1024,
      usdtPerPih: 0.42,
    });
    expect(price.hashuStock[MINT]).toMatchObject({
      availableTih: 5000,
      maxTih: 9000,
      minBuyTih: 1024,
    });
    expect(price.hashuOnchain[MINT]).toEqual({
      network: "bitcoin",
      confirmations: 1,
      minSats: 2500,
    });
    expect(price.hashuRedeemerControls[MINT]).toBe(true);
    expect(price.hashuPoolCheck[MINT]).toBe(true);
    expect(price.hashuMaxFallbackPools[MINT]).toBe(2);
    expect(price.hashuEhashSweep[MINT]).toEqual(["https://mint.hashpool.dev"]);
    expect(price.hashuRedeemPools[MINT]).toEqual(["mine.ocean.xyz"]);
    expect(price.hashuDelivery[MINT]).toMatchObject({
      hashrate_hs: 7e12,
      rigs: 2,
      start_in_s: 0,
      min_run_s: 300,
      rigs_down_since_ms: 7200000,
      available_hashrate_hs: 107e12,
    });
    expect(price.money(MINT).usdtPerPih).toBe(0.42);

    // Fresh: not fetched again.
    await price.fetchHashuPrice(MINT);
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it("keeps the seller with its terms link resolved, and drops it when gone", async () => {
    const price = usePriceStore();
    http.get.mockResolvedValueOnce({
      data: {
        seller: { name: "Pembroke Creative, LLC", terms_url: "/terms/" },
      },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuSeller[MINT]).toEqual({
      name: "Pembroke Creative, LLC",
      termsUrl: new URL("/terms/", MINT).href,
    });
    http.get.mockResolvedValueOnce({ data: {} });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuSeller[MINT]).toBeNull();
  });

  it("reads the price by purchase size and charges each amount its tier", async () => {
    const price = usePriceStore();
    http.get.mockResolvedValueOnce({
      data: {
        msat_per_pih: 760,
        price_tiers: [
          { up_to_tih: 65_536, msat_per_pih: 1_600 },
          { up_to_tih: 262_144, msat_per_pih: 900 },
          { up_to_tih: null, msat_per_pih: 760 },
        ],
      },
    });
    http.get.mockResolvedValueOnce({
      data: {
        rates: [
          { epoch: 486, current: true, msat_per_pih: 760 },
          { epoch: 487, current: false, msat_per_pih: 700 },
        ],
      },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuPrices[MINT].tiers).toHaveLength(3);
    expect(price.msatPerPihForAmount(MINT, 1_024)).toBe(1_600);
    expect(price.msatPerPihForAmount(MINT, 65_536)).toBe(1_600);
    expect(price.msatPerPihForAmount(MINT, 65_537)).toBe(900);
    expect(price.msatPerPihForAmount(MINT, 10_000_000)).toBe(760);
    // The current epoch is tiered; a future epoch keeps its own price.
    expect(price.msatPerPihForAmount(MINT, 1_024, 486)).toBe(1_600);
    expect(price.msatPerPihForAmount(MINT, 1_024, 487)).toBe(700);
    expect(price.msatPerPihForAmount("https://unknown.example", 1)).toBe(0);
  });

  it("keeps the mine's one price when it has no price per epoch", async () => {
    const price = usePriceStore();
    http.get.mockResolvedValueOnce({ data: { msat_per_pih: 700 } });
    http.get.mockRejectedValueOnce(new Error("404"));
    await price.fetchHashuInfo(MINT);
    expect(price.hashuEpochPrices[MINT]).toBeUndefined();
    expect(price.msatPerPihFor(MINT, 486)).toBe(700);
  });

  it("drops what the mine no longer publishes and skips non-Hashu mints", async () => {
    const price = usePriceStore();
    price.hashuOnchain = {
      [MINT]: { network: "x", confirmations: 1, minSats: 0 },
    };
    price.hashuEhashMints = { [MINT]: ["https://pool.example"] };
    http.get.mockResolvedValueOnce({
      data: {
        available_tih: null,
        delivery: { rigs: null, start_in_s: null },
      },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuOnchain[MINT]).toBeUndefined();
    expect(price.hashuEhashMints[MINT]).toBeUndefined();
    expect(price.hashuStock[MINT].availableTih).toBe(null);
    expect(price.hashuDelivery[MINT]).toMatchObject({
      rigs: null,
      start_in_s: null,
      min_run_s: null,
      rigs_down_since_ms: null,
      hashrate_hs: 0,
      available_hashrate_hs: null,
      queue_tih: null,
      open_redemptions: null,
    });
    expect(price.msatPerPihForMint(MINT)).toBe(0);

    http.get.mockRejectedValueOnce(new Error("404"));
    await price.fetchHashuInfo("https://cashu.example");
    await price.fetchHashuInfo("");
    await price.fetchHashuPrice("");
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it("reads the ehash pools a mine swaps for TiH", async () => {
    const price = usePriceStore();
    http.get.mockResolvedValueOnce({
      data: { ehash_mints: ["https://pool.example", 7, null] },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuEhashMints[MINT]).toEqual(["https://pool.example"]);
  });

  it("keeps a mine's stated efficiency, and drops it when it states none", async () => {
    const price = usePriceStore();
    http.get.mockResolvedValueOnce({
      data: { efficiency: { j_per_th: 21.5, watts: 1200 } },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuEfficiency[MINT]).toEqual({ jPerTh: 21.5, watts: 1200 });
    // Every rig idle (a restart): the stated figure stays, drawing 0 W.
    http.get.mockResolvedValueOnce({
      data: { efficiency: { j_per_th: null, watts: null, rigs: 0 } },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuEfficiency[MINT]).toEqual({ jPerTh: 21.5, watts: 0 });
    // Idle with nothing known before: still nothing.
    http.get.mockResolvedValueOnce({
      data: { efficiency: { j_per_th: null, watts: null, rigs: 0 } },
    });
    await price.fetchHashuInfo("https://idle.example");
    expect(price.hashuEfficiency["https://idle.example"]).toBeUndefined();
    // A running rig with no stated figure: dropped.
    http.get.mockResolvedValueOnce({
      data: { efficiency: { j_per_th: null, watts: null, rigs: 2 } },
    });
    await price.fetchHashuInfo(MINT);
    expect(price.hashuEfficiency[MINT]).toBeUndefined();
  });
});

describe("a mine's finish table", () => {
  it("keeps rising [tih, seconds] pairs and drops the rest", async () => {
    const { parseFinishCurve } = await import("src/stores/price");
    expect(parseFinishCurve(undefined)).toEqual([]);
    expect(parseFinishCurve("x")).toEqual([]);
    expect(
      parseFinishCurve([
        [1024, 60],
        "bad",
        [2048, "nope"],
        [512, 10],
        [0, 1],
        [2048, -1],
        [4096, 300],
      ])
    ).toEqual([
      [1024, 60],
      [4096, 300],
    ]);
  });
});
