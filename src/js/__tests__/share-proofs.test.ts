import { describe, expect, it } from "vitest";
import { bytesToHex } from "@noble/hashes/utils";
import {
  checkShare,
  compactToTarget,
  difficultyOf,
  difficultyTih,
  expectedFindMs,
  poolFlightMs,
  headerHashValue,
  leafHash,
  merkleRoot,
  merkleRootHex,
  parseSharesPage,
  sharesUrl,
  workForTarget,
  workTih,
  HASHES_PER_TIH,
  type MinedShare,
} from "src/js/share-proofs";
import { hexToBytes } from "@noble/hashes/utils";

/** The genesis block header: a real share at difficulty 1. */
export const GENESIS =
  "0100000000000000000000000000000000000000000000000000000000000000" +
  "000000003ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa" +
  "4b1e5e4a29ab5f49ffff001d1dac2b7c";

const share = (seq: number, over: Partial<MinedShare> = {}): MinedShare => ({
  seq,
  header: GENESIS,
  target_bits: 0x1d00ffff,
  ntime: 1231006505,
  ...over,
});

describe("share proofs", () => {
  it("decodes compact targets", () => {
    expect(compactToTarget(0x1d00ffff)).toBe(0xffffn << 208n);
    expect(compactToTarget(0x03123456)).toBe(0x123456n);
    expect(compactToTarget(0x02123456)).toBe(0x1234n);
    expect(compactToTarget(0x01123456)).toBe(0x12n);
  });

  it("hashes headers the way miners compare them", () => {
    const h = headerHashValue(hexToBytes(GENESIS));
    expect(h.toString(16).padStart(64, "0")).toBe(
      "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f"
    );
    expect(difficultyOf(h)).toBeGreaterThan(2500);
    expect(difficultyOf(0n)).toBe(Infinity);
  });

  it("turns a difficulty into its expected work in TiH", () => {
    expect(difficultyTih(256)).toBe(1);
    expect(difficultyTih(16_800_000)).toBe(65_625);
    expect(difficultyTih(5000)).toBeCloseTo(19.53);
    expect(difficultyTih(0)).toBe(0);
    expect(difficultyTih(-1)).toBe(0);
    expect(difficultyTih(Infinity)).toBe(0);
  });

  it("credits difficulty 1 with about 2^32 hashes", () => {
    const w = workForTarget(compactToTarget(0x1d00ffff));
    expect(Number(w) / 2 ** 32).toBeCloseTo(1, 4);
    expect(workTih(HASHES_PER_TIH * 3n + HASHES_PER_TIH / 2n)).toBe(3.5);
  });

  it("matches the mine's leaf hash and root (shared vector)", () => {
    // Same vector as hashu-core share.rs `wallet_test_vector`.
    expect(bytesToHex(leafHash(share(0)))).toBe(
      "8d501e7dfa444aa3e9cad6eeb888461ae3667024c317fdbf142b109328bd4d4e"
    );
    const leaves = [0, 1, 2].map((i) => leafHash(share(i)));
    expect(merkleRootHex(leaves)).toBe(
      "07003fa6155047e8d0b6122668a54804d13589bebb2db4040d1e73609760ffc1"
    );
    expect(merkleRoot([])).toBeNull();
    expect(merkleRootHex([])).toBeNull();
    expect(merkleRoot([leaves[0]])).toBe(leaves[0]);
  });

  it("checks shares", () => {
    const ok = checkShare(share(0));
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.hash < compactToTarget(0x1d00ffff)).toBe(true);
    // A harder target than the header reaches.
    expect(checkShare(share(0, { target_bits: 0x1a00ffff }))).toEqual({
      ok: false,
      reason: "above_target",
    });
    expect(checkShare(share(0, { header: "00" }))).toEqual({
      ok: false,
      reason: "bad_header",
    });
    expect(checkShare(share(0, { header: undefined as any }))).toEqual({
      ok: false,
      reason: "bad_header",
    });
  });

  it("parses pages, refusing malformed ones", () => {
    const page = {
      id: "ab",
      from: 0,
      next: 1,
      leaf_count: 1,
      more: false,
      root: "AB",
      shares: [share(0)],
    };
    expect(parseSharesPage(page)).toEqual({ ...page, root: "ab" });
    expect(
      parseSharesPage({ ...page, next: undefined, id: undefined })
    ).toEqual({ ...page, id: "", root: "ab" });
    expect(parseSharesPage({ ...page, root: null })?.root).toBeNull();
    expect(parseSharesPage(null)).toBeNull();
    expect(parseSharesPage({ ...page, shares: "x" })).toBeNull();
    expect(parseSharesPage({ ...page, leaf_count: -1 })).toBeNull();
    expect(parseSharesPage({ ...page, shares: [{ seq: 0 }] })).toBeNull();
  });

  it("keeps when a share was sent and its rig's rate, when the mine says", () => {
    const p = parseSharesPage({
      from: 0,
      leaf_count: 3,
      shares: [
        share(0, { sent_ms: 5, rig_hashrate_hs: 7e12 }),
        share(1, { sent_ms: -5, rig_hashrate_hs: 0 }),
        share(2),
      ],
    });
    expect(p?.shares.map((s) => [s.sent_ms, s.rig_hashrate_hs])).toEqual([
      [5, 7e12],
      [null, null],
      [null, null],
    ]);
  });

  it("expects a share's find time from its difficulty and the rig's rate", () => {
    // Difficulty 1 is about 2^32 hashes: 2^32 H/s finds one a second.
    expect(expectedFindMs(0x1d00ffff, 2 ** 32)).toBeCloseTo(1000, 0);
    // Difficulty 65,536 at 7 TH/s: about 40 s.
    const d65536 = 0x1b00ffff;
    expect(expectedFindMs(d65536, 7e12)! / 1000).toBeCloseTo(40.2, 1);
    expect(expectedFindMs(d65536, null)).toBeNull();
    expect(expectedFindMs(d65536, 0)).toBeNull();
    expect(expectedFindMs(d65536, Infinity)).toBeNull();
  });

  it("flies a share for 225 ms × log2(1 + round trip / 64 ms)", () => {
    const T = 1_700_000_000_000;
    const fly = (rtt: number) => poolFlightMs(T, T + rtt)!;
    expect(fly(64)).toBeCloseTo(225, 6);
    expect(fly(147)).toBeCloseTo(387, 0);
    expect(fly(215)).toBeCloseTo(478, 0);
    expect(fly(527)).toBeCloseTo(721.6, 1);
    expect(fly(0)).toBe(0);
    // A clock step that puts credit before send counts as no wait.
    expect(poolFlightMs(T + 5, T)).toBe(0);
    expect(poolFlightMs(null, T)).toBeNull();
    expect(poolFlightMs(T, undefined)).toBeNull();
    expect(poolFlightMs(NaN, T)).toBeNull();
    expect(poolFlightMs(T, Infinity)).toBeNull();
  });

  it("builds the shares URL next to the progress URL", () => {
    expect(sharesUrl("https://m/checkout/api/redemption/ab/", 5)).toBe(
      "https://m/checkout/api/redemption/ab/shares?from=5"
    );
  });
});
