import { afterEach, describe, expect, it } from "vitest";
import { formatBigIntCurrency } from "src/js/format-currency";
import { DEFAULT_MONEY_UNIT } from "src/js/money";
import {
  autoScaleDisplayUnit,
  DEFAULT_MINT_URL,
  TIH_PER_PHH,
  TIH_PER_THD,
  TIH_PER_PHD,
  satsPerThd,
  formatHashprice,
  unitName,
  displayUnitLabel,
  TIH_PER_THH,
  formatTih,
  formatTihApprox,
  hashuInfoUrl,
  hashpriceUrl,
  epochPrices,
  isDisplayUnit,
  tihToDisplay,
  tihToSats,
  invoiceSats,
  minTihForSats,
  UNIT_TIH,
  hashTypingBuffer,
  hashTypingUnit,
  ALL_DISPLAY_UNITS,
  ehashTih,
  setEhashShareScale,
  tihPerDisplayUnit,
  usableDisplayUnit,
  tihPerEhash,
  formatEhash,
  parsePriceTiers,
  tierMsatPerPih,
  tierRange,
} from "src/js/hashu";

describe("hashu.me defaults", () => {
  it("formats TiH amounts with the TiH label", () => {
    expect(formatTih(4096, "en-US")).toBe("4,096 TiH");
    expect(formatTihApprox(65_625, "en-US")).toBe("65,600 TiH");
    expect(formatTihApprox(65_625, "en-US", "PiH")).toBe("64.1 PiH");
    expect(formatTihApprox(0.01953, "en-US")).toBe("0.0195 TiH");
    // A share at block difficulty (~1.48e14) reads in ZiH, not EiH.
    expect(formatTihApprox(1.48e14 / 256, "en-US", "TiH", true)).toBe(
      "538 ZiH"
    );
    expect(formatTihApprox(1.48e14 / 256, "en-US", "THH", true)).toMatch(
      / EHh$/
    );
    // Auto scale fits the amount itself, within the unit's family.
    expect(formatTihApprox(65_625, "en-US", "TiH", true)).toBe("64.1 PiH");
    expect(formatTihApprox(19.53, "en-US", "PiH", true)).toBe("19.5 TiH");
    expect(formatTihApprox(65_625, "en-US", "THH", true)).toBe("20 THh");
    expect(formatBigIntCurrency(1024n, UNIT_TIH, "en-US")).toBe("1,024 TiH");
  });

  it("suggests Hashu's own mint", () => {
    expect(DEFAULT_MINT_URL).toBe("https://mine.hashu.io");
  });
});

describe("display units", () => {
  it("converts TiH to PiH, EiH and THH", () => {
    expect(tihToDisplay(4096, "PiH")).toBe(4);
    expect(tihToDisplay(2 ** 20, "EiH")).toBe(1);
    // 1 THH = 3.6e15 hashes = 3,274.2 TiH
    expect(TIH_PER_THH).toBeCloseTo(3274.2, 1);
    expect(tihToDisplay(3274, "THH")).toBeCloseTo(1, 3);
    expect(TIH_PER_PHH).toBeCloseTo(3_274_200, -2);
    expect(tihToDisplay(TIH_PER_PHH, "PHH")).toBe(1);
  });

  it("formats each display unit", () => {
    expect(formatTih(4096, "en-US", "PiH")).toBe("4 PiH");
    expect(formatTih(1536, "en-US", "PiH")).toBe("1.5 PiH");
    expect(formatTih(4096, "en-US", "THH")).toBe("1.251 THh");
    expect(formatTih(1024, "en-US", "EiH")).toBe("0.000977 EiH");
    expect(formatTih(0, "en-US", "PiH")).toBe("0 PiH");
    expect(formatTih(3_274_200, "en-US", "PHH")).toBe("1 PHh");
    expect(formatTih(4096n, "en-US", "TiH")).toBe("4,096 TiH");
  });

  it("only accepts known display units", () => {
    expect(isDisplayUnit("PiH")).toBe(true);
    expect(isDisplayUnit("sat")).toBe(false);
    expect(isDisplayUnit(undefined)).toBe(false);
  });
});

