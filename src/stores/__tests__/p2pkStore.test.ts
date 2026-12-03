// The P2PK key store (NUT-11): our keys, npub conversion, and reading who
// a voucher's proofs are locked to (main key, multisig pubkeys, refund
// keys after the locktime).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getEncodedToken } from "@cashu/cashu-ts";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { useP2PKStore } from "src/stores/p2pk";
import { useMintsStore } from "src/stores/mints";

const MINT = "https://mint.example";
const KS = "00ad268c4d1f5826";
const C = "02" + "11".repeat(32);
const now = () => Math.floor(Date.now() / 1000);

const lock = (data: string, tags: string[][] = []) =>
  JSON.stringify(["P2PK", { nonce: "n", data, tags }]);

beforeEach(() => {
  const p2pk = useP2PKStore();
  p2pk.p2pkKeys = [];
  useMintsStore().mints = [
    { url: MINT, keys: [], keysets: [{ id: KS, unit: "sat", active: true }] },
  ] as any;
});

describe("our keys", () => {
  it("generates keys, shows them and marks them used", () => {
    const p2pk = useP2PKStore();
    p2pk.showLastKey();
    expect(p2pk.showP2PKDialog).toBe(false);
    p2pk.generateKeypair();
    p2pk.generateKeypair();
    const [a, b] = p2pk.p2pkKeys;
    expect(a.publicKey).toMatch(/^02[0-9a-f]{64}$/);
    expect(p2pk.haveThisKey(a.publicKey)).toBe(true);
    p2pk.showLastKey();
    expect(p2pk.showP2PKData.publicKey).toBe(b.publicKey);
    p2pk.showKeyDetails(a.publicKey);
    expect(p2pk.showP2PKData.publicKey).toBe(a.publicKey);
    p2pk.showKeyDetails("nope");
    p2pk.setPrivateKeyUsed(a.privateKey);
    p2pk.setPrivateKeyUsed("nope");
    expect(p2pk.p2pkKeys[0].used).toBe(true);
    expect(p2pk.p2pkKeys[0].usedCount).toBe(1);
  });

  it("imports an nsec once and ignores anything else", async () => {
    const p2pk = useP2PKStore();
    const sk = generateSecretKey();
    const nsec = nip19.nsecEncode(sk);
    vi.stubGlobal(
      "prompt",
      vi.fn(() => nsec)
    );
    await p2pk.importNsec();
    await p2pk.importNsec();
    expect(p2pk.p2pkKeys).toHaveLength(1);
    expect(p2pk.p2pkKeys[0].publicKey).toBe("02" + getPublicKey(sk));
    vi.stubGlobal(
      "prompt",
      vi.fn(() => "hello")
    );
    await p2pk.importNsec();
    expect(p2pk.p2pkKeys).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("turns an npub into a P2PK key and checks length", () => {
    const p2pk = useP2PKStore();
    const pk = getPublicKey(generateSecretKey());
    expect(p2pk.maybeConvertNpub(nip19.npubEncode(pk))).toBe("02" + pk);
    expect(p2pk.maybeConvertNpub("02abc")).toBe("02abc");
    expect(p2pk.isValidPubkey(nip19.npubEncode(pk))).toBe(true);
    expect(p2pk.isValidPubkey("02abc")).toBe(false);
  });
});

describe("reading locks", () => {
  it("finds the main key, a multisig key we hold, or a refund key", () => {
    const p2pk = useP2PKStore();
    p2pk.generateKeypair();
    const mine = p2pk.p2pkKeys[0].publicKey;
    const other = "02" + "22".repeat(32);
    const refund = "03" + "33".repeat(32);

    expect(p2pk.getSecretP2PKPubkey("plain-secret")).toBe("");
    expect(
      p2pk.getSecretP2PKPubkey(JSON.stringify(["HTLC", { data: "h" }]))
    ).toBe("");
    expect(p2pk.getSecretP2PKPubkey(lock(other))).toBe(other);
    expect(
      p2pk.getSecretP2PKPubkey(
        lock(other, [
          ["pubkeys", "02" + "44".repeat(32), mine],
          ["n_sigs", "1"],
        ])
      )
    ).toBe(mine);
    const expired = String(now() - 60);
    expect(
      p2pk.getSecretP2PKPubkey(
        lock(other, [
          ["locktime", expired],
          ["refund", refund, mine],
        ])
      )
    ).toBe(mine);
    expect(
      p2pk.getSecretP2PKPubkey(
        lock(other, [
          ["locktime", expired],
          ["refund", refund],
        ])
      )
    ).toBe(refund);
    expect(p2pk.getSecretP2PKPubkey(lock(other, [["locktime", expired]]))).toBe(
      ""
    );
  });

  it("never reads a lock it can't open as ours", () => {
    const p2pk = useP2PKStore();
    p2pk.generateKeypair();
    const mine = p2pk.p2pkKeys[0].publicKey;
    const other = "02" + "22".repeat(32);
    const later = String(now() + 3600);
    // A multisig whose keys are all someone else's shows their main key.
    const theirs = lock(other, [
      ["locktime", later],
      ["pubkeys", "02" + "44".repeat(32)],
      ["n_sigs", "1"],
    ]);
    expect(p2pk.getSecretP2PKPubkey(theirs)).toBe(other);
    // Our refund key doesn't open a lock whose locktime hasn't passed.
    const notYet = lock(other, [
      ["locktime", later],
      ["refund", mine],
    ]);
    expect(p2pk.getSecretP2PKPubkey(notYet)).toBe(other);
    const proof = (secret: string) => ({ secret } as any);
    expect(p2pk.isLocked([proof("plain"), proof(notYet)])).toBe(true);
    expect(p2pk.isLockedToUs([proof(notYet)])).toBe(false);
    expect(p2pk.isLockedToUs([proof(lock(mine))])).toBe(true);
    expect(p2pk.isLocked([proof("plain"), proof("{not json")])).toBe(false);
  });

  it("knows whether proofs are locked, and to us", async () => {
    const p2pk = useP2PKStore();
    p2pk.generateKeypair();
    const mine = p2pk.p2pkKeys[0];
    const proof = (secret: string) => ({ id: KS, amount: 8, secret, C });
    expect(p2pk.isLocked([proof("plain")] as any)).toBe(false);
    expect(p2pk.isLocked([proof(lock(mine.publicKey))] as any)).toBe(true);
    expect(p2pk.isLockedToUs([proof(lock(mine.publicKey))] as any)).toBe(true);
    expect(
      p2pk.isLockedToUs([proof(lock("02" + "55".repeat(32)))] as any)
    ).toBe(false);

    const encode = (secret: string) =>
      getEncodedToken({
        mint: MINT,
        unit: "sat",
        proofs: [proof(secret)],
      } as any);
    expect(
      await p2pk.getPrivateKeyForP2PKEncodedToken(encode(lock(mine.publicKey)))
    ).toBe(mine.privateKey);
    expect(await p2pk.getPrivateKeyForP2PKEncodedToken(encode("plain"))).toBe(
      ""
    );
    expect(await p2pk.getPrivateKeyForP2PKEncodedToken("")).toBe("");
  });
});
