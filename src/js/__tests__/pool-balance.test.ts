import { describe, expect, it } from "vitest";
import { poolBalance } from "src/js/pool-balance";

const ocean = { id: "a", provider: "ocean", address: "bc1q" } as any;
const braiins = { id: "b", provider: "braiins", token: "t" } as any;
const stats = (balanceSats?: number) =>
  ({ hashrate: 0, workers: [], balanceSats } as any);

describe("pool balance", () => {
  it("is none without a card", () => {
    expect(poolBalance(undefined)).toEqual({ kind: "none" });
  });

  it("shows what the pool owes, else what was sent", () => {
    const card = { account: ocean, workers: [{ tih: 10 }] };
    expect(poolBalance(card, stats(500))).toEqual({
      kind: "pending-sats",
      name: "OCEAN",
      sats: 500,
    });
    expect(poolBalance(card, stats(0))).toEqual({
      kind: "sent",
      name: "OCEAN",
      tih: 10,
    });
    // not read yet, nothing sent
    expect(poolBalance({ account: ocean, workers: [] })).toEqual({
      kind: "sent",
      name: "OCEAN",
      tih: 0,
    });
    expect(poolBalance({ account: ocean, workers: [] }, stats(0))).toEqual({
      kind: "pending-sats",
      name: "OCEAN",
      sats: 0,
    });
  });

  it("says Braiins can't be read, unless it answered", () => {
    expect(poolBalance({ account: braiins, workers: [{ tih: 5 }] })).toEqual({
      kind: "unreadable",
      name: "Braiins Pool",
    });
    const auto = { name: "Braiins Pool", provider: "braiins" } as any;
    expect(poolBalance({ auto, workers: [] }).kind).toBe("unreadable");
    expect(
      poolBalance({ account: braiins, workers: [{ tih: 5 }] }, stats(0)).kind
    ).toBe("sent");
  });

  it("shows a Hashpool card's ehash as pending", () => {
    const auto = {
      name: "Hashpool",
      provider: null,
      mintUrl: "https://m",
    } as any;
    const shares = [{ unit: "hash_x_1", amount: 3 }];
    expect(poolBalance({ auto, workers: [] }, undefined, shares)).toEqual({
      kind: "pending-ehash",
      name: "Hashpool",
      mintUrl: "https://m",
      shares,
    });
    expect(poolBalance({ auto, workers: [{ tih: 7 }] }).kind).toBe("sent");
  });
});
