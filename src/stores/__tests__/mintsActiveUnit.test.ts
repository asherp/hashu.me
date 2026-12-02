import { describe, expect, it } from "vitest";
import { useMintsStore } from "src/stores/mints";
import { useProofsStore } from "src/stores/proofs";

/** A mint with an active keyset per unit, in the order the mint lists them. */
const mint = (url: string, units: string[]) =>
  ({
    url,
    keys: [],
    keysets: units.map((unit, i) => ({
      id: `${url}-${i}`,
      unit,
      active: true,
    })),
  } as any);

describe("active unit when switching mints", () => {
  it("keeps the active unit when the mint has it", () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://a", ["eur", "sat", "usd"])];
    mints.activeUnit = "usd";
    mints.selectMintUrl("https://a");
    expect(mints.activeUnit).toBe("usd");
  });

  it("opens a sat/usd/eur Cashu mint on sats, not its first unit", () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://a", ["eur", "sat", "usd"])];
    mints.activeUnit = "tih";
    mints.selectMintUrl("https://a");
    expect(mints.activeUnit).toBe("sat");
  });

  it("prefers hashes on a mine that has them", () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://m", ["sat", "tih"])];
    mints.activeUnit = "usd";
    mints.selectMintUrl("https://m");
    expect(mints.activeUnit).toBe("tih");
  });

  it("falls back to the mint's first unit without hashes or sats", () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://u", ["usd", "eur"])];
    mints.activeUnit = "tih";
    mints.selectMintUrl("https://u");
    expect(mints.activeUnit).toBe("usd");
  });

  it("opens a pool with sat and msat on whichever holds more", () => {
    const mints = useMintsStore();
    mints.mints = [mint("https://p", ["sat", "msat"])];
    useProofsStore().proofs = [] as any;
    mints.activeUnit = "tih";
    mints.selectMintUrl("https://p");
    expect(mints.activeUnit).toBe("sat");

    useProofsStore().proofs = [
      { id: "https://p-1", amount: 10_740, secret: "m" },
    ] as any;
    mints.activeUnit = "tih";
    mints.selectMintUrl("https://p");
    expect(mints.activeUnit).toBe("msat");
    useProofsStore().proofs = [] as any;
  });
});
