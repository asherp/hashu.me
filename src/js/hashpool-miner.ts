/**
 * Mining into a Hashpool mint from this wallet (see hashpool.ts).
 *
 * The pool credits shares to a key, not an account: the stratum username
 * is `<pubkey>.<worker>`. The mint keeps a quote per accepted share,
 * locked (NUT-20) to that key; the wallet finds its quotes with a signed
 * lookup and mints them with NUT-04 method `ehash`. Once an epoch's payout
 * lands, its shares swap for msat at the same mint.
 *
 * The key is derived from the wallet's seed words exactly as the Hashpool
 * wallet derives it, so the same twelve words find the same shares in
 * either wallet:
 *
 *   seed  = BIP-39 seed of the words (no passphrase)
 *   root  = HMAC-SHA512(seed, "hashpool/locking-key/v1\n" + mint URL)
 *   priv  = BIP-32 m/0 of root (m/n after n key rotations)
 *   pub   = "02" + x-only public key
 *
 * Checked against mint.hashpool.dev on 2026-11-30: a lookup signed this
 * way is accepted, a bad signature is refused (code 20008).
 */
import { mnemonicToSeedSync } from "@scure/bip39";
import { HDKey } from "@scure/bip32";
import { hmac } from "@noble/hashes/hmac";
import { sha512 } from "@noble/hashes/sha512";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { schnorr } from "@noble/curves/secp256k1";
import { HASHPOOL_MINT_METHOD, type HashpoolEpoch } from "src/js/hashpool";

const KEY_TAG = "hashpool/locking-key/v1\n";
const LOOKUP_TAG = "Cashu_MintQuoteLookup_v1";

/** The pool's stratum port when a mine doesn't say otherwise. */
export const DEFAULT_STRATUM_PORT = 34256;

/** Worker suffix after the key in the stratum username. */
export const DEFAULT_WORKER = "hashu";

export type MinerKey = { privHex: string; pubHex: string };

/**
 * A mint URL as the key derivation hashes it: origin without a trailing
 * dot, path with unreserved %-escapes decoded, no trailing slash.
 */
export function normalizeMintUrl(url: string): string {
  const u = new URL(url.trim());
  const origin = u.origin.replace(/\.(?=(:\d+)?$)/, "");
  const path = u.pathname.replace(/%([0-9a-fA-F]{2})/g, (m, hex) => {
    const c = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(c) ? c : "%" + hex.toUpperCase();
  });
  return (origin + path).replace(/\/+$/, "");
}

/** Highest key index the wallet will derive (BIP-32 non-hardened range). */
export const MAX_KEY_INDEX = 2 ** 31 - 1;

/**
 * The wallet's mining key at a Hashpool mint: child `m/<index>` of the
 * per-mint root. Index 0 is the key Hashpool's own wallet uses; later
 * indexes are fresh keys after "New mining key" (Hashpool leaves them
 * free for rotation; its wallet doesn't rotate yet).
 */
export function deriveMinerKey(
  mnemonic: string,
  mintUrl: string,
  index = 0
): MinerKey {
  if (!Number.isInteger(index) || index < 0 || index > MAX_KEY_INDEX) {
    throw new Error(`bad mining key index ${index}`);
  }
  const seed = mnemonicToSeedSync(mnemonic.trim().toLowerCase());
  const root = hmac(
    sha512,
    seed,
    new TextEncoder().encode(KEY_TAG + normalizeMintUrl(mintUrl))
  );
  const priv = HDKey.fromMasterSeed(root).derive(`m/${index}`).privateKey;
  if (!priv) throw new Error("no mining key");
  return {
    privHex: bytesToHex(priv),
    pubHex: "02" + bytesToHex(schnorr.getPublicKey(priv)),
  };
}

/** What goes in the miner's stratum username field. */
export function stratumUser(pubHex: string, worker = DEFAULT_WORKER): string {
  const w = (worker || DEFAULT_WORKER).replace(/[^A-Za-z0-9_-]/g, "");
  return `${pubHex}.${w || DEFAULT_WORKER}`;
}

