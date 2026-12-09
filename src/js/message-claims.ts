// hashu.me: remember which hashes a mine sent in chat were already claimed.
// Spent is final, so once the mine (NUT-07) or this wallet's own history says
// a payment was claimed, the chat shows "Already claimed" straight away on
// every later open, even offline, instead of a Receive button that fails.
// Unclaimed payments are asked about in one request per mine.
import { CheckStateEnum, Mint, hashToCurve } from "@cashu/cashu-ts";
import token from "src/js/token";

export type ClaimState = "checking" | "spent" | "unspent";

/** The payment in a chat token part: its mine and proof secrets. */
export type ChatPayment = { mint: string; secrets: string[] };

/**
 * Claimed payments, by their first proof secret. v2: the first list also
 * took in payments that only had a pending history row (received over
 * chat, then the receive failed), so they showed "Already claimed" for
 * good. It is dropped; payments are asked about again once.
 */
const STORE_KEY = "hashu.claimedPayments.v2";
const OLD_STORE_KEYS = ["hashu.claimedPayments"];
/** Payments remembered; the oldest are forgotten first. */
const KEEP = 2000;
/** Ys per NUT-07 request (cashu-ts default is 100). */
const CHUNK = 100;

// Plain localStorage, written on every change: it must be on disk
// before the app is closed, and is small (one secret per payment).
let remembered: string[] | null = null;
function load(): string[] {
  if (remembered) return remembered;
  try {
    for (const k of OLD_STORE_KEYS) localStorage.removeItem(k);
  } catch {
    // storage unavailable: nothing to drop
  }
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
    remembered = Array.isArray(v) ? v.filter((s) => typeof s === "string") : [];
  } catch {
    remembered = [];
  }
  return remembered;
}

/** Forget the in-memory copy (tests clear localStorage between cases). */
export function resetClaimsCache() {
  remembered = null;
}

/** The mine and proof secrets of an encoded token, if it decodes. */
export function paymentOf(encoded: string): ChatPayment | undefined {
  try {
    const meta = token.decodeMeta(encoded);
    const secrets = (meta?.proofs ?? [])
      .map((p) => p.secret)
      .filter((s): s is string => typeof s === "string" && s.length > 0);
    if (!meta?.mint || !secrets.length) return undefined;
    return { mint: meta.mint, secrets };
  } catch {
    return undefined;
  }
}

export function isRemembered(p: ChatPayment): boolean {
  return load().includes(p.secrets[0]);
}

export function remember(p: ChatPayment) {
  const list = load();
  if (list.includes(p.secrets[0])) return;
  list.push(p.secrets[0]);
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch (e) {
    // Storage full: still remembered until the app reloads.
    console.warn("[mint-messages] could not save claimed hashes", e);
  }
}

/** Proof state Y (hash_to_curve of the secret), as NUT-07 asks for. */
export function proofY(secret: string): string {
  return hashToCurve(new TextEncoder().encode(secret)).toHex(true);
}

const normalizeMint = (u: string) => u.trim().replace(/\/+$/, "");

/**
 * Ask each mine, in one request per mine, whether every proof of each
 * payment is spent. A payment whose mine can't be reached is left out, so
 * the caller can say "unknown" and keep its Receive button.
 */
export async function checkPayments(
  payments: ChatPayment[],
  makeMint: (url: string) => { check: Mint["check"] } = (url) => new Mint(url)
): Promise<Map<ChatPayment, "spent" | "unspent">> {
  const out = new Map<ChatPayment, "spent" | "unspent">();
  const byMint = new Map<string, ChatPayment[]>();
  for (const p of payments) {
    const url = normalizeMint(p.mint);
    byMint.set(url, [...(byMint.get(url) ?? []), p]);
  }
  for (const [url, list] of byMint) {
    const ys = Array.from(new Set(list.flatMap((p) => p.secrets.map(proofY))));
    const states = new Map<string, string>();
    try {
      const mint = makeMint(url);
      for (let i = 0; i < ys.length; i += CHUNK) {
        const { states: got } = await mint.check({
          Ys: ys.slice(i, i + CHUNK),
        });
        for (const s of got ?? []) states.set(s.Y, s.state);
      }
    } catch (e) {
      console.warn("[mint-messages] could not check claimed hashes", url, e);
      continue;
    }
    for (const p of list) {
      const spent = p.secrets.every(
        (s) => states.get(proofY(s)) === CheckStateEnum.SPENT
      );
      out.set(p, spent ? "spent" : "unspent");
      if (spent) remember(p);
    }
  }
  return out;
}
