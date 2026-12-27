// hashu.me: "Restore from file" (Settings > Backup & Restore). Reads a
// wallet backup (Backup > Wallet backup) or a shares file (Backup >
// Export shares) and brings back only the parts the user picks:
//
// - History: payment rows (redemptions, purchases, Lightning) and voucher
//   rows (received, sent, swaps). Only rows this wallet doesn't hold are
//   added; rows it holds stay as they are.
// - Settings: everything else the wallet keeps in localStorage. The seed
//   is never touched, keyset counters only move forward, mines and P2PK
//   keys are merged, sign-in keys and anything the wallet already holds a
//   newer copy of are kept.
// - Shares: the shares of each redemption, from a shares file or from a
//   wallet backup made since backups hold them (SHARES_KEY).
//
// Vouchers are never restored from a file: an old file holds vouchers
// spent since. Restore vouchers (seed) brings back the unspent ones.

import { JSONInt } from "@cashu/cashu-ts";

export type BackupPart = "history" | "settings" | "shares";

export type WalletBackupSummary = {
  kind: "wallet";
  /** Redemption rows (hashrate melts) in the file. */
  redemptions: number;
  /** Other payment rows (purchases, Lightning, on-chain). */
  payments: number;
  /** Voucher rows (received, sent, swaps). */
  vouchers: number;
  /** localStorage keys the Settings part would write. */
  settings: number;
  /** Shares in the file (0 in backups made before they held them). */
  shares: number;
  /** Redemptions with shares in the file. */
  shareRedemptions: number;
};

export type SharesFileSummary = {
  kind: "shares";
  /** Redemptions with shares in the file. */
  redemptions: number;
  /** Shares across them. */
  shares: number;
};

export type BackupSummary = WalletBackupSummary | SharesFileSummary;

export type ParsedBackup =
  | { kind: "wallet"; data: Record<string, string> }
  | { kind: "shares"; data: SharesFile };

export type SharesFileEntry = {
  progress_url: string;
  status?: string;
  leaf_count?: number;
  mine_root?: string | null;
  shares: any[];
  rejected?: any[];
};

export type SharesFile = {
  kind: "hashu-wallet-shares";
  redemptions: SharesFileEntry[];
};

const HASHRATE_METHOD = "hashrate";

/** Wallet backup key holding every share, as a shares file's JSON. */
export const SHARES_KEY = "hashu.dexie.shares";

export const TABLE_KEYS = {
  paymentHistory: "cashu.dexie.db.paymentHistory",
  mintQuotes: "cashu.dexie.db.mintQuotes",
  meltQuotes: "cashu.dexie.db.meltQuotes",
  ecashHistory: "cashu.dexie.db.ecashHistory",
} as const;

/** Keys the Settings part never writes. */
const NEVER = new Set([
  "cashu.mnemonic",
  "cashu.oldMnemonicCounters",
  "cashu.proofs",
  "cashu.spentProofs",
  "cashu.invoiceHistory",
  "cashu.historyTokens",
  "cashu.migrations.version",
  "cashu.dexie.migrated",
  "cashu.restore.mnemonicToRestore",
  "hashu.lastWalletBackup",
  // Merged below, not copied.
  "cashu.keysetCounters",
  "cashu.mints",
  "cashu.P2PKKeys",
]);

/** Prefixes the Settings part never writes. */
const NEVER_PREFIX = [
  "cashu.dexie.",
  "hashu.dexie.",
  // Background queues of payments the wallet was checking then.
  "cashu.worker.",
  "cashu.welcome.",
];

/** Sign-in keys: written only where the wallet holds none. */
const KEEP_CURRENT_PREFIX = ["cashu.ndk.", "cashu.nwc.", "cashu.npc."];

function parseJson(text: string): any {
  try {
    return JSONInt.parse(text);
  } catch {
    return undefined;
  }
}

function parseTable(v: unknown): any[] {
  if (typeof v !== "string") return [];
  const rows = parseJson(v);
  return Array.isArray(rows) ? rows : [];
}

/** Reads a backup file's text; null when it is neither kind. */
export function parseBackupFile(text: string): ParsedBackup | null {
  let v: any;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  if (v.kind === "hashu-wallet-shares" && Array.isArray(v.redemptions)) {
    return { kind: "shares", data: v as SharesFile };
  }
  if (v.kind === "hashu-redemption-shares" && Array.isArray(v.shares)) {
    // One redemption's export.
    return {
      kind: "shares",
      data: { kind: "hashu-wallet-shares", redemptions: [v] },
    };
  }
  const keys = Object.keys(v);
  if (!keys.some((k) => k.startsWith("cashu."))) return null;
  const data: Record<string, string> = {};
  for (const k of keys) if (typeof v[k] === "string") data[k] = v[k];
  return { kind: "wallet", data };
}

export function settingsKeys(data: Record<string, string>): string[] {
  return Object.keys(data).filter(
    (k) => !NEVER.has(k) && !NEVER_PREFIX.some((p) => k.startsWith(p))
  );
}

/** The shares a wallet backup holds; null in older backups. */
export function walletShares(data: Record<string, string>): SharesFile | null {
  const v = parseJson(data[SHARES_KEY] ?? "");
  if (!v || v.kind !== "hashu-wallet-shares" || !Array.isArray(v.redemptions))
    return null;
  return v as SharesFile;
}

