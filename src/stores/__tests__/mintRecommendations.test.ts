import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { useMintsStore } from "src/stores/mints";

// The mint HTTP client loads the mints store; its proofs store is not part
// of this test (and its live query would run against the fake database).
vi.mock("src/stores/proofs", () => ({
  useProofsStore: () => ({ proofs: [] }),
}));
import { useMintRecommendationsStore } from "src/stores/mintRecommendations";
import { useNostrStore } from "src/stores/nostr";

const URL_A = "https://a.example";
const URL_B = "https://b.example";

function ev(kind: number, tags: string[][], content = "", extra: any = {}) {
  return {
    kind,
    tags,
    content,
    id: extra.id ?? Math.random().toString(16).slice(2),
    pubkey: extra.pubkey ?? "pk1",
    created_at: extra.created_at ?? 100,
    tagValue: (n: string) => tags.find((t) => t[0] === n)?.[1],
    rawEvent: () => ({ kind, tags, content }),
  };
}
const review = (url: string, content: string, extra: any = {}) =>
  ev(
    38000,
    [
      ["k", "38172"],
      ["u", url, "cashu"],
    ],
    content,
    extra
  );

let subs: Record<string, any>;
let fetched: any[];
function fakeNdk() {
  subs = {};
  return {
    pool: {},
    connect: vi.fn(),
    fetchEvents: vi.fn(async (f: any) =>
      fetched.filter((e) => f.kinds.includes(e.kind))
    ),
    subscribe: vi.fn((f: any) => {
      const handlers: any = {};
      subs[f.kinds[0]] = handlers;
      return { on: (n: string, h: any) => (handlers[n] = h) };
    }),
  };
}

