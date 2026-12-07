import { describe, expect, it } from "vitest";
import {
  type OrderCard,
  applyCardOrder,
  cardRank,
  moveCard,
  sortCards,
} from "src/js/pool-order";
import { OTHER_POOL_ID } from "src/js/hashu-redeem";
import type { PoolSetting } from "src/js/pool-accounts";

const OCEAN = "stratum+tcp://mine.ocean.xyz:3334";
const CK = "stratum+tcp://solo.ckpool.org:3333";
const HP = "stratum+tcp://stratum.hashpool.dev:34256";

const card = (
  key: string,
  url: string,
  worker: string,
  poolId = OTHER_POOL_ID
): OrderCard => ({
  key,
  workers: [{ poolUrl: url, workerName: worker }],
  choice: {
    poolId,
    poolUrl: poolId === OTHER_POOL_ID ? url : "",
    workerName: worker,
  },
});

const ocean = card("ocean", OCEAN, "bc1qa.hashu", "ocean");
const ck = card("ck", CK, "bc1qb.hashu", "ckpool-solo");
const hp = card("hp", HP, "02ab.hashu");
const braiins: OrderCard = { key: "braiins", workers: [], choice: null };

function settings(): PoolSetting {
  return {
    hashuPoolId: OTHER_POOL_ID,
    hashuPoolUrl: HP,
    hashuWorkerName: "02ab.hashu",
    hashuWorkerPassword: "x",
    hashuFallbackPools: [
      {
        poolId: "ocean",
        poolUrl: "",
        workerName: "bc1qa.hashu",
        workerPassword: "o",
      },
    ],
  };
}

describe("pool card order", () => {
  it("ranks the main pool's card 0, backups 1.., others -1", () => {
    const s = settings();
    expect(cardRank(hp, s)).toBe(0);
    expect(cardRank(ocean, s)).toBe(1);
    expect(cardRank(ck, s)).toBe(-1);
    expect(cardRank(braiins, s)).toBe(-1);
    // a card's own choice counts even when nothing was sent there yet
    expect(cardRank({ ...ocean, workers: [] }, s)).toBe(1);
    // no worker name: nothing matches
    expect(
      cardRank(ocean, { ...s, hashuFallbackPools: undefined as any })
    ).toBe(-1);
  });

  it("shows the main pool, then backups, then the user's order, new cards last", () => {
    const s = settings();
    const other = card("other", "stratum+tcp://x.example:1", "w");
    const sorted = sortCards([braiins, ck, other, ocean, hp], s, [
      "other",
      "ck",
    ]);
    expect(sorted.map((c) => c.key)).toEqual([
      "hp",
      "ocean",
      "other",
      "ck",
      "braiins",
    ]);
    expect(sortCards([ck, braiins], s).map((c) => c.key)).toEqual([
      "ck",
      "braiins",
    ]);
  });

  it("moves a card", () => {
    expect(moveCard(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveCard(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  });

  it("writes a dragged order: top card main, next three backups", () => {
    const s = settings();
    applyCardOrder([ck, braiins, hp, ocean], s);
    expect(s).toMatchObject({
      hashuPoolId: "ckpool-solo",
      hashuPoolUrl: "",
      hashuWorkerName: "bc1qb.hashu",
      hashuWorkerPassword: "",
    });
    // Braiins (no worker yet) is skipped; passwords go with their pools
    expect(s.hashuFallbackPools).toEqual([
      {
        poolId: OTHER_POOL_ID,
        poolUrl: HP,
        workerName: "02ab.hashu",
        workerPassword: "x",
      },
      {
        poolId: "ocean",
        poolUrl: "",
        workerName: "bc1qa.hashu",
        workerPassword: "o",
      },
    ]);
  });

  it("keeps pools no card shows as backups after the cards', up to three", () => {
    const s = settings();
    s.hashuPoolUrl = "stratum+tcp://typed.example:3333";
    s.hashuWorkerName = "me.rig";
    s.hashuFallbackPools.push(
      {
        poolId: OTHER_POOL_ID,
        poolUrl: "stratum+tcp://b1.example:1",
        workerName: "w1",
        workerPassword: "",
      },
      {
        poolId: OTHER_POOL_ID,
        poolUrl: "",
        workerName: "half-filled",
        workerPassword: "",
      }
    );
    applyCardOrder([ocean, ck], s);
    expect(s.hashuWorkerName).toBe("bc1qa.hashu");
    expect(s.hashuWorkerPassword).toBe("o");
    expect(s.hashuFallbackPools.map((b) => b.workerName)).toEqual([
      "bc1qb.hashu",
      "me.rig",
      "w1",
    ]);
  });

  it("changes nothing when no card knows its worker", () => {
    const s = settings();
    applyCardOrder([braiins], s);
    expect(s).toEqual(settings());
  });
});
