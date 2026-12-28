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
 * (the progress animation) the moment one arrives. While the socket is
 * down it polls the HTTP route instead and replays each new share to the
 * listeners spaced as the mine credited them: always real shares, about
 * one poll late. Shares the pool rejected are kept too (no tree, never
 * counted as work).
 *
 * Shares live in their own IndexedDB database ("hashu-shares"), one row
 * per share, so the main wallet database keeps its schema.
 */
import { watchWriteFailures } from "src/js/storage-full";
import { defineStore } from "pinia";
import Dexie, { Table } from "dexie";
import axios from "axios";
import {
  checkShare,
  leafHash,
  merkleRootHex,
  parseSharesPage,
  parseRejectedPage,
  rejectedUrl,
  sharesUrl,
  workTih,
  poolFlightMs,
  type MinedShare,
  type RejectedShare,
  type SharesPage,
} from "src/js/share-proofs";
import {
  ShareStream,
  type ShareStreamOptions,
  type StreamMessage,
  type StreamStatus,
} from "src/js/share-stream";
import { shareTone, type ShareTone } from "src/js/share-notes";

export type ShareRow = MinedShare & {
  key: string;
  /** Its header doesn't meet its target: kept (the mine's tree has it)
   * but proves no work. */
  bad?: boolean;
};
export type RejectedRow = RejectedShare & { key: string };

export type ShareSyncStatus =
  /** Nothing fetched yet. */
  | "pending"
  /** The mine has credited no share yet. */
  | "empty"
  /** Holds every share the mine reports, and the roots match. */
  | "verified"
  /** Holds every share, but the mine reports a different root. */
  | "mismatch"
  /** A share isn't a header, or a page came out of order: the sync
   * stops there. (A header that misses its target only counts in
   * `badCount`.) */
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
  /** seq of the share with {@link bestHash} (absent on records from
   * before it was kept). */
  bestSeq?: number;
  /** seq of the first share that failed its check. */
  badSeq?: number;
  /** Shares held whose header misses the target the mine labelled it
   * with: kept, proving no work. The pool accepted them; a mine that
   * labels a share's difficulty wrongly makes these. */
  badCount?: number;
  /** Rejected shares held (seq 0..n-1) and how many the mine reports. */
  rejectedHeld?: number;
  rejectedCount?: number;
  updated: number;
};

export class SharesDexie extends Dexie {
  shares!: Table<ShareRow>;
  records!: Table<ShareRecord>;
  rejected!: Table<RejectedRow>;

  constructor(name = "hashu-shares") {
    super(name);
    this.version(1).stores({
      shares: "[key+seq], key",
      records: "key",
    });
    this.version(2).stores({
      shares: "[key+seq], key",
      records: "key",
      rejected: "[key+seq], key",
    });
  }
}

export const sharesDb = new SharesDexie();
watchWriteFailures(sharesDb);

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

/** A share as it reached the listeners, for the animation. */
export type ArrivedShare = {
  seq: number;
  /** The redemption's delivered TiH right after it; null when the mine
   * didn't say (shares it journaled before it kept this). */
  filledTih: number | null;
  /** Work it proves, TiH. */
  workTih: number;
  /** When it reached the listeners (`performance.now()` clock). */
  atMs: number;
  /** When the mine credited it, ms since the epoch (null if unknown). */
  creditedMs: number | null;
  /** How long it flies, from the pool's round trip for it
   * ({@link poolFlightMs}), ms; null when the mine didn't say when it
   * sent the share on. */
  flightMs: number | null;
  /** Straight off the stream (true) or replayed from a poll (false). */
  live: boolean;
  /** The note it plays (null: its header misses its target). */
  tone: ShareTone | null;
};
export type ShareListener = (s: ArrivedShare) => void;

/** How often a watched redemption polls for shares while its stream is
 * down. */
export const FALLBACK_POLL_MS = 5000;
/** Replay never falls further behind than this; past it, shares go out
 * at once. */
export const REPLAY_MAX_LAG_MS = 20000;

type Watch = {
  stream: ShareStream;
  listeners: Set<ShareListener>;
  /** The mine's share count when watching began (from the first page):
   * shares from here on reach the listeners. Null until known. */
  baseline: number | null;
  poll: ReturnType<typeof setInterval> | null;
  /** Replay timeline: when the last share goes out, and its credit time. */
  replayAt: number;
  replayCredited: number | null;
  timers: Set<ReturnType<typeof setTimeout>>;
};
const watches = new Map<string, Watch>();

/** How the store opens streams (tests replace it). */
export const streamDeps: {
  open?: ShareStreamOptions["open"];
  now: () => number;
} = { now: () => performance.now() };

/** Sends `rows` (new, checked shares of the watched redemption `key`) to
 * its listeners: now if `live`, else spaced by their credit times. */