/**
 * Where to point a miner for a Hashpool mine: `stratum.<domain>` for a
 * mine at `mint.<domain>`, on the pool's usual port.
 */
export function defaultStratum(mintUrl: string): {
  host: string;
  port: number;
} {
  const host = new URL(mintUrl).hostname.replace(/^mint\./, "");
  return { host: `stratum.${host}`, port: DEFAULT_STRATUM_PORT };
}

/** Signature proving the lookup comes from the key's owner. */
export function lookupSignature(key: MinerKey, mintPubkey: string): string {
  const msg = new TextEncoder().encode(LOOKUP_TAG + mintPubkey + key.pubHex);
  return bytesToHex(schnorr.sign(sha256(msg), key.privHex));
}

/** A share quote as the lookup lists it. */
export type ShareQuote = {
  quote: string;
  unit: string;
  method?: string;
  state?: string;
  amount?: number;
  amount_paid?: number;
  amount_issued?: number;
};

/** Shares a quote still has to mint (0 when issued or not yet credited). */
export function mintableAmount(q: ShareQuote): number {
  if (q.state !== undefined) {
    return q.state === "PAID" ? Number(q.amount ?? 0) : 0;
  }
  return Math.max(Number(q.amount_paid ?? 0) - Number(q.amount_issued ?? 0), 0);
}

function isShareQuote(q: any): q is ShareQuote {
  return (
    typeof q?.quote === "string" &&
    typeof q?.unit === "string" &&
    q.unit.startsWith("hash_") &&
    (q.method === undefined || q.method === HASHPOOL_MINT_METHOD)
  );
}

const PAGE = 100;
const MAX_PAGES = 20;

/** The key's quotes that still have shares to mint, oldest first. */
export async function fetchMintableQuotes(
  mintUrl: string,
  key: MinerKey,
  mintPubkey: string,
  fetcher: typeof fetch = fetch
): Promise<ShareQuote[]> {
  const url = `${mintUrl.replace(/\/+$/, "")}/v1/mint/quote/pubkey`;
  const signature = lookupSignature(key, mintPubkey);
  const out: ShareQuote[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body: Record<string, unknown> = {
      pubkeys: [key.pubHex],
      pubkey_signatures: [signature],
      lookup_version: 2,
      limit: PAGE,
      only_mintable: true,
      method: HASHPOOL_MINT_METHOD,
    };
    if (after) body.after = after;
    const res = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        `mint lookup failed: ${data?.detail ?? `HTTP ${res.status}`}`
      );
    }
    if (!Array.isArray(data.quotes)) throw new Error("mint lookup: no quotes");
    const quotes: any[] = data.quotes;
    // A mint that ignores the cursor would repeat the first page.
    if (quotes.length && seen.has(quotes[0]?.quote)) break;
    for (const q of quotes) {
      if (typeof q?.quote === "string") seen.add(q.quote);
      if (isShareQuote(q) && mintableAmount(q) > 0) out.push(q);
    }
    const limit =
      Number.isSafeInteger(data.page_limit) && data.page_limit > 0
        ? data.page_limit
        : PAGE;
    if (quotes.length < limit) break;
    after = quotes[quotes.length - 1]?.quote;
    if (!after) break;
  }
  return out;
}

/**
 * msat the mint pays for `amount` more shares of a paid epoch: the
 * epoch's pot shared pro rata, minus what earlier swaps already took, so
 * rounding never lets the pot run over. The mint refuses any other
 * output total.
 */
export function payoutMsat(epoch: HashpoolEpoch, amount: number): number {
  const issued = BigInt(epoch.issued_total ?? 0);
  if (issued === 0n) return 0;
  const spent = BigInt(epoch.spent_total ?? 0);
  const pot = BigInt(epoch.pot_sats ?? 0);
  const paid = BigInt(epoch.paid_msat ?? 0);
  const due = ((spent + BigInt(amount)) * pot * 1000n) / issued - paid;
  return due > 0n ? Number(due) : 0;
}

/**
 * The epoch's counters when a swap lost a race (code 11020): from the
 * error body's fields, else its detail text.
 */
