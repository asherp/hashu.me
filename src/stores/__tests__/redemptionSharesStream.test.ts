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
  await sharesDb.rejected.clear();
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
      "wss://mine.example/checkout/api/redemption/ab/shares/ws?from=0&rejected_from=0"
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
    await flush();
    now = 4500;
    sock.send(live(2, 9, { rig_hashrate_hs: 2 ** 32, sent_ms: 1 }));
    await flush();
    // Heard as each arrived, once checked and stored.
    expect(heard.map((h) => [h.seq, h.filledTih, h.atMs, h.live])).toEqual([
      [1, 4.5, 1500, true],
      [2, 9, 4500, true],
    ]);
    expect(heard[0].workTih).toBeCloseTo(1 / 256, 6);
    expect(heard[0].creditedMs).toBe(1700000000001);
    // The mine said share 2's rig rate: difficulty 1 at 2^32 H/s is
    // expected to take a second. Share 1 came without it.
    expect(heard[0].findMs).toBeNull();
    expect(heard[1].findMs).toBeCloseTo(1000, 0);
    // Share 2 also said when it was sent on: it flies for the pool's
    // round trip. Share 1 didn't.
    expect(heard[0].flightMs).toBeNull();
    expect(heard[1].flightMs).toBeGreaterThan(0);
    expect((await s.sharesOf(URL_))[2]).toMatchObject({
      sent_ms: 1,
      rig_hashrate_hs: 2 ** 32,
    });
    expect(s.driven[URL_]).toBe(true);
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
    expect(FakeSocket.all[0].url).toMatch(/from=2&rejected_from=0$/);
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

  it("animates a share that isn't real work, with none, and keeps going", async () => {
    const s = useRedemptionSharesStore();
    const heard = vi.fn();
    watch(URL_, heard);
    await flush();
    const sock = FakeSocket.all[0];
    sock.open();
    sock.send(live(0, 1, { target_bits: 0x1a00ffff }));
    await flush();
    // The mine's delivered total still moved: it flies, proving nothing.
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard.mock.calls[0][0]).toMatchObject({
      seq: 0,
      filledTih: 1,
      workTih: 0,
    });
    expect(s.records[URL_]).toMatchObject({ status: "pending", badCount: 1 });
    // Later shares still come in and fly; the count stays.
    sock.send(live(1, 2));
    await flush();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(heard.mock.calls[1][0].workTih).toBeGreaterThan(0);
    sock.send({ type: "end", leaf_count: 2, root: null });
    await flush();
    expect(s.records[URL_]).toMatchObject({ badCount: 1, held: 2 });
  });

  it("fills a gap, or a short end, over HTTP", async () => {
    const all = [0, 1, 2, 3].map((i) => share(i));
    let served = 0;
    http.get.mockImplementation(async (url: string) => {
      const from = Number(new URL(url).searchParams.get("from"));
      // Until the stream is up, the mine has nothing.
      const shares = all.slice(from, served);
      return {
        data: {
          id: "ab",
          from,
          next: from + shares.length,
          leaf_count: served,
          more: false,
          root: rootOf(served),
          shares,
        },
      };
    });
    const s = useRedemptionSharesStore();
    watch(URL_);
    await flush();
    const sock = FakeSocket.all[0];
    sock.open();
    served = all.length;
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
    served = all.length;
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
      await vi.advanceTimersByTimeAsync(0);
      FakeSocket.all[0].fail();
      await vi.advanceTimersByTimeAsync(5000);
      FakeSocket.all[1].fail();
      expect(s.streams[URL_]).toBe("unavailable");
      expect(s.isLive(URL_)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps rejected shares from the stream, and fills their gaps", async () => {
    let rejOn = false;
    http.get.mockImplementation(async (url: string) => {
      const from = Number(new URL(url).searchParams.get("from"));
      if (url.includes("/shares/rejected")) {
        if (!rejOn) throw new Error("not yet");
        const all = [0, 1, 2].map((seq) => ({
          seq,
          header: null,
          target_bits: 1,
          ntime: 1,
          at_ms: 1,
          reason: "x",
        }));
        return {
          data: {
            from,
            next: 3,
            count: 3,
            more: false,
            shares: all.slice(from),
          },
        };
      }
      return {
        data: {
          id: "ab",
          from,
          next: from,
          leaf_count: 0,
          more: false,
          root: null,
          shares: [],
        },
      };
    });
    const s = useRedemptionSharesStore();
    watch(URL_);
    await flush();
    const sock = FakeSocket.all[0];
    sock.open();
    const rej = (seq: number) => ({
      seq,
      header: null,
      target_bits: 1,
      ntime: 1,
      at_ms: 9,
      reason: "stale",
    });
    sock.send({
      type: "rejected_shares",
      from: 0,
      next: 1,
      count: 1,
      shares: [rej(0)],
    });
    await flush();
    expect(s.records[URL_]).toMatchObject({
      rejectedHeld: 1,
      rejectedCount: 1,
    });
    // A gap: the rest over HTTP.
    rejOn = true;
    sock.send({ type: "rejected", ...rej(2) });
    await flush();
    expect(s.records[URL_]).toMatchObject({
      rejectedHeld: 3,
      rejectedCount: 3,
    });
    // An end that reports more than are held fetches them.
    http.get.mockClear();
    sock.send({ type: "end", leaf_count: 0, root: null, rejected_count: 4 });
    await flush();
    expect(http.get).toHaveBeenCalledWith(
      `${URL_}/shares/rejected?from=3`,
      expect.anything()
    );
  });

  it("while the stream is down, polls and replays real shares as the mine credited them", async () => {
    vi.useFakeTimers();
    streamDeps.now = () => Date.now();
    try {
      const all: MinedShare[] = [0, 1].map(
        (i) =>
          ({ ...share(i), credited_ms: 1000 * i, filled_tih: 10 * i } as any)
      );
      http.get.mockImplementation(async (url: string) => {
        const from = Number(new URL(url).searchParams.get("from"));
        if (url.includes("/shares/rejected"))
          throw { response: { status: 404 } };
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
      const heard: ArrivedShare[] = [];
      watch(URL_, (a) => heard.push(a));
      await vi.advanceTimersByTimeAsync(0);
      for (let i = 0; i < 2; i++) {
        FakeSocket.all[i].fail();
        await vi.advanceTimersByTimeAsync(5000);
      }
      expect(s.streams[URL_]).toBe("unavailable");
      // What was there when watching began is not replayed.
      expect(s.records[URL_].held).toBe(2);
      expect(heard).toHaveLength(0);
      expect(s.driven[URL_]).toBe(true);

      // Three more shares, credited 2.5 s and 1 s apart (and one the mine
      // didn't time).
      now = 50000;
      all.push(
        { ...share(2), credited_ms: 10000, filled_tih: 30 } as any,
        {
          ...share(3),
          credited_ms: 12500,
          filled_tih: 40,
          rig_hashrate_hs: 2 ** 31,
        } as any,
        { ...share(4), credited_ms: 13500, filled_tih: 50 } as any,
        { ...share(5), credited_ms: null, filled_tih: null } as any
      );
      await vi.advanceTimersByTimeAsync(10000);
      expect(heard.map((h) => [h.seq, h.filledTih, h.live])).toEqual([
        [2, 30, false],
        [3, 40, false],
        [4, 50, false],
        [5, null, false],
      ]);
      // A polled share carries its expected find time like a live one:
      // difficulty 1 at 2^31 H/s, about 2 s.
      expect(heard.map((h) => h.findMs && Math.round(h.findMs))).toEqual([
        null,
        2000,
        null,
        null,
      ]);
      const at = heard.map((h) => h.atMs);
      // Spaced as the mine credited them.
      expect([at[1] - at[0], at[2] - at[1], at[3] - at[2]]).toEqual([
        2500, 1000, 0,
      ]);

      // Far behind: goes out at once instead of queueing.
      all.push({
        ...share(6),
        credited_ms: 13500 + 60000,
        filled_tih: 60,
      } as any);
      await vi.advanceTimersByTimeAsync(5000);
      expect(heard.at(-1)?.seq).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stopping drops replays still waiting", async () => {
    vi.useFakeTimers();
    try {
      const all: any[] = [share(0)];
      http.get.mockImplementation(async (url: string) => {
        const from = Number(new URL(url).searchParams.get("from"));
        if (url.includes("/shares/rejected")) throw new Error("x");
        return {
          data: {
            id: "ab",
            from,
            next: all.length,
            leaf_count: all.length,
            more: false,
            root: null,
            shares: all.slice(from),
          },
        };
      });
      const heard = vi.fn();
      const stop = watch(URL_, heard);
      await vi.advanceTimersByTimeAsync(1000);
      expect(useRedemptionSharesStore().records[URL_].held).toBe(1);
      all.push(
        { ...share(1), credited_ms: 1 },
        { ...share(2), credited_ms: 9001 }
      );
      await vi.advanceTimersByTimeAsync(4500);
      expect(heard).toHaveBeenCalledTimes(1);
      stop();
      await vi.advanceTimersByTimeAsync(20000);
      expect(heard).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
