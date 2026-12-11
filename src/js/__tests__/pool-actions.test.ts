import { describe, expect, it } from "vitest";
import {
  canRedeemTo,
  cardHashpoolMint,
  cardName,
  cardPoolUrl,
  mineSetup,
  stratumParts,
} from "src/js/pool-actions";

const auto = (over: Record<string, any> = {}) => ({
  poolUrl: "stratum+tcp://pool.example:3333",
  name: "pool.example",
  owner: "",
  workers: [] as string[],
  ...over,
});

describe("stratumParts", () => {
  it("splits V1 over TCP and TLS, and V2 with or without a port", () => {
    expect(stratumParts(" stratum+tcp://mine.ocean.xyz:3334 ")).toEqual({
      url: "stratum+tcp://mine.ocean.xyz:3334",
      host: "mine.ocean.xyz",
      port: 3334,
      tls: false,
      v2: false,
    });
    expect(stratumParts("stratum+ssl://public-pool.io:4333")).toMatchObject({
      host: "public-pool.io",
      port: 4333,
      tls: true,
      v2: false,
    });
    expect(
      stratumParts(
        "stratum2+tcp://v2.example/9bXiEd8boQVhq7WddEcERUL5tyyJVFYdU8th3HfbNXK3Yw6GRXh"
      )
    ).toMatchObject({ host: "v2.example", port: null, v2: true });
    expect(stratumParts("https://pool.example")).toBeNull();
    expect(stratumParts(undefined as any)).toBeNull();
  });
});

describe("pool card actions", () => {
  it("finds a card's pool URL from its choice, auto card or provider", () => {
    expect(cardPoolUrl(undefined)).toBe("");
    expect(
      cardPoolUrl({
        choice: { poolId: "ocean", poolUrl: "", workerName: "bc1q" },
      })
    ).toBe("stratum+tcp://mine.ocean.xyz:3334");
    expect(
      cardPoolUrl({
        choice: { poolId: "other", poolUrl: "", workerName: "w" },
        auto: auto(),
      })
    ).toBe("stratum+tcp://pool.example:3333");
    expect(
      cardPoolUrl({
        choice: null,
        account: { id: "a", provider: "braiins", token: "t" },
      })
    ).toBe("stratum+ssl://stratum.braiins.com:3443");
    expect(cardPoolUrl({ choice: null })).toBe("");
  });

  it("names the pool and says whose username to type", () => {
    expect(cardName(undefined)).toBe("");
    expect(cardName({ choice: null, auto: auto({ name: "Hashpool" }) })).toBe(
      "Hashpool"
    );
    expect(
      cardName({
        choice: null,
        account: { id: "a", provider: "ocean", address: "bc1q" },
      })
    ).toBe("OCEAN");

    expect(
      mineSetup({
        choice: { poolId: "ocean", poolUrl: "", workerName: "bc1qme.rig" },
      })
    ).toMatchObject({ user: "bc1qme.rig", parts: { port: 3334 } });
    expect(
      mineSetup({ choice: null, auto: auto({ workers: ["w1", "w2"] }) }).user
    ).toBe("w1");
    expect(
      mineSetup({ choice: null, auto: auto({ owner: "bc1qo" }) }).user
    ).toBe("bc1qo");
    expect(
      mineSetup({
        choice: null,
        account: { id: "a", provider: "public-pool", address: "bc1qa" },
      }).user
    ).toBe("bc1qa");
    expect(mineSetup({ choice: null })).toEqual({ parts: null, user: "" });
  });

  it("redeems to a Hashpool card or a card that knows its pool and worker", () => {
    expect(canRedeemTo(undefined)).toBe(false);
    const hp = { choice: null, auto: auto({ mintUrl: "https://mint.hp" }) };
    expect(cardHashpoolMint(hp)).toBe("https://mint.hp");
    expect(cardHashpoolMint(undefined)).toBe("");
    expect(canRedeemTo(hp)).toBe(true);
    expect(
      canRedeemTo({
        choice: { poolId: "ocean", poolUrl: "", workerName: "bc1q" },
      })
    ).toBe(true);
    expect(
      canRedeemTo({
        choice: null,
        account: { id: "a", provider: "braiins", token: "t" },
      })
    ).toBe(false);
    expect(
      canRedeemTo({
        choice: { poolId: "other", poolUrl: "nope", workerName: "w" },
      })
    ).toBe(false);
  });
});

describe("cardDetailsQuery", () => {
  it("opens a user card by id and an auto card by key", async () => {
    const { cardDetailsQuery } = await import("src/js/pool-actions");
    expect(
      cardDetailsQuery({
        choice: null,
        account: { id: "pa_1", provider: "ocean", address: "bc1q" },
      })
    ).toEqual({ id: "pa_1" });
    expect(
      cardDetailsQuery({ choice: null, auto: auto({ key: "host:x" }) })
    ).toEqual({ auto: "host:x" });
    expect(cardDetailsQuery({ choice: null, auto: auto() })).toBeNull();
    expect(cardDetailsQuery(undefined)).toBeNull();
  });
});
