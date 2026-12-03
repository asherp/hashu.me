/**
 * Shares the mine mined for this wallet's redemptions, kept in the wallet.
 *
 * While a redemption runs (and after), the wallet pulls the shares the
 * mine credited to it from `GET {progressUrl}/shares?from=n`, checks each
 * header meets its target, stores them, and rebuilds the share tree. Once
 * it holds every share the mine reports, its root must equal the mine's:
 * then the wallet holds its own proof of the work delivered.
 *
 * Shares live in their own IndexedDB database ("hashu-shares"), one row
 * per share, so the main wallet database keeps its schema.
 */
import { defineStore } from "pinia";
import Dexie, { Table } from "dexie";
import axios from "axios";
import {
  checkShare,
  leafHash,
  merkleRootHex,
  parseSharesPage,
  sharesUrl,
  type MinedShare,
} from "src/js/share-proofs";

export type ShareRow = MinedShare & { key: string };

export type ShareSyncStatus =
  /** Nothing fetched yet. */
  | "pending"
  /** The mine has credited no share yet. */
  | "empty"
  /** Holds every share the mine reports, and the roots match. */
  | "verified"
  /** Holds every share, but the mine reports a different root. */
  | "mismatch"
  /** A share's header doesn't meet its target (or isn't a header). */
  | "bad_share"
  /** The mine doesn't serve shares (older mine, or none kept). */
  | "unavailable";

export type ShareRecord = {
  /** The redemption's progress URL: mine and redemption id in one. */
  key: string;
  status: ShareSyncStatus;
  /** Shares held, all checked, seq 0..held-1. */
  held: number;
  /** Shares the mine reported at the last sync. */
  mineLeafCount: number;
  mineRoot: string | null;
  /** Root of the shares held, once all are held. */
  root: string | null;
  /** Summed expected hashes of the shares held, decimal. */
  workHashes: string;
  /** Lowest (hardest) header hash held, hex; "" when none. */
  bestHash: string;
  /** seq of the first share that failed its check. */
  badSeq?: number;
  updated: number;
};

export class SharesDexie extends Dexie {
  shares!: Table<ShareRow>;
  records!: Table<ShareRecord>;

  constructor(name = "hashu-shares") {
    super(name);
    this.version(1).stores({
      shares: "[key+seq], key",
      records: "key",
    });
  }
}

export const sharesDb = new SharesDexie();

/** Most pages one sync fetches; the next sync carries on. */
export const MAX_PAGES_PER_SYNC = 20;

export function emptyRecord(key: string): ShareRecord {
  return {
    key,
    status: "pending",
    held: 0,
    mineLeafCount: 0,
    mineRoot: null,
    root: null,
    workHashes: "0",
    bestHash: "",
    updated: 0,
  };
}

const inflight = new Map<string, Promise<ShareRecord>>();

export const useRedemptionSharesStore = defineStore("redemptionShares", {
  state: () => ({
    /** Records by key, as last loaded or synced. */
    records: {} as Record<string, ShareRecord>,
  }),
  actions: {
    async load(key: string): Promise<ShareRecord> {
      const r = (await sharesDb.records.get(key)) ?? emptyRecord(key);
      this.records[key] = r;
      return r;
    },
    /** Pull new shares for the redemption at `progressUrl`, check them
     * and compare roots. One sync per redemption at a time. */
    sync(progressUrl: string): Promise<ShareRecord> {
      const running = inflight.get(progressUrl);
      if (running) return running;
      const p = this.doSync(progressUrl).finally(() =>
        inflight.delete(progressUrl)
      );
      inflight.set(progressUrl, p);
      return p;
    },
    async doSync(key: string): Promise<ShareRecord> {
      const rec = { ...(await this.load(key)) };
      if (rec.status === "bad_share") return rec;
      let work = BigInt(rec.workHashes || "0");
      let best = rec.bestHash ? BigInt("0x" + rec.bestHash) : null;
      for (let page = 0; page < MAX_PAGES_PER_SYNC; page++) {
        let data: any;
        try {
          ({ data } = await axios.get(sharesUrl(key, rec.held), {
            timeout: 15000,
          }));
        } catch (e: any) {
          // A mine without the route (or without a share record): nothing
          // to keep. Anything else (offline): try again next time.
          if (e?.response?.status === 404 && rec.held === 0) {
            rec.status = "unavailable";
          }
          break;
        }
        const p = parseSharesPage(data);
        if (!p || p.from !== rec.held) break;
        const rows: ShareRow[] = [];
        let bad: number | undefined;
        for (const [i, s] of p.shares.entries()) {
          const c = s.seq === rec.held + i ? checkShare(s) : null;
          if (!c || !c.ok) {
            bad = s.seq;
            break;
          }
          work += c.work;
          if (best === null || c.hash < best) best = c.hash;
          rows.push({
            key,
            seq: s.seq,
            header: s.header.toLowerCase(),
            target_bits: s.target_bits,
            ntime: s.ntime,
          });
        }
        if (rows.length) await sharesDb.shares.bulkPut(rows);
        rec.held += rows.length;
        rec.workHashes = work.toString();
        rec.bestHash = best === null ? "" : best.toString(16).padStart(64, "0");
        rec.mineLeafCount = p.leaf_count;
        rec.mineRoot = p.root;
        if (bad !== undefined) {
          rec.status = "bad_share";
          rec.badSeq = bad;
          break;
        }
        if (p.more && p.shares.length > 0) continue;
        if (rec.held === 0 && p.leaf_count === 0) {
          rec.status = "empty";
        } else if (rec.held === p.leaf_count) {
          rec.root = await this.rootOf(key);
          rec.status = rec.root === p.root ? "verified" : "mismatch";
        }
        break;
      }
      rec.updated = Date.now();
      await sharesDb.records.put(rec);
      this.records[key] = rec;
      return rec;
    },
    async sharesOf(key: string): Promise<ShareRow[]> {
      return sharesDb.shares
        .where("[key+seq]")
        .between([key, Dexie.minKey], [key, Dexie.maxKey])
        .toArray();
    },
    async rootOf(key: string): Promise<string | null> {
      const rows = await this.sharesOf(key);
      return merkleRootHex(rows.map((r) => leafHash(r)));
    },
    /** Every redemption's shares, one export per redemption, in one
     * file. */
    async exportAllJson(): Promise<string> {
      const keys = (await sharesDb.records.toArray()).map((r) => r.key);
      const redemptions = [];
      for (const k of keys)
        redemptions.push(JSON.parse(await this.exportJson(k)));
      return JSON.stringify(
        { v: 1, kind: "hashu-wallet-shares", redemptions },
        null,
        1
      );
    },
    /** Everything a third party needs to recheck the work: the shares,
     * the root, and where they came from. */
    async exportJson(key: string): Promise<string> {
      const rec = this.records[key] ?? (await this.load(key));
      const rows = await this.sharesOf(key);
      return JSON.stringify(
        {
          v: 1,
          kind: "hashu-redemption-shares",
          progress_url: key,
          status: rec.status,
          leaf_count: rows.length,
          root: rec.root ?? merkleRootHex(rows.map((r) => leafHash(r))),
          mine_root: rec.mineRoot,
          work_hashes: rec.workHashes,
          leaf_rule:
            "sha256(u32be(len(header)) || header || u32be(target_bits) || u32be(ntime) || u64be(seq)); RFC 6962 split, node = sha256(left || right)",
          shares: rows.map(({ seq, header, target_bits, ntime }) => ({
            seq,
            header,
            target_bits,
            ntime,
          })),
        },
        null,
        1
      );
    },
  },
});
