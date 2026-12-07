import { describe, expect, it } from "vitest";
import {
  addressTypeFor,
  deriveAddress,
  parseXpub,
  payoutPoolKey,
  pubkeyToAddress,
  type ParsedXpub,
} from "src/js/payout-xpub";

// Test vectors from BIP-44/49/84 ("abandon ... about" mnemonic, account 0).
const XPUB44 =
  "xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj";
const YPUB49 =
  "ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP";
const ZPUB84 =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const VPUB84 =
  "vpub5Y6cjg78GGuNLsaPhmYsiw4gYX3HoQiRBiSwDaBXKUafCt9bNwWQiitDk5VZ5BVxYnQdwoTyXSs2JHRPAgjAvtbBrf8ZhDYe2jWAqvZVnsc";

function ok(s: string): ParsedXpub {
  const p = parseXpub(s);
  if (typeof p === "string") throw new Error(p);
  return p;
}

describe("parseXpub", () => {
  it("reads network and implied type from the prefix", () => {
    expect(ok(XPUB44)).toMatchObject({ network: "mainnet", impliedType: null });
    expect(ok(YPUB49)).toMatchObject({
      network: "mainnet",
      impliedType: "p2sh-p2wpkh",
    });
    expect(ok(ZPUB84)).toMatchObject({
      network: "mainnet",
      impliedType: "p2wpkh",
    });
    expect(ok(VPUB84)).toMatchObject({
      network: "testnet",
      impliedType: "p2wpkh",
    });
    expect(ok(`  ${ZPUB84}\n`).key).toBe(ZPUB84);
    expect(ok(ZPUB84).id).toMatch(/^[0-9a-f]{8}$/);
  });

  it("refuses what isn't a single-key public key", () => {
    expect(parseXpub("")).toBe("empty");
    expect(parseXpub(undefined as unknown as string)).toBe("empty");
    expect(
      parseXpub(
        "xprv9s21ZrQH143K3GJpoapnV8SFfukcVBSfeCficPSGfubmSFDxo1kuHnLisriDvSnRRuL2Qrg5ggqHKNVpxR86QEC8w35uxmGoggxtQTPvfUu"
      )
    ).toBe("private");
    expect(parseXpub(`Zpub${ZPUB84.slice(4)}`)).toBe("multisig");
    expect(parseXpub("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")).toBe(
      "prefix"
    );
    // Right prefix, broken checksum.
    expect(parseXpub(`${ZPUB84.slice(0, -1)}t`)).toBe("invalid");
    // A zpub's bytes under an xpub prefix fail the version check.
    expect(parseXpub(`xpub${ZPUB84.slice(4)}`)).toBe("invalid");
  });
});

describe("deriveAddress", () => {
  it("matches the BIP test vectors at /0/0", () => {
    expect(deriveAddress(ok(ZPUB84), 0)).toBe(
      "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"
    );
    expect(deriveAddress(ok(ZPUB84), 1)).toBe(
      "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g"
    );
    expect(deriveAddress(ok(YPUB49), 0)).toBe(
      "37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf"
    );
    expect(deriveAddress(ok(XPUB44), 0, "p2pkh")).toBe(
      "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA"
    );
    expect(deriveAddress(ok(VPUB84), 0)).toBe(
      "tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl"
    );
  });

  it("uses the chosen type only for plain xpub/tpub", () => {
    const x = ok(XPUB44);
    expect(addressTypeFor(x)).toBe("p2wpkh");
    expect(addressTypeFor(x, "p2pkh")).toBe("p2pkh");
    expect(addressTypeFor(ok(ZPUB84), "p2pkh")).toBe("p2wpkh");
    expect(deriveAddress(x, 0)).toMatch(/^bc1q/);
    expect(deriveAddress(x, 0, "p2sh-p2wpkh")).toMatch(/^3/);
  });

  it("refuses bad indexes", () => {
    expect(() => deriveAddress(ok(ZPUB84), -1)).toThrow();
    expect(() => deriveAddress(ok(ZPUB84), 2 ** 31)).toThrow();
    expect(() => deriveAddress(ok(ZPUB84), 1.5)).toThrow();
  });

  it("encodes testnet base58 addresses", () => {
    const pk = ok(VPUB84).hd.deriveChild(0).deriveChild(0)
      .publicKey as Uint8Array;
    expect(pubkeyToAddress(pk, "p2pkh", "testnet")).toMatch(/^[mn]/);
    expect(pubkeyToAddress(pk, "p2sh-p2wpkh", "testnet")).toMatch(/^2/);
  });
});

describe("payoutPoolKey", () => {
  it("maps pool ids and card providers to one key", () => {
    expect(payoutPoolKey("ocean")).toBe("ocean");
    expect(payoutPoolKey("public-pool")).toBe("public-pool");
    expect(payoutPoolKey("ckpool-solo")).toBe("ckpool-solo");
    expect(payoutPoolKey("rigly")).toBe("rigly-block-party");
    expect(payoutPoolKey("rigly-block-party")).toBe("rigly-block-party");
    expect(payoutPoolKey("braiins")).toBeNull();
    expect(payoutPoolKey("other")).toBeNull();
  });
});
