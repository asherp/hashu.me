import { describe, expect, it } from "vitest";
import {
  MIN_BUY_TIH,
  balanceSats,
  isBuySourceUnit,
  paysLightningFrom,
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
