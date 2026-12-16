// hashu.me: moving a saved mine to its new address.
//
// A mine that changes its domain keeps answering on the old one and lists
// both in its info (NUT-06 `urls`), the new one first: first listed =
// primary. Cashu wallets name a mint by its URL, so without help a wallet
// would keep the old address forever, or show the new one as a second,
// empty mine. This wallet moves a saved mine to the new address once it has
// checked, from the old address it already trusts:
//
//   - both hosts serve the same mine: same NUT-06 pubkey, same Nostr key,
//     the same keysets, and each lists the other in `urls`;
//   - the mine's own Nostr listing (NIP-87 kind 38172), signed by the Nostr
//     key in the saved mine's info, names the new address first and the
//     saved one after it.
//
// A domain that merely claims to be the mine can't pass: it doesn't hold
// the mine's Nostr key. The move itself rewrites every place the wallet
// stored the old URL (mint list, settings, history) on the next start,
// before any store reads them, so balances and history come along: the
// proofs belong to keysets, which don't change. Tokens and payment requests
// that still name the old address resolve to the new one.
import { verifyEvent } from "nostr-tools";
import { parseMintNostrContact } from "./mint-nostr";
import { isOnionUrl, nativeFetch, onionUrls } from "./mine-routes";

/** Moves already applied: old URL -> new URL. */
export const MINT_MOVES_KEY = "hashu.mintMoves";
/** Moves checked this session, applied on the next start. */
export const PENDING_MINT_MOVES_KEY = "hashu.mintMoves.pending";
/** Kind of the mine's NIP-87 listing. */
export const ANNOUNCE_KIND = 38172;

export type MintMove = { from: string; to: string };

type Contact = { method: string; info: string };
export type MoveInfo = {
  pubkey?: string;
  urls?: string[];
  contact?: Contact[];
};

/** A mint URL without surrounding space or trailing slashes. */
export function normalizeMintUrl(url: string | undefined | null): string {
  return (url || "").trim().replace(/\/+$/, "");
}

function isClearnetUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      (u.protocol === "https:" || u.protocol === "http:") &&
      !u.hostname.toLowerCase().endsWith(".onion")
    );
  } catch {
    return false;
  }
}

