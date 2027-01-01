import { describe, expect, it } from "vitest";
import {
  MIN_BUY_TIH,
  balanceSats,
  isBuySourceUnit,
  paysLightningFrom,
  refusedPaymentText,
  reserveMsat,
  routeHintFeeMsat,
  satsInUnit,
  sellsTihOverLightning,
  tihForBudget,
} from "src/js/buy-hashes";
import { invoiceSats } from "src/js/hashu";

const hashu = {
  info: { nuts: { 4: { methods: [{ method: "bolt11", unit: "tih" }] } } },
};
// mint.hashpool.dev on 2026-11-30: no deposits, pays Lightning from sat/msat
const hashpool = {
  info: {
    nuts: {
      4: { methods: [{ method: "ehash", unit: "hash_ab_1" }] },
      5: {
        methods: [
          { method: "bolt11", unit: "sat" },
          { method: "bolt11", unit: "msat" },
          { method: "ehash", unit: "hash_ab_1" },
        ],
      },
    },
  },
};

describe("buy hashes with sats", () => {
  it("spends only sat or msat", () => {
    expect(isBuySourceUnit("sat")).toBe(true);
    expect(isBuySourceUnit("msat")).toBe(true);
    expect(isBuySourceUnit("tih")).toBe(false);
    expect(isBuySourceUnit("hash_ab_1")).toBe(false);
  });

  it("finds where hashes are sold and who can pay for them", () => {
    expect(sellsTihOverLightning(hashu)).toBe(true);
    expect(sellsTihOverLightning(hashpool)).toBe(false);
    expect(paysLightningFrom(hashpool, "msat")).toBe(true);
    expect(paysLightningFrom(hashpool, "tih")).toBe(false);
    expect(paysLightningFrom(hashu, "sat")).toBe(false);
  });

  it("converts between sat and msat amounts", () => {
    expect(balanceSats(41984, "msat")).toBe(41);
    expect(balanceSats(41, "sat")).toBe(41);
    expect(satsInUnit(41, "msat")).toBe(41000);
  });

  it("buys the most TiH the budget pays for, at the mint's rounding", () => {
    for (const [budget, price] of [
      [41, 600],
      [1000, 600],
      [1, 600],
      [12345, 2311],
    ]) {
      const tih = tihForBudget(budget, price);
      expect(invoiceSats(tih, price)).toBeLessThanOrEqual(budget);
      expect(invoiceSats(tih + 1, price)).toBeGreaterThan(budget);
    }
  });

  it("refuses less than 1 PiH or no price", () => {
    // 1,024 TiH at 1,000,000 msat/PiH costs 1,000 sat
    expect(tihForBudget(999, 1_000_000)).toBe(0);
    expect(tihForBudget(1000, 1_000_000)).toBe(MIN_BUY_TIH);
    expect(tihForBudget(1000, 0)).toBe(0);
    expect(tihForBudget(0, 600)).toBe(0);
  });
});

// A 6 sat buy invoice from mint.hashu.io (phoenixd) on 2026-12-09: one
// route hint through ACINQ, 1,000 msat base + 100 ppm.
const PHOENIXD_INVOICE =
  "lnbc60n1p43ne47pp5cl8nzv892n062tk3grr3mfv092y0seud79ystkwpnjxwujc35w2qcqzyssp5y3way2zfxmrlvkqq7cc0dnpprxnexkfwa739adlu2zelk6h5d3wq9q7sqqqqqqqqqqqqqqqqqqqsqqqqqysgqdqcfpshx6r48gsrsdehxys9g62gmqz9gxqrrssrzjqwryaup9lh50kkranzgcdnn2fgvx390wgj5jd07rwr3vxeje0glcllu7udnja478wuqqqqlgqqqqqeqqjq09fvshc3fu6atju86x7ylayfjpehkgr7yyyr82gzvvzpxuz5elk3yan0eahag7uxfuu7ncqh60dsps4xn8p4545emgk6usjhelxuqdcp29n8vd";

