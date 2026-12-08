/**
 * Shares a mine sends to the wallet that redeemed: checking them, and the
 * share tree root they add up to.
 *
 * The mine serves `GET {progressUrl}/shares?from=n` (hashu
 * `checkout.rs`): each share is the 80-byte block header the rig hashed,
 * the compact share target it was credited against, its ntime and its
 * seq. Leaf and tree rules are the mine's (`hashu-core/src/share.rs`):
 *
 * - leaf = SHA256(u32_be(len(header)) || header || u32_be(target_bits) ||
 *   u32_be(ntime) || u64_be(seq))
 * - inner node = SHA256(left || right), RFC 6962 split (largest power of
 *   two below n on the left), odd nodes promoted.
 *
 * Pure: no network, no storage.
 */
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

/** One share as the mine serves it. */
export type MinedShare = {
  seq: number;
  /** 80-byte block header, hex. */
  header: string;
  /** Compact (nBits-style) share target. */
  target_bits: number;
  ntime: number;
  /** When the mine credited it, ms since the epoch (null on shares the
   * mine journaled before it kept this). Not part of the leaf. */
  credited_ms?: number | null;
  /** The redemption's delivered TiH right after it (null as above). Not
   * part of the leaf. */
  filled_tih?: number | null;
  /** When the rig sent it to the mine, ms since the epoch (null on older
   * mines). Not part of the leaf. */
  sent_ms?: number | null;
  /** Its rig's hashrate when it was credited (the mine's 5-minute
   * average), H/s; null while the mine doesn't know it yet, or on older
   * mines. Not part of the leaf. */
  rig_hashrate_hs?: number | null;
};

/** A share the pool refused (`GET .../shares/rejected`): never credited,
 * in no tree. */
export type RejectedShare = {
  seq: number;
  /** 80-byte header, hex; null when the mine couldn't rebuild it. */
  header: string | null;
  target_bits: number;
  ntime: number;
  at_ms: number;
  reason: string | null;
};

/** One page of `GET .../shares/rejected`. */
export type RejectedPage = {
  from: number;
  next: number;
  count: number;
  more: boolean;
  shares: RejectedShare[];
};

/** One page of `GET .../shares`. */
export type SharesPage = {
  id: string;
  from: number;
  next: number;
  leaf_count: number;
  more: boolean;
  /** Hex root of the whole tree at `leaf_count` leaves; null when empty. */
  root: string | null;
  shares: MinedShare[];
};

const TWO_256 = 1n << 256n;
/** Hashes in one TiH (2^40). */
export const HASHES_PER_TIH = 1n << 40n;
/** Bitcoin difficulty 1 target. */
const DIFF1_TARGET = 0xffffn << 208n;

/** The 256-bit target a compact encoding stands for. */
export function compactToTarget(bits: number): bigint {
  const exponent = bits >>> 24;
  const mantissa = BigInt(bits & 0x007fffff);
  return exponent <= 3
    ? mantissa >> BigInt(8 * (3 - exponent))
    : mantissa << BigInt(8 * (exponent - 3));
}

/** A header's double SHA-256, as the number miners compare to targets
 * (the digest read little-endian). */
export function headerHashValue(header: Uint8Array): bigint {
  const digest = sha256(sha256(header));
  let v = 0n;
  for (let i = digest.length - 1; i >= 0; i--)
    v = (v << 8n) | BigInt(digest[i]);
  return v;
}

/** Expected hashes behind one share at `target`: 2^256 / (target + 1). */
export function workForTarget(target: bigint): bigint {
  return TWO_256 / (target + 1n);
}

/**
 * How long a rig hashing at `hashrateHs` is expected to take to find one
 * share at compact target `targetBits` (difficulty × 2^32 / rate), in ms;
 * null without a usable rate.
 */
export function expectedFindMs(
  targetBits: number,
  hashrateHs: number | null | undefined
): number | null {
  if (typeof hashrateHs !== "number" || !(hashrateHs > 0)) return null;
  if (!Number.isFinite(hashrateHs)) return null;
  const work = Number(workForTarget(compactToTarget(targetBits)));
  return (work / hashrateHs) * 1000;
}

/** Flight time for a share whose pool round trip took
 * {@link FLIGHT_RTT_REF_MS}, ms. */
export const FLIGHT_BASE_MS = 225;
/** Round trip that flies in {@link FLIGHT_BASE_MS} (about Braiins'
 * median), ms. */
export const FLIGHT_RTT_REF_MS = 64;

/**
 * How long a share flies across the bar, from how long the pool took to
 * accept it: the mine's credit time minus when it sent the share on
 * (`credited_ms - sent_ms`, one round trip to the pool). Log scaled,
 * T = 225 ms × log2(1 + RTT / 64 ms), so slower pools fly slower while a
 * stalled reply doesn't crawl. Null when the mine didn't say when it sent
 * the share (shares journaled before it kept this).
 */
export function poolFlightMs(
  sentMs: number | null | undefined,
  creditedMs: number | null | undefined
): number | null {
  if (typeof sentMs !== "number" || typeof creditedMs !== "number") return null;
  if (!Number.isFinite(sentMs) || !Number.isFinite(creditedMs)) return null;
  const rtt = Math.max(0, creditedMs - sentMs);
  return FLIGHT_BASE_MS * Math.log2(1 + rtt / FLIGHT_RTT_REF_MS);
}

/**
 * Expected work behind one share at difficulty `d`, in TiH: a
 * difficulty-1 share takes 2^32 hashes on average, so d × 2^32 hashes =
 * d / 256 TiH. 0 for no difficulty.
 */
