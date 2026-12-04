/**
 * Shares the mine mined for this wallet's redemptions, kept in the wallet.
 *
 * While a redemption runs (and after), the wallet pulls the shares the
 * mine credited to it from `GET {progressUrl}/shares?from=n`, checks each
 * header meets its target, stores them, and rebuilds the share tree. Once
 * it holds every share the mine reports, its root must equal the mine's:
 * then the wallet holds its own proof of the work delivered.
 *
 * A mine that streams shares (`{progressUrl}/shares/ws`) pushes each one
 * as it is mined: {@link watch} keeps one socket per redemption open while
 * anything shows it, stores each share the same way, and tells listeners
 * (the progress animation) the moment one arrives. Where the socket can't
 * be had, polling the HTTP route carries on as before.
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
  workTih,
  type MinedShare,
  type SharesPage,
} from "src/js/share-proofs";
import {
  ShareStream,
  type ShareStreamOptions,
  type StreamMessage,
  type StreamStatus,
} from "src/js/share-stream";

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

/** One record change at a time per redemption (sync and stream both
 * write it). */
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(key, tail);
  tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return run;
}

/** A share as it arrived on the stream, for the animation. */
export type ArrivedShare = {
  seq: number;
  /** The redemption's delivered TiH right after it. */
  filledTih: number;
  /** Work it proves, TiH. */
  workTih: number;
  /** When it arrived (`performance.now()` clock). */
  atMs: number;
  /** When the mine credited it, ms since the epoch (0 if unknown). */
  creditedMs: number;
};
export type ShareListener = (s: ArrivedShare) => void;

type Watch = {
  stream: ShareStream;
  listeners: Set<ShareListener>;
};
const watches = new Map<string, Watch>();

/** How the store opens streams (tests replace it). */
export const streamDeps: {
  open?: ShareStreamOptions["open"];
  now: () => number;
} = { now: () => performance.now() };

/**
 * Checks `shares` (in seq order) against what `rec` holds and adds the
 * ones that extend it. Shares already held are skipped and a gap stops
 * it, unless `strict` (an HTTP page, which must run on from what's held):
 * then either marks the share bad.
 * Mutates `rec`; returns the rows to store and whether a share failed.
 */
