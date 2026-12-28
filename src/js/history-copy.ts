// hashu.me: a second copy of History in localStorage.
//
// Chrome can clear a site's IndexedDB to free space while its localStorage
// (where the seed lives) stays; that has wiped this wallet's History more
// than once. So the wallet keeps History's tables, gzipped, under one
// localStorage key too, and puts them back when it starts with an empty
// History. Vouchers aren't copied: Restore hashes brings them back from the
// seed. Shares come back from the mine; the copy also keeps the luckiest
// ones, as many as fit, in case the mine no longer has them.

/** Under "hashu.dexie." so Restore from file's Settings part skips it. */
export const COPY_KEY = "hashu.dexie.historyCopy";
const PREFIX = "gz1:";

async function pipe(bytes: Uint8Array, stream: any): Promise<Uint8Array> {
  const out = new Response(
    new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  );
  return new Uint8Array(await out.arrayBuffer());
}

function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) {
    s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** `tables` (backup key -> table JSON) as the copy's text. */
export async function encodeCopy(
  tables: Record<string, string>
): Promise<string> {
  const zipped = await pipe(
    new TextEncoder().encode(JSON.stringify(tables)),
    new CompressionStream("gzip")
  );
  return PREFIX + toBase64(zipped);
}

/** The tables in a copy's text, or null when it isn't one. */
export async function decodeCopy(
  text: string | null
): Promise<Record<string, string> | null> {
  if (!text || !text.startsWith(PREFIX)) return null;
  try {
    const raw = await pipe(
      fromBase64(text.slice(PREFIX.length)),
      new DecompressionStream("gzip")
    );
    const v = JSON.parse(new TextDecoder().decode(raw));
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === "string") out[k] = val;
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Most characters the copy may take. localStorage holds about 5 million
 * characters per site and also keeps the seed, counters and settings, so
 * the copy stays well under that. A redemption with its quote and a
 * receipt take about 240 characters, so some 4,000 fit.
 */
export const COPY_BUDGET = 1_000_000;

/** In the copy: mined shares, luckiest first, as many as fit. */
export const SHARES_COPY_KEY = "hashu.dexie.luckiestShares";

const PAYMENTS = "cashu.dexie.db.paymentHistory";
const QUOTE_TABLES = ["cashu.dexie.db.mintQuotes", "cashu.dexie.db.meltQuotes"];

const newestFirst = (rows: any[]) =>
  [...rows].sort(
    (a, b) =>
      (Date.parse(b?.date ?? "") || 0) - (Date.parse(a?.date ?? "") || 0)
  );

/**
 * The copy of `rows` (backup key -> table rows) within `budget`
 * characters: everything when it fits, else the newest rows of each table
 * (and the quotes those payments use). Returns the text and the share of
 * rows kept (1 = all), or null text when not even a few rows fit.
 */
export async function encodeWithin(
  rows: Record<string, any[]>,
  stringify: (rows: any[]) => string,
  budget = COPY_BUDGET,
  luckiest: any[] = []
): Promise<{ text: string | null; kept: number; shares: number }> {
  const sorted: Record<string, any[]> = {};
  for (const [k, v] of Object.entries(rows)) sorted[k] = newestFirst(v);
  for (let kept = 1; kept >= 1 / 64; kept /= 2) {
    const tables: Record<string, string> = {};
    for (const [k, v] of Object.entries(sorted)) {
      if (QUOTE_TABLES.includes(k)) continue;
      tables[k] = stringify(v.slice(0, Math.ceil(v.length * kept)));
    }
    const payments = sorted[PAYMENTS] ?? [];
    const quotes = new Set(
      payments.slice(0, Math.ceil(payments.length * kept)).map((p) => p?.quote)
    );
    for (const k of QUOTE_TABLES) {
      if (!sorted[k]) continue;
      tables[k] = stringify(
        kept === 1 ? sorted[k] : sorted[k].filter((q) => quotes.has(q?.quote))
      );
    }
    const text = await encodeCopy(tables);
    if (text.length > budget) continue;
    // Then as many shares as fit, luckiest first: the weakest go first
    // when space runs short.
    let best = { text, shares: 0 };
    let lo = 1;
    let hi = luckiest.length;
    while (lo <= hi) {
      const n = (lo + hi) >> 1;
      const t = await encodeCopy({
        ...tables,
        [SHARES_COPY_KEY]: JSON.stringify(luckiest.slice(0, n)),
      });
      if (t.length <= budget) {
        best = { text: t, shares: n };
        lo = n + 1;
      } else hi = n - 1;
    }
    return { text: best.text, kept, shares: best.shares };
  }
  return { text: null, kept: 0, shares: 0 };
}
