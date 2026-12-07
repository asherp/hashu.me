import { describe, expect, it } from "vitest";
import {
  ACCOUNT_KINDS,
  accountKind,
  isAccountKind,
  mintAccountKind,
} from "src/js/account-kind";

const hashpoolInfo = {
  nuts: { 4: { methods: [{ method: "ehash", unit: "hash_ab_1" }] } },
};
const hashuInfo = {
  nuts: { 4: { methods: [{ method: "bolt11", unit: "tih" }] } },
};
const satInfo = {
  nuts: { 4: { methods: [{ method: "bolt11", unit: "sat" }] } },
};

describe("account kinds", () => {
  it("lists Mines, Pools and Mints in that order", () => {
    expect(ACCOUNT_KINDS).toEqual(["mines", "pools", "mints"]);
  });

  it("recognises only the three kinds", () => {
    expect(isAccountKind("pools")).toBe(true);
    expect(isAccountKind("pool")).toBe(false);
    expect(isAccountKind(undefined)).toBe(false);
    expect(isAccountKind(["mines"])).toBe(false);
  });

  it("calls Hashpool's ehash mint a mint, even with a tih keyset", () => {
    // Its stratum is the pool card under Pools.
    expect(accountKind(hashpoolInfo)).toBe("mints");
    expect(accountKind(hashpoolInfo, [{ unit: "tih" }])).toBe("mints");
  });

  it("calls a mint with a tih keyset or tih method a mine", () => {
    expect(accountKind(undefined, [{ unit: "sat" }, { unit: "tih" }])).toBe(
      "mines"
    );
    expect(accountKind(hashuInfo)).toBe("mines");
  });

  it("calls everything else a mint", () => {
    expect(accountKind(satInfo, [{ unit: "sat" }])).toBe("mints");
    expect(accountKind(undefined)).toBe("mints");
    expect(accountKind({ nuts: { 4: { methods: "bad" } } })).toBe("mints");
  });

  it("reads a wallet mint's info and keysets", () => {
    expect(mintAccountKind({ info: hashpoolInfo, keysets: [] })).toBe("mints");
    expect(mintAccountKind({ keysets: [{ unit: "tih" }] })).toBe("mines");
    expect(mintAccountKind({})).toBe("mints");
    expect(mintAccountKind(undefined as any)).toBe("mints");
  });
});
