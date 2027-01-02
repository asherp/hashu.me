import { describe, expect, it } from "vitest";
import { bytesToHex } from "@noble/hashes/utils";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1";
import { hashToCurve, signP2PKProofs } from "@cashu/cashu-ts";
import {
  restoreSwept,
  sweepOf,
  sweepOutput,
  sweepSecretFor,
} from "src/js/ehash-sweep";

const HOLDER = "02" + "aa".repeat(32);

describe("sweep outputs", () => {
  it("match the mine's vector byte for byte", () => {
    // hashu-mint/src/hashpool.rs sweep_output_matches_the_wallets_vector
    const o = sweepOutput("07".repeat(32), HOLDER, 3);
    expect(o.secret).toBe(
      `["P2PK",{"nonce":"710714fade3058811671c66785af2db5a6bd1139706233770524894458aec271","data":"${HOLDER}"}]`
    );
    expect(o.r.toString(16).padStart(64, "0")).toBe(
      "5c0d84c179a09a4135b7685227b6be2d83c4b65dfc51ef51fdcd33b0c8c1be6a"
    );
    expect(o.B_).toBe(
      "02c54ef8433150d94baaa250c91b05bcd1ce72d14228e8d288be716676b656834f"
    );
  });

  it("derives the secret from the seed and nonce", () => {
    const seed = new Uint8Array(64).fill(1);
    const a = sweepSecretFor(seed, "abc");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(sweepSecretFor(seed, "abc")).toBe(a);
    expect(sweepSecretFor(seed, "abd")).not.toBe(a);
  });

  it("reads the mine's progress", () => {
    expect(sweepOf({})).toBeNull();
    expect(sweepOf({ ehash_sweep: { outputs: -1 } })).toBeNull();
    expect(sweepOf({ ehash_sweep: { outputs: "3", state: "open" } })).toEqual({
      outputs: 3,
      state: "open",
    });
  });
});

/** A pool that signed sweep outputs 0..signed with one key per amount. */
function fakePool(secretHex: string, holder: string, signed: number[]) {
  const priv: Record<number, Uint8Array> = {};
  const pub: Record<string, string> = {};
  for (const a of [1, 2, 4, 8]) {
    priv[a] = secp256k1.utils.randomPrivateKey();
    pub[String(a)] = bytesToHex(secp256k1.getPublicKey(priv[a], true));
  }
  const sigs = new Map<string, any>();
  signed.forEach((amount, n) => {
    const o = sweepOutput(secretHex, holder, n);
    const B = secp256k1.ProjectivePoint.fromHex(o.B_);
    const k = BigInt("0x" + bytesToHex(priv[amount]));
    sigs.set(o.B_, { id: "00ab", amount, C_: B.multiply(k).toHex(true) });
  });
  const calls: string[] = [];
  const f = (async (url: string, init?: any) => {
    calls.push(url);
    const json = (v: any) => ({ ok: true, json: async () => v } as any);
    if (url.endsWith("/v1/keysets"))
      return json({ keysets: [{ id: "00ab", unit: "hash_x" }] });
    if (url.endsWith("/v1/keys/00ab"))
      return json({ keysets: [{ id: "00ab", unit: "hash_x", keys: pub }] });
    if (url.endsWith("/v1/restore")) {
      const outs = JSON.parse(init.body).outputs;
      const got = outs.filter((o: any) => sigs.has(o.B_));
      return json({
        outputs: got,
        signatures: got.map((o: any) => sigs.get(o.B_)),
      });
    }
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as any;
  return { f, priv, calls };
}

describe("restoreSwept", () => {
  it("rebuilds signed outputs into proofs locked to the holder", async () => {
    const holderPriv = secp256k1.utils.randomPrivateKey();
    const holder = "02" + bytesToHex(schnorr.getPublicKey(holderPriv));
    const secret = "11".repeat(32);
    const pool = fakePool(secret, holder, [4, 1, 8]);
    const got = await restoreSwept(
      "https://pool/",
      secret,
      holder,
      0,
      5,
      pool.f
    );
    expect(got.every((g) => g.unit === "hash_x")).toBe(true);
    const proofs = got.map((g) => g.proof);
    expect(proofs.map((p) => Number(p.amount))).toEqual([4, 1, 8]);
    for (const p of proofs) {
      const k = BigInt("0x" + bytesToHex(pool.priv[Number(p.amount)]));
      // C = k·Y: a real signature on the rebuilt secret.
      expect(p.C).toBe(
        hashToCurve(new TextEncoder().encode(p.secret)).multiply(k).toHex(true)
      );
      expect(JSON.parse(p.secret)[1].data).toBe(holder);
    }
    // The holder's key can sign them.
    const signed = signP2PKProofs(proofs as any, bytesToHex(holderPriv));
    expect(signed.every((p: any) => p.witness)).toBe(true);
    expect(
      await restoreSwept("https://pool", secret, holder, 2, 2, pool.f)
    ).toEqual([]);
  });

  it("asks in batches", async () => {
    const secret = "22".repeat(32);
    const pool = fakePool(secret, HOLDER, []);
    await restoreSwept("https://pool", secret, HOLDER, 0, 250, pool.f);
    expect(pool.calls.filter((c) => c.endsWith("/v1/restore")).length).toBe(3);
  });
});
