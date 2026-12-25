/**
 * Encrypted history backup on Nostr relays, keyed by the wallet seed.
 *
 * What goes in: the wallet backup file's history tables and settings (see
 * src/js/backup-restore.ts), never the seed, vouchers or shares. Vouchers
 * come back from the seed; shares from the mine.
 *
 * How: JSON, gzipped, split into chunks, each NIP-44 encrypted to a key
 * made from the seed alone, and published as replaceable events (kind
 * 30078) with a manifest naming the chunks. The `d` tags are hashes of
 * that key, so relays can't tell what the events are or whose wallet they
 * belong to; they still see when a backup is saved and roughly its size.
 */
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { getPublicKey, nip44 } from "nostr-tools";

export const BACKUP_KIND = 30078;
export const BACKUP_VERSION = 1;
/** Gzipped bytes per chunk: about 29 KB per event once encrypted. */
export const CHUNK_BYTES = 16 * 1024;
/** Largest backup published (gzipped): 128 events. */
export const MAX_BYTES = 128 * CHUNK_BYTES;

export type BackupKeys = { privateKey: string; publicKey: string };

export type Manifest = {
  v: number;
  created_at: number;
  chunks: number;
  bytes: number;
  sha256: string;
  /** History rows inside: a wiped wallet never overwrites a fuller one. */
  rows: number;
};

/** The backup key for a BIP-39 seed (64 bytes). */
export function backupKeys(seed: Uint8Array): BackupKeys {
  const tag = new TextEncoder().encode("hashu-history-backup");
  const data = new Uint8Array(seed.length + tag.length);
  data.set(seed);
  data.set(tag, seed.length);
  const priv = sha256(data);
  return { privateKey: bytesToHex(priv), publicKey: getPublicKey(priv) };
}

/** The `d` tag of the manifest (`index` null) or of chunk `index`. */
export function dTag(keys: BackupKeys, index: number | null): string {
  const label = index === null ? "manifest" : `chunk:${index}`;
  return bytesToHex(
    sha256(new TextEncoder().encode(`${keys.privateKey}:${label}`))
  );
}

/** Wallet backup keys left out: secrets, vouchers, shares, own state. */
const LEAVE_OUT = new Set([
  "cashu.mnemonic",
  "cashu.oldMnemonicCounters",
  "cashu.restore.mnemonicToRestore",
  "cashu.dexie.db.proofs",
  "cashu.proofs",
  "cashu.spentProofs",
  "hashu.dexie.shares",
]);
const LEAVE_OUT_PREFIX = ["hashu.historyBackup."];

/** The part of a wallet backup (key -> string) that goes to Nostr. */
export function backupPayload(
  data: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== "string") continue;
    if (LEAVE_OUT.has(k)) continue;
    if (LEAVE_OUT_PREFIX.some((p) => k.startsWith(p))) continue;
    out[k] = v;
  }
  return out;
}

/** History rows in a wallet backup (payments + voucher rows). */
export function historyRows(data: Record<string, string>): number {
  let n = 0;
  for (const k of [
    "cashu.dexie.db.paymentHistory",
    "cashu.dexie.db.ecashHistory",
  ]) {
    try {
      const rows = JSON.parse(data[k] ?? "[]");
      if (Array.isArray(rows)) n += rows.length;
    } catch {
      // unreadable table: counts as empty
    }
  }
  return n;
}

async function pipe(bytes: Uint8Array, t: GenericTransformStream) {
  const stream = new Blob([bytes]).stream().pipeThrough(t);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const gzip = (b: Uint8Array) => pipe(b, new CompressionStream("gzip"));
export const gunzip = (b: Uint8Array) =>
  pipe(b, new DecompressionStream("gzip"));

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

function conversationKey(keys: BackupKeys): Uint8Array {
  return nip44.v2.utils.getConversationKey(
    hexToBytes(keys.privateKey),
    keys.publicKey
  );
}

export type Sealed = {
  manifest: Manifest;
  /** Encrypted manifest content. */
  manifestContent: string;
  /** Encrypted chunk contents, in order. */
  chunks: string[];
};

/** Encrypt `payload` into a manifest and chunks. */
export async function seal(
  payload: Record<string, string>,
  keys: BackupKeys,
  now = Math.floor(Date.now() / 1000)
): Promise<Sealed> {
  const raw = new TextEncoder().encode(JSON.stringify(payload));
  const zipped = await gzip(raw);
  if (zipped.length > MAX_BYTES) {
    throw new Error(`backup too large (${zipped.length} bytes)`);
  }
  const key = conversationKey(keys);
  const chunks: string[] = [];
  for (let i = 0; i < Math.max(1, zipped.length); i += CHUNK_BYTES) {
    chunks.push(
      nip44.v2.encrypt(toBase64(zipped.subarray(i, i + CHUNK_BYTES)), key)
    );
  }
  const manifest: Manifest = {
    v: BACKUP_VERSION,
    created_at: now,
    chunks: chunks.length,
    bytes: zipped.length,
    sha256: bytesToHex(sha256(zipped)),
    rows: historyRows(payload),
  };
  return {
    manifest,
    manifestContent: nip44.v2.encrypt(JSON.stringify(manifest), key),
    chunks,
  };
}

/** Read a manifest event's content; null if it isn't ours. */
export function openManifest(
  content: string,
  keys: BackupKeys
): Manifest | null {
  try {
    const m = JSON.parse(nip44.v2.decrypt(content, conversationKey(keys)));
    if (m?.v !== BACKUP_VERSION || !Number.isInteger(m.chunks)) return null;
    return m as Manifest;
  } catch {
    return null;
  }
}

/** Put the chunks back together into the payload; throws if any is off. */
export async function openChunks(
  manifest: Manifest,
  contents: string[],
  keys: BackupKeys
): Promise<Record<string, string>> {
  if (contents.length !== manifest.chunks) {
    throw new Error(
      `backup incomplete: ${contents.length} of ${manifest.chunks} parts`
    );
  }
  const key = conversationKey(keys);
  const parts = contents.map((c) => fromBase64(nip44.v2.decrypt(c, key)));
  const zipped = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    zipped.set(p, at);
    at += p.length;
  }
  if (bytesToHex(sha256(zipped)) !== manifest.sha256) {
    throw new Error("backup damaged");
  }
  const data = JSON.parse(new TextDecoder().decode(await gunzip(zipped)));
  if (!data || typeof data !== "object") throw new Error("backup unreadable");
  return data;
}

/**
 * Whether to publish a backup of `localRows` rows over one holding
 * `remoteRows`. A wallet whose database was cleared must not overwrite
 * the copy it needs to restore from.
 */
export function safeToPublish(localRows: number, remoteRows: number): boolean {
  if (remoteRows === 0) return true;
  return localRows * 2 >= remoteRows;
}