describe("price", () => {
  it("values TiH in sats at msat per PiH", () => {
    // 4,096 TiH = 4 PiH at 600 msat/PiH = 2.4 sat
    expect(tihToSats(4096, 600)).toBeCloseTo(2.4, 9);
  });

  it("builds the info URL without doubling slashes", () => {
    expect(hashuInfoUrl("https://mint.hashu.io/")).toBe(
      "https://mint.hashu.io/checkout/api/info"
    );
    expect(hashpriceUrl("https://mint.hashu.io//")).toBe(
      "https://mint.hashu.io/v1/hashu/hashprice"
    );
  });

  it("reads the price per epoch, skipping rows it can't use", () => {
    expect(
      epochPrices({
        rates: [
          { epoch: 486, msat_per_pih: 600 },
          { epoch: 487, msat_per_pih: "540" },
          { epoch: null, msat_per_pih: 600 }, // undated mine
          { epoch: 488, msat_per_pih: null }, // Lightning off
          { epoch: 489, msat_per_pih: 0 },
          { epoch: -1, msat_per_pih: 600 },
          { epoch: 1.5, msat_per_pih: 600 },
          null,
        ],
      })
    ).toEqual({ 486: 600, 487: 540 });
    expect(epochPrices({})).toEqual({});
    expect(epochPrices(null)).toEqual({});
  });
});

describe("day units", () => {
  it("converts TiH to THD and PHD", () => {
    // 1 THD = 24 THH = 8.64e16 hashes ≈ 78,580.3 TiH
    expect(TIH_PER_THD).toBeCloseTo(78_580.34, 1);
    expect(TIH_PER_PHD).toBeCloseTo(78_580_342, -1);
    expect(formatTih(TIH_PER_THD, "en-US", "THD")).toBe("1 THd");
    expect(formatTih(4096, "en-US", "THD")).toBe("0.0521 THd");
    expect(formatTih(TIH_PER_PHD * 2, "en-US", "PHD")).toBe("2 PHd");
  });

  it("quotes a mint's price in sats per THD", () => {
    // 600 msat per PiH: 78,580.3 / 1,024 PiH × 0.6 sat ≈ 46 sats
    expect(satsPerThd(600)).toBeCloseTo(46.04, 2);
    expect(satsPerThd(0)).toBe(0);
  });
});

describe("hashprice", () => {
  it("quotes in the display unit when one costs at least a sat", () => {
    expect(formatHashprice(600, "THD", "en-US")).toBe("46 sats/THd");
    expect(formatHashprice(600, "PHD", "en-US")).toBe("46,043 sats/PHd");
    expect(formatHashprice(600, "THH", "en-US")).toBe("1.92 sats/THh");
    expect(formatHashprice(600, "EiH", "en-US")).toBe("614 sats/EiH");
  });

  it("uses msat for units worth under a sat, in the same unit", () => {
    const off = [DEFAULT_MONEY_UNIT, false] as const;
    expect(formatHashprice(600, "PiH", "en-US", ...off)).toBe("600 msat/PiH");
    expect(formatHashprice(600, "TiH", "en-US", ...off)).toBe("0.586 msat/TiH");
  });

  it("auto scales up until the price is at least 1 in the money unit", () => {
    expect(formatHashprice(600, "TiH", "en-US", "sat", true)).toBe(
      "614 sats/EiH"
    );
    expect(formatHashprice(600, "TiH", "en-US", "msat", true)).toBe(
      "600 msat/PiH"
    );
    expect(
      formatHashprice(
        600,
        "TiH",
        "en-US",
        { unit: "usd", usdPerBtc: 100000 },
        true
      )
    ).toBe("$629.15/ZiH");
    expect(
      formatHashprice(
        600,
        "TiH",
        "en-US",
        { unit: "usd", usdPerBtc: 100000, usdtPerPih: 0.0007 },
        true
      )
    ).toBe("$734.00/ZiH");
    // No dollar rate yet: sats, scaled the same way.
    expect(formatHashprice(600, "TiH", "en-US", "usd", true)).toBe(
      "614 sats/EiH"
    );
    // Already at least 1: the chosen unit stays, never scales down.
    expect(formatHashprice(600, "PHD", "en-US", "sat", true)).toBe(
      "46,043 sats/PHd"
    );
    expect(formatHashprice(600, "THD", "en-US", "sat", true)).toBe(
      "46 sats/THd"
    );
    // Never reaches 1: the family's largest unit.
    expect(formatHashprice(600, "THD", "en-US", "btc", true)).toBe(
      "0.46 BTC/EHd"
    );
    // Energy units price per hash, scaled the same way.
    expect(formatHashprice(600, "KWH", "en-US", "sat", true)).toBe(
      "614 sats/EiH"
    );
    // Off: the chosen unit as is.
    expect(formatHashprice(600, "TiH", "en-US", "sat", false)).toBe(
      "0.586 msat/TiH"
    );
  });
});

