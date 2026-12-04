import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  sharesDb,
  streamDeps,
  useRedemptionSharesStore,
  type ArrivedShare,
} from "src/stores/redemptionShares";
import { leafHash, merkleRootHex, type MinedShare } from "src/js/share-proofs";
import { FakeSocket } from "app/test/vitest/helpers/fakeSocket";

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
const rootOf = (n: number) =>
  merkleRootHex(Array.from({ length: n }, (_, i) => leafHash(share(i))));

const live = (seq: number, filled: number, over: Partial<MinedShare> = {}) => ({
  type: "share",
  ...share(seq, over),
  credited_ms: 1700000000000 + seq,
  filled_tih: filled,
});
const page = (
  from: number,
  shares: MinedShare[],
  leafCount: number,
  root: string | null
) => ({
  type: "shares",
  id: "ab",
  from,
  next: from + shares.length,
  leaf_count: leafCount,
  more: from + shares.length < leafCount,
  root,
  shares,
  filled_tih: 0,
  amount_tih: 8,
  state: "active",
});

/** Lets IndexedDB writes and the store's queue run. */
const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};

let now = 1000;
const stops: (() => void)[] = [];
/** Watches, stopped after each test. */
function watch(
  ...a: Parameters<ReturnType<typeof useRedemptionSharesStore>["watch"]>
) {
  const stop = useRedemptionSharesStore().watch(...a);
  stops.push(stop);
  return stop;
}
beforeEach(async () => {
  http.get.mockReset();
  await sharesDb.shares.clear();
  await sharesDb.records.clear();
  streamDeps.open = (u) => new FakeSocket(u);
  streamDeps.now = () => now;
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  FakeSocket.all = [];
  streamDeps.open = undefined;
});

describe("redemption share stream", () => {
  it("stores each streamed share and tells listeners as it arrives", async () => {
    const s = useRedemptionSharesStore();
    const heard: ArrivedShare[] = [];
    const stop = watch(URL_, (a) => heard.push(a));
    await flush();
    const sock = FakeSocket.all[0];
    expect(sock.url).toBe(
      "wss://mine.example/checkout/api/redemption/ab/shares/ws?from=0"
    );
    sock.open();
    expect(s.streams[URL_]).toBe("live");
    expect(s.isLive(URL_)).toBe(true);

    sock.send(page(0, [share(0)], 1, rootOf(1)));
    await flush();
    expect(s.records[URL_]).toMatchObject({ held: 1, status: "verified" });
    expect(heard).toHaveLength(0);

    now = 1500;
    sock.send(live(1, 4.5));
    now = 4500;
    sock.send(live(2, 9));
    // Heard at once, before storage.
    expect(heard.map((h) => [h.seq, h.filledTih, h.atMs])).toEqual([
      [1, 4.5, 1500],
      [2, 9, 4500],
    ]);
    expect(heard[0].workTih).toBeCloseTo(1 / 256, 6);
    expect(heard[0].creditedMs).toBe(1700000000001);
    await flush();
    expect(s.records[URL_]).toMatchObject({
      held: 3,
      status: "pending",
      mineLeafCount: 3,
      root: null,
    });

    // The end: root checked against everything held.
    sock.send({
      type: "end",
      leaf_count: 3,
      root: rootOf(3),
      state: "completed",
    });
    await flush();
    expect(s.records[URL_]).toMatchObject({ held: 3, status: "verified" });
    expect(s.streams[URL_]).toBe("ended");
    expect((await s.sharesOf(URL_)).map((r) => r.seq)).toEqual([0, 1, 2]);
    stop();
    expect(s.streams[URL_]).toBeUndefined();
  });

  it("shares one socket between watchers and starts from what's held", async () => {
    await sharesDb.records.put({
      key: URL_,
      status: "pending",
      held: 2,
      mineLeafCount: 2,
      mineRoot: null,
      root: null,
      workHashes: "0",
      bestHash: "",
      updated: 0,
    });
    const s = useRedemptionSharesStore();
    const a = vi.fn();
    const stopA = watch(URL_, a);
    const stopB = watch(URL_);
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0].url).toMatch(/from=2$/);
    stopA();
    expect(FakeSocket.all[0].closed).toBe(false);
    stopB();
    stopB();
    expect(FakeSocket.all[0].closed).toBe(true);
  });

  it("a watch dropped before it starts never opens", async () => {
    const s = useRedemptionSharesStore();
    const stop = watch(URL_);
    stop();
    await flush();
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("doesn't animate or keep a share that isn't real work", async () => {
    const s = useRedemptionSharesStore();
    const heard = vi.fn();
    watch(URL_, heard);
    await flush();
    const sock = FakeSocket.all[0];
    sock.open();
    sock.send(live(0, 1, { target_bits: 0x1a00ffff }));
    await flush();
    expect(heard).not.toHaveBeenCalled();
    expect(s.records[URL_]).toMatchObject({ status: "bad_share", badSeq: 0 });
    // Nothing more is taken once a share was bad.
    sock.send(live(1, 2));
    sock.send({ type: "end", leaf_count: 2, root: null });
    await flush();
    expect(s.records[URL_].held).toBe(0);
  });

  it("fills a gap, or a short end, over HTTP", async () => {
    const all = [0, 1, 2, 3].map((i) => share(i));
    http.get.mockImplementation(async (url: string) => {
      const from = Number(new URL(url).searchParams.get("from"));
      const shares = all.slice(from);
      return {
        data: {
          id: "ab",
          from,
          next: all.length,
          leaf_count: all.length,
          more: false,
          root: rootOf(all.length),
          shares,
        },
      };
    });
    const s = useRedemptionSharesStore();
    watch(URL_);
    await flush();
    const sock = FakeSocket.all[0];
    sock.open();
    sock.send(live(0, 1));
    // Missed 1 and 2.
    sock.send(live(3, 4));
    await flush();
    expect(http.get).toHaveBeenCalledWith(
      `${URL_}/shares?from=1`,
      expect.anything()
    );
    expect(s.records[URL_]).toMatchObject({ held: 4, status: "verified" });
    // An already-held share again is skipped.
    sock.send(live(2, 3));
    await flush();
    expect(s.records[URL_].held).toBe(4);

    // A stream that ends before sending everything.
    http.get.mockClear();
    all.push(share(4));
    sock.send({ type: "end", leaf_count: 5, root: rootOf(5) });
    await flush();
    expect(http.get).toHaveBeenCalledWith(
      `${URL_}/shares?from=4`,
      expect.anything()
    );
    expect(s.records[URL_]).toMatchObject({ held: 5, status: "verified" });
  });

  it("falls back to polling when the mine has no stream", async () => {
    vi.useFakeTimers();
    try {
      const s = useRedemptionSharesStore();
      watch(URL_);
      await vi.runAllTimersAsync();
      FakeSocket.all[0].fail();
      await vi.runAllTimersAsync();
      FakeSocket.all[1].fail();
      expect(s.streams[URL_]).toBe("unavailable");
      expect(s.isLive(URL_)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