export function movedCounters(
  body: any
): { spent_total: number; paid_msat: number } | null {
  const spent = String(body?.spent_total ?? "");
  const paid = String(body?.paid_sats ?? body?.paid_msat ?? "");
  if (/^\d+$/.test(spent) && /^\d+$/.test(paid)) {
    return { spent_total: Number(spent), paid_msat: Number(paid) };
  }
  const m = /spent_total\s+(\d+),\s*paid_sats\s+(\d+)/.exec(
    String(body?.detail ?? "")
  );
  return m ? { spent_total: Number(m[1]), paid_msat: Number(m[2]) } : null;
}

/** Pool choice id for redeeming to a Hashpool mine in this wallet. */
export function hashpoolPoolId(mintUrl: string): string {
  return `hashpool:${mintUrl}`;
}

/** Picker labels for Hashpool mines: just the name, with each one's
 * stratum address added only when there is more than one. */
export function hashpoolOptionLabels(
  name: string,
  stratums: string[]
): string[] {
  return stratums.map((s) => (stratums.length > 1 ? `${name} · ${s}` : name));
}

/** The Hashpool mine a pool choice id names, else "". */
export function hashpoolMintFromPoolId(poolId: string | undefined): string {
  return poolId?.startsWith("hashpool:")
    ? poolId.slice("hashpool:".length)
    : "";
}

/** Ehash per Hashpool day (unit) that one key earned. */
export type KeyEarned = Record<string, number>;

/** Shares a listed quote earned the key (issued or still to mint). */
function earnedAmount(q: ShareQuote): number {
  if (q.state !== undefined) {
    return q.state === "PAID" || q.state === "ISSUED"
      ? Number(q.amount ?? 0)
      : 0;
  }
  return Number(q.amount_paid ?? 0);
}

/**
 * Everything `key` ever earned at the mine, per day, issued quotes
 * included: the mint's per-day summary when it has one, else its whole
 * quote history summed. Each figure is the mint's own count.
 */
export async function fetchKeyEarned(
  mintUrl: string,
  key: MinerKey,
  mintPubkey: string,
  fetcher: typeof fetch = fetch
): Promise<KeyEarned> {
  const url = `${mintUrl.replace(/\/+$/, "")}/v1/mint/quote/pubkey`;
  const base = {
    pubkeys: [key.pubHex],
    pubkey_signatures: [lookupSignature(key, mintPubkey)],
    lookup_version: 2,
    method: HASHPOOL_MINT_METHOD,
  };
  const post = async (body: Record<string, unknown>) => {
    const res = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...base, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        `mint lookup failed: ${data?.detail ?? `HTTP ${res.status}`}`
      );
    }
    return data;
  };
  const out: KeyEarned = {};
  const first = await post({ limit: 1, summary: true });
  if (Array.isArray(first.summary)) {
    for (const r of first.summary) {
      const n = Number(r?.amount_issued ?? 0) + Number(r?.amount_unissued ?? 0);
      if (typeof r?.unit === "string" && r.unit.startsWith("hash_") && n > 0)
        out[r.unit] = (out[r.unit] ?? 0) + n;
    }
    return out;
  }
  const seen = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await post({
      limit: PAGE,
      include_history: true,
      ...(after ? { after } : {}),
    });
    if (!Array.isArray(data.quotes)) throw new Error("mint lookup: no quotes");
    const quotes: any[] = data.quotes;
    if (quotes.length && seen.has(quotes[0]?.quote)) break;
    for (const q of quotes) {
      if (typeof q?.quote === "string") seen.add(q.quote);
      const n = isShareQuote(q) ? earnedAmount(q) : 0;
      if (n > 0) out[q.unit] = (out[q.unit] ?? 0) + n;
    }
    const limit =
      Number.isSafeInteger(data.page_limit) && data.page_limit > 0
        ? data.page_limit
        : PAGE;
    if (quotes.length < limit) break;
    after = quotes[quotes.length - 1]?.quote;
    if (!after) break;
  }
  return out;
}
