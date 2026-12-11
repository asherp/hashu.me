import { describe, expect, it } from "vitest";
import {
  type OrderCard,
  applyCardOrder,
  cardRank,
  isSlotWorker,
  moveCard,
  setCardWorker,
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

  it("changes the worker of the slot a card holds, and nothing else", () => {
    const s = settings();
    // not the primary or a backup: nothing
    expect(setCardWorker(ck, { poolUrl: CK, workerName: "bc1qb.x" }, s)).toBe(
      false
    );
    expect(s).toEqual(settings());
    // backup 1: same pool, password kept
    expect(
      setCardWorker(ocean, { poolUrl: OCEAN, workerName: "bc1qa.rig2" }, s)
    ).toBe(true);
    expect(s.hashuFallbackPools).toEqual([
      {
        poolId: "ocean",
        poolUrl: "",
        workerName: "bc1qa.rig2",
        workerPassword: "o",
      },
    ]);
    // the primary: keeps its place and, on the same pool, its password
    expect(setCardWorker(hp, { poolUrl: HP, workerName: "02ab.rig" }, s)).toBe(
      true
    );
    expect(s.hashuWorkerName).toBe("02ab.rig");
    expect(s.hashuWorkerPassword).toBe("x");
    expect(isSlotWorker({ poolUrl: HP, workerName: "02AB.rig" }, s)).toBe(true);
    expect(isSlotWorker({ poolUrl: HP, workerName: "02ab.hashu" }, s)).toBe(
      false
    );
    expect(isSlotWorker({ poolUrl: "", workerName: "02ab.rig" }, s)).toBe(
      false
    );
    // a worker on another pool: the password goes
    const card2 = {
      ...hp,
      workers: [...hp.workers, { poolUrl: HP, workerName: "02ab.rig" }],
    };
    setCardWorker(card2, { poolUrl: CK, workerName: "z.z" }, s);
    expect(s.hashuWorkerPassword).toBe("");
    const s2 = settings();
    const oc2 = {
      ...ocean,
      workers: [...ocean.workers, { poolUrl: CK, workerName: "q" }],
    };
    // with the wallet's Hashpool mines known, it's saved as that mine
    const s3 = settings();
    setCardWorker(hp, { poolUrl: HP, workerName: "02ab.rig" }, s3, [
      {
        mintUrl: "https://mint.hashpool.dev",
        host: "stratum.hashpool.dev",
        port: 34256,
      },
    ]);
    expect(s3.hashuPoolId).toBe("hashpool:https://mint.hashpool.dev");
    expect(s3.hashuPoolUrl).toBe(HP);
    expect(s3.hashuWorkerName).toBe("02ab.rig");
    setCardWorker(oc2, { poolUrl: CK, workerName: "q" }, s2);
    expect(s2.hashuFallbackPools[0]).toMatchObject({
      workerName: "q",
      workerPassword: "",
    });
  });
});
