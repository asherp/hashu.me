import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getEncodedToken } from "@cashu/cashu-ts";
import { nip04, nip19, generateSecretKey, getPublicKey } from "nostr-tools";
import { bytesToHex } from "@noble/hashes/utils";

// A fake relay pool: NDK instances record what they publish and subscribe to.
const relay = vi.hoisted(() => ({
  published: [] as any[],
  subs: [] as any[],
  publishFails: false,
}));
vi.mock("@nostr-dev-kit/ndk", async (orig) => {
  const real = await orig<any>();
  class FakeNDK {
    signer: any;
    explicitRelayUrls: string[];
    constructor(opts: any = {}) {
      this.signer = opts.signer;
      this.explicitRelayUrls = opts.explicitRelayUrls;
    }
    connect() {}
    assertSigner() {
      if (!this.signer) throw new Error("no signer");
    }
    async fetchEvents(filter: any) {
      return new Set([{ filter }]);
    }
    subscribe(filter: any) {
      const handlers: any = {};
      relay.subs.push({ filter, handlers });
      return { on: (n: string, h: any) => (handlers[n] = h) };
    }
  }
  real.NDKEvent.prototype.publish = async function () {
    if (relay.publishFails) throw new Error("no relay");
    relay.published.push(this);
    return new Set();
  };
  return { ...real, default: FakeNDK };
});
const wallet = vi.hoisted(() => ({
  store: { seed: new Uint8Array(64).fill(7) } as any,
}));
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => wallet.store }));
vi.mock("./wallet", () => ({ useWalletStore: () => wallet.store }));
const notes = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
  notifyWarning: vi.fn(),
}));
vi.mock("src/js/notify", async (orig) => ({
  ...(await orig<any>()),
  ...notes,
}));

import { useNostrStore, SignerType } from "src/stores/nostr";
import { useTokensStore } from "src/stores/tokens";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { usePRStore } from "src/stores/payment-request";
import { useMintsStore } from "src/stores/mints";
import { useMintMessagesStore } from "src/stores/mintMessages";

const MINT = "https://mint.example";
const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const proofs = [
  { id: KS, amount: 2, secret: "s1", C },
  { id: KS, amount: 8, secret: "s2", C },
];
const tokenStr = (p = proofs) =>
  getEncodedToken({ mint: MINT, unit: "sat", proofs: p } as any);

