import "fake-indexeddb/auto";
// The background checker's bookkeeping: the outgoing-payment queue,
// back-off between checks, claims that stop two jobs minting one quote,
// strict checks on a mint's batch answers, and sorting paid quotes by
// whether the wallet holds the key they're locked to (NUT-20).
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as secp from "@noble/secp256k1";
import { bytesToHex } from "@noble/hashes/utils";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";

const MINT = "https://mint.example";

beforeEach(() => {
  const tw = useTransactionWorkerStore();
  tw.outgoingPayments = [];
  tw.startTransactionWorker = vi.fn() as any;
});

describe("outgoing payments queue", () => {
  it("adds each payment once, drops the oldest when full, and removes", () => {
    const tw = useTransactionWorkerStore();
    tw.addOutgoingInvoiceToChecker("q1");
    tw.addOutgoingInvoiceToChecker("q1", true);
    tw.addOutgoingTokenToChecker("q1");
    tw.addOutgoingTokenToChecker("");
    expect(tw.outgoingPayments.map((e) => `${e.type}:${e.id}`)).toEqual([
      "invoice:q1",
      "token:q1",
    ]);
    expect(tw.startTransactionWorker).toHaveBeenLastCalledWith(false);
    expect(tw.startTransactionWorker).toHaveBeenCalledWith(true);

    tw.removeOutgoingTokenFromChecker("q1");
    tw.removeOutgoingTokenFromChecker("missing");
    expect(tw.outgoingPayments.map((e) => e.type)).toEqual(["invoice"]);

    for (let i = 0; i < tw.maxLength + 2; i++)
      tw.addOutgoingTokenToChecker(`t${i}`);
    expect(tw.outgoingPayments).toHaveLength(tw.maxLength);
    expect(tw.outgoingPayments.some((e) => e.id === "q1")).toBe(false);
  });

  it("checks often at first, then backs off up to a cap", () => {
    const tw = useTransactionWorkerStore();
    const n = tw.keepIntervalConstantForNChecks;
    expect(tw.dueTime({ lastChecked: 1000, checkCount: n })).toBe(
      1000 + tw.checkInterval
    );
    expect(tw.dueTime({ lastChecked: 1000, checkCount: n + 1 })).toBe(
      1000 + Math.min(tw.checkInterval * 2, tw.maxInterval)
    );
    expect(tw.dueTime({ lastChecked: 1000, checkCount: n + 60 })).toBe(
      1000 + tw.maxInterval
    );
  });
});

describe("claiming quotes to mint", () => {
  it("lets only one job mint a quote and wakes waiters on release", async () => {
    const tw = useTransactionWorkerStore();
    expect(tw.claimMintQuotes(MINT, ["a", "b"])).toBe(true);
    expect(tw.claimMintQuotes(MINT, ["b", "c"])).toBe(false);
    expect(tw.mintQuoteIsClaimed(MINT, "c")).toBe(false);
    expect(tw.mintQuoteIsClaimed("https://other", "a")).toBe(false);

    await tw.waitForMintQuoteRelease(MINT, "c"); // not claimed: returns now
    let released = false;
    const waiting = tw
      .waitForMintQuoteRelease(MINT, "a")
      .then(() => (released = true));
    await Promise.resolve();
    expect(released).toBe(false);
    tw.releaseMintQuotes(MINT, ["a", "b"]);
    await waiting;
    expect(released).toBe(true);
    expect(tw.claimMintQuotes(MINT, ["b", "c"])).toBe(true);
  });
});

describe("a mint's batch answer", () => {
  it("must answer every quote, once, in order", () => {
    const tw = useTransactionWorkerStore();
    const ok = () =>
      tw.validateBatchQuoteResponses(
        ["a", "b"],
        [{ quote: "a" }, { quote: "b" }]
      );
    expect(ok).not.toThrow();
    const bad = (responses: any) => () =>
      tw.validateBatchQuoteResponses(["a", "b"], responses);
    expect(bad({})).toThrow("non-array");
    expect(bad([{ quote: "a" }])).toThrow("expected 2 responses, received 1");
    expect(bad([{ quote: "a" }, {}])).toThrow("index 1 is missing a quote ID");
    expect(bad([{ quote: "a" }, { quote: "a" }])).toThrow(
      "duplicate quote ID a"
    );
    expect(bad([{ quote: "b" }, { quote: "a" }])).toThrow(
      "quote mismatch at index 0"
    );
  });
});

describe("paid quotes locked to a key", () => {
  it("mints unlocked ones and ones we hold the key for, sets the rest aside", () => {
    const tw = useTransactionWorkerStore();
    const priv = bytesToHex(secp.utils.randomPrivateKey());
    const pub = bytesToHex(secp.getPublicKey(priv, true));
    const entry = (quote: string, privKey?: string, pubkey?: string) =>
      ({
        invoice: { quote, privKey },
        mintQuote: { quote, pubkey },
      } as any);
    const plain = entry("plain");
    const ours = entry("ours", priv, pub.toUpperCase());
    const ours2 = entry("ours2", priv, pub);
    const theirs = entry("theirs", "zz-not-a-key", "02" + "11".repeat(32));
    const { mintable, missingKey, signingKeys } = tw.partitionLockedPaidQuotes([
      plain,
      ours,
      ours2,
      theirs,
    ]);
    expect(mintable.map((e) => e.invoice.quote)).toEqual([
      "plain",
      "ours",
      "ours2",
    ]);
    expect(missingKey.map((e) => e.invoice.quote)).toEqual(["theirs"]);
    expect(signingKeys).toEqual([priv]);
  });
});
