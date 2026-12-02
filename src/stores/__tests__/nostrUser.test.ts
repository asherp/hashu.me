import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({
  profiles: {} as Record<string, any[]>,
  contacts: {} as Record<string, string[]>,
  connected: 1,
  publishedTo: 1,
  published: [] as any[],
  signAs: "" as string,
  fail: false,
}));
vi.mock("@nostr-dev-kit/ndk", async (orig) => {
  const real = await orig<any>();
  class FakeNDK {
    pool = { connectedRelays: () => Array(net.connected).fill({}) };
    async connect() {}
    async fetchEvents(filter: any) {
      if (net.fail) throw new Error("relay down");
      const author = filter.authors[0];
      if (filter.kinds[0] === 0) return new Set(net.profiles[author] || []);
      const c = net.contacts[author];
      return new Set(
        c
          ? [
              {
                created_at: 1,
                tags: c.map((p) => ["p", p]).concat([["t", "x"]]),
              },
            ]
          : []
      );
    }
  }
  class FakeEvent {
    kind = 0;
    content = "";
    tags: string[][] = [];
    created_at = 0;
    pubkey = "";
    constructor(public ndk?: any) {}
    async sign() {
      this.pubkey = net.signAs;
    }
    async publish() {
      net.published.push(this);
      return new Set(Array(net.publishedTo).fill("r"));
    }
  }
  return {
    ...real,
    default: FakeNDK,
    NDKEvent: FakeEvent,
    NDKRelaySet: { fromRelayUrls: () => ({}) },
  };
});

import { useNostrUserStore } from "src/stores/nostrUser";
import { useNostrStore } from "src/stores/nostr";

const ME = "aa".repeat(32);
const A = "a1".repeat(32);
const B = "b1".repeat(32);
const C = "c1".repeat(32);

beforeEach(async () => {
  localStorage.clear();
  net.profiles = {};
  net.contacts = {};
  net.connected = 1;
  net.publishedTo = 1;
  net.published = [];
  net.signAs = ME;
  net.fail = false;
  await useNostrUserStore().clearAllDatabases();
  const nostr = useNostrStore();
  nostr.connected = true;
  (nostr as any).ndk = new (await import("@nostr-dev-kit/ndk")).default();
  nostr.initSignerIfNotSet = vi.fn(async () => undefined) as any;
  nostr.pubkey = ME;
});

