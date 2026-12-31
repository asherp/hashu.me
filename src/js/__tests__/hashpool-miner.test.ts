import { describe, expect, it, vi } from "vitest";
import { schnorr } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import {
  defaultStratum,
  deriveMinerKey,
  fetchKeyEarned,
  fetchMintableQuotes,
  hashpoolMintFromPoolId,
  hashpoolOptionLabels,
  hashpoolPoolId,
  lookupSignature,
  mintableAmount,
  movedCounters,
  normalizeMintUrl,
  payoutMsat,
  stratumUser,
} from "src/js/hashpool-miner";
import { isStratumUrl, resolvePoolUrl } from "src/js/hashu-redeem";

const WORDS =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const MINT = "https://mint.hashpool.dev";
const MINT_PUB =
  "02c59d8f6bef159d6fc2efa6a75249d267fb5135162e2727db973cfc818e6ca60d";

describe("Hashpool mining key", () => {
  it("normalises the mint URL like the Hashpool wallet", () => {
    expect(normalizeMintUrl(" https://Mint.Hashpool.dev/ ")).toBe(MINT);
    expect(normalizeMintUrl("https://mint.hashpool.dev./a/%7Eb/")).toBe(
      "https://mint.hashpool.dev/a/~b"
    );
  });

  it("derives one stable key per wallet and mine", () => {
    const a = deriveMinerKey(WORDS, MINT);
    expect(a).toEqual(deriveMinerKey(WORDS.toUpperCase(), MINT + "/"));
    expect(a.pubHex).toMatch(/^02[0-9a-f]{64}$/);
    expect(a.privHex).toMatch(/^[0-9a-f]{64}$/);
    expect(deriveMinerKey(WORDS, "https://other.example").pubHex).not.toBe(
      a.pubHex
    );
  });

  it("derives a fresh key per index, index 0 being the default", () => {
    const a = deriveMinerKey(WORDS, MINT);
    expect(deriveMinerKey(WORDS, MINT, 0)).toEqual(a);
    const b = deriveMinerKey(WORDS, MINT, 1);
    expect(b.pubHex).not.toBe(a.pubHex);
    expect(deriveMinerKey(WORDS, MINT, 1)).toEqual(b);
    expect(() => deriveMinerKey(WORDS, MINT, 2 ** 31)).toThrow();
  });

  it("builds the stratum login", () => {
    const { pubHex } = deriveMinerKey(WORDS, MINT);
    expect(stratumUser(pubHex)).toBe(`${pubHex}.hashu`);
    expect(stratumUser(pubHex, "rig 2!")).toBe(`${pubHex}.rig2`);
    expect(defaultStratum(MINT)).toEqual({
      host: "stratum.hashpool.dev",
      port: 34256,
    });
  });

  it("signs the quote lookup over tag + mint key + wallet key", () => {
    const key = deriveMinerKey(WORDS, MINT);
    const sig = lookupSignature(key, MINT_PUB);
    const msg = new TextEncoder().encode(
      "Cashu_MintQuoteLookup_v1" + MINT_PUB + key.pubHex
    );
    expect(schnorr.verify(sig, sha256(msg), key.pubHex.slice(2))).toBe(true);
  });
});