export function summarize(b: ParsedBackup): BackupSummary {
  if (b.kind === "shares") {
    const entries = b.data.redemptions.filter(validEntry);
    return {
      kind: "shares",
      redemptions: entries.length,
      shares: entries.reduce((n, e) => n + e.shares.length, 0),
    };
  }
  const payments = parseTable(b.data[TABLE_KEYS.paymentHistory]);
  const redemptions = payments.filter(
    (p) => p?.method === HASHRATE_METHOD
  ).length;
  const shared = walletShares(b.data);
  const entries = shared ? sharesEntries(shared) : [];
  return {
    kind: "wallet",
    redemptions,
    payments: payments.length - redemptions,
    vouchers: parseTable(b.data[TABLE_KEYS.ecashHistory]).length,
    settings: settingsKeys(b.data).length + (mergeable(b.data) ? 1 : 0),
    shares: entries.reduce((n, e) => n + e.shares.length, 0),
    shareRedemptions: entries.length,
  };
}

function mergeable(data: Record<string, string>): boolean {
  return (
    "cashu.keysetCounters" in data ||
    "cashu.mints" in data ||
    "cashu.P2PKKeys" in data
  );
}

function validEntry(e: any): e is SharesFileEntry {
  return (
    !!e &&
    typeof e.progress_url === "string" &&
    /^https?:\/\//.test(e.progress_url) &&
    Array.isArray(e.shares)
  );
}

export function sharesEntries(f: SharesFile): SharesFileEntry[] {
  return f.redemptions.filter(validEntry);
}

/** A Dexie-like table: what restoring history needs. */
export type RowTable = {
  bulkGet(keys: any[]): Promise<(any | undefined)[]>;
  bulkAdd(rows: any[]): Promise<unknown>;
};

export type HistoryTables = {
  paymentHistory: RowTable;
  mintQuotes: RowTable;
  meltQuotes: RowTable;
  ecashHistory: RowTable;
};

const PRIMARY_KEY: Record<keyof HistoryTables, string> = {
  paymentHistory: "id",
  mintQuotes: "quote",
  meltQuotes: "quote",
  ecashHistory: "id",
};

/** Adds the file's rows each table lacks. Returns rows added per table. */
export async function restoreHistoryRows(
  data: Record<string, string>,
  tables: HistoryTables,
  normalizeQuote: (q: any) => any = (q) => q
): Promise<Record<keyof HistoryTables, number>> {
  const added = {
    paymentHistory: 0,
    mintQuotes: 0,
    meltQuotes: 0,
    ecashHistory: 0,
  };
  for (const name of Object.keys(TABLE_KEYS) as (keyof HistoryTables)[]) {
    const pk = PRIMARY_KEY[name];
    let rows = parseTable(data[TABLE_KEYS[name]]).filter(
      (r) => r && r[pk] != null && r[pk] !== ""
    );
    if (name === "mintQuotes" || name === "meltQuotes") {
      rows = rows.map(normalizeQuote);
    }
    if (!rows.length) continue;
    // One row per key, as the file may repeat one.
    const byKey = new Map<any, any>();
    for (const r of rows) byKey.set(r[pk], r);
    const keys = [...byKey.keys()];
    const have = await tables[name].bulkGet(keys);
    const missing = keys.filter((_k, i) => have[i] === undefined);
    if (!missing.length) continue;
    await tables[name].bulkAdd(missing.map((k) => byKey.get(k)));
    added[name] = missing.length;
  }
  return added;
}

type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

function parseArray(v: string | null): any[] {
  if (!v) return [];
  const a = parseJson(v);
  return Array.isArray(a) ? a : [];
}

/** Writes the file's settings into `storage`. Returns keys written. */
export function restoreSettings(
  data: Record<string, string>,
  storage: KeyValueStore
): string[] {
  const written: string[] = [];
  for (const k of settingsKeys(data)) {
    const keepCurrent = KEEP_CURRENT_PREFIX.some((p) => k.startsWith(p));
    if (keepCurrent && storage.getItem(k) != null) continue;
    if (storage.getItem(k) === data[k]) continue;
    storage.setItem(k, data[k]);
    written.push(k);
  }
  // Keyset counters: the higher of the two per keyset, so no voucher
  // secret is made twice.
  if ("cashu.keysetCounters" in data) {
    const cur = parseArray(storage.getItem("cashu.keysetCounters"));
    const old = parseArray(data["cashu.keysetCounters"]);
    const merged = new Map<string, number>();
    for (const c of [...cur, ...old]) {
      if (!c || typeof c.id !== "string") continue;
      const n = Number(c.counter);
      if (!Number.isFinite(n)) continue;
      merged.set(c.id, Math.max(merged.get(c.id) ?? 0, n));
    }
    const next = JSON.stringify(
      [...merged].map(([id, counter]) => ({ id, counter }))
    );
    if (next !== storage.getItem("cashu.keysetCounters")) {
      storage.setItem("cashu.keysetCounters", next);
      written.push("cashu.keysetCounters");
    }
  }
  // Mines and P2PK keys: the wallet's own, plus the file's it lacks.
  for (const [k, id] of [
    ["cashu.mints", "url"],
    ["cashu.P2PKKeys", "publicKey"],
  ] as const) {
    if (!(k in data)) continue;
    const cur = parseArray(storage.getItem(k));
    const seen = new Set(cur.map((x) => x?.[id]));
    const extra = parseArray(data[k]).filter(
      (x) => x && x[id] != null && !seen.has(x[id])
    );
    if (!extra.length) continue;
    storage.setItem(k, JSON.stringify([...cur, ...extra]));
    written.push(k);
  }
  return written;
}
