import { describe, expect, it } from "vitest";
import {
  RIGLY_BLOCK_PARTY_ID,
  RIGLY_BLOCK_PARTY_PREFIX,
  workerOptionsFor,
} from "src/js/hashu-redeem";
import { hiddenWorkerKey, pastWorkers, workerUses } from "src/js/pool-accounts";

const OCEAN = "stratum+tcp://mine.ocean.xyz:3334";
const ADDR = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";

const entry = (poolUrl: string, workerName: string, poolTih: any[] = []) => ({
  poolUrl,
  workerName,
  chargedTih: null,
  active: false,
  poolTih,
});

describe("worker history", () => {
  it("lists redemptions, mine reports and cards in that order", () => {
    const uses = workerUses(
      [
        entry(OCEAN, `${ADDR}.new`, [
          {
            pool_url: "stratum+tcp://b.example:1",
            worker_name: "bob.2",
            tih: 3,
          },
        ]),
        entry(OCEAN, `${ADDR}.old`),
      ],
      [
        { id: "a", provider: "ocean", address: ADDR, worker: "card" },
        { id: "b", provider: "braiins", token: "t" },
        { id: "c", provider: "rigly", address: ADDR, worker: "ignored" },
      ]
    );
    expect(pastWorkers("stratum+ssl://mine.ocean.xyz:3443", uses)).toEqual([
      `${ADDR}.new`,
      `${ADDR}.old`,
      `${ADDR}.card`,
    ]);
    expect(pastWorkers("stratum+tcp://b.example:9", uses)).toEqual(["bob.2"]);
    expect(pastWorkers("stratum+tcp://solo.ckpool.org:3333", uses)).toEqual([
      `${RIGLY_BLOCK_PARTY_PREFIX}.${ADDR}`,
    ]);
  });

  it("names each worker once, skips blanks and unknown pools", () => {
    const uses = workerUses(
      [
        entry(OCEAN, "Alice.rig"),
        entry(OCEAN, " alice.RIG "),
        entry(OCEAN, ""),
      ],
      undefined as any
    );
    expect(pastWorkers(OCEAN, uses)).toEqual(["Alice.rig"]);
    expect(pastWorkers("", uses)).toEqual([]);
    expect(pastWorkers("stratum+tcp://nobody.example:1", uses)).toEqual([]);
    expect(pastWorkers(OCEAN, undefined as any)).toEqual([]);
    expect(workerUses(undefined as any)).toEqual([]);
  });

  it("suggests nothing at a Hashpool stratum (the worker is the mining key)", () => {
    const hp = [{ mintUrl: "https://hp", host: "stratum.hp", port: 34256 }];
    const uses = workerUses([
      entry("stratum+tcp://stratum.hp:34256", "oldkey"),
    ]);
    expect(pastWorkers("stratum+tcp://stratum.hp:34256", uses, hp)).toEqual([]);
    expect(pastWorkers("stratum+tcp://stratum.hp:34256", uses)).toEqual([
      "oldkey",
    ]);
  });

  it("shows only the address for a prefixed pool, and only names it takes", () => {
    const names = [`${RIGLY_BLOCK_PARTY_PREFIX}.${ADDR}`, "someone.else"];
    expect(workerOptionsFor(RIGLY_BLOCK_PARTY_ID, names)).toEqual([ADDR]);
    expect(workerOptionsFor("ocean", names)).toEqual(names);
    expect(workerOptionsFor("ocean", undefined as any)).toEqual([]);
  });

  it("leaves out names the user removed, at that pool only", () => {
    const uses = workerUses([
      entry(OCEAN, "Alice.typo"),
      entry(OCEAN, "alice.rig"),
      entry("stratum+tcp://b.example:1", "alice.typo"),
    ]);
    const hidden = [hiddenWorkerKey(OCEAN, " ALICE.TYPO ")];
    expect(pastWorkers(OCEAN, uses, [], hidden)).toEqual(["alice.rig"]);
    expect(pastWorkers("stratum+tcp://b.example:1", uses, [], hidden)).toEqual([
      "alice.typo",
    ]);
    expect(hiddenWorkerKey("mine.ocean.xyz", "x")).toBe(
      "mine.ocean.xyz\u0000x"
    );
  });
});