describe("share quotes", () => {
  it("counts what is left to mint", () => {
    expect(
      mintableAmount({ quote: "a", unit: "hash_x", state: "PAID", amount: 8 })
    ).toBe(8);
    expect(
      mintableAmount({ quote: "a", unit: "hash_x", state: "ISSUED", amount: 8 })
    ).toBe(0);
    expect(
      mintableAmount({
        quote: "a",
        unit: "hash_x",
        amount_paid: 12,
        amount_issued: 4,
      })
    ).toBe(8);
  });

  it("pages through the lookup and keeps mintable share quotes", async () => {
    const key = deriveMinerKey(WORDS, MINT);
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      quote: `q${i}`,
      unit: "hash_ab_1",
      method: "ehash",
      state: i % 2 ? "PAID" : "ISSUED",
      amount: 4,
    }));
    const page2 = [
      { quote: "q100", unit: "hash_ab_1", state: "PAID", amount: 2 },
      { quote: "x", unit: "sat", state: "PAID", amount: 2 },
    ];
    const bodies: any[] = [];
    const fetcher = vi.fn(async (_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return new Response(
        JSON.stringify({ quotes: body.after ? page2 : page1 })
      );
    }) as unknown as typeof fetch;
    const quotes = await fetchMintableQuotes(MINT, key, MINT_PUB, fetcher);
    expect(quotes.map((q) => q.quote)).toHaveLength(51);
    expect(bodies[0]).toMatchObject({
      pubkeys: [key.pubHex],
      lookup_version: 2,
      only_mintable: true,
      method: "ehash",
    });
    expect(bodies[1].after).toBe("q99");
  });

  it("counts what a key earned per day from the summary", async () => {
    const key = deriveMinerKey(WORDS, MINT);
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            quotes: [],
            page_limit: 1,
            summary: [
              {
                unit: "hash_ab_1",
                quotes: 2,
                amount_issued: 5,
                amount_unissued: 3,
              },
              {
                unit: "hash_ab_2",
                quotes: 0,
                amount_issued: 0,
                amount_unissued: 0,
              },
            ],
          })
        )
    ) as unknown as typeof fetch;
    expect(await fetchKeyEarned(MINT, key, MINT_PUB, fetcher)).toEqual({
      hash_ab_1: 8,
    });
  });

  it("sums the whole quote history when the mint has no summary", async () => {
    const key = deriveMinerKey(WORDS, MINT);
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      quote: `q${i}`,
      unit: i < 50 ? "hash_ab_1" : "hash_ab_2",
      state: i % 10 ? "ISSUED" : "UNPAID",
      amount: 2,
    }));
    const page2 = [
      { quote: "q100", unit: "hash_ab_2", amount_paid: 6, amount_issued: 6 },
      { quote: "x", unit: "sat", state: "PAID", amount: 7 },
    ];
    const bodies: any[] = [];
    const fetcher = vi.fn(async (_u: string, init: any) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      if (body.summary) return new Response(JSON.stringify({ quotes: [] }));
      return new Response(
        JSON.stringify({ quotes: body.after ? page2 : page1 })
      );
    }) as unknown as typeof fetch;
    expect(await fetchKeyEarned(MINT, key, MINT_PUB, fetcher)).toEqual({
      hash_ab_1: 90,
      hash_ab_2: 96,
    });
    expect(bodies[1]).toMatchObject({ include_history: true, limit: 100 });
    expect(bodies[1].only_mintable).toBeUndefined();
    expect(bodies[2].after).toBe("q99");
  });

  it("reports a refused count", async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ detail: "nope" }), {
        status: 400,
      })) as unknown as typeof fetch;
    await expect(
      fetchKeyEarned(MINT, deriveMinerKey(WORDS, MINT), MINT_PUB, fetcher)
    ).rejects.toThrow(/nope/);
  });

  it("reports a refused lookup", async () => {
    const fetcher = (async () =>
      new Response(
        JSON.stringify({ code: 20008, detail: "Signature missing or invalid" }),
        { status: 400 }
      )) as unknown as typeof fetch;
    await expect(
      fetchMintableQuotes(MINT, deriveMinerKey(WORDS, MINT), MINT_PUB, fetcher)
    ).rejects.toThrow(/Signature missing/);
  });
});

describe("paid epoch payout", () => {
  // epoch 12 on mint.hashpool.dev, 2026-11-30
  const epoch = {
    unit: "hash_ab_1",
    number: 12,
    issued_total: 73562,
    spent_total: 2782,
    pot_sats: 1082,
    paid_msat: 40919,
    settled_at: 1796032370,
  };

  it("matches the mint's pro-rata formula", () => {
    const amount = 7364;
    const expected =
      Math.floor(((2782 + amount) * 1082 * 1000) / 73562) - 40919;
    expect(payoutMsat(epoch, amount)).toBe(expected);
    expect(payoutMsat({ ...epoch, issued_total: 0 }, amount)).toBe(0);
  });

  it("reads moved counters from a lost race", () => {
    expect(movedCounters({ spent_total: "3000", paid_sats: "45000" })).toEqual({
      spent_total: 3000,
      paid_msat: 45000,
    });
    expect(
      movedCounters({
        detail: "epoch moved: spent_total 3000, paid_sats 45000",
      })
    ).toEqual({ spent_total: 3000, paid_msat: 45000 });
    expect(movedCounters({ detail: "other" })).toBeNull();
  });
});

describe("redeeming to a Hashpool mine", () => {
  it("round-trips the pool choice id", () => {
    const id = hashpoolPoolId(MINT);
    expect(id).toBe("hashpool:https://mint.hashpool.dev");
    expect(hashpoolMintFromPoolId(id)).toBe(MINT);
    expect(hashpoolMintFromPoolId("braiins")).toBe("");
    expect(hashpoolMintFromPoolId(undefined)).toBe("");
  });

  it("labels one Hashpool by name, several by address too", () => {
    expect(hashpoolOptionLabels("Hashpool", ["a:1"])).toEqual(["Hashpool"]);
    expect(hashpoolOptionLabels("Hashpool", ["a:1", "b:2"])).toEqual([
      "Hashpool · a:1",
      "Hashpool · b:2",
    ]);
    expect(hashpoolOptionLabels("Hashpool", [])).toEqual([]);
  });

  it("sends the filled-in stratum address to the mine", () => {
    const { host, port } = defaultStratum(MINT);
    const url = `stratum+tcp://${host}:${port}`;
    expect(resolvePoolUrl(hashpoolPoolId(MINT), url)).toBe(url);
    expect(isStratumUrl(url)).toBe(true);
  });
});