function extend(
  key: string,
  rec: ShareRecord,
  shares: MinedShare[],
  strict: boolean
): { rows: ShareRow[]; bad?: number; gap: boolean } {
  let work = BigInt(rec.workHashes || "0");
  let best = rec.bestHash ? BigInt("0x" + rec.bestHash) : null;
  const rows: ShareRow[] = [];
  let bad: number | undefined;
  let gap = false;
  for (const s of shares) {
    const want = rec.held + rows.length;
    if (s.seq !== want && strict) {
      bad = s.seq;
      break;
    }
    if (s.seq < want) continue;
    if (s.seq > want) {
      gap = true;
      break;
    }
    const c = checkShare(s);
    if (!c.ok) {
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
  rec.held += rows.length;
  rec.workHashes = work.toString();
  rec.bestHash = best === null ? "" : best.toString(16).padStart(64, "0");
  if (bad !== undefined) {
    rec.status = "bad_share";
    rec.badSeq = bad;
  }
  return { rows, bad, gap };
}

export const useRedemptionSharesStore = defineStore("redemptionShares", {
  state: () => ({
    /** Records by key, as last loaded or synced. */
    records: {} as Record<string, ShareRecord>,
    /** Stream state per watched redemption. */
    streams: {} as Record<string, StreamStatus>,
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
    doSync(key: string): Promise<ShareRecord> {
      return withLock(key, () => this.pull(key));
    },
    async pull(key: string): Promise<ShareRecord> {
      const rec = { ...(await this.load(key)) };
      if (rec.status === "bad_share") return rec;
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
        rec.mineLeafCount = p.leaf_count;
        rec.mineRoot = p.root;
        const { bad } = await this.store(key, rec, p.shares, true);
        if (bad !== undefined) break;
        if (p.more && p.shares.length > 0) continue;
        await this.settle(key, rec, p.leaf_count, p.root);
        break;
      }
      return this.save(rec);
    },
    /** Checks and stores shares that extend `rec`, in seq order. */
    async store(
      key: string,
      rec: ShareRecord,
      shares: MinedShare[],
      strict = false
    ) {
      const r = extend(key, rec, shares, strict);
      if (r.rows.length) await sharesDb.shares.bulkPut(r.rows);
      return r;
    },
    /** With the mine's tree size and root: done when all are held. */
    async settle(
      key: string,
      rec: ShareRecord,
      leafCount: number,
      root: string | null
    ) {
      rec.mineLeafCount = leafCount;
      rec.mineRoot = root;
      if (rec.status === "bad_share") return;
      if (rec.held === 0 && leafCount === 0) {
        rec.status = "empty";
      } else if (rec.held === leafCount) {
        rec.root = await this.rootOf(key);
        rec.status = rec.root === root ? "verified" : "mismatch";
      } else if (rec.status !== "pending") {
        // More came since it last matched.
        rec.status = "pending";
      }
    },
    async save(rec: ShareRecord): Promise<ShareRecord> {
      rec.updated = Date.now();
      await sharesDb.records.put(rec);
      this.records[rec.key] = rec;
      return rec;
    },
    /** Stores what the stream sent, under the record's lock. */
    ingest(key: string, m: StreamMessage): Promise<ShareRecord> {
      return withLock(key, async () => {
        const rec = { ...(await this.load(key)) };
        if (rec.status === "bad_share") return rec;
        if (m.type === "end") {
          if (rec.held < m.leaf_count) {
            // Missed some: fetch them over HTTP.
            void this.sync(key);
          }
          await this.settle(key, rec, m.leaf_count, m.root);
          return this.save(rec);
        }
        const page: Pick<SharesPage, "shares" | "leaf_count" | "root"> =
          m.type === "shares"
            ? m
            : { shares: [m], leaf_count: m.seq + 1, root: null };
        const { gap, bad } = await this.store(key, rec, page.shares);
        if (gap) void this.sync(key);
        if (bad === undefined) {
          if (m.type === "shares") {
            await this.settle(key, rec, page.leaf_count, page.root);
          } else {
            rec.mineLeafCount = Math.max(rec.mineLeafCount, page.leaf_count);
            if (rec.status !== "pending") {
              rec.status = "pending";
              rec.root = null;
            }
          }
        }
        return this.save(rec);
      });
    },
    /**
     * Keep the mine's share stream for `progressUrl` open while anything
     * watches it; `listener` hears each share the moment it arrives.
     * Returns the function that stops watching.
     */
    watch(progressUrl: string, listener?: ShareListener): () => void {
      let w = watches.get(progressUrl);
      if (!w) {
        const listeners = new Set<ShareListener>();
        const stream: ShareStream = new ShareStream({
          progressUrl,
          from: () => this.records[progressUrl]?.held ?? 0,
          open: streamDeps.open,
          onStatus: (st) => {
            this.streams[progressUrl] = st;
          },
          onMessage: (m) => {
            if (m.type === "share") {
              const c = checkShare(m);
              if (c.ok) {
                const arrived: ArrivedShare = {
                  seq: m.seq,
                  filledTih: m.filled_tih,
                  workTih: workTih(c.work),
                  atMs: streamDeps.now(),
                  creditedMs: m.credited_ms,
                };
                for (const l of listeners) l(arrived);
              }
            }
            this.ingest(progressUrl, m).catch(() => undefined);
          },
        });
        w = { stream, listeners };
        watches.set(progressUrl, w);
        this.streams[progressUrl] = stream.status;
        // Start from what's held (loaded first), not from 0.
        this.load(progressUrl)
          .catch(() => undefined)
          .then(() => {
            if (watches.get(progressUrl)?.stream === stream) stream.start();
          });
      }
      const mine = w;
      const l = listener ?? (() => {});
      mine.listeners.add(l);
      return () => {
        mine.listeners.delete(l);
        if (mine.listeners.size === 0 && watches.get(progressUrl) === mine) {
          watches.delete(progressUrl);
          mine.stream.close();
          delete this.streams[progressUrl];
        }
      };
    },
    /** Whether shares for `progressUrl` arrive over the stream now. */
    isLive(progressUrl: string): boolean {
      return this.streams[progressUrl] === "live";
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