describe("unitName", () => {
  it("writes TiH with a lower-case i", () => {
    expect(unitName("tih")).toBe("TiH");
    expect(unitName("TIH")).toBe("TiH");
    expect(unitName("msat")).toBe("mSAT");
    expect(unitName("usd")).toBe("USD");
  });
});

describe("displayUnitLabel", () => {
  it("writes hour and day units SI-style", () => {
    expect(displayUnitLabel("THH")).toBe("THh");
    expect(displayUnitLabel("PHD")).toBe("PHd");
    expect(displayUnitLabel("TiH")).toBe("TiH");
  });
});

describe("market-style day units", () => {
  it("formats amounts and hashprice in PH/s/Day", () => {
    expect(formatTih(TIH_PER_PHD, "en-US", "PHSD")).toBe("1 PH/s/Day");
    expect(formatHashprice(600, "THD", "en-US", "bip177")).toBe("₿46/THd");
    expect(formatHashprice(600, "PHD", "en-US", "btc", false)).toBe(
      "0.00046 BTC/PHd"
    );
    expect(formatHashprice(600, "THD", "en-US", "btc", false)).toBe(
      "0.00000046 BTC/THd"
    );
    expect(formatHashprice(600, "THD", "en-US", "msat")).toBe(
      "46,043 msat/THd"
    );
    expect(formatHashprice(600, "PiH", "en-US", "bip177", false)).toBe(
      "600 msat/PiH"
    );
    // USD from the BTC price feed, or from the mint's own USDT price.
    expect(
      formatHashprice(600, "PHD", "en-US", { unit: "usd", usdPerBtc: 100000 })
    ).toBe("$46.04/PHd");
    expect(
      formatHashprice(
        600,
        "THD",
        "en-US",
        { unit: "usd", usdPerBtc: 100000 },
        false
      )
    ).toBe("$0.046/THd");
    expect(
      formatHashprice(
        600,
        "PiH",
        "en-US",
        {
          unit: "usd",
          usdPerBtc: 100000,
          usdtPerPih: 0.0007,
        },
        false
      )
    ).toBe("$0.0007/PiH");
    // No rate yet: falls back to sats.
    expect(formatHashprice(600, "THD", "en-US", "usd")).toBe("46 sats/THd");
    expect(formatHashprice(600, "PHSD", "en-US")).toBe("46,043 sats/PH/s/Day");
    expect(formatHashprice(600, "THSD", "en-US")).toBe("46 sats/TH/s/Day");
  });
});

describe("invoiceSats", () => {
  it("rounds up to a whole sat like the mint, never zero", () => {
    // 12,800 TiH at 600 msat/PiH = 7,500 msat -> 8 sats
    expect(invoiceSats(12800, 600)).toBe(8);
    // exactly 6 sats stays 6
    expect(invoiceSats(10240, 600)).toBe(6);
    // tiny purchases still bill 1 sat
    expect(invoiceSats(1024, 1)).toBe(1);
  });
});

describe("minTihForSats", () => {
  it("finds the smallest order the on-chain minimum allows", () => {
    // 10,000 sats at 1,000 sats/PiH: 10,239 TiH bills 9,999.02 sats,
    // which rounds up to 10,000; 10,238 TiH bills 9,999.
    expect(minTihForSats(10_000, 1_000_000)).toBe(10_239);
    expect(invoiceSats(10_239, 1_000_000)).toBe(10_000);
    expect(invoiceSats(10_238, 1_000_000)).toBe(9_999);
    // 600 msat/PiH (live price): rounding up to whole sats
    const t = minTihForSats(10_000, 600);
    expect(invoiceSats(t, 600)).toBeGreaterThanOrEqual(10_000);
    expect(invoiceSats(t - 1, 600)).toBeLessThan(10_000);
  });

  it("is 0 without a minimum or a price", () => {
    expect(minTihForSats(0, 600)).toBe(0);
    expect(minTihForSats(10_000, 0)).toBe(0);
  });
});

