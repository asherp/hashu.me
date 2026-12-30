import { describe, expect, it } from "vitest";
import {
  CLAIM_METHOD,
  claimRequest,
  expectedShare,
  canClaim,
  canConvert,
  claimProofs,
  fullValue,
  hostOf,
  sealedEpoch,
  buyableEpochs,
  formatEpochWhen,
  withBuyableRows,
  convertRequest,
  effectiveEpoch,
  epochBalances,
  tihPixels,
  epochStartsAt,
  epochStatus,
  fetchEpochIndex,
  keysetEpoch,
  lockedKeysetIds,
  endedKeysetIds,
  type HashuEpochIndex,
  epochCountdown,
} from "src/js/hashu-epochs";

const NOW = 1_800_000_000;

// Shaped like a Hashu mint's GET /v1/hashu/epochs in epoch 470.
const index: HashuEpochIndex = {
  tip_height: 470 * 2016 + 1500,
  epoch: 470,
  blocks_left: 516,
  ends_at: NOW + 516 * 600,
  horizon_hours: 336,
  epochs: [
    {
      epoch: 470,
      start_height: 470 * 2016,
      end_height: 471 * 2016,
      starts_at: NOW - 1500 * 600,
      keyset_id: "k470",
      current: true,
      free_tih: 1000,
    },
    {
      epoch: 471,
      start_height: 471 * 2016,
      end_height: 472 * 2016,
      starts_at: NOW + 516 * 600,
      keyset_id: "k471",
      current: false,
      free_tih: 5000,
    },
    {
      epoch: 472,
      start_height: 472 * 2016,
      end_height: 473 * 2016,
      starts_at: NOW + (516 + 2016) * 600,
      keyset_id: "k472",
      current: false,
      free_tih: 0,
    },
  ],
  keysets: {
    k470: { epoch: 470, perpetual: false, active: true },
    k469: { epoch: 469, perpetual: false, active: false },
    kperp: { epoch: null, perpetual: true, active: false },
  },
};

describe("hashu epochs", () => {
  it("classifies keysets against the current epoch", () => {
    expect(epochStatus(index, "k470", NOW)).toBe("current");
    expect(epochStatus(index, "k471", NOW)).toBe("future");
    expect(epochStatus(index, "k469", NOW)).toBe("expired");
    expect(epochStatus(index, "kperp", NOW)).toBe("perpetual");
    expect(epochStatus(index, "other", NOW)).toBeUndefined();
  });

  it("locks only future-epoch keysets", () => {
    expect(lockedKeysetIds(index, NOW).sort()).toEqual(["k471", "k472"]);
  });

  it("lists ended epochs' keysets", () => {
    expect(endedKeysetIds(index, NOW)).toEqual(["k469"]);
    // Once 471 starts, 470 has ended too.
    const later = NOW + 600 * 600;
    expect(endedKeysetIds(index, later).sort()).toEqual(["k469", "k470"]);
  });

  it("moves on when a later epoch's estimated start has passed", () => {
    const later = NOW + 600 * 600;
    expect(effectiveEpoch(index, later)).toBe(471);
    expect(epochStatus(index, "k471", later)).toBe("current");
    expect(epochStatus(index, "k470", later)).toBe("expired");
    expect(lockedKeysetIds(index, later)).toEqual(["k472"]);
  });

  it("groups balances by epoch in display order", () => {
    const rows = epochBalances(
      index,
      [
        { id: "kperp", amount: 7 },
        { id: "k469", amount: 4 },
        { id: "k471", amount: 2 },
        { id: "k470", amount: 1 },
        { id: "k470", amount: 8 },
      ],
      NOW
    );
    expect(rows.map((r) => [r.status, r.epoch, r.amount])).toEqual([
      ["current", 470, 9],
      ["future", 471, 2],
      ["expired", 469, 4],
      ["perpetual", null, 7],
    ]);
    expect(rows[0].at).toBe(index.ends_at);
    expect(rows[1].at).toBe(index.epochs[1].starts_at);
  });

  it("offers future epochs with room", () => {
    expect(buyableEpochs(index).map((e) => e.epoch)).toEqual([471]);
    // Rows for epochs on sale that hold nothing, after the current one.
    const held = epochBalances(index, [], NOW);
    const rows = withBuyableRows(index, held, NOW);
    expect(rows.map((r) => [r.status, r.epoch, r.amount])).toEqual([
      ["future", 471, 0],
    ]);
    // Already held: no second row.
    const one = [
      { status: "future", epoch: 471, keysetIds: ["k"], amount: 2 },
    ] as any;
    expect(withBuyableRows(index, one, NOW)).toBe(one);
  });

  it("builds the epoch melt request", () => {
    expect(JSON.parse(convertRequest("auto", 1024, "ab"))).toEqual({
      epoch: "auto",
      amount_tih: 1024,
      nonce: "ab",
    });
  });
});

