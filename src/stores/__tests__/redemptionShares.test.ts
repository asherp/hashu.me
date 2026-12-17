import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyRecord,
  sharesDb,
  useRedemptionSharesStore,
  MAX_PAGES_PER_SYNC,
  SharesDexie,
} from "src/stores/redemptionShares";
import { leafHash, merkleRootHex, type MinedShare } from "src/js/share-proofs";

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("axios", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, default: { ...actual.default, get: http.get } };
});

const GENESIS =
  "0100000000000000000000000000000000000000000000000000000000000000" +
  "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
  "4b1e5e4a29ab5f49ffff001d1dac2b7c";
const URL_ = "https://mine.example/checkout/api/redemption/ab";

const share = (seq: number, over: Partial<MinedShare> = {}): MinedShare => ({
  seq,
  header: GENESIS,
  target_bits: 0x1d00ffff,
  ntime: 1231006505 + seq,
  ...over,
});

/** A mine holding `all`, serving pages of `per`. */
function mine(all: MinedShare[], per = 2, root?: string | null) {
  const realRoot = merkleRootHex(all.map(leafHash));
  http.get.mockImplementation(async (url: string) => {
    const from = Number(new URL(url).searchParams.get("from"));
    if (url.includes("/shares/rejected")) {
      return { data: { from, next: from, count: 0, more: false, shares: [] } };
    }
    const shares = all.slice(from, from + per);
    return {
      data: {
        id: "ab",
        from,
        next: from + shares.length,
        leaf_count: all.length,
        more: from + shares.length < all.length,
        root: root === undefined ? realRoot : root,
        shares,
      },
    };
  });
}

/** GETs of credited-share pages (rejected-share fetches left out). */
const shareCalls = () =>
  http.get.mock.calls.filter((c) => !String(c[0]).includes("/rejected")).length;

beforeEach(async () => {
  http.get.mockReset();
  await sharesDb.shares.clear();
  await sharesDb.records.clear();
});

