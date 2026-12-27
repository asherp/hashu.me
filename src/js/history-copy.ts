// hashu.me: a second copy of History in localStorage.
//
// Chrome can clear a site's IndexedDB to free space while its localStorage
// (where the seed lives) stays; that has wiped this wallet's History more
// than once. So the wallet keeps History's tables, gzipped, under one
// localStorage key too, and puts them back when it starts with an empty
// History. Vouchers aren't copied: Restore hashes brings them back from the
// seed, and shares come back from the mine.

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