/** Clearnet URLs in the order given, normalized, without repeats. */
export function clearnetUrls(urls: unknown): string[] {
  const out: string[] = [];
  for (const u of Array.isArray(urls) ? urls : []) {
    if (typeof u !== "string") continue;
    const n = normalizeMintUrl(u);
    if (n && isClearnetUrl(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * The address a mine saved at `savedUrl` says it lives at now: the first
 * of its `urls` when that is another address and `savedUrl` is listed
 * after it. null: no move.
 */
export function proposedPrimary(
  savedUrl: string,
  info: MoveInfo | undefined | null
): string | null {
  const saved = normalizeMintUrl(savedUrl);
  const urls = clearnetUrls(info?.urls);
  const primary = urls[0];
  if (!primary || primary === saved || !urls.includes(saved)) return null;
  return primary;
}

function readJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Applied moves, old URL -> new URL. */
export function mintMoves(
  storage: Storage | null = safeStorage()
): Record<string, string> {
  if (!storage) return {};
  const m = readJson<Record<string, string>>(storage, MINT_MOVES_KEY, {});
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}

/**
 * Where a URL a token or payment request names lives now: the end of its
 * chain of applied moves, or the URL itself.
 */
export function resolveMintUrl(
  url: string,
  storage: Storage | null = safeStorage()
): string {
  const moves = mintMoves(storage);
  let cur = url;
  for (let hop = 0; hop < 8; hop++) {
    const next = moves[normalizeMintUrl(cur)];
    if (!next || next === cur) break;
    cur = next;
  }
  return cur;
}

/** Checked moves waiting for the next start. */
export function pendingMintMoves(
  storage: Storage | null = safeStorage()
): MintMove[] {
  if (!storage) return [];
  const list = readJson<MintMove[]>(storage, PENDING_MINT_MOVES_KEY, []);
  return Array.isArray(list) ? list : [];
}

/** Remember a checked move; it is applied on the next start. */
export function queueMintMove(
  move: MintMove,
  storage: Storage | null = safeStorage()
): boolean {
  if (!storage) return false;
  const pending = readJson<MintMove[]>(storage, PENDING_MINT_MOVES_KEY, []);
  const list = Array.isArray(pending) ? pending : [];
  if (list.some((m) => m.from === move.from && m.to === move.to)) return false;
  list.push(move);
  storage.setItem(PENDING_MINT_MOVES_KEY, JSON.stringify(list));
  return true;
}

function rewriteString(s: string, from: string, to: string): string | null {
  if (normalizeMintUrl(s) === from && /^\s*https?:/i.test(s)) return to;
  // Keys the wallet builds as `${url} ${unit}` or `${url}|${quote}`.
  for (const sep of [" ", "|"]) {
    if (s.startsWith(from + sep)) return to + s.slice(from.length);
  }
  return null;
}

/**
 * `value` with every string that is the URL `from` (or a key starting with
 * it) changed to `to`, in values and object keys alike. Returns the new
 * value and whether anything changed.
 */
export function rewriteMintUrl(
  value: any,
  from: string,
  to: string
): [any, boolean] {
  if (typeof value === "string") {
    const r = rewriteString(value, from, to);
    return r === null ? [value, false] : [r, true];
  }
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((v) => {
      const [n, c] = rewriteMintUrl(v, from, to);
      changed = changed || c;
      return n;
    });
    return [out, changed];
  }
  if (value && typeof value === "object") {
    let changed = false;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      const nk = rewriteString(k, from, to);
      const [nv, c] = rewriteMintUrl(v, from, to);
      if (nk !== null) changed = true;
      changed = changed || c;
      // A key both URLs already had: the new address's entry wins.
      const key = nk ?? k;
      if (nk !== null && key in value) continue;
      out[key] = nv;
    }
    return [out, changed];
  }
  return [value, false];
}

/** Keep the first stored mint per URL (the mint list after a move). */
function dedupeMints(list: any): any {
  if (!Array.isArray(list)) return list;
  const seen = new Set<string>();
  return list.filter((m) => {
    const url = normalizeMintUrl(m?.url);
    if (!url) return true;
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

const OWN_KEYS = new Set([MINT_MOVES_KEY, PENDING_MINT_MOVES_KEY]);

/** Rewrite the wallet's local storage for one move. Returns keys changed. */
export function applyMoveToStorage(storage: Storage, move: MintMove): string[] {
  const changed: string[] = [];
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && /^(cashu|hashu)\./.test(k) && !OWN_KEYS.has(k)) keys.push(k);
  }
  for (const key of keys) {
    const raw = storage.getItem(key);
    if (raw == null) continue;
    let parsed: any;
    let json = true;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
      json = false;
    }
    const [rewritten, c] = rewriteMintUrl(parsed, move.from, move.to);
    if (!c) continue;
    const next = key === "cashu.mints" ? dedupeMints(rewritten) : rewritten;
    storage.setItem(key, json ? JSON.stringify(next) : String(next));
    changed.push(key);
  }
  return changed;
}

/** Tables whose records name a mint by URL. */
export const MOVE_TABLES = [
  "paymentHistory",
  "ecashHistory",
  "mintQuotes",
  "meltQuotes",
];

type ModifiableDb = {
  table(name: string): {
    toCollection(): { modify(fn: (rec: any) => void): Promise<number> };
  };
};

/** Rewrite the wallet's database records for one move. */
export async function applyMoveToDb(
  db: ModifiableDb,
  move: MintMove
): Promise<void> {
  for (const name of MOVE_TABLES) {
    await db
      .table(name)
      .toCollection()
      .modify((rec: any) => {
        for (const [k, v] of Object.entries(rec)) {
          // The encoded token keeps naming the mint it was issued by.
          if (k === "token") continue;
          const [n, c] = rewriteMintUrl(v, move.from, move.to);
          if (c) rec[k] = n;
        }
      });
  }
}

/**
 * Apply every queued move: storage first, then the database, then record
 * it so tokens naming the old URL resolve. Runs at start, before any store
 * reads local storage. Returns the moves applied.
 */
export async function applyPendingMintMoves(
  storage: Storage,
  db: ModifiableDb
): Promise<MintMove[]> {
  const pending = readJson<MintMove[]>(storage, PENDING_MINT_MOVES_KEY, []);
  if (!Array.isArray(pending) || pending.length === 0) return [];
  const applied: MintMove[] = [];
  for (const m of pending) {
    const move = {
      from: normalizeMintUrl(m?.from),
      to: normalizeMintUrl(m?.to),
    };
    if (!move.from || !move.to || move.from === move.to) continue;
    applyMoveToStorage(storage, move);
    try {
      await applyMoveToDb(db, move);
    } catch (e) {
      console.warn("[mint-move] history not moved", e);
    }
    const moves = mintMoves(storage);
    moves[move.from] = move.to;
    storage.setItem(MINT_MOVES_KEY, JSON.stringify(moves));
    applied.push(move);
  }
  storage.removeItem(PENDING_MINT_MOVES_KEY);
  return applied;
}

/** Hex Nostr key of a mine's NUT-06 `nostr` contact, if any. */
export function nostrKey(info: MoveInfo | undefined | null): string | null {
  const c = (info?.contact || []).find((x) => x?.method === "nostr");
  return c ? parseMintNostrContact(c.info)?.pubkey || null : null;
}

async function getJson(fetcher: typeof fetch, url: string): Promise<any> {
  const res = await fetcher(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

function keysetIds(body: any): string[] {
  const list = Array.isArray(body?.keysets) ? body.keysets : [];
  return list
    .map((k: any) => k?.id)
    .filter((id: any) => typeof id === "string")
    .sort();
}

/** Whether `ev` is the mine's listing naming `primary` first, then `saved`. */
export function listingNamesMove(
  ev: any,
  author: string,
  mintPubkey: string,
  primary: string,
  saved: string
): boolean {
  if (!ev || ev.kind !== ANNOUNCE_KIND || ev.pubkey !== author) return false;
  let valid = false;
  try {
    // A fresh object: nostr-tools caches a verified flag on the event, and
    // a copy of a verified event would carry it over unchecked.
    const { id, pubkey, created_at, kind, tags, content, sig } = ev;
    valid = verifyEvent({ id, pubkey, created_at, kind, tags, content, sig });
  } catch {
    valid = false;
  }
  if (!valid) return false;
  const tags: string[][] = Array.isArray(ev.tags) ? ev.tags : [];
  const d = tags.find((t) => t[0] === "d")?.[1];
  if (d !== mintPubkey) return false;
  const us = clearnetUrls(tags.filter((t) => t[0] === "u").map((t) => t[1]));
  return us[0] === primary && us.includes(saved);
}

async function signedListing(
  fetcher: typeof fetch,
  hosts: string[]
): Promise<any[]> {
  const out: any[] = [];
  for (const host of hosts) {
    try {
      const idx = await getJson(
        fetcher,
        `${host}/v1/hashu/reliability?limit=0`
      );
      if (idx?.announcement?.event) out.push(idx.announcement.event);
    } catch {
      // Not a Hashu mine, or that host is down: try the next.
    }
  }
  return out;
}

/**
 * Check that the mine saved at `savedUrl` (with the info the wallet stored
 * for it before) has moved, and return its new address; null otherwise.
 * Never throws.
 */
export async function verifyMintMove(
  savedUrl: string,
  storedInfo: MoveInfo | undefined | null,
  fetcher: typeof fetch = fetch
): Promise<string | null> {
  try {
    const saved = normalizeMintUrl(savedUrl);
    const author = nostrKey(storedInfo);
    const mintPubkey = storedInfo?.pubkey;
    if (!saved || !author || !mintPubkey) return null;
    const oldInfo: MoveInfo = await getJson(fetcher, `${saved}/v1/info`);
    const primary = proposedPrimary(saved, oldInfo);
    if (!primary) return null;
    const newInfo: MoveInfo = await getJson(fetcher, `${primary}/v1/info`);
    for (const info of [oldInfo, newInfo]) {
      if (info?.pubkey !== mintPubkey || nostrKey(info) !== author) return null;
    }
    const newUrls = clearnetUrls(newInfo.urls);
    if (newUrls[0] !== primary || !newUrls.includes(saved)) return null;
    const [oldKs, newKs] = await Promise.all([
      getJson(fetcher, `${saved}/v1/keysets`).then(keysetIds),
      getJson(fetcher, `${primary}/v1/keysets`).then(keysetIds),
    ]);
    if (!oldKs.length || oldKs.join() !== newKs.join()) return null;
    const listings = await signedListing(fetcher, [saved, primary]);
    const ok = listings.some((ev) =>
      listingNamesMove(ev, author, mintPubkey, primary, saved)
    );
    return ok ? primary : null;
  } catch (e) {
    console.warn("[mint-move] check failed", e);
    return null;
  }
}

/**
 * A mine saved by its .onion address: the clearnet address it is known by,
 * or null. Tokens name the clearnet address, so the wallet keeps that as
 * the mine's identity and uses the onion only as a route to it
 * (src/js/mine-routes.ts). Checked both ways: the onion lists the clearnet
 * address first, and the clearnet address (vouched for by TLS) lists the
 * onion, with the same pubkey and keysets. Never throws.
 */
export async function verifyOnionAlias(
  onionUrl: string,
  fetcher: typeof fetch = fetch
): Promise<string | null> {
  // The routed fetch would send the clearnet check over the onion.
  if (fetcher === globalThis.fetch) fetcher = nativeFetch();
  const no = (why: string) => {
    console.warn(`[mint-move] ${onionUrl} not moved: ${why}`);
    return null;
  };
  try {
    const onion = normalizeMintUrl(onionUrl).toLowerCase();
    if (!isOnionUrl(onion)) return null;
    const host = new URL(onion).host;
    const onionInfo: MoveInfo = await getJson(fetcher, `${onion}/v1/info`);
    const primary = clearnetUrls(onionInfo?.urls)[0];
    if (!primary || !onionInfo?.pubkey) return no("onion lists no domain");
    const clearInfo: MoveInfo = await getJson(fetcher, `${primary}/v1/info`);
    if (clearInfo?.pubkey !== onionInfo.pubkey) {
      return no(`${primary} is another mine`);
    }
    // Scheme aside: the onion may have been typed as https.
    if (!onionUrls(clearInfo).some((u) => new URL(u).host === host)) {
      return no(`${primary} doesn't list this onion`);
    }
    const [onionKs, clearKs] = await Promise.all([
      getJson(fetcher, `${onion}/v1/keysets`).then(keysetIds),
      getJson(fetcher, `${primary}/v1/keysets`).then(keysetIds),
    ]);
    if (!onionKs.length || onionKs.join() !== clearKs.join()) {
      return no("keysets differ");
    }
    return primary;
  } catch (e) {
    return no(String((e as any)?.message ?? e));
  }
}

/**
 * A token being received when its mine turned out to be a saved onion
 * mine's domain: kept over the reload that moves the mine, then reopened.
 */
export const RECEIVE_AFTER_MOVE_KEY = "hashu.mintMoves.receive";

/** Thrown when adding a mine queued a move instead: reload to apply it. */
export class MineMovedError extends Error {
  constructor(public to: string) {
    super(`Mine moved to ${to}`);
    this.name = "MineMovedError";
  }
}

/** Page reload, swappable in tests. */
export const page = { reload: () => location.reload() };
