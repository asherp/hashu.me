// Claimed hashes in a mine chat: asked of each mine once (NUT-07), and
// spent payments remembered on this device.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getEncodedToken } from "@cashu/cashu-ts";
import {
  checkPayments,
  isRemembered,
  paymentOf,
  proofY,
  remember,
  resetClaimsCache,
} from "src/js/message-claims";

const C = "02" + "11".repeat(32);
const KS = "00ad268c4d1f5826";

beforeEach(() => {
  localStorage.clear();
  resetClaimsCache();
});
afterEach(() => vi.restoreAllMocks());

/** A mine whose spent proofs are those with these secrets. */
const mineSpending = (...spent: string[]) => {
  const spentYs = new Set(spent.map(proofY));
  return vi.fn(async ({ Ys }: { Ys: string[] }) => ({
    states: Ys.map((Y) => ({
      Y,
      state: spentYs.has(Y) ? "SPENT" : "UNSPENT",
      witness: null,
    })),
  }));
};

describe("message claims", () => {
  it("reads the mine and secrets of a token", () => {
    const tok = getEncodedToken({
      mint: "https://mine.example",
      unit: "tih",
      proofs: [{ id: KS, amount: 4, secret: "s1", C }],
    } as any);
    expect(paymentOf(tok)).toEqual({
      mint: "https://mine.example",
      secrets: ["s1"],
    });
    expect(paymentOf("cashuBnope")).toBeUndefined();
    expect(paymentOf("")).toBeUndefined();
  });

  it("asks each mine once and remembers fully spent payments", async () => {
    const a = { mint: "https://a.example/", secrets: ["a1", "a2"] };
    const half = { mint: "https://a.example", secrets: ["h1", "h2"] };
    const b = { mint: "https://b.example", secrets: ["b1"] };
    const checkA = mineSpending("a1", "a2", "h2");
    const checkB = mineSpending();
    const urls: string[] = [];
    const states = await checkPayments([a, half, b], (url) => {
      urls.push(url);
      return { check: url.includes("a.") ? checkA : checkB } as any;
    });
    // Trailing slash or not, the same mine: one request.
    expect(urls).toEqual(["https://a.example", "https://b.example"]);
    expect(checkA).toHaveBeenCalledTimes(1);
    expect(checkA.mock.calls[0][0].Ys).toHaveLength(4);
    expect(states.get(a)).toBe("spent");
    expect(states.get(half)).toBe("unspent");
    expect(states.get(b)).toBe("unspent");
    expect(isRemembered(a)).toBe(true);
    expect(isRemembered(half)).toBe(false);
    // Kept across reloads (localStorage).
    resetClaimsCache();
    expect(isRemembered(a)).toBe(true);
  });

  it("asks in chunks and leaves out a mine that can't be reached", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const big = {
      mint: "https://a.example",
      secrets: Array.from({ length: 150 }, (_, i) => `s${i}`),
    };
    const off = { mint: "https://off.example", secrets: ["x"] };
    const check = mineSpending(...big.secrets);
    const states = await checkPayments([big, off], (url) => {
      if (url.includes("off")) throw new Error("offline");
      return { check } as any;
    });
    expect(check).toHaveBeenCalledTimes(2);
    expect(states.get(big)).toBe("spent");
    expect(states.has(off)).toBe(false);
  });

  it("remembers each payment once and forgets the oldest past its limit", () => {
    remember({ mint: "m", secrets: ["first"] });
    remember({ mint: "m", secrets: ["first"] });
    expect(
      JSON.parse(localStorage.getItem("hashu.claimedPayments.v2")!)
    ).toEqual(["first"]);
    remember({ mint: "m", secrets: ["second"] });
    expect(
      JSON.parse(localStorage.getItem("hashu.claimedPayments.v2")!)
    ).toEqual(["first", "second"]);
    for (let i = 0; i < 2000; i++) remember({ mint: "m", secrets: [`p${i}`] });
    expect(isRemembered({ mint: "m", secrets: ["first"] })).toBe(false);
    expect(isRemembered({ mint: "m", secrets: ["p1999"] })).toBe(true);
  });

  it("drops the first list, which took in unclaimed payments", () => {
    localStorage.setItem("hashu.claimedPayments", JSON.stringify(["old"]));
    expect(isRemembered({ mint: "m", secrets: ["old"] })).toBe(false);
    expect(localStorage.getItem("hashu.claimedPayments")).toBeNull();
  });

  it("survives a damaged or full store", () => {
    localStorage.setItem("hashu.claimedPayments.v2", "{not json");
    expect(isRemembered({ mint: "m", secrets: ["x"] })).toBe(false);
    resetClaimsCache();
    localStorage.setItem("hashu.claimedPayments.v2", JSON.stringify([1, "y"]));
    expect(isRemembered({ mint: "m", secrets: ["y"] })).toBe(true);
    resetClaimsCache();
    localStorage.setItem("hashu.claimedPayments.v2", JSON.stringify({}));
    expect(isRemembered({ mint: "m", secrets: ["y"] })).toBe(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    remember({ mint: "m", secrets: ["z"] });
    expect(isRemembered({ mint: "m", secrets: ["z"] })).toBe(true);
    expect(warn).toHaveBeenCalled();
  });
});