describe("redemption shares store", () => {
  it("pulls every share, checks it and matches the mine's root", async () => {
    const s = useRedemptionSharesStore();
    const all = [0, 1, 2, 3, 4].map((i) => share(i));
    mine(all);
    const r = await s.sync(URL_);
    expect(r.status).toBe("verified");
    expect(r.held).toBe(5);
    expect(r.root).toBe(merkleRootHex(all.map(leafHash)));
    expect(BigInt(r.workHashes)).toBeGreaterThan(
      5n * 2n ** 32n - 5n * 2n ** 20n
    );
    expect(r.bestHash).toMatch(/^0000000000/);
    expect(shareCalls()).toBe(3);
    expect(http.get.mock.calls[0][0]).toBe(`${URL_}/shares?from=0`);
    expect((await s.sharesOf(URL_)).map((x) => x.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(s.records[URL_].status).toBe("verified");

    // More shares later: only the new ones are fetched.
    http.get.mockClear();
    all.push(share(5));
    mine(all);
    const r2 = await s.sync(URL_);
    expect(r2.held).toBe(6);
    expect(r2.status).toBe("verified");
    expect(http.get.mock.calls[0][0]).toBe(`${URL_}/shares?from=5`);
  });

  it("finds the luckiest share's row, also on records from before its seq was kept", async () => {
    const s = useRedemptionSharesStore();
    expect(await s.bestShare(URL_)).toBeUndefined();
    // Same header each time: the first one stays the luckiest.
    mine(
      [0, 1, 2].map((i) => share(i, { credited_ms: 1000 + i, filled_tih: i }))
    );
    const r = await s.sync(URL_);
    expect(r.bestSeq).toBe(0);
    expect((await s.bestShare(URL_))?.credited_ms).toBe(1000);
    // An older record has no seq (or one whose row is gone): it looks.
    delete s.records[URL_].bestSeq;
    expect((await s.bestShare(URL_))?.seq).toBe(0);
    s.records[URL_].bestSeq = 9;
    expect((await s.bestShare(URL_))?.seq).toBe(0);
  });

  it("flags a root that doesn't match", async () => {
    mine([share(0)], 2, "ff".repeat(32));
    const r = await useRedemptionSharesStore().sync(URL_);
    expect(r.status).toBe("mismatch");
    expect(r.held).toBe(1);
  });

  it("counts shares below their target, proving no work, and keeps going", async () => {
    const all = [
      share(0),
      share(1, { target_bits: 0x1a00ffff }),
      share(2),
      share(3, { target_bits: 0x1a00ffff }),
      share(4),
    ];
    mine(all, 5);
    const s = useRedemptionSharesStore();
    const r = await s.sync(URL_);
    // Every share is held, so the tree still matches the mine's.
    expect(r).toMatchObject({ status: "verified", badCount: 2, held: 5 });
    expect(r.badSeq).toBeUndefined();
    // Only the three good ones count as work.
    expect(BigInt(r.workHashes)).toBeGreaterThan(
      3n * 2n ** 32n - 3n * 2n ** 20n
    );
    expect(BigInt(r.workHashes)).toBeLessThan(3n * 2n ** 32n + 3n * 2n ** 20n);
    const rows = await s.sharesOf(URL_);
    expect(rows.map((x) => !!x.bad)).toEqual([false, true, false, true, false]);
    // Every share is held, so the tree still matches the mine's.
    expect(await s.rootOf(URL_)).toBe(merkleRootHex(all.map(leafHash)));
    // It keeps syncing; the count stays.
    mine([...all, share(5, { target_bits: 0x1a00ffff })], 5);
    const again = await s.sync(URL_);
    expect(again).toMatchObject({ status: "verified", badCount: 3, held: 6 });
  });

  it("turns an older record stopped at a short share into a count", async () => {
    await sharesDb.records.put({
      ...emptyRecord(URL_),
      status: "bad_share",
      badSeq: 8,
      badCount: 1,
    });
    const r = await useRedemptionSharesStore().load(URL_);
    expect(r.status).toBe("pending");
    expect(r.badSeq).toBeUndefined();
    // A real stop (no short shares counted) stays.
    await sharesDb.records.put({
      ...emptyRecord(URL_),
      status: "bad_share",
      badSeq: 3,
    });
    expect((await useRedemptionSharesStore().load(URL_)).status).toBe(
      "bad_share"
    );
  });

  it("stops at a share that isn't a header at all", async () => {
    mine([share(0), share(1, { header: "abcd" }), share(2)], 5);
    const r = await useRedemptionSharesStore().sync(URL_);
    expect(r).toMatchObject({ status: "bad_share", badSeq: 1, held: 1 });
  });

  it("treats a share out of sequence as bad", async () => {
    mine([share(0), share(7)], 5);
    const r = await useRedemptionSharesStore().sync(URL_);
    expect(r).toMatchObject({ status: "bad_share", badSeq: 7, held: 1 });
  });

  it("says empty before any share and unavailable on an older mine", async () => {
    mine([]);
    expect((await useRedemptionSharesStore().sync(URL_)).status).toBe("empty");
    await sharesDb.records.clear();
    http.get.mockRejectedValue({ response: { status: 404 } });
    expect((await useRedemptionSharesStore().sync(URL_)).status).toBe(
      "unavailable"
    );
  });

  it("keeps what it has when offline or answered nonsense", async () => {
    http.get.mockRejectedValue(new Error("offline"));
    const s = useRedemptionSharesStore();
    expect((await s.sync(URL_)).status).toBe("pending");
    http.get.mockResolvedValue({ data: { nope: true } });
    expect((await s.sync(URL_)).status).toBe("pending");
    // A page that doesn't start where the wallet is.
    http.get.mockResolvedValue({
      data: { from: 3, leaf_count: 4, shares: [], root: null },
    });
    expect((await s.sync(URL_)).held).toBe(0);
  });

  it("stops after a page with no shares even if the mine says more", async () => {
    http.get.mockResolvedValue({
      data: { from: 0, leaf_count: 4, more: true, shares: [], root: "aa" },
    });
    const r = await useRedemptionSharesStore().sync(URL_);
    expect(r.status).toBe("pending");
    expect(shareCalls()).toBe(1);
  });

  it("fetches a bounded number of pages per sync", async () => {
    mine(
      Array.from({ length: MAX_PAGES_PER_SYNC + 3 }, (_, i) => share(i)),
      1
    );
    const r = await useRedemptionSharesStore().sync(URL_);
    expect(r.held).toBe(MAX_PAGES_PER_SYNC);
    expect(r.status).toBe("pending");
  });

  it("runs one sync per redemption at a time", async () => {
    mine([share(0)]);
    const s = useRedemptionSharesStore();
    const [a, b] = await Promise.all([s.sync(URL_), s.sync(URL_)]);
    expect(a).toBe(b);
    expect(shareCalls()).toBe(1);
  });

  it("exports shares with the root", async () => {
    mine([
      share(0, { credited_ms: 1000, filled_tih: 4, sent_ms: 940 }),
      share(1),
    ]);
    const s = useRedemptionSharesStore();
    await s.sync(URL_);
    const out = JSON.parse(await s.exportJson(URL_));
    expect(out).toMatchObject({
      v: 1,
      kind: "hashu-redemption-shares",
      progress_url: URL_,
      status: "verified",
      leaf_count: 2,
    });
    expect(out.root).toBe(out.mine_root);
    // Timing goes along where the mine gave it, for replay.
    expect(out.shares[0]).toMatchObject({
      credited_ms: 1000,
      filled_tih: 4,
      sent_ms: 940,
    });
    expect(out.shares[1]).toEqual({
      seq: 1,
      header: GENESIS,
      target_bits: 0x1d00ffff,
      ntime: 1231006506,
    });
    // Before any sync: from storage, root of nothing.
    const fresh = JSON.parse(await useRedemptionSharesStore().exportJson("x"));
    expect(fresh).toMatchObject({
      status: "pending",
      leaf_count: 0,
      root: null,
    });
  });

  it("exports every redemption in one file", async () => {
    mine([share(0)]);
    const s = useRedemptionSharesStore();
    await s.sync(URL_);
    mine([share(0), share(1)]);
    await s.sync(URL_ + "2");
    const out = JSON.parse(await s.exportAllJson());
    expect(out.kind).toBe("hashu-wallet-shares");
    expect(
      out.redemptions.map((r: any) => [r.progress_url, r.leaf_count]).sort()
    ).toEqual([
      [URL_, 1],
      [URL_ + "2", 2],
    ]);
  });

  it("has a fresh record and its own database", () => {
    expect(emptyRecord("k")).toMatchObject({
      key: "k",
      held: 0,
      status: "pending",
    });
    expect(new SharesDexie("other").name).toBe("other");
  });
});

describe("rejected shares", () => {
  const rej = (seq: number, reason: string | null = "stale") => ({
    seq,
    header: null,
    target_bits: 0x1d00ffff,
    ntime: 5,
    at_ms: 1000 + seq,
    reason,
  });

  it("keeps the shares the pool refused, page by page, and exports them", async () => {
    const all = [rej(0), rej(1, null), rej(2)];
    http.get.mockImplementation(async (url: string) => {
      const from = Number(new URL(url).searchParams.get("from"));
      if (url.includes("/shares/rejected")) {
        const shares = all.slice(from, from + 2);
        return {
          data: {
            from,
            next: from + shares.length,
            count: all.length,
            more: from + shares.length < all.length,
            shares,
          },
        };
      }
      return {
        data: {
          id: "ab",
          from,
          next: 0,
          leaf_count: 0,
          more: false,
          root: null,
          shares: [],
        },
      };
    });
    const s = useRedemptionSharesStore();
    const r = await s.sync(URL_);
    expect(r).toMatchObject({
      status: "empty",
      rejectedHeld: 3,
      rejectedCount: 3,
    });
    expect(http.get).toHaveBeenCalledWith(
      `${URL_}/shares/rejected?from=2`,
      expect.anything()
    );
    expect((await s.rejectedOf(URL_)).map((x) => x.reason)).toEqual([
      "stale",
      null,
      "stale",
    ]);
    const out = JSON.parse(await s.exportJson(URL_));
    expect(out.rejected).toHaveLength(3);
    expect(out.rejected[0]).not.toHaveProperty("key");
  });

  it("does without them on a mine that has none, or answers nonsense", async () => {
    const s = useRedemptionSharesStore();
    http.get.mockImplementation(async (url: string) => {
      if (url.includes("/shares/rejected")) throw { response: { status: 404 } };
      return {
        data: {
          id: "ab",
          from: 0,
          next: 0,
          leaf_count: 0,
          more: false,
          root: null,
          shares: [],
        },
      };
    });
    expect((await s.sync(URL_)).rejectedHeld ?? 0).toBe(0);
    http.get.mockImplementation(async (url: string) => {
      if (url.includes("/shares/rejected"))
        return { data: { from: 4, count: 9, shares: [] } };
      return {
        data: {
          id: "ab",
          from: 0,
          next: 0,
          leaf_count: 0,
          more: false,
          root: null,
          shares: [],
        },
      };
    });
    expect((await s.sync(URL_)).rejectedHeld ?? 0).toBe(0);
  });
});
