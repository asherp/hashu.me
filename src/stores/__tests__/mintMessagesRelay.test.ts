// Messages with a mint over Nostr relays (a fake SimplePool): sending to
// the mint's relays plus its NIP-17 inbox relays, refusing what can't go
// out, fetching replies, unread counts and the subscription hand-off.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import { bytesToHex } from "@noble/hashes/utils";

const relay = vi.hoisted(() => ({
  published: [] as { relays: string[]; ev: any }[],
  publishOk: true,
  inbox: [] as any[],
  wraps: [] as any[],
  queryFails: false,
}));
vi.mock("nostr-tools", async (orig) => {
  const real = await orig<any>();
  class FakePool {
    publish(relays: string[], ev: any) {
      relay.published.push({ relays: [...relays], ev });
      return relays.map(() =>
        relay.publishOk
          ? Promise.resolve("ok")
          : Promise.reject(new Error("no"))
      );
    }
    async querySync(_relays: string[], filter: any) {
      if (relay.queryFails) throw new Error("offline");
      return filter.kinds[0] === 10050 ? relay.inbox : relay.wraps;
    }
  }
  return { ...real, SimplePool: FakePool };
});
const notes = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

const { useMintMessagesStore, MAX_TEXT } = await import(
  "src/stores/mintMessages"
);
const { useNostrStore } = await import("src/stores/nostr");
const { makeRumor, unwrapGift, wrapRumor } = await import("src/js/nip17");

const keypair = () => {
  const sk = generateSecretKey();
  return { priv: bytesToHex(sk), pub: getPublicKey(sk) };
};
let me: ReturnType<typeof keypair>;
let mint: ReturnType<typeof keypair>;

beforeEach(() => {
  relay.published = [];
  relay.publishOk = true;
  relay.inbox = [];
  relay.wraps = [];
  relay.queryFails = false;
  notes.notify.mockClear();
  localStorage.clear();
  me = keypair();
  mint = keypair();
  const nostr = useNostrStore();
  nostr.seedSignerPublicKey = me.pub;
  nostr.seedSignerPrivateKey = me.priv;
  nostr.relays = ["wss://wallet.example"] as any;
  nostr.walletSeedGenerateKeyPair = vi.fn(async () => undefined) as any;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("sending to a mint", () => {
  it("wraps to the mint and to us, on its relays and its inbox relays", async () => {
    const store = useMintMessagesStore();
    store.open(mint.pub, ["wss://mint-relay.example"], "https://m", "Mine");
    relay.inbox = [
      {
        created_at: 1,
        tags: [["relay", "wss://old.example"]],
      },
      {
        created_at: 2,
        tags: [
          ["relay", "wss://inbox.example"],
          ["relay", "not a relay"],
          ["r", "wss://ignored.example"],
        ],
      },
    ];
    await store.send(mint.pub, "  Do you sell PHd?  ");
    const toMint = relay.published[0];
    expect(toMint.relays).toEqual([
      "wss://mint-relay.example",
      "wss://wallet.example",
      "wss://inbox.example",
    ]);
    expect(unwrapGift(toMint.ev, mint.priv)?.content).toBe("Do you sell PHd?");
    // Our own copy, so the thread can be rebuilt from relays.
    expect(unwrapGift(relay.published[1].ev, me.priv)?.content).toBe(
      "Do you sell PHd?"
    );
    const [msg] = store.conversations[mint.pub].messages;
    expect(msg).toMatchObject({ outgoing: true, text: "Do you sell PHd?" });
  });

  it("sends nothing empty, too long, without relays, or nowhere taken", async () => {
    const store = useMintMessagesStore();
    await store.send(mint.pub, "   ");
    expect(relay.published).toEqual([]);
    await expect(
      store.send(mint.pub, "x".repeat(MAX_TEXT + 1))
    ).rejects.toThrow("too long");
    useNostrStore().relays = [] as any;
    await expect(store.send(mint.pub, "hi")).rejects.toThrow("No Nostr relays");

    store.open(mint.pub, ["wss://mint-relay.example"]);
    relay.publishOk = false;
    relay.queryFails = true; // inbox lookup fails: just the known relays
    await expect(store.send(mint.pub, "hi")).rejects.toThrow(
      "No relay took the message"
    );
    expect(store.conversations[mint.pub].messages).toEqual([]);
  });
});

describe("fetching replies", () => {
  it("keeps the mint's replies, counts them unread until read", async () => {
    const store = useMintMessagesStore();
    store.open(mint.pub, ["wss://mint-relay.example"], undefined, "Mine");
    const reply = makeRumor(mint.pub, me.pub, "Yes, 1 PHd", 100);
    relay.wraps = [
      wrapRumor(reply, mint.priv, me.pub),
      // Something we can't open is skipped.
      wrapRumor(makeRumor(mint.pub, me.pub, "x", 50), mint.priv, mint.pub),
    ];
    await store.sync();
    expect(store.conversations[mint.pub].messages.map((m) => m.text)).toEqual([
      "Yes, 1 PHd",
    ]);
    expect(store.unread(mint.pub)).toBe(1);
    expect(store.unread("nobody")).toBe(0);
    store.markRead(mint.pub);
    store.markRead("nobody");
    expect(store.unread(mint.pub)).toBe(0);
    expect(store.syncing).toBe(false);

    relay.queryFails = true;
    await store.sync(mint.pub);
    expect(console.warn).toHaveBeenCalled();
    expect(store.syncing).toBe(false);
  });

  it("does nothing with no conversations, no key, or while syncing", async () => {
    const store = useMintMessagesStore();
    const spy = vi.fn();
    relay.wraps = new Proxy([], { get: (t, k) => (spy(), (t as any)[k]) });
    await store.sync();
    store.open(mint.pub, []);
    useNostrStore().relays = [] as any;
    await store.sync();
    useNostrStore().seedSignerPublicKey = "";
    await store.sync(mint.pub);
    expect(useNostrStore().walletSeedGenerateKeyPair).toHaveBeenCalled();
    store.syncing = true;
    await store.sync(mint.pub);
    expect(spy).not.toHaveBeenCalled();
  });

  it("takes DMs the wallet's subscription opened, telling about new ones", () => {
    const store = useMintMessagesStore();
    store.open(mint.pub, [], undefined, "Mine");
    const rumor = makeRumor(mint.pub, me.pub, "hello", 10);
    store.receiveFromSubscription(rumor);
    store.receiveFromSubscription(rumor);
    expect(notes.notify).toHaveBeenCalledTimes(1);
    expect(notes.notify).toHaveBeenCalledWith("New message from Mine");
    // Our own copy: kept quietly.
    store.receiveFromSubscription(makeRumor(me.pub, mint.pub, "hi", 11));
    expect(notes.notify).toHaveBeenCalledTimes(1);
    expect(store.conversations[mint.pub].messages).toHaveLength(2);
    useNostrStore().seedSignerPublicKey = "";
    store.receiveFromSubscription(makeRumor(mint.pub, me.pub, "later", 12));
    expect(store.conversations[mint.pub].messages).toHaveLength(2);
  });
});
