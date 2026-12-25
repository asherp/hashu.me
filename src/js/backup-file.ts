// hashu.me: encrypted wallet backup files.
//
// A backup file never holds the seed in the clear. Two kinds:
//
// - "seed": everything but the seed and vouchers, encrypted with a key
//   made from the seed. Vouchers come back from the seed, so the file is
//   only useful to someone who already has it. Made by Back up now and
//   by the automatic backup.
// - "password": everything, the seed and vouchers included, encrypted
//   with a password the user picks (PBKDF2, 600,000 rounds).
//
// Both are gzipped JSON of the same key -> string map as the old plain
// wallet backup, so Restore from file reads them the same way once open.

export const BACKUP_FILE_KIND = "hashu-wallet-backup";
export const BACKUP_FILE_VERSION = 1;
export const PBKDF2_ROUNDS = 600_000;

export type BackupLock = "seed" | "password";

export type BackupFile = {
  kind: typeof BACKUP_FILE_KIND;
  v: number;
  lock: BackupLock;
  /** PBKDF2 salt (base64), "password" files only. */
  salt?: string;
  rounds?: number;
  iv: string;
  data: string;
};

/** Keys a "seed" file leaves out: the seed itself and vouchers. */
const SEED_LOCKED_LEAVE_OUT = new Set([
  "cashu.mnemonic",
  "cashu.oldMnemonicCounters",
  "cashu.restore.mnemonicToRestore",
  "cashu.dexie.db.proofs",
  "cashu.proofs",
  "cashu.spentProofs",
]);

/** The part of a wallet state a "seed" file holds. */
export function withoutSeed(
  data: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) {
    if (!SEED_LOCKED_LEAVE_OUT.has(k)) out[k] = v;
  }
  return out;
}

async function pipe(bytes: Uint8Array, t: GenericTransformStream) {
  const stream = new Blob([bytes]).stream().pipeThrough(t);
  return new Uint8Array(await new Response(stream).arrayBuffer());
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

const enc = new TextEncoder();

async function seedKey(seed: Uint8Array): Promise<CryptoKey> {
  const tag = enc.encode("hashu-wallet-backup");
  const data = new Uint8Array(seed.length + tag.length);
  data.set(seed);
  data.set(tag, seed.length);
  const raw = await crypto.subtle.digest("SHA-256", data);
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function passwordKey(
  password: string,
  salt: Uint8Array,
  rounds: number
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    enc.encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export type Unlock = { seed?: Uint8Array; password?: string };

/** Seal `data` into a backup file's JSON text. */
export async function sealBackup(
  data: Record<string, string>,
  unlock: { seed: Uint8Array } | { password: string },
  rounds = PBKDF2_ROUNDS
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let file: Omit<BackupFile, "data">;
  let key: CryptoKey;
  let payload = data;
  if ("password" in unlock) {
    if (!unlock.password) throw new Error("password needed");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    key = await passwordKey(unlock.password, salt, rounds);
    file = {
      kind: BACKUP_FILE_KIND,
      v: BACKUP_FILE_VERSION,
      lock: "password",
      salt: toBase64(salt),
      rounds,
      iv: toBase64(iv),
    };
  } else {
    key = await seedKey(unlock.seed);
    payload = withoutSeed(data);
    file = {
      kind: BACKUP_FILE_KIND,
      v: BACKUP_FILE_VERSION,
      lock: "seed",
      iv: toBase64(iv),
    };
  }
  const zipped = await pipe(
    enc.encode(JSON.stringify(payload)),
    new CompressionStream("gzip")
  );
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, zipped)
  );
  return JSON.stringify({ ...file, data: toBase64(sealed) });
}

/** The backup file in `v`, or null when `v` isn't one. */
export function asBackupFile(v: any): BackupFile | null {
  if (!v || v.kind !== BACKUP_FILE_KIND) return null;
  if (v.lock !== "seed" && v.lock !== "password") return null;
  if (typeof v.iv !== "string" || typeof v.data !== "string") return null;
  return v as BackupFile;
}

export class BackupLockedError extends Error {
  constructor(public reason: "wrong_seed" | "wrong_password" | "newer") {
    super(reason);
  }
}

/** Open a backup file; throws BackupLockedError when it won't open. */
export async function openBackup(
  file: BackupFile,
  unlock: Unlock
): Promise<Record<string, string>> {
  if (file.v > BACKUP_FILE_VERSION) throw new BackupLockedError("newer");
  let key: CryptoKey;
  if (file.lock === "password") {
    if (!unlock.password || !file.salt)
      throw new BackupLockedError("wrong_password");
    key = await passwordKey(
      unlock.password,
      fromBase64(file.salt),
      file.rounds ?? PBKDF2_ROUNDS
    );
  } else {
    if (!unlock.seed) throw new BackupLockedError("wrong_seed");
    key = await seedKey(unlock.seed);
  }
  let zipped: Uint8Array;
  try {
    zipped = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(file.iv) },
        key,
        fromBase64(file.data)
      )
    );
  } catch {
    throw new BackupLockedError(
      file.lock === "password" ? "wrong_password" : "wrong_seed"
    );
  }
  const text = new TextDecoder().decode(
    await pipe(zipped, new DecompressionStream("gzip"))
  );
  const v = JSON.parse(text);
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v ?? {})) {
    if (typeof val === "string") out[k] = val;
  }
  return out;
}

/** A file name for a backup made `now`. */
export function backupFileName(now = new Date()): string {
  return `hashu-wallet-backup-${now.toISOString().slice(0, 10)}.json`;
}