beforeEach(async () => {
  await Dexie.delete("mintReviews");
  localStorage.clear();
  fetched = [];
  useMintsStore();
  (useNostrStore() as any).ndk = fakeNdk();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("mintRecommendations store", () => {
  it("parses reviews, keeps one per author per mint, and aggregates", async () => {
    const s = useMintRecommendationsStore();
    fetched = [
      review(URL_A, "[5/5] great mint", {
        id: "e1",
        pubkey: "p1",
        created_at: 1,
      }),
      review(URL_A, "[2/5]  slow", { id: "e2", pubkey: "p2", created_at: 2 }),
      review(URL_A, "[4/5] better now", {
        id: "e3",
        pubkey: "p2",
        created_at: 3,
      }),
      review(URL_B, "no stars here", { id: "e4", pubkey: "p1" }),
      review(URL_B, "[9/5] off scale", { id: "e5", pubkey: "p3" }),
      ev(
        38000,
        [
          ["k", "1"],
          ["u", URL_A],
        ],
        "[1/5] wrong k"
      ),
      ev(38000, [["k", "38172"]], "[1/5] no url"),
      ev(1, [], "not a review"),
    ];
    await s.fetchReviews();
    const a = s.urlReviews.get(URL_A)!;
    expect(a.map((r) => [r.eventId, r.rating, r.comment])).toEqual([
      ["e1", 5, "great mint"],
      ["e3", 4, "better now"],
    ]);
    const b = s.urlReviews.get(URL_B)!;
    expect(b.map((r) => r.rating)).toEqual([null, null]);
    expect(b.find((r) => r.eventId === "e5")!.comment).toBe("off scale");
    // Persisted rows (including the replaced e2) feed the aggregates.
    expect(s.getCountForUrl(URL_A)).toBe(3);
    expect(s.getAverageForUrl(URL_A)).toBeCloseTo(11 / 3);
    expect(s.getAverageForUrl("https://none")).toBeNull();
    expect(s.getCountForUrl("https://none")).toBe(0);
    expect(s.recommendations[0].url).toBe(URL_A);
    // The same event again changes nothing.
    await s.upsertReviewForUrl(URL_A, a[0]);
    await s.upsertReviewForUrl("ftp://x", a[0]);
    expect(s.urlReviews.get(URL_A)).toHaveLength(2);
  });

  it("stores mint info announcements and reads reviews back per URL", async () => {
    const s = useMintRecommendationsStore();
    fetched = [
      ev(
        38172,
        [
          ["u", URL_A, "cashu"],
          ["d", "x"],
        ],
        '{"name":"A"}'
      ),
      ev(38172, [["u", URL_B]], "not json"),
      ev(38172, [["u", "nostr:x"]], ""),
      ev(38172, [], ""),
      review(URL_A, "[3/5] ok", { id: "r1", created_at: 5 }),
    ];
    const recs = await s.discover();
    expect(recs.map((r) => r.url).sort()).toEqual([URL_A, URL_B]);
    const rows = await s.db!.infos.toArray();
    expect(rows.map((r) => r.content)).toEqual([{ name: "A" }, undefined]);
    const list = await s.getReviewsForUrl(URL_A);
    expect(list.map((r) => r.eventId)).toEqual(["r1"]);
    expect(await s.getReviewsForUrl("")).toEqual([]);
    await s.fetchMintInfoForUrl(URL_A);
    await s.fetchMintInfoForUrl("nope");
    await s.fetchReviewsForUrl(URL_A);
    await s.fetchReviewsForUrl("nope");
    // A fresh store hydrates the cache from the database.
    s.urlReviews.clear();
    s.dbHydrated = false;
    await s.hydrateFromDb();
    expect(s.urlReviews.get(URL_A)!.map((r) => r.eventId)).toEqual(["r1"]);
    await s.hydrateFromDb(); // already hydrated
    s.clearRecommendations();
    expect(s.recommendations).toEqual([]);
    await s.clearAllDatabases();
    expect(s.urlReviews.size).toBe(0);
    expect(s.recommendations).toEqual([]);
  });

  it("fetches a mint's HTTP info once per interval and records errors", async () => {
    const s = useMintRecommendationsStore();
    s.setInfoTimeoutMs(60_000);
    let fail = false;
    const fetchMock = vi.fn(async () => {
      if (fail) throw new Error("offline");
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ name: "Mint A", nuts: {} }),
        text: async () => JSON.stringify({ name: "Mint A", nuts: {} }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    await s.requestMintHttpInfo(URL_A);
    expect(s.getHttpInfoForUrl(URL_A)?.name).toBe("Mint A");
    expect(s.hasHttpInfo(URL_A)).toBe(true);
    const rec = s.recommendations.find((r) => r.url === URL_A)!;
    expect(rec.error).toBe(false);
    expect(rec.info.name).toBe("Mint A");
    // Fresh: no second request.
    await s.requestMintHttpInfo(URL_A);
    await s.scheduleHttpInfoFetches([URL_A, URL_A, "bad"], 2, 0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // A failure keeps the old info and flags the error.
    fail = true;
    await s.requestMintHttpInfo(URL_B);
    expect(s.recommendations.find((r) => r.url === URL_B)!.error).toBe(true);
    s.httpInfoFetchIntervalSeconds = 0;
    await s.refetchStaleHttpInfoForKnownMints();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
    await s.clearDiscoveryCaches();
    expect(s.inflightInfo.size).toBe(0);
  });

  it("marks a slow mint's info as fetched when it times out", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const s = useMintRecommendationsStore();
    await s.ensureDbInitialized();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => undefined))
    );
    const pending = s.requestMintHttpInfo(URL_A, 1000);
    await vi.waitFor(() => expect(s.infoTimers.has(URL_A)).toBe(true));
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(async () =>
      expect((await s.db!.httpInfo.get(URL_A))?.error).toBe(false)
    );
    expect(s.infoTimers.has(URL_A)).toBe(false);
    void pending;
    vi.useRealTimers();
  });

  it("follows live announcements and reviews", async () => {
    const s = useMintRecommendationsStore();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      })
    );
    s.startSubscriptions();
    s.startSubscriptions(); // only once
    await subs[38000].event(review(URL_A, "[5/5] live", { id: "L1" }));
    expect(s.urlReviews.get(URL_A)![0].comment).toBe("live");
    await subs[38172].event(ev(38172, [["u", URL_B, "cashu"]], "{}"));
    await vi.waitFor(async () =>
      expect((await s.db!.infos.toArray()).some((r) => r.url === URL_B)).toBe(
        true
      )
    );
  });
});