describe("autoScaleDisplayUnit", () => {
  it("picks the largest unit in the family the amount holds one of", () => {
    expect(autoScaleDisplayUnit("TiH", 500)).toBe("TiH");
    expect(autoScaleDisplayUnit("TiH", 4096)).toBe("PiH");
    expect(autoScaleDisplayUnit("PiH", 2 * 1024 * 1024)).toBe("EiH");
    expect(autoScaleDisplayUnit("THD", 1200 * TIH_PER_THD)).toBe("PHD");
    expect(autoScaleDisplayUnit("PHD", 0.36 * TIH_PER_THD)).toBe("THD");
    expect(autoScaleDisplayUnit("PHSD", 5 * TIH_PER_THD)).toBe("THSD");
    expect(autoScaleDisplayUnit("THH", 2000 * TIH_PER_THH)).toBe("PHH");
  });

  it("keeps the chosen unit for an empty balance", () => {
    expect(autoScaleDisplayUnit("PHD", 0)).toBe("PHD");
  });
});

describe("typing hashes in the display unit", () => {
  it("types in the display unit unless it is TiH", () => {
    expect(hashTypingUnit("PiH")).toEqual({ factor: 1024, label: "PiH" });
    expect(hashTypingUnit("THD")).toEqual({
      factor: TIH_PER_THD,
      label: "THd",
    });
    expect(hashTypingUnit("TiH")).toBe(null);
    expect(hashTypingUnit("nope")).toBe(null);
  });

  it("keeps the typed text in step with the TiH amount", () => {
    // Set elsewhere: shown in the unit, up to three decimals.
    expect(hashTypingBuffer(1536, "", 1024)).toBe("1.5");
    expect(hashTypingBuffer(1025, "", 1024)).toBe("1.001");
    // Typed text that already rounds to the amount stays as typed.
    expect(hashTypingBuffer(1024, "1.", 1024)).toBe("1.");
    expect(hashTypingBuffer(1536, "1.50", 1024)).toBe("1.50");
    expect(hashTypingBuffer(0, "0.0001", 1024)).toBe("0.0001");
    // Cleared or replaced amounts replace the text.
    expect(hashTypingBuffer(null, "2", 1024)).toBe("");
    expect(hashTypingBuffer(0, "", 1024)).toBe("");
    expect(hashTypingBuffer(4096, "2", 1024)).toBe("4");
    expect(hashTypingBuffer(4096, "abc", 1024)).toBe("4");
  });
});

