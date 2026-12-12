import { describe, expect, it } from "vitest";
import { poolBalances } from "src/js/pool-balance";

const ocean = { id: "a", provider: "ocean", address: "bc1q" } as any;
const braiins = { id: "b", provider: "braiins", token: "t" } as any;
const stats = (balanceSats?: number) =>
  ({ hashrate: 0, workers: [], balanceSats } as any);
const kinds = (pages: any[]) => pages.map((p) => p.kind);

describe("pool balance pages", () => {
  it("is none without a card", () => {
    expect(poolBalances(undefined)).toEqual([{ kind: "none" }]);
  });

  it("shows what the pool owes first, then what it accepted", () => {
    const card = { account: ocean, workers: [{ tih: 10 }, { tih: 6 }] };
    expect(poolBalances(card, stats(500))).toEqual([
      { kind: "pending-sats", name: "OCEAN", sats: 500 },
      { kind: "accepted", name: "OCEAN", tih: 16 },
    ]);
    // owes nothing: still its own 0
    expect(kinds(poolBalances(card, stats(0)))).toEqual([
      "pending-sats",
      "accepted",
    ]);
    // not read yet: no number on top, lifetime second
    expect(poolBalances(card)).toEqual([
      { kind: "unreported", name: "OCEAN", reading: true },
      { kind: "accepted", name: "OCEAN", tih: 16 },
    ]);
    // read, nothing accepted: pending only
    expect(
      kinds(poolBalances({ account: ocean, workers: [] }, stats(0)))
    ).toEqual(["pending-sats"]);
    // nothing at all: no lifetime page
    expect(poolBalances({ account: ocean, workers: [] })).toEqual([
      { kind: "unreported", name: "OCEAN", reading: true },
    ]);
  });

  it("says Braiins can't be read, unless it answered", () => {
    expect(poolBalances({ account: braiins, workers: [{ tih: 5 }] })).toEqual([
      { kind: "unreadable", name: "Braiins Pool" },
      { kind: "accepted", name: "Braiins Pool", tih: 5 },
    ]);
    const auto = { name: "Braiins Pool", provider: "braiins" } as any;
    expect(kinds(poolBalances({ auto, workers: [] }))).toEqual(["unreadable"]);
    expect(
      kinds(poolBalances({ account: braiins, workers: [{ tih: 5 }] }, stats(0)))
    ).toEqual(["pending-sats", "accepted"]);
  });

  it("shows a Hashpool card's ehash as pending", () => {
    const auto = {
      name: "Hashpool",
      provider: null,
      mintUrl: "https://m",
    } as any;
    const shares = [{ unit: "hash_x_1", amount: 3 }];
    expect(
      poolBalances({ auto, workers: [{ tih: 7 }] }, undefined, shares)
    ).toEqual([
      { kind: "pending-ehash", name: "Hashpool", mintUrl: "https://m", shares },
      { kind: "accepted", name: "Hashpool", tih: 7 },
    ]);
    // no ehash held: a real 0 on top, never the lifetime total
    expect(poolBalances({ auto, workers: [{ tih: 7 }] })).toEqual([
      {
        kind: "pending-ehash",
        name: "Hashpool",
        mintUrl: "https://m",
        shares: [],
      },
      { kind: "accepted", name: "Hashpool", tih: 7 },
    ]);
  });

  it("never leads with lifetime work at a pool that reports nothing", () => {
    const auto = { name: "pool.example", provider: null } as any;
    expect(poolBalances({ auto, workers: [{ tih: 9 }] })).toEqual([
      { kind: "unreported", name: "pool.example", reading: false },
      { kind: "accepted", name: "pool.example", tih: 9 },
    ]);
  });
});
