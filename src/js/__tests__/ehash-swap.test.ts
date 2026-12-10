import { describe, expect, it } from "vitest";
import {
  ehashSwapUrl,
  minesTaking,
  nothingSpent,
  sameMint,
  swappableEhash,
  tihForEhash,
} from "src/js/ehash-swap";

describe("ehash swap helpers", () => {
  it("swaps no more than the mine's stock and largest order", () => {
    expect(swappableEhash(64, 32, null)).toBe(64);
    expect(swappableEhash(64, 32, undefined, 0)).toBe(64);
    expect(swappableEhash(64, 32, 1050)).toBe(32);
    expect(swappableEhash(64, 32, 1e9, 1024)).toBe(32);
    expect(swappableEhash(64, 32, 10)).toBe(0);
    expect(swappableEhash(64, 32, -5)).toBe(0);
    expect(swappableEhash(0, 32, 1e9)).toBe(0);
    expect(swappableEhash(64, 0, 1e9)).toBe(0);
  });

  it("prices ehash 1:1 by work at the day's share scale", () => {
    expect(tihForEhash(64, 13)).toBe(2048);
    expect(tihForEhash(3, 8)).toBe(3);
    expect(tihForEhash(64, null)).toBeNull();
    expect(tihForEhash(64, undefined)).toBeNull();
    expect(tihForEhash(64, 7)).toBeNull();
    expect(tihForEhash(64, 12.5)).toBeNull();
    expect(tihForEhash(0, 13)).toBeNull();
  });

  it("finds the mines that take a pool, however it is spelled", () => {
    const lists = {
      "https://mint.hashu.io": ["https://mint.hashpool.dev"],
      "https://other.mine": ["https://elsewhere.pool"],
    };
    expect(minesTaking(lists, "https://Mint.Hashpool.dev/")).toEqual([
      "https://mint.hashu.io",
    ]);
    expect(minesTaking(lists, "https://nobody.example")).toEqual([]);
    expect(sameMint("not a url", "https://x")).toBe(false);
  });

  it("builds the swap URL and reads refusals", () => {
    expect(ehashSwapUrl("https://mint.hashu.io/")).toBe(
      "https://mint.hashu.io/checkout/api/ehash/swap"
    );
    expect(nothingSpent("sold out. Nothing was spent")).toBe(true);
    expect(nothingSpent("answer was lost")).toBe(false);
  });
});