function deliver(key: string, rows: ShareRow[], live: boolean): void {
  const w = watches.get(key);
  if (!w || w.baseline === null) return;
  for (const r of rows) {
    if (r.seq < w.baseline) continue;
    // A share that misses its target still moved the mine's delivered
    // total: it flies (the mine's real number), proving no work.
    const c = checkShare(r);
    const now = streamDeps.now();
    let at = now;
    if (!live) {
      const gap =
        r.credited_ms != null && w.replayCredited !== null
          ? Math.max(0, r.credited_ms - w.replayCredited)
          : 0;
      at = Math.max(now, w.replayAt + gap);
      if (at - now > REPLAY_MAX_LAG_MS) at = now;
    }
    w.replayAt = at;
    if (r.credited_ms != null) w.replayCredited = r.credited_ms;
    const send = () => {
      const arrived: ArrivedShare = {
        seq: r.seq,
        filledTih: r.filled_tih ?? null,
        workTih: c.ok ? workTih(c.work) : 0,
        atMs: streamDeps.now(),
        creditedMs: r.credited_ms ?? null,
        flightMs: poolFlightMs(r.sent_ms, r.credited_ms),
        live,
        tone: c.ok ? shareTone(r.header, r.target_bits) : null,
      };
      for (const l of w.listeners) l(arrived);
    };
    if (at <= now) {
      send();
    } else {
      const t = setTimeout(() => {
        w.timers.delete(t);
        send();
      }, at - now);
      w.timers.add(t);
    }
  }
}

/** First sight of the mine's share count for a watched redemption. */
function setBaseline(key: string, leafCount: number): void {
  const w = watches.get(key);
  if (w && w.baseline === null) w.baseline = leafCount;
}

