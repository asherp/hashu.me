import "fake-indexeddb/auto";
// The proofs store against a real (fake-indexeddb) Dexie table: adding,
// de-duplicating, reserving for a quote, releasing, removing, and turning
// proofs into a token. This is where the wallet's balance lives.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDecodedToken } from "@cashu/cashu-ts";

// The wallet store imports the proofs store at load time; keep it out.
vi.mock("src/stores/wallet", () => ({ useWalletStore: () => ({}) }));

const { cashuDb } = await import("src/stores/dexie");
const { useProofsStore } = await import("src/stores/proofs");
const { useMintsStore } = await import("src/stores/mints");

const MINT = "https://mint.example";
const SAT = "00ad268c4d1f5826";
const TIH = "00ffd48b8f5ecf80";
const C = "02" + "11".repeat(32);
const proof = (secret: string, amount = 8, id = SAT) => ({
  id,
  amount,
  secret,
  C,
});

async function rows() {
  return (await cashuDb.proofs.toArray()).sort((a, b) =>
    a.secret.localeCompare(b.secret)
  );
}

beforeEach(async () => {
  await cashuDb.proofs.clear();
  const ms = useMintsStore();
  ms.mints = [
    {
      url: MINT,
      keys: [],
      keysets: [
        { id: SAT, unit: "sat", active: true },
        { id: TIH, unit: "tih", active: true },
      ],
    },
  ] as any;
  ms.activeMintUrl = MINT;
  ms.activeUnit = "sat";
});

describe("storing proofs", () => {
  it("adds proofs unreserved, tagged with their quote", async () => {
    const store = useProofsStore();
    await store.addProofs([proof("a", 8), proof("b", 2)], "q1");
    const stored = await rows();
    expect(
      stored.map((p) => [p.secret, p.amount, p.reserved, p.quote])
    ).toEqual([
      ["a", 8, false, "q1"],
      ["b", 2, false, "q1"],
    ]);
    expect(store.sumProofs(stored)).toBe(10);
    // A duplicate secret is refused: the same proof can't be counted twice.
    await expect(store.addProofs([proof("a", 8)])).rejects.toThrow();
    expect(await rows()).toHaveLength(2);
  });

  it("adds only the proofs it doesn't already hold", async () => {
    const store = useProofsStore();
    await store.addProofs([proof("a", 8)]);
    await store.addMissingProofs(
      [proof("a", 8), proof("b", 4), proof("b", 4)],
      "restore"
    );
    const stored = await rows();
    expect(stored.map((p) => p.secret)).toEqual(["a", "b"]);
    expect(stored[1].quote).toBe("restore");
    expect(store.sumProofs(await store.getProofs())).toBe(12);
  });

  it("removes spent proofs and leaves the rest", async () => {
    const store = useProofsStore();
    await store.addProofs([proof("a"), proof("b"), proof("c")]);
    await store.removeProofs([proof("a"), proof("c")]);
    expect((await rows()).map((p) => p.secret)).toEqual(["b"]);
  });
});

describe("reserving proofs for a payment", () => {
  it("reserves proofs under a quote and releases them again", async () => {
    const store = useProofsStore();
    await store.addProofs([proof("a", 8), proof("b", 4), proof("c", 1)]);
    await store.setReserved([proof("a"), proof("b")], true, "melt-1");

    const forQuote = await store.getProofsForQuote("melt-1");
    expect(forQuote.map((p) => p.secret).sort()).toEqual(["a", "b"]);
    expect(forQuote.every((p) => p.reserved)).toBe(true);
    const all = await store.getProofs();
    expect(store.getUnreservedProofs(all).map((p) => p.secret)).toEqual(["c"]);

    // Releasing clears the quote too, so a failed payment frees them fully.
    await store.setReserved([proof("a"), proof("b")], false, "melt-1");
    expect(await store.getProofsForQuote("melt-1")).toEqual([]);
    expect(store.getUnreservedProofs(await store.getProofs())).toHaveLength(3);
  });

  it("reserving without a quote leaves none attached", async () => {
    const store = useProofsStore();
    await store.addProofs([proof("a")], "mint-q");
    await store.setReserved([proof("a")]);
    const [row] = await rows();
    expect(row.reserved).toBe(true);
    expect(row.quote).toBeUndefined();
  });
});

describe("the active mine's spendable proofs", () => {
  it("keeps only unreserved proofs of the active mine and unit", async () => {
    const store = useProofsStore();
    const ms = useMintsStore();
    store.proofs = [
      { ...proof("a", 8), reserved: false },
      { ...proof("b", 4), reserved: true },
      { ...proof("t", 1024, TIH), reserved: false },
    ] as any;
    store.updateActiveProofs();
    expect(ms.activeProofs.map((p) => p.secret)).toEqual(["a"]);

    ms.activeUnit = "tih";
    store.updateActiveProofs();
    expect(ms.activeProofs.map((p) => p.secret)).toEqual(["t"]);

    ms.activeUnit = "usd";
    store.updateActiveProofs();
    expect(ms.activeProofs).toEqual([]);

    ms.activeMintUrl = "https://gone.example";
    store.updateActiveProofs();
    expect(ms.activeProofs).toEqual([]);
  });
});

describe("encoding proofs as a voucher", () => {
  it("encodes proofs with their mine and unit", () => {
    const store = useProofsStore();
    const token = store.serializeProofs([
      proof("t1", 1024, TIH),
      proof("t2", 2048, TIH),
    ]);
    const decoded = getDecodedToken(token, [SAT, TIH]);
    expect(decoded.mint).toBe(MINT);
    expect(decoded.unit).toBe("tih");
    expect(store.sumProofs(decoded.proofs)).toBe(3072);
    expect(store.getProofsMint([proof("t1", 1, TIH)] as any).url).toBe(MINT);
  });

  it("refuses proofs from a keyset no known mine has", () => {
    const store = useProofsStore();
    expect(() =>
      store.serializeProofs([proof("x", 1, "00deadbeef000000")])
    ).toThrow("No keysets found");
    expect(
      store.getProofsMint([proof("x", 1, "00deadbeef000000")] as any)
    ).toBe(undefined);
  });

  it("normalizes amounts read back from storage", () => {
    const store = useProofsStore();
    const wp = store.proofsToWalletProofs([proof("a", 8)], "q");
    expect(wp[0]).toMatchObject({ amount: 8, reserved: false, quote: "q" });
  });
});