beforeEach(() => {
  localStorage.clear();
  relay.published = [];
  relay.subs = [];
  relay.publishFails = false;
  Object.values(notes).forEach((f) => f.mockReset());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("nostr store: signers", () => {
  it("derives the seed signer from the wallet seed", async () => {
    const s = useNostrStore();
    await s.initSignerIfNotSet();
    expect(s.signerType).toBe(SignerType.SEED);
    const sk = new Uint8Array(32).fill(7);
    expect(s.seedSignerPublicKey).toBe(getPublicKey(sk));
    expect(s.pubkey).toBe(getPublicKey(sk));
    expect(s.seedSignerPrivateKeyNsec).toBe(nip19.nsecEncode(sk));
    expect(nip19.decode(s.nprofile).type).toBe("nprofile");
    expect(nip19.decode(s.seedSignerNprofile).type).toBe("nprofile");
    expect(s.initialized).toBe(true);
    await s.initSignerIfNotSet(); // already initialized
    const ev = await s.signDummyEvent();
    expect(ev.sig).toBeTruthy();
    const events = await s.fetchEventsFromUser();
    expect([...events][0].filter).toEqual({ kinds: [1], authors: [s.pubkey] });
  });

  it("uses an nsec given or prompted for, and falls back to the seed on reset", async () => {
    const s = useNostrStore();
    const sk = generateSecretKey();
    await s.initPrivateKeySigner(nip19.nsecEncode(sk));
    expect(s.signerType).toBe(SignerType.PRIVATEKEY);
    expect(s.pubkey).toBe(getPublicKey(sk));
    expect(s.privateKeySignerPrivateKey).toBe(bytesToHex(sk));
    // Stored key: re-init without prompting.
    await s.initSigner();
    expect(s.pubkey).toBe(getPublicKey(sk));
    await s.resetPrivateKeySigner();
    expect(s.signerType).toBe(SignerType.SEED);
    // Nothing stored: prompt, and stop on cancel.
    vi.stubGlobal(
      "prompt",
      vi.fn(() => "")
    );
    await s.initPrivateKeySigner();
    expect(s.signerType).toBe(SignerType.SEED);
    const sk2 = generateSecretKey();
    vi.stubGlobal(
      "prompt",
      vi.fn(() => nip19.nsecEncode(sk2))
    );
    await s.initPrivateKeySigner();
    expect(s.pubkey).toBe(getPublicKey(sk2));
  });

  it("signs in with a NIP-07 extension when there is one", async () => {
    const s = useNostrStore();
    expect(await s.checkNip07Signer()).toBe(false);
    const pk = getPublicKey(generateSecretKey());
    vi.stubGlobal("nostr", { getPublicKey: async () => pk });
    expect(await s.checkNip07Signer()).toBe(true);
    s.signerType = SignerType.NIP07;
    await s.initSigner();
    expect(s.pubkey).toBe(pk);
  });

  it("asks for a NIP-46 connection string and stops without one", async () => {
    const s = useNostrStore();
    vi.stubGlobal(
      "prompt",
      vi.fn(() => "")
    );
    s.signerType = SignerType.NIP46;
    await s.initSigner();
    expect(s.nip46Token).toBe("");
    s.nip46Token = "x";
    await s.resetNip46Signer();
    expect(s.nip46Token).toBe("");
    expect(s.signerType).toBe(SignerType.SEED);
  });
});

describe("nostr store: direct messages", () => {
  it("sends a NIP-04 message and reports a failed publish", async () => {
    const s = useNostrStore();
    const recipient = getPublicKey(generateSecretKey());
    await s.sendNip04DirectMessage(recipient, "hi");
    expect(relay.published[0].kind).toBe(4);
    expect(relay.published[0].tags).toEqual([["p", recipient]]);
    expect(notes.notifySuccess).toHaveBeenCalledWith("NIP-04 event published");
    relay.publishFails = true;
    await s.sendNip04DirectMessage(recipient, "hi");
    expect(notes.notifyError).toHaveBeenCalledWith(
      "Could not publish NIP-04 event"
    );
  });

  it("receives a token sent to us over NIP-04", async () => {
    const s = useNostrStore();
    void s.subscribeToNip04DirectMessages();
    await vi.waitFor(() => expect(relay.subs).toHaveLength(1));
    const sender = generateSecretKey();
    const t = tokenStr();
    const payload = JSON.stringify({ mint: MINT, unit: "sat", proofs });
    const content = await nip04.encrypt(sender, s.seedSignerPublicKey, payload);
    relay.subs[0].handlers.event({ pubkey: getPublicKey(sender), content });
    const rs = useReceiveTokensStore();
    await vi.waitFor(() => expect(rs.receiveData.tokensBase64).toBe(t));
    expect(useTokensStore().historyTokens[0].token).toBe(t);
  });

  it("wraps a NIP-17 message that our own subscription can open", async () => {
    const s = useNostrStore();
    await s.walletSeedGenerateKeyPair();
    const me = s.seedSignerPublicKey;
    const payload = JSON.stringify({
      id: "pr1",
      mint: MINT,
      unit: "sat",
      proofs,
    });
    await s.sendNip17DirectMessageToNprofile(
      nip19.nprofileEncode({ pubkey: me, relays: ["wss://r.example"] }),
      payload
    );
    await vi.waitFor(() => expect(relay.published).toHaveLength(1));
    const wrap = relay.published[0];
    expect(wrap.kind).toBe(1059);
    expect(wrap.tags).toEqual([["p", me]]);

    useMintMessagesStore().receiveFromSubscription = vi.fn() as any;
    void s.subscribeToNip17DirectMessages();
    await vi.waitFor(() => expect(relay.subs).toHaveLength(1));
    const handler = relay.subs[0].handlers.event;
    handler(wrap);
    const rs = useReceiveTokensStore();
    await vi.waitFor(() =>
      expect(rs.receiveData.tokensBase64).toBe(tokenStr())
    );
    expect(rs.showReceiveTokens).toBe(true);
    expect(useMintMessagesStore().receiveFromSubscription).toHaveBeenCalled();
    // The same wrap again is ignored; garbage is dropped.
    rs.receiveData.tokensBase64 = "";
    handler(wrap);
    handler({
      id: "junk",
      created_at: Math.floor(Date.now() / 1000),
      content: "x",
      pubkey: me,
    });
    expect(rs.receiveData.tokensBase64).toBe("");
    relay.publishFails = true;
    await s.sendNip17DirectMessage(me, "hi");
    expect(notes.notifyError).toHaveBeenCalledWith(
      "Could not publish NIP-17 event"
    );
  });
});

describe("nostr store: payments in messages", () => {
  it("receives a payment automatically from a known mine", async () => {
    useMintsStore().mints = [{ url: MINT, keys: [], keysets: [] }] as any;
    const pr = usePRStore();
    pr.receivePaymentRequestsAutomatically = true;
    pr.registerIncomingPaymentForRequest = vi.fn() as any;
    const rs = useReceiveTokensStore();
    rs.receiveIfDecodes = vi.fn(async () => true) as any;
    const s = useNostrStore();
    await s.parseMessageForEcash(
      JSON.stringify({ id: "pr1", mint: MINT, unit: "sat", proofs })
    );
    expect(rs.receiveIfDecodes).toHaveBeenCalled();
    expect(pr.registerIncomingPaymentForRequest).toHaveBeenCalledWith(
      "pr1",
      expect.any(String)
    );
    expect(pr.showPRDialog).toBe(false);
    // Already received: nothing more happens.
    useTokensStore().historyTokens[0].amount = 10;
    (rs.receiveIfDecodes as any).mockClear();
    await s.parseMessageForEcash(
      JSON.stringify({ id: "pr1", mint: MINT, unit: "sat", proofs })
    );
    expect(rs.receiveIfDecodes).not.toHaveBeenCalled();
  });

  it("warns when an automatic receive fails", async () => {
    useMintsStore().mints = [{ url: MINT, keys: [], keysets: [] }] as any;
    usePRStore().receivePaymentRequestsAutomatically = true;
    const rs = useReceiveTokensStore();
    rs.receiveIfDecodes = vi.fn(async () => false) as any;
    await useNostrStore().parseMessageForEcash(
      JSON.stringify({ mint: MINT, unit: "sat", proofs })
    );
    expect(notes.notifyWarning).toHaveBeenCalledWith(
      "Could not receive incoming payment"
    );
  });

  it("opens the receive dialog when it can't or shouldn't receive alone", async () => {
    useMintsStore().mints = [] as any; // unknown mine
    const pr = usePRStore();
    pr.receivePaymentRequestsAutomatically = true;
    pr.showPRDialog = true;
    pr.registerIncomingPaymentForRequest = vi.fn(() => {
      throw new Error("no such request");
    }) as any;
    const rs = useReceiveTokensStore();
    rs.receiveIfDecodes = vi.fn(async () => true) as any;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await useNostrStore().parseMessageForEcash(
      JSON.stringify({ id: "pr2", mint: MINT, unit: "sat", proofs })
    );
    expect(err).toHaveBeenCalledWith(
      "Failed to register incoming payment to PR:",
      expect.any(Error)
    );
    expect(rs.receiveIfDecodes).not.toHaveBeenCalled();
    expect(pr.showPRDialog).toBe(false);
    expect(rs.showReceiveTokens).toBe(true);
  });

  it("ignores messages that aren't payment JSON", async () => {
    // Plain text fails JSON.parse and returns early, so a bare voucher
    // string in a DM is not picked up (upstream behaviour, kept as is).
    const rs = useReceiveTokensStore();
    rs.showReceiveTokens = false;
    const t = tokenStr([{ id: KS, amount: 4, secret: "s9", C }]);
    await useNostrStore().parseMessageForEcash(`here you go ${t} enjoy`);
    // JSON null falls through to the plain-text scan, which finds nothing.
    await useNostrStore().parseMessageForEcash("null");
    expect(rs.showReceiveTokens).toBe(false);
    expect(useTokensStore().tokenAlreadyInHistory(t)).toBeFalsy();
  });

  it("keeps a token already in history out and rejects undecodable ones", async () => {
    const s = useNostrStore();
    const t = tokenStr();
    expect(typeof s.addPendingTokenToHistory(t)).toBe("string");
    expect(notes.notifySuccess).toHaveBeenCalledWith(
      "Voucher added to history."
    );
    expect(s.addPendingTokenToHistory(t)).toBeUndefined();
    expect(notes.notifySuccess).toHaveBeenCalledWith(
      "Voucher already in history"
    );
    expect(() => s.addPendingTokenToHistory("cashuBnope")).toThrow();
    expect(s.randomTimeUpTo2DaysInThePast()).toBeLessThanOrEqual(
      Math.floor(Date.now() / 1000)
    );
  });
});
