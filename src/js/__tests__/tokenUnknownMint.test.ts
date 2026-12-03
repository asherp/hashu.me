import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// What a pasted token from a mine the wallet doesn't know can make it do.
const c = vi.hoisted(() => ({
  getDecodedToken: vi.fn(),
  getKeySets: vi.fn(),
  mintUrls: [] as string[],
}));

vi.mock("@cashu/cashu-ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("@cashu/cashu-ts")>();
  class Mint {
    constructor(url: string) {
      c.mintUrls.push(url);
    }
    getKeySets = c.getKeySets;
  }
  return {
    ...real,
    getDecodedToken: c.getDecodedToken,
    getTokenMetadata: () => ({ mint: "https://unknown.example", unit: "tih" }),
    Mint,
  };
});

import token from "src/js/token";
import { useMintsStore } from "src/stores/mints";

describe("token: tokens from mints the wallet doesn't know", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    c.mintUrls = [];
  });

  it("asks only the token's own mint for its keysets, and fails if it can't", async () => {
    const decoded = {
      mint: "https://unknown.example",
      unit: "tih",
      proofs: [{ id: "01ab", amount: 1, secret: "s", C: "c" }],
    };
    // Our keysets don't resolve the token's short keyset id...
    c.getDecodedToken.mockImplementationOnce(() => {
      throw new Error("Couldn't map short keyset ID");
    });
    // ...so the token's mint is asked for its own.
    c.getKeySets.mockResolvedValueOnce({ keysets: [{ id: "01abcdef" }] });
    c.getDecodedToken.mockReturnValueOnce(decoded);
    expect(await token.decodeFull("cashuBxyz")).toBe(decoded);
    expect(c.mintUrls).toEqual(["https://unknown.example"]);
    expect(c.getDecodedToken).toHaveBeenLastCalledWith("cashuBxyz", [
      "01abcdef",
    ]);

    // A mint that doesn't answer leaves the token undecoded (an error),
    // never silently decoded against our own keysets.
    c.getDecodedToken.mockImplementation(() => {
      throw new Error("Couldn't map short keyset ID");
    });
    c.getKeySets.mockRejectedValueOnce(new Error("offline"));
    await expect(token.decodeFull("cashuBxyz")).rejects.toThrow("offline");
    expect(await token.decodeFull("")).toBeUndefined();
  });

  it("takes a token's unit from its mint's keysets, never from another mint", () => {
    const mints = useMintsStore();
    mints.mints = [
      { url: "https://a.example", keysets: [{ id: "00a", unit: "tih" }] },
      { url: "https://b.example", keysets: [{ id: "00b", unit: "sat" }] },
    ] as any;
    const proofs = [{}];
    expect(token.getUnit({ mint: "https://b.example", proofs })).toBe("sat");
    expect(token.getUnit({ mint: "https://a.example", proofs })).toBe("tih");
    expect(token.getUnit({ mint: "https://c.example", proofs })).toBe("");
    expect(
      token.getUnit({ mint: "https://a.example", proofs, unit: "usd" })
    ).toBe("usd");
    // No proofs: no mint, so no unit either.
    expect(token.getUnit({ mint: "https://a.example", proofs: [] })).toBe("");
    expect(token.getMint({ mint: "https://a.example", proofs: [] })).toBe("");
    expect(() =>
      token.getProofs({ mint: "https://a.example", proofs: [] } as any)
    ).toThrow("Token format wrong");
    expect(token.getMemo({ mint: "x", memo: "hi" })).toBe("hi");
  });
});
