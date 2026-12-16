/**
 * Nostr profile names (kind 0) for the people a mine talks to, looked up
 * on the mine's own relays plus a few big ones, and kept for the session.
 */
import { SimplePool, nip19 } from "nostr-tools";

/** Relays most profiles reach, added to the mine's own. */
export const PROFILE_RELAYS = [
  "wss://purplepag.es",
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.primal.net",
];

const MAX_WAIT_MS = 4000;

/** Name by hex pubkey; "" once looked up and none found. */
const names = new Map<string, string>();
const pending = new Set<string>();

/** Hex pubkey of a hex key or npub, or "" for anything else. */
export function toHex(peer: string): string {
  const v = (peer || "").trim();
  if (/^[0-9a-f]{64}$/i.test(v)) return v.toLowerCase();
  try {
    const d = nip19.decode(v);
    return d.type === "npub" ? (d.data as string) : "";
  } catch {
    return "";
  }
}

/** The name to show from a kind 0 event's content. */
export function nameOf(content: string): string {
  try {
    const p = JSON.parse(content);
    return String(p?.display_name || p?.displayName || p?.name || "").trim();
  } catch {
    return "";
  }
}

/** A known name for `peer` (hex or npub), or "". */
export function profileName(peer: string): string {
  return names.get(toHex(peer)) || "";
}

/**
 * Look up names for `peers` not seen yet; resolves with how many were
 * found. Newest kind 0 per author wins.
 */
export async function loadProfiles(
  peers: string[],
  relays: string[] = [],
  pool: Pick<SimplePool, "querySync" | "close"> = new SimplePool()
): Promise<number> {
  const authors = [
    ...new Set(peers.map(toHex).filter((h) => h && !names.has(h))),
  ].filter((h) => !pending.has(h));
  if (!authors.length) return 0;
  authors.forEach((h) => pending.add(h));
  const urls = [...new Set([...relays, ...PROFILE_RELAYS])];
  let found = 0;
  try {
    const events = await pool.querySync(
      urls,
      { kinds: [0], authors },
      { maxWait: MAX_WAIT_MS }
    );
    const newest = new Map<string, { at: number; name: string }>();
    for (const e of events) {
      const name = nameOf(e.content);
      const had = newest.get(e.pubkey);
      if (name && (!had || e.created_at > had.at)) {
        newest.set(e.pubkey, { at: e.created_at, name });
      }
    }
    for (const h of authors) {
      const n = newest.get(h)?.name || "";
      if (n) found++;
      names.set(h, n);
    }
  } catch {
    // Relays down: try again next time.
  } finally {
    authors.forEach((h) => pending.delete(h));
    try {
      pool.close(urls);
    } catch {
      /* already closed */
    }
  }
  return found;
}

/** Forget every name (tests). */
export function clearProfiles() {
  names.clear();
  pending.clear();
}