describe("nostrUser store", () => {
  it("names the user by profile, else by key", () => {
    const s = useNostrUserStore();
    expect(s.displayName).toBe("");
    s.setPubkey(ME);
    expect(s.displayName).toBe(`${ME.slice(0, 8)}…${ME.slice(-4)}`);
    s.profile = { name: " Alice " };
    expect(s.displayName).toBe("Alice");
    s.profile = { name: "a", display_name: "Display" };
    expect(s.displayName).toBe("Display");
    s.setPubkey(A);
    expect(s.profile).toBeNull();
  });

  it("loads the newest profile and follows, throttled", async () => {
    net.profiles[ME] = [
      { created_at: 5, content: '{"name":"old"}', tags: [] },
      {
        created_at: 9,
        content: '{"name":"new","lud16":"x@y"}',
        tags: [["alt", "1"]],
      },
    ];
    net.contacts[ME] = [A, B, A, ME];
    const s = useNostrUserStore();
    s.setPubkey(ME);
    await s.updateUserProfile();
    expect(s.profile?.name).toBe("new");
    expect(s.profileTags).toEqual([["alt", "1"]]);
    expect(s.profileLoaded).toBe(true);
    expect(s.follows).toEqual([A, B, ME]);
    expect(s.getHop(A)).toBe(1);
    expect(s.isInWebOfTrust(B)).toBe(true);
    expect(s.isInWebOfTrust(ME)).toBe(false);
    // Throttled: a second call within the interval does not refetch.
    net.profiles[ME] = [
      { created_at: 20, content: '{"name":"newer"}', tags: [] },
    ];
    await s.updateUserProfile();
    expect(s.profile?.name).toBe("new");
    await s.updateUserProfile(true);
    expect(s.profile?.name).toBe("newer");
    // An older event never replaces a newer one.
    s.rememberProfileEvent({
      created_at: 1,
      content: '{"name":"ancient"}',
      tags: [],
    } as any);
    expect(s.profile?.name).toBe("newer");
    // Reloads from the database.
    s.$reset();
    await s.ensureDbInitialized();
    expect(s.follows.sort()).toEqual([A, B, ME].sort());
    expect(s.wotCount).toBe(2);
  });

  it("survives relay failures and a missing key", async () => {
    const s = useNostrUserStore();
    await s.updateUserProfile();
    await s.fetchProfile();
    await s.fetchFollows();
    s.setPubkey(ME);
    net.fail = true;
    await s.fetchProfile();
    expect(s.profileLoaded).toBe(false);
    expect(await s.fetchFollowsOf(A)).toEqual([]);
    expect(await s.fetchFollowsOf(C)).toEqual([]);
  });

  it("publishes only the changed fields on top of the newest profile", async () => {
    net.profiles[ME] = [
      {
        created_at: 2_000_000_000,
        content: '{"name":"n","website":"w"}',
        tags: [["i", "x"]],
      },
    ];
    const s = useNostrUserStore();
    const n = await s.publishProfile({ about: "hello" } as any);
    expect(n).toBe(1);
    const ev = net.published[0];
    expect(JSON.parse(ev.content)).toMatchObject({
      name: "n",
      website: "w",
      about: "hello",
    });
    expect(ev.tags).toEqual([["i", "x"]]);
    expect(ev.created_at).toBe(2_000_000_001);
    expect(s.pubkey).toBe(ME);
    expect(s.profileSaving).toBe(false);
  });

  it("refuses to publish when relays, signer or key are wrong", async () => {
    const s = useNostrUserStore();
    net.connected = 0;
    await expect(s.publishProfile({ name: "x" } as any)).rejects.toThrow(
      "relays_unreachable"
    );
    net.connected = 1;
    net.signAs = B;
    await expect(s.publishProfile({ name: "x" } as any)).rejects.toThrow(
      "signer_mismatch"
    );
    net.signAs = ME;
    net.publishedTo = 0;
    await expect(s.publishProfile({ name: "x" } as any)).rejects.toThrow(
      "publish_failed"
    );
    useNostrStore().pubkey = "";
    await expect(s.publishProfile({ name: "x" } as any)).rejects.toThrow(
      "No Nostr identity"
    );
    net.fail = true;
    expect(await s.fetchLatestProfileEvent(ME)).toEqual({
      event: null,
      reached: false,
    });
  });

  it("crawls two hops of trust, keeping the shortest hop", async () => {
    net.contacts[ME] = [A, B];
    net.contacts[A] = [B, C, ME];
    net.contacts[B] = [C];
    const s = useNostrUserStore();
    s.setPubkey(ME);
    s.sleep = vi.fn(async () => undefined) as any;
    useNostrStore().signerType = "PRIVATEKEY" as any;
    await s.crawlWebOfTrust(2);
    expect(s.wotHopsByPubkey).toEqual({ [A]: 1, [B]: 1, [C]: 2 });
    expect(s.hasCrawlCheckpoint).toBe(false);
    expect(s.wotLoading).toBe(false);
    s.cancelCrawl(); // not running: nothing
    await s.resetWebOfTrust();
    expect(s.wotCount).toBe(0);
  });

  it("resumes an interrupted crawl from its checkpoint and can be cancelled", async () => {
    net.contacts[ME] = [A, B, C];
    net.contacts[A] = ["d1".repeat(32)];
    const s = useNostrUserStore();
    s.setPubkey(ME);
    useNostrStore().signerType = "PRIVATEKEY" as any;
    s.sleep = vi.fn(async () => {
      s.cancelCrawl();
    }) as any;
    await s.crawlWebOfTrust(2);
    expect(s.crawlCheckpointNextIndex).toBe(1);
    expect(s.hasCrawlCheckpoint).toBe(true);
    s.sleep = vi.fn(async () => undefined) as any;
    await s.crawlWebOfTrust(2);
    expect(s.hasCrawlCheckpoint).toBe(false);
    expect(s.getHop("d1".repeat(32))).toBe(2);
  });

  it("seeds a shallow web of trust from well-known keys", async () => {
    const s = useNostrUserStore();
    s.defaultShallowWoTPubkeys = [A, B];
    net.contacts[A] = [C];
    net.contacts[B] = [C, A];
    await s.shallowCrawlWebOfTrust();
    expect(s.getHop(C)).toBe(1);
    expect(s.getHop(A)).toBe(1);
    // Seed signer: the default seed pubkey is the source.
    useNostrStore().signerType = "SEED" as any;
    s.defaultWoTSeedPubkey = B;
    await s.crawlWebOfTrust(1);
    expect(s.wotLoading).toBe(false);
  });

  it("waits with sleep", async () => {
    vi.useFakeTimers();
    const p = useNostrUserStore().sleep(10);
    vi.advanceTimersByTime(10);
    await p;
    vi.useRealTimers();
  });
});
