import { describe, expect, it } from "vitest";
import { formatBigIntCurrency } from "src/js/format-currency";
import { unitName } from "src/js/hashu";
import {
  compareShareUnits,
  epochLabel,
  epochStage,
  estimateShareMsat,
  fetchHashpoolEpochs,
  formatShares,
  isHashpoolMintInfo,
  isShareUnit,
  openEpoch,
  parseEpochs,
  parseShareUnit,
  type HashpoolEpoch,
  hashpoolRealized,
} from "src/js/hashpool";

// Units and figures as mint.hashpool.dev listed them on 2026-11-30.
const KEY =
  "0219004a47ba57c5ab411ac50c223c287ff673385c09141108549da9d413213bbd";
const OPEN = `hash_${KEY}_1883276439067173`;
const PAID = `hash_${KEY}_1883183636917218`;
const OLD = `hash_${KEY}_1882082465018833`;

const paid: HashpoolEpoch = {
  unit: PAID,
  number: 12,
  state: "final",
  issued_total: 73562,
  spent_total: 2782,
  pot_sats: 1082,
  paid_msat: 40919,
  settled_at: 1796032370,
  share_scale: 13,
};
const open: HashpoolEpoch = {
  unit: OPEN,
  number: 13,
  state: "final",
  issued_total: null,
  spent_total: null,
  pot_sats: null,
  paid_msat: null,
  settled_at: null,
  share_scale: 13,
};

describe("Hashpool mining shares", () => {
  it("recognises epoch units and nothing else", () => {
    expect(isShareUnit(OPEN)).toBe(true);
    expect(isShareUnit(OPEN.toUpperCase())).toBe(true);
    expect(isShareUnit("tih")).toBe(false);
    expect(isShareUnit("sat")).toBe(false);
    expect(isShareUnit(undefined)).toBe(false);
  });

  it("reads the pool key and the epoch's start from the unit", () => {
    const u = parseShareUnit(OPEN)!;
    expect(u.poolKey).toBe(KEY);
    expect(u.id).toBe(1883276439067173);
    expect(u.startedAt?.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(parseShareUnit("hash_nothex_1")).toBeNull();
    expect(parseShareUnit("tih")).toBeNull();
  });

  it("detects a Hashpool mint by its ehash mint method", () => {
    expect(
      isHashpoolMintInfo({
        nuts: { 4: { methods: [{ method: "ehash", unit: OPEN }] } },
      })
    ).toBe(true);
    expect(
      isHashpoolMintInfo({
        nuts: { 4: { methods: [{ method: "bolt11", unit: "tih" }] } },
      })
    ).toBe(false);
    expect(isHashpoolMintInfo(undefined)).toBe(false);
  });

  it("names and formats ehash instead of the raw unit", () => {
    expect(unitName(OPEN)).toBe("Ehash");
    expect(formatShares(1, "en-US")).toBe("1 ehash");
    expect(formatShares(12345, "en-US")).toBe("12,345 ehash");
    expect(formatBigIntCurrency(2n, OPEN, "en-US")).toBe("2 ehash");
  });

  it("tells mining, waiting and paid epochs apart", () => {
    expect(epochStage(open)).toBe("mining");
    expect(epochStage(paid)).toBe("paid");
    expect(epochStage({ ...paid, pot_sats: null, paid_msat: null })).toBe(
      "waiting"
    );
  });

  it("estimates a paid epoch's shares as their part of the pot", () => {
    // 7,356.2 shares are a tenth of epoch 12's 1,082 sat pot
    expect(estimateShareMsat(paid, 7356)).toBe(
      Math.floor((7356 * 1082 * 1000) / 73562)
    );
    expect(estimateShareMsat(open, 1000)).toBe(0);
    expect(estimateShareMsat(undefined, 1000)).toBe(0);
  });

  it("labels an epoch by number, or by start date when unlisted", () => {
    expect(epochLabel(PAID, [paid], "en-US")).toBe("Day 12");
    expect(epochLabel(OLD, [], "en-US")).toMatch(/^Day of /);
  });

  it("sorts the newest epoch first", () => {
    expect([OLD, OPEN, PAID].sort(compareShareUnits)).toEqual([
      OPEN,
      PAID,
      OLD,
    ]);
  });

  it("drops malformed epoch rows", () => {
    expect(parseEpochs({})).toBeNull();
    const rows = parseEpochs({
      epochs: [paid, { unit: "sat", number: 1 }, { ...open, pot_sats: "x" }],
    });
    expect(rows).toEqual([paid]);
  });

  it("reads each epoch's share scale; flat and older mints have none", () => {
    const { share_scale: _drop, ...older } = paid;
    const rows = parseEpochs({
      epochs: [
        older,
        { ...open, share_scale: null },
        { ...open, share_scale: 1.5 },
      ],
    });
    expect(rows?.map((e) => e.share_scale)).toEqual([null, null]);
  });

  it("fetches /v1/ehash/epochs and survives errors", async () => {
    let asked = "";
    const ok = (async (url: string) => {
      asked = url;
      return new Response(JSON.stringify({ epochs: [paid, open] }));
    }) as unknown as typeof fetch;
    expect(await fetchHashpoolEpochs("https://mint.example/", ok)).toEqual([
      paid,
      open,
    ]);
    expect(asked).toBe("https://mint.example/v1/ehash/epochs");
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await fetchHashpoolEpochs("https://mint.example", down)).toBeNull();
    const notFound = (async () =>
      new Response("", { status: 404 })) as unknown as typeof fetch;
    expect(
      await fetchHashpoolEpochs("https://mint.example", notFound)
    ).toBeNull();
  });
});

describe("hashpoolRealized", () => {
  const c = (unit: string, start: number, end: number, msat = 1000) => ({
    unit,
    ehash: 1,
    msat,
    ts: end + 1,
    start,
    end,
  });

  it("matches TiH sent during converted epochs, by time across edges", () => {
    const r = hashpoolRealized(
      [c("a", 100, 200, 3000), c("a", 100, 200, 1000), c("b", 300, 400)],
      [
        { from: 120, to: 180, tih: 10 }, // inside a
        { from: 150, to: 350, tih: 20 }, // a: 50/200, b: 50/200
        { from: 250, to: 250, tih: 7 }, // instant between epochs
        { from: 310, to: 310, tih: 4 }, // instant inside b
        { from: 500, to: 600, tih: 99 }, // after
      ]
    );
    expect(r).toEqual({
      msat: 5000,
      epochs: 2,
      tih: 10 + 5 + 5 + 4,
      from: 100,
      to: 400,
    });
  });

  it("leaves out conversions with no window or no msat", () => {
    expect(hashpoolRealized([], [])).toBeNull();
    expect(hashpoolRealized(undefined as any, [])).toBeNull();
    expect(
      hashpoolRealized([c("a", 0, 200), c("b", 300, 300), c("d", 1, 2, 0)], [])
    ).toBeNull();
    expect(
      hashpoolRealized([c("a", 100, 200)], undefined as any)
    ).toMatchObject({
      tih: 0,
    });
  });
});

describe("openEpoch", () => {
  const day = (number: number, settled_at: number | null) =>
    ({ unit: `hash_ab_${number}`, number, settled_at } as any);

  it("is the latest day not settled yet", () => {
    expect(openEpoch([day(1, 5), day(3, null), day(2, null)])?.number).toBe(3);
    expect(openEpoch([day(1, 5)])).toBeUndefined();
    expect(openEpoch([])).toBeUndefined();
    expect(openEpoch(null)).toBeUndefined();
  });
});