describe("tihPixels", () => {
  it("is the whole TiH held, as bits, most significant first", () => {
    expect(tihPixels(0)).toEqual([]);
    expect(tihPixels(-5)).toEqual([]);
    expect(tihPixels(NaN)).toEqual([]);
    expect(tihPixels(1)).toEqual([1]);
    expect(tihPixels(6.9)).toEqual([1, 1, 0]);
    // 1 PiH = 1,024 TiH
    expect(tihPixels(1024)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(tihPixels(3648)).toEqual([1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
    expect(tihPixels(2 ** 40 + 1)).toHaveLength(41);
  });
});

describe("a mine's epoch index", () => {
  const answer = (body: unknown, ok = true) =>
    (async () => ({
      ok,
      json: async () => {
        if (body instanceof Error) throw body;
        return body;
      },
    })) as unknown as typeof fetch;

  it("is trusted only when it is well formed", async () => {
    let asked = "";
    const good = (async (url: string) => {
      asked = url;
      return { ok: true, json: async () => index };
    }) as unknown as typeof fetch;
    expect(await fetchEpochIndex("https://mine.example//", good)).toBe(index);
    expect(asked).toBe("https://mine.example/v1/hashu/epochs");
    // Unreachable, an error status, not JSON, or the wrong shape: no
    // epochs, rather than a half-read index deciding what is spendable.
    const offline = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    for (const f of [
      offline,
      answer(index, false),
      answer(new SyntaxError("not JSON")),
      answer(null),
      answer({ epoch: "470", epochs: [] }),
      answer({ epoch: 470, epochs: {} }),
    ]) {
      expect(await fetchEpochIndex("https://mine.example", f)).toBeNull();
    }
  });

  it("dates keysets and epochs only from what it lists", () => {
    const withKeysets: HashuEpochIndex = {
      ...index,
      keysets: {
        perm: { epoch: null, perpetual: true, active: true },
        k9: { epoch: 9, perpetual: false, active: false },
      },
    };
    expect(keysetEpoch(withKeysets, "perm")).toBeNull();
    expect(keysetEpoch(withKeysets, "k9")).toBe(9);
    expect(keysetEpoch(withKeysets, "k470")).toBe(470);
    expect(keysetEpoch(withKeysets, "nobody")).toBeUndefined();
    expect(epochStartsAt(index, 470)).toBe(index.epochs[0].starts_at);
    expect(epochStartsAt(index, 99_999)).toBeUndefined();
    const next = {
      ...index,
      epochs: index.epochs.filter((e) => e.epoch === 470),
    };
    expect(epochStartsAt(next, 471)).toBe(index.ends_at);
  });
});

describe("sealed epochs (hashu #228)", () => {
  const pool = {
    mint: "https://pool.example/",
    stratum: "stratum+tcp://pool.example:3333",
    sealed: {
      k1: {
        epoch: 469,
        owed_tih: 30,
        claimed_tih: 10,
        mining_tih: 30,
        mined: true,
        settled: true,
        ehash: { a: 100, b: 1 },
      },
    },
  };
  const idx = { epoch: 470, expired_pool: pool } as any;

  it("finds an epoch's seal", () => {
    expect(sealedEpoch(idx, 469)?.keysetId).toBe("k1");
    expect(sealedEpoch(idx, 468)).toBeNull();
    expect(sealedEpoch(idx, null)).toBeNull();
    expect(sealedEpoch({ epoch: 470 } as any, 469)).toBeNull();
    expect(sealedEpoch(undefined, 469)).toBeNull();
  });

  it("estimates a claim's share, the last claim taking the rest", () => {
    const s = pool.sealed.k1;
    // 5 of the 20 unclaimed TiH: a quarter, rounded down.
    expect(expectedShare(s, 5)).toEqual({ a: 25 });
    expect(expectedShare(s, 20)).toEqual({ a: 100, b: 1 });
    expect(expectedShare({ ...s, claimed_tih: 30 }, 1)).toEqual({
      a: 100,
      b: 1,
    });
    expect(expectedShare({ ...s, ehash: undefined as any }, 1)).toEqual({});
  });

  it("pays a released pot full value from the ehash it holds", () => {
    const s = {
      ...pool.sealed.k1,
      ehash: { a: 3, b: 10, c: 5 },
      short: true,
      claimable_tih: 40,
      tih_per: { a: 4, b: 2 },
    };
    expect(fullValue(s)).toBe(true);
    expect(fullValue({ ...s, tih_per: {} })).toBe(false);
    expect(fullValue(undefined)).toBe(false);
    // 10 TiH: 2 of a (8 TiH), then 1 of b; c has no rate.
    expect(expectedShare(s, 10)).toEqual({ a: 2, b: 1 });
    // Capped at what is held: 40 TiH.
    expect(expectedShare(s, 100)).toEqual({ a: 3, b: 10 });
    // Only vouchers that fit 40 TiH, largest first; no change.
    const v = [{ amount: 32 }, { amount: 16 }, { amount: 8 }, { amount: 1 }];
    expect(claimProofs(s, v)).toEqual([{ amount: 32 }, { amount: 8 }]);
    expect(claimProofs({ ...s, claimable_tih: undefined }, v)).toEqual([]);
    expect(claimProofs(pool.sealed.k1, v)).toEqual(v);
    // Claimable once settled, and while it holds ehash; never 1:1.
    expect(canClaim(s)).toBe(!!s.settled);
    expect(canClaim({ ...s, settled: true, claimable_tih: 0 })).toBe(false);
    expect(canClaim({ ...s, settled: true })).toBe(true);
    expect(canClaim(undefined)).toBe(false);
    expect(canConvert(s)).toBe(false);
    expect(canConvert(undefined)).toBe(true);
  });

  it("builds the claim request and short pool labels", () => {
    expect(JSON.parse(claimRequest(469, 8, "n"))).toEqual({
      epoch: 469,
      amount_tih: 8,
      nonce: "n",
    });
    expect(CLAIM_METHOD).toBe("expired");
    expect(hostOf("https://mint.hashpool.dev/x")).toBe("mint.hashpool.dev");
    expect(hostOf("not a url")).toBe("not a url");
  });
});

describe("epochCountdown", () => {
  const at = 1_000_000;
  it("gives the date a day or more out", () => {
    expect(epochCountdown(at, at - 24 * 3600)).toEqual({ unit: "date" });
    expect(epochCountdown(at, at - 5 * 86400)).toEqual({ unit: "date" });
  });
  it("gives whole hours within a day", () => {
    expect(epochCountdown(at, at - (24 * 3600 - 1))).toEqual({
      unit: "hours",
      n: 23,
    });
    expect(epochCountdown(at, at - 5.4 * 3600)).toEqual({
      unit: "hours",
      n: 5,
    });
    expect(epochCountdown(at, at - 3600)).toEqual({ unit: "hours", n: 1 });
    // 57 min rounds to 60: say 1 hour, not "60 min".
    expect(epochCountdown(at, at - 57 * 60)).toEqual({ unit: "hours", n: 1 });
  });
  it("gives minutes in steps of 10 in the last hour, never under 10", () => {
    expect(epochCountdown(at, at - 43 * 60)).toEqual({
      unit: "minutes",
      n: 40,
    });
    expect(epochCountdown(at, at - 46 * 60)).toEqual({
      unit: "minutes",
      n: 50,
    });
    expect(epochCountdown(at, at - 60)).toEqual({ unit: "minutes", n: 10 });
    expect(epochCountdown(at, at + 60)).toEqual({ unit: "minutes", n: 10 });
  });
});

describe("formatEpochWhen", () => {
  it("gives the date and time, or nothing without one", () => {
    expect(formatEpochWhen(undefined)).toBe("");
    const t = Date.UTC(2026, 11, 3, 14, 5) / 1000;
    const s = formatEpochWhen(t, "en-US");
    expect(s).toContain("Dec");
    expect(s).toMatch(/\d{1,2}:05/);
  });
});