export function difficultyTih(d: number): number {
  if (!Number.isFinite(d) || d <= 0) return 0;
  return d / 256;
}

/** Difficulty a hash value reaches (difficulty 1 = 0xffff·2^208). */
export function difficultyOf(hash: bigint): number {
  if (hash <= 0n) return Infinity;
  // Scale down so the division keeps precision as a float.
  return Number((DIFF1_TARGET * 1_000_000n) / hash) / 1_000_000;
}

function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, false);
  return b;
}

function u64be(n: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), false);
  return b;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** The share's leaf hash, exactly as the mine computes it. */
export function leafHash(s: MinedShare): Uint8Array {
  const header = hexToBytes(s.header);
  return sha256(
    concat([
      u32be(header.length),
      header,
      u32be(s.target_bits),
      u32be(s.ntime),
      u64be(s.seq),
    ])
  );
}

/** RFC 6962 root over leaf hashes; null for no leaves. */
export function merkleRoot(leaves: Uint8Array[]): Uint8Array | null {
  if (leaves.length === 0) return null;
  const hash = (lo: number, hi: number): Uint8Array => {
    const n = hi - lo;
    if (n === 1) return leaves[lo];
    let k = 1;
    while (k * 2 < n) k *= 2;
    return sha256(concat([hash(lo, lo + k), hash(lo + k, hi)]));
  };
  return hash(0, leaves.length);
}

export function merkleRootHex(leaves: Uint8Array[]): string | null {
  const r = merkleRoot(leaves);
  return r ? bytesToHex(r) : null;
}

export type ShareCheck =
  | { ok: true; hash: bigint; work: bigint }
  | { ok: false; reason: "bad_header" | "above_target" };

/** Whether a share is real work: an 80-byte header whose hash meets the
 * target it was credited against. */
export function checkShare(s: MinedShare): ShareCheck {
  if (!/^[0-9a-fA-F]{160}$/.test(s.header ?? "")) {
    return { ok: false, reason: "bad_header" };
  }
  const target = compactToTarget(s.target_bits);
  const hash = headerHashValue(hexToBytes(s.header));
  if (hash > target) return { ok: false, reason: "above_target" };
  return { ok: true, hash, work: workForTarget(target) };
}

/** A page's shares, cleaned up; anything malformed is dropped. */
export function parseSharesPage(v: any): SharesPage | null {
  if (!v || typeof v !== "object" || !Array.isArray(v.shares)) return null;
  const num = (x: unknown) =>
    typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  if (!num(v.leaf_count) || !num(v.from)) return null;
  const shares = v.shares.filter(
    (s: any) =>
      s &&
      num(s.seq) &&
      num(s.target_bits) &&
      num(s.ntime) &&
      typeof s.header === "string"
  );
  if (shares.length !== v.shares.length) return null;
  for (const s of shares) {
    s.credited_ms = num(s.credited_ms) ? s.credited_ms : null;
    s.filled_tih =
      typeof s.filled_tih === "number" && s.filled_tih >= 0
        ? s.filled_tih
        : null;
    s.sent_ms = num(s.sent_ms) ? s.sent_ms : null;
    s.rig_hashrate_hs =
      typeof s.rig_hashrate_hs === "number" && s.rig_hashrate_hs > 0
        ? s.rig_hashrate_hs
        : null;
  }
  return {
    id: String(v.id ?? ""),
    from: v.from,
    next: num(v.next) ? v.next : v.from + shares.length,
    leaf_count: v.leaf_count,
    more: v.more === true,
    root: typeof v.root === "string" ? v.root.toLowerCase() : null,
    shares,
  };
}

/** A rejected-shares page, cleaned up; null if malformed. */
export function parseRejectedPage(v: any): RejectedPage | null {
  if (!v || typeof v !== "object" || !Array.isArray(v.shares)) return null;
  const num = (x: unknown): x is number =>
    typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  if (!num(v.count) || !num(v.from)) return null;
  const shares: RejectedShare[] = [];
  for (const s of v.shares) {
    const r = parseRejectedShare(s);
    if (!r) return null;
    shares.push(r);
  }
  return {
    from: v.from,
    next: num(v.next) ? v.next : v.from + shares.length,
    count: v.count,
    more: v.more === true,
    shares,
  };
}

/** One rejected share, cleaned up; null if malformed. */
export function parseRejectedShare(s: any): RejectedShare | null {
  const num = (x: unknown): x is number =>
    typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  if (!s || !num(s.seq) || !num(s.target_bits) || !num(s.ntime)) return null;
  return {
    seq: s.seq,
    header:
      typeof s.header === "string" && /^[0-9a-fA-F]{160}$/.test(s.header)
        ? s.header.toLowerCase()
        : null,
    target_bits: s.target_bits,
    ntime: s.ntime,
    at_ms: num(s.at_ms) ? s.at_ms : 0,
    reason: typeof s.reason === "string" ? s.reason : null,
  };
}

/** `GET` target for a redemption's rejected shares. */
export function rejectedUrl(progressUrl: string, from: number): string {
  return `${progressUrl.replace(/\/+$/, "")}/shares/rejected?from=${from}`;
}

/** Work in TiH, as a float for display. */
export function workTih(hashes: bigint): number {
  const whole = hashes / HASHES_PER_TIH;
  const frac = hashes % HASHES_PER_TIH;
  return Number(whole) + Number(frac) / Number(HASHES_PER_TIH);
}

/** `GET` target for a redemption's shares, next to its progress URL. */
export function sharesUrl(progressUrl: string, from: number): string {
  return `${progressUrl.replace(/\/+$/, "")}/shares?from=${from}`;
}