describe("buy hashes from a mine that prices by size", () => {
  const tiers = [
    { upToTih: 65_536, msatPerPih: 1_600 },
    { upToTih: 262_144, msatPerPih: 900 },
    { upToTih: null, msatPerPih: 760 },
  ];
  it("takes the most any tier's price buys, within that tier", () => {
    // 50 sats: 32 PiH at 1,600 fits the small tier.
    expect(tihForBudget(50, 760, tiers)).toBe(tihForBudget(50, 1_600));
    // 100 sats at 1,600 would pass the first tier's cap: the middle
    // tier's price buys more.
    expect(tihForBudget(100, 760, tiers)).toBe(tihForBudget(100, 900));
    // A dear middle tier: capped at the first tier's top.
    const dear = [tiers[0], { upToTih: 262_144, msatPerPih: 5_000 }, tiers[2]];
    expect(tihForBudget(110, 760, dear)).toBe(65_536);
    // 200 sats at 760 buys ~263 PiH: past the middle tier, so the big
    // tier's price applies.
    expect(tihForBudget(200, 760, tiers)).toBe(tihForBudget(200, 760));
    // Plenty: the big tier.
    expect(tihForBudget(10_000, 760, tiers)).toBe(tihForBudget(10_000, 760));
    expect(invoiceSats(tihForBudget(100, 760, tiers), 900)).toBeLessThanOrEqual(
      100
    );
    // Below the floor at every tier: nothing.
    expect(tihForBudget(1, 760, tiers)).toBe(0);
    // One tier: as without tiers.
    expect(tihForBudget(200, 760, [tiers[2]])).toBe(tihForBudget(200, 760));
  });
});

describe("Lightning fee the invoice itself asks for", () => {
  it("reads the route hint's fee", () => {
    // 1,000 msat base + ceil(6,000 msat x 100 ppm) = 1,001 msat
    expect(routeHintFeeMsat(PHOENIXD_INVOICE)).toBe(1001);
  });

  it("is 0 for an unreadable invoice", () => {
    expect(routeHintFeeMsat("lnbc-nonsense")).toBe(0);
    expect(routeHintFeeMsat("")).toBe(0);
  });

  it("states a fee reserve in msat", () => {
    expect(reserveMsat(120, "msat")).toBe(120);
    expect(reserveMsat(4, "sat")).toBe(4000);
    expect(reserveMsat(4, "SAT")).toBe(4000);
  });
});

describe("refused payment text", () => {
  const host = "mint.hashpool.dev";
  it("names the mine, its reason, and that nothing was spent", () => {
    const t = refusedPaymentText(host, "Payment failed");
    expect(t).toMatch(
      /^mint\.hashpool\.dev couldn't pay the Hashu mine's invoice/
    );
    expect(t).toMatch(/couldn't get the payment through/);
    expect(t).toMatch(/said: Payment failed/);
    expect(t).toMatch(
      /Nothing was spent: your sats are still at mint\.hashpool\.dev\.$/
    );
  });

  it("knows the common Lightning reasons", () => {
    expect(refusedPaymentText(host, "route not found")).toMatch(/no route/);
    expect(refusedPaymentText(host, "Insufficient funds")).toMatch(
      /couldn't cover/
    );
    expect(refusedPaymentText(host, "invoice expired")).toMatch(/had expired/);
  });

  it("keeps an unknown reason as the mine said it", () => {
    const t = refusedPaymentText(host, "teapot");
    expect(t).toBe(
      "mint.hashpool.dev couldn't pay the Hashu mine's invoice (mint.hashpool.dev said: teapot). Nothing was spent: your sats are still at mint.hashpool.dev."
    );
    expect(refusedPaymentText(host, "")).toBe(
      "mint.hashpool.dev couldn't pay the Hashu mine's invoice. Nothing was spent: your sats are still at mint.hashpool.dev."
    );
  });
});
