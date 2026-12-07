import { describe, expect, it } from "vitest";
import {
  ACCOUNT_KINDS,
  accountKind,
  isAccountKind,
  mintAccountKind,
  mintForTab,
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

describe("the account a tab shows", () => {
  const mints = [
    { url: "https://mine1", info: hashuInfo },
    { url: "https://mine2", info: hashuInfo },
    { url: "https://cashu", info: satInfo },
    { url: "https://hashpool", info: hashpoolInfo },
  ];
  it("keeps the active account when it fits the tab", () => {
    expect(mintForTab(mints, "mines", "https://mine2")).toBe("");
    expect(mintForTab(mints, "mints", "https://hashpool")).toBe("");
  });
  it("picks the one last selected there, else the first", () => {
    expect(mintForTab(mints, "mints", "https://mine1")).toBe("https://cashu");
    expect(
      mintForTab(mints, "mints", "https://mine1", { mints: "https://hashpool" })
    ).toBe("https://hashpool");
    expect(
      mintForTab(mints, "mines", "https://cashu", { mines: "https://gone" })
    ).toBe("https://mine1");
  });
  it("changes nothing on Pools or when the tab has no account", () => {
    expect(mintForTab(mints, "pools", "https://mine1")).toBe("");
    expect(mintForTab([mints[0]], "mints", "https://mine1")).toBe("");
    expect(mintForTab(undefined as any, "mints", "")).toBe("");
  });
});