describe("ehash (Hashpool's share unit)", () => {
  afterEach(() => setEhashShareScale(null));

  it("is 2^(share_scale - 8) TiH: 32 TiH at scale 13", () => {
    // 2^13 difficulty × 2^32 hashes per difficulty 1 = 2^45 = 32 × 2^40.
    expect(tihPerEhash(13)).toBe(32);
    expect(tihPerEhash(8)).toBe(1);
    expect(tihPerEhash(7)).toBe(0.5);
    expect(tihPerEhash(null)).toBeNull();
    expect(tihPerEhash(undefined)).toBeNull();
    expect(tihPerEhash(13.5)).toBeNull();
  });

  it("has no size until a Hashpool day gives one, so shows TiH", () => {
    setEhashShareScale(null);
    expect(ehashTih()).toBeNull();
    expect(isDisplayUnit("EHASH")).toBe(true);
    expect(ALL_DISPLAY_UNITS).toContain("EHASH");
    expect(usableDisplayUnit("EHASH")).toBe("TiH");
    expect(usableDisplayUnit("PiH")).toBe("PiH");
    expect(tihPerDisplayUnit("EHASH")).toBe(1);
    expect(formatTih(5216, "en-US", "EHASH")).toBe("5,216 TiH");
    expect(formatTihApprox(5216, "en-US", "EHASH")).toBe("5,220 TiH");
    expect(autoScaleDisplayUnit("EHASH", 10 ** 6)).toBe("PiH");
    expect(hashTypingUnit("EHASH")).toBeNull();
    // A flat day (null scale) is no size either.
    setEhashShareScale(13);
    setEhashShareScale(null);
    expect(ehashTih()).toBeNull();
  });

  it("follows the day's scale once known", () => {
    setEhashShareScale(14);
    expect(ehashTih()).toBe(64);
    expect(formatTih(6400, "en-US", "EHASH")).toBe("100 ehash");
    expect(hashTypingUnit("EHASH")).toEqual({ factor: 64, label: "ehash" });
    // 64 TiH at 1,024 msat/PiH = 64 msat.
    expect(formatHashprice(1024, "EHASH", "en-US", "sat")).toBe(
      "64 msat/ehash"
    );
  });

  it("is a display unit of its own", () => {
    setEhashShareScale(13);
    expect(displayUnitLabel("EHASH")).toBe("ehash");
    expect(formatTih(5216, "en-US", "EHASH")).toBe("163 ehash");
    expect(formatTih(16, "en-US", "EHASH")).toBe("0.5 ehash");
    // Auto scale has nothing to move to.
    expect(autoScaleDisplayUnit("EHASH", 10 ** 12)).toBe("EHASH");
    expect(hashTypingUnit("EHASH")).toEqual({ factor: 32, label: "ehash" });
  });

  it("shows Hashpool ehash in the chosen hash unit", () => {
    expect(formatEhash(163, "en-US", "TiH", 13)).toBe("5,216 TiH");
    expect(formatEhash(163n, "en-US", "PiH", 13)).toBe("5.094 PiH");
    expect(formatEhash(163, "en-US", "TiH", 13, true)).toBe("5.094 PiH");
    expect(formatEhash(163, "en-US", "EHASH", 13)).toBe("163 ehash");
    // Another scale converts by its own size.
    expect(formatEhash(163, "en-US", "TiH", 14)).toBe("10,432 TiH");
    // Flat epoch or scale not known yet: Hashpool's own figure.
    expect(formatEhash(163, "en-US", "TiH", null)).toBe("163 ehash");
    expect(formatEhash(163, "en-US")).toBe("163 ehash");
  });
});

describe("availableHashrate", () => {
  it("is the mine's available hashrate only when above the rate now", async () => {
    const { availableHashrate } = await import("src/js/hashu");
    const d = { hashrate_hs: 7e12, queue_tih: 0, open_redemptions: 0 };
    expect(availableHashrate({ ...d, available_hashrate_hs: 107e12 })).toBe(
      107e12
    );
    expect(availableHashrate({ ...d, available_hashrate_hs: 7e12 })).toBeNull();
    expect(availableHashrate({ ...d, available_hashrate_hs: null })).toBeNull();
    expect(availableHashrate(d)).toBeNull();
    expect(availableHashrate(null)).toBeNull();
  });
});

describe("price tiers", () => {
  it("parses a mine's price_tiers and finds each amount's tier", () => {
    const t = parsePriceTiers([
      { up_to_tih: 1024, msat_per_pih: 1500 },
      { up_to_tih: null, msat_per_pih: 720 },
    ]);
    expect(t).toEqual([
      { upToTih: 1024, msatPerPih: 1500 },
      { upToTih: null, msatPerPih: 720 },
    ]);
    expect(tierMsatPerPih(t, 1024, 1)).toBe(1500);
    expect(tierMsatPerPih(t, 1025, 1)).toBe(720);
    expect(tierMsatPerPih(undefined, 5, 600)).toBe(600);
    expect(tierMsatPerPih([], 5, 600)).toBe(600);
    expect(tierRange(t)).toEqual({ min: 720, max: 1500 });
    expect(tierRange([t[1]])).toBeNull();
    expect(tierRange(undefined)).toBeNull();
    // Bad or missing: none.
    expect(parsePriceTiers(undefined)).toEqual([]);
    expect(parsePriceTiers([{ up_to_tih: 5, msat_per_pih: 0 }])).toEqual([]);
    expect(parsePriceTiers([{ up_to_tih: -1, msat_per_pih: 5 }])).toEqual([]);
  });
});