/**
 * Checks `shares` (in seq order) against what `rec` holds and adds the
 * ones that extend it. Shares already held are skipped and a gap stops
 * it, unless `strict` (an HTTP page, which must run on from what's held):
 * then either marks the share bad. A share whose header misses its
 * target is kept, flagged, counts no work and is counted in `badCount`;
 * the shares after it still come in (the mine's tree holds them all).
 * Only a share that isn't a header at all stops it.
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
    if (!c.ok && c.reason !== "above_target") {
      bad = s.seq;
      break;
    }
    if (c.ok) {
      work += c.work;
      if (best === null || c.hash < best) {
        best = c.hash;
        rec.bestSeq = s.seq;
      }
    } else {
      rec.badCount = (rec.badCount ?? 0) + 1;
    }
    rows.push({
      key,
      seq: s.seq,
      header: s.header.toLowerCase(),
      target_bits: s.target_bits,
      ntime: s.ntime,
      credited_ms: s.credited_ms ?? null,
      filled_tih: s.filled_tih ?? null,
      sent_ms: s.sent_ms ?? null,
      rig_hashrate_hs: s.rig_hashrate_hs ?? null,
      ...(c.ok ? {} : { bad: true }),
    });
  }
  rec.held += rows.length;
  rec.workHashes = work.toString();
  rec.bestHash = best === null ? "" : best.toString(16).padStart(64, "0");
  if (bad !== undefined) {
    rec.status = "bad_share";
    if (rec.badSeq === undefined) rec.badSeq = bad;
  }
  return { rows, bad, gap };
}

export const useRedemptionSharesStore = defineStore("redemptionShares", {
  state: () => ({
    /** Records by key, as last loaded or synced. */
    records: {} as Record<string, ShareRecord>,
    /** Stream state per watched redemption. */
    streams: {} as Record<string, StreamStatus>,
    /** Watched redemptions whose bar real shares now drive. */
    driven: {} as Record<string, boolean>,
  }),
  actions: {
    async load(key: string): Promise<ShareRecord> {
      const r = (await sharesDb.records.get(key)) ?? emptyRecord(key);
      // Kept by a version that marked the record bad for a share that
      // only missed its target: those are a count now, not a stop.
      if (r.status === "bad_share" && (r.badCount ?? 0) > 0) {
        r.status = "pending";
        delete r.badSeq;
      }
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
        this.baseline(key, p.leaf_count);
        rec.mineLeafCount = p.leaf_count;
        rec.mineRoot = p.root;
        const { bad } = await this.store(key, rec, p.shares, true, false);
        if (bad !== undefined) break;
        if (p.more && p.shares.length > 0) continue;
        await this.settle(key, rec, p.leaf_count, p.root);
        break;
      }
      if (rec.status !== "unavailable") await this.pullRejected(key, rec);
      return this.save(rec);
    },
    /** Fetches rejected shares past what's held (older mines have none). */
    async pullRejected(key: string, rec: ShareRecord) {
      for (let page = 0; page < MAX_PAGES_PER_SYNC; page++) {
        let data: any;
        try {
          ({ data } = await axios.get(rejectedUrl(key, rec.rejectedHeld ?? 0), {
            timeout: 15000,
          }));
        } catch {
          return;
        }
        const p = parseRejectedPage(data);
        if (!p || p.from !== (rec.rejectedHeld ?? 0)) return;
        await this.storeRejected(key, rec, p.shares, p.count);
        if (!p.more || p.shares.length === 0) return;
      }
    },
    /** Stores rejected shares that extend what's held, in seq order. */
    async storeRejected(
      key: string,
      rec: ShareRecord,
      shares: RejectedShare[],
      count: number
    ) {
      const rows: RejectedRow[] = [];
      let gap = false;
      for (const s of shares) {
        const want = (rec.rejectedHeld ?? 0) + rows.length;
        if (s.seq < want) continue;
        if (s.seq > want) {
          gap = true;
          break;
        }
        rows.push({ ...s, key });
      }
      if (rows.length) await sharesDb.rejected.bulkPut(rows);
      rec.rejectedHeld = (rec.rejectedHeld ?? 0) + rows.length;
      rec.rejectedCount = Math.max(count, rec.rejectedHeld);
      return gap;
    },
    /** Marks where a watched redemption's listeners start hearing shares. */
    baseline(key: string, leafCount: number) {
      setBaseline(key, leafCount);
      if (watches.has(key)) this.driven[key] = true;
    },
    /** Checks and stores shares that extend `rec`, in seq order, and
     * hands the new ones to a watch's listeners (`live`: right now). */
    async store(
      key: string,
      rec: ShareRecord,
      shares: MinedShare[],
      strict: boolean,
      live: boolean
    ) {
      const r = extend(key, rec, shares, strict);
      if (r.rows.length) {
        await sharesDb.shares.bulkPut(r.rows);
        deliver(key, r.rows, live);
      }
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
        if (m.type === "rejected_shares" || m.type === "rejected") {
          const gap =
            m.type === "rejected"
              ? await this.storeRejected(key, rec, [m], m.seq + 1)
              : await this.storeRejected(key, rec, m.shares, m.count);
          if (gap) void this.sync(key);
          return this.save(rec);
        }
        if (m.type === "end") {
          if (
            rec.held < m.leaf_count ||
            (rec.rejectedHeld ?? 0) < (m.rejected_count ?? 0)
          ) {
            // Missed some: fetch them over HTTP.
            void this.sync(key);
          }
          await this.settle(key, rec, m.leaf_count, m.root);
          return this.save(rec);
        }
        if (m.type === "shares") this.baseline(key, m.leaf_count);
        else this.baseline(key, m.seq);
        const page: Pick<SharesPage, "shares" | "leaf_count" | "root"> =
          m.type === "shares"
            ? m
            : {
                shares: [{ ...m, credited_ms: m.credited_ms || null }],
                leaf_count: m.seq + 1,
                root: null,
              };
        const { gap, bad } = await this.store(
          key,
          rec,
          page.shares,
          false,
          m.type === "share"
        );
        if (gap) void this.sync(key);
        if (bad === undefined) {
          if (m.type === "shares") {
            await this.settle(key, rec, page.leaf_count, page.root);
          } else {
            rec.mineLeafCount = Math.max(rec.mineLeafCount, page.leaf_count);
            if (rec.status !== "pending" && rec.status !== "bad_share") {
              rec.status = "pending";
              rec.root = null;
            }
          }
        }
        return this.save(rec);
      });
    },
    /**
     * Keep the mine's shares for `progressUrl` coming while anything
     * watches it: over its stream, or by polling while the stream is
     * down. `listener` hears each new share (see {@link ArrivedShare}).
     * Returns the function that stops watching.
     */
    watch(progressUrl: string, listener?: ShareListener): () => void {
      let w = watches.get(progressUrl);
      if (!w) {
        const listeners = new Set<ShareListener>();
        const poll = (on: boolean) => {
          const me = watches.get(progressUrl);
          if (!me || me.stream !== stream) return;
          if (on && !me.poll) {
            me.poll = setInterval(
              () => this.sync(progressUrl).catch(() => undefined),
              FALLBACK_POLL_MS
            );
            this.sync(progressUrl).catch(() => undefined);
          } else if (!on && me.poll) {
            clearInterval(me.poll);
            me.poll = null;
          }
        };
        const stream: ShareStream = new ShareStream({
          progressUrl,
          from: () => this.records[progressUrl]?.held ?? 0,
          rejectedFrom: () => this.records[progressUrl]?.rejectedHeld ?? 0,
          open: streamDeps.open,
          onStatus: (st) => {
            this.streams[progressUrl] = st;
            // Down (or never there): poll. Live, or nothing more to come:
            // don't.
            poll(st === "connecting" || st === "unavailable");
          },
          onMessage: (m) => {
            this.ingest(progressUrl, m).catch(() => undefined);
          },
        });
        w = {
          stream,
          listeners,
          baseline: null,
          poll: null,
          replayAt: 0,
          replayCredited: null,
          timers: new Set(),
        };
        watches.set(progressUrl, w);
        this.streams[progressUrl] = stream.status;
        // Until the stream is up, poll.
        poll(true);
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
          if (mine.poll) clearInterval(mine.poll);
          for (const t of mine.timers) clearTimeout(t);
          delete this.streams[progressUrl];
          delete this.driven[progressUrl];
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
    /** The held share with the record's best hash, or undefined. */
    async bestShare(key: string): Promise<ShareRow | undefined> {
      const rec = this.records[key];
      if (!rec?.bestHash) return undefined;
      if (rec.bestSeq !== undefined) {
        const row = await sharesDb.shares.get([key, rec.bestSeq]);
        if (row) return row;
      }
      const want = BigInt("0x" + rec.bestHash);
      return (await this.sharesOf(key)).find((r) => {
        const c = checkShare(r);
        return c.ok && c.hash === want;
      });
    },
    async rejectedOf(key: string): Promise<RejectedRow[]> {
      return sharesDb.rejected
        .where("[key+seq]")
        .between([key, Dexie.minKey], [key, Dexie.maxKey])
        .toArray();
    },
    async rootOf(key: string): Promise<string | null> {
      const rows = await this.sharesOf(key);
      return merkleRootHex(rows.map((r) => leafHash(r)));
    },
    /**
     * Takes back one redemption's shares from an export
     * ({@link exportJson}): only shares past what's held, each checked
     * as a sync would. Returns how many were added. The next sync
     * compares them with the mine.
     */
    importJson(entry: {
      progress_url: string;
      status?: string;
      leaf_count?: number;
      mine_root?: string | null;
      shares: any[];
      rejected?: any[];
    }): Promise<number> {
      const key = entry.progress_url;
      return withLock(key, async () => {
        const rec = { ...(await this.load(key)) };
        const before = rec.held;
        const page = parseSharesPage({
          from: 0,
          leaf_count: entry.shares.length,
          shares: entry.shares.map((s) => ({ ...s })),
        });
        if (!page) return 0;
        page.shares.sort((a, b) => a.seq - b.seq);
        // A file with a share that isn't a header is left out whole, so
        // it can't mark the record bad.
        if (
          page.shares.some((s) => {
            const c = checkShare(s);
            return !c.ok && c.reason !== "above_target";
          })
        ) {
          return 0;
        }
        const { bad } = await this.store(key, rec, page.shares, false, false);
        const rejected = parseRejectedPage({
          from: 0,
          next: entry.rejected?.length ?? 0,
          count: entry.rejected?.length ?? 0,
          more: false,
          shares: (entry.rejected ?? []).map((s) => ({ ...s })),
        });
        if (rejected) {
          rejected.shares.sort((a, b) => a.seq - b.seq);
          await this.storeRejected(key, rec, rejected.shares, rejected.count);
        }
        // Verified when exported: its root was the mine's then.
        if (
          bad === undefined &&
          entry.status === "verified" &&
          entry.leaf_count === rec.held &&
          typeof entry.mine_root === "string"
        ) {
          await this.settle(key, rec, rec.held, entry.mine_root);
        }
        await this.save(rec);
        return rec.held - before;
      });
    },
    /** Every redemption's shares, one export per redemption, in one
     * file. Compact when not `pretty` (inside a wallet backup). */
    async exportAllJson(pretty = true): Promise<string> {
      const keys = (await sharesDb.records.toArray()).map((r) => r.key);
      const redemptions = [];
      for (const k of keys)
        redemptions.push(JSON.parse(await this.exportJson(k)));
      return JSON.stringify(
        { v: 1, kind: "hashu-wallet-shares", redemptions },
        null,
        pretty ? 1 : undefined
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
          // With the mine's timing where it gave it, so the shares can
          // be replayed (accepted time, delivered total after, sent time).
          shares: rows.map(
            ({
              seq,
              header,
              target_bits,
              ntime,
              credited_ms,
              filled_tih,
              sent_ms,
            }) => ({
              seq,
              header,
              target_bits,
              ntime,
              ...(credited_ms != null ? { credited_ms } : {}),
              ...(filled_tih != null ? { filled_tih } : {}),
              ...(sent_ms != null ? { sent_ms } : {}),
            })
          ),
          // Refused by the pool: never counted, in no tree.
          rejected: (await this.rejectedOf(key)).map(({ key: _k, ...r }) => r),
        },
        null,
        1
      );
    },
  },
});
