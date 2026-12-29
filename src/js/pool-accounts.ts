/**
 * hashu.me: pool cards. A pool account is a mining pool the user watches
 * from the Accounts tab, so they can see redeemed hashrate arrive there.
 *
 * - OCEAN and public-pool are read by BTC payout address, with no login.
 *   Both answer browser calls from any origin (CORS).
 * - Braiins Pool is read with an access-profile token. A token from a
 *   monitoring-only profile can't change anything at the pool. Braiins
 *   answers no CORS preflight (checked 2026-12-04: OPTIONS is 403, no
 *   Access-Control headers), so browsers block the answer; the card then
 *   says so ("blocked") and shows only what this wallet sent there.
 *
 * - Rigly Block Party is read by payout address from Rigly's own list of
 *   party workers on solo.ckpool.org (solo.ckpool itself has no CORS).
 *
 * Nothing here goes through a Hashu mine: the wallet calls each pool
 * itself, so a pool token never leaves the device.
 */

import {
  OTHER_POOL_ID,
  POOL_PRESETS,
  RIGLY_BLOCK_PARTY_ID,
  RIGLY_BLOCK_PARTY_PREFIX,
  type SavedPool,
  isBtcAddress,
  poolPreset,
  resolvePoolUrl,
  MAX_FALLBACK_POOLS,
} from "src/js/hashu-redeem";
import { hashpoolPoolId } from "src/js/hashpool-miner";

export { isBtcAddress };

export type PoolProvider = "ocean" | "public-pool" | "braiins" | "rigly";

export const POOL_PROVIDERS: readonly PoolProvider[] = [
  "ocean",
  "public-pool",
  "braiins",
  "rigly",
];

export type PoolAccount = {
  id: string;
  provider: PoolProvider;
  /** BTC payout address (OCEAN, public-pool, Rigly Block Party). */
  address?: string;
  /** Read-only API token (Braiins). */
  token?: string;
  /** Worker label to highlight, e.g. "hashu" for addr.hashu. */
  worker?: string;
};

export type PoolWorker = {
  name: string;
  /** Hashes per second, recent (about 5 minutes). */
  hashrate: number;
  /** Unix seconds of the last share, when the pool says. */
  lastShare?: number;
};

export type PoolStats = {
  /** Hashes per second, recent (about 5 minutes). */
  hashrate: number;
  /** Hashes per second over 24 hours, when the pool says. */
  hashrate24h?: number;
  workers: PoolWorker[];
  /** Unix seconds of the last share. */
  lastShare?: number;
  /** Sats earned in the pool's window (OCEAN: 30 days; Braiins: today). */
  earnedSats?: number;
  /** Sats the pool holds for the user, not yet paid out. */
  balanceSats?: number;
  /** Payouts the pool reports sending to this address, newest first
   * (OCEAN: its 30-day window). Not checked on chain. */
  payouts?: PoolPayout[];
  /** OCEAN, when asked from a date on (the wallet's first redemption to
   * the address): what the pool credited and paid the address since. */
  sinceSent?: PoolSince;
  /** TiH the pool itself counted, from its difficulty-1 share counts
   * (1 TiH = 256 shares). */
  counted?: PoolCount;
  /** Solo pools: best share difficulty. */
  bestDifficulty?: number;
  /** Account name at the pool (Braiins). */
  username?: string;
  /** Rigly Block Party: the whole party, and this worker's part of it. */
  party?: PartyStats;
  /** The pool has no record of this address yet. */
  empty?: boolean;
};

export type PoolPayout = {
  /** Unix seconds, as the pool reports. */
  ts: number;
  /** On-chain transaction id the pool names. */
  txid: string;
  sats: number;
};

/** What a pool reports for an address from a given time on. */
export type PoolSince = {
  /** Unix seconds the window starts. */
  from: number;
  /** Sats the pool credited the address (OCEAN: per block, TIDES). */
  earnedSats: number;
  /** Sats the pool reports paying out to the address (not checked on
   * chain). */
  paidSats: number;
};

export type PartyStats = {
  /** Hashes per second of every party worker, last 5 minutes. */
  hashrate: number;
  /** Miners in the party (each payout address once). */
  miners: number;
  /** This worker's percent of the party's recent hashrate. */
  sharePct: number;
  /** Sats this worker would get if the party found a block now. */
  rewardSats: number;
};

/**
 * What a pool's own share count covers. Pools count work in
 * difficulty-1 shares of 2^32 hashes, so 1 TiH = 256 shares.
 * - OCEAN: shares in the TIDES payout window, per worker.
 * - public-pool: shares in the last 24 hours, per worker.
 * - Braiins: shares per day for the whole account.
 * - Rigly Block Party: every share solo.ckpool counted for the worker.
 */
export type PoolCount = {
  tih: number;
  /** "worker" when the count is for the highlighted worker only. */
  scope: "worker" | "account";
  window: "tides" | "24h" | "days" | "all";
  /** For window "days": how many days the pool returned. */
  days?: number;
};

type Fetch = typeof fetch;

export const OCEAN_API = "https://api.ocean.xyz/v1";
export const PUBLIC_POOL_API = "https://public-pool.io:40557/api";
export const BRAIINS_API = "https://pool.braiins.com";
/** Rigly's list of Block Party workers on solo.ckpool.org (any origin). */
export const RIGLY_WORKERS_API =
  "https://blockparty.rigly.io/api/auctions/get-ck-workers";
/** Pool host a Block Party redemption mines to. */
export const RIGLY_POOL_HOST = "solo.ckpool.org";

/** Braiins asks for no more than one call per five seconds. */
export const MIN_REFRESH_MS: Record<PoolProvider, number> = {
  ocean: 30_000,
  "public-pool": 30_000,
  braiins: 60_000,
  rigly: 60_000,
};

export function needsAddress(p: PoolProvider): boolean {
  return p === "ocean" || p === "public-pool" || p === "rigly";
}

/** Whether the card takes a worker label to highlight. Block Party's
 * worker is the payout address itself, so it has none. */
export function hasWorkerLabel(p: PoolProvider): boolean {
  return p !== "rigly";
}

/** The full solo.ckpool worker name for a Block Party payout address. */
export function riglyWorkerName(address: string): string {
  return `${RIGLY_BLOCK_PARTY_PREFIX}.${(address ?? "").trim()}`;
}

/** Splits "addr.label" (a redemption worker name) into its parts. */
export function splitWorkerName(worker: string): {
  address: string;
  label: string;
} {
  const w = (worker ?? "").trim();
  const dot = w.indexOf(".");
  return dot < 0
    ? { address: w, label: "" }
    : { address: w.slice(0, dot), label: w.slice(dot + 1) };
}

/**
 * The pool account a redemption setting points at, when its pool is one we
 * can read by address: the user's main pool, prefilled in the Add form.
 */
export function accountFromPoolSetting(
  poolId: string,
  workerName: string
): { provider: PoolProvider; address: string; worker: string } | null {
  if (poolId === RIGLY_BLOCK_PARTY_ID) {
    const { address, label } = splitWorkerName(workerName);
    if (address !== RIGLY_BLOCK_PARTY_PREFIX || !isBtcAddress(label)) {
      return null;
    }
    return { provider: "rigly", address: label, worker: "" };
  }
  if (poolId !== "ocean" && poolId !== "public-pool") return null;
  const { address, label } = splitWorkerName(workerName);
  if (!isBtcAddress(address)) return null;
  return { provider: poolId, address, worker: label };
}

/** Validates a new account, or returns an i18n error key. */
export function validatePoolAccount(a: Partial<PoolAccount>): string | null {
  if (!a.provider || !POOL_PROVIDERS.includes(a.provider)) return "provider";
  if (needsAddress(a.provider)) {
    return isBtcAddress(a.address ?? "") ? null : "address";
  }
  return (a.token ?? "").trim().length >= 8 ? null : "token";
}

/** Short label for a card: the address shortened, or the account name. */
export function shortAddress(a: string): string {
  return a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a;
}

/** The pool's own web page for this account. */
export function poolDashboardUrl(a: PoolAccount): string {
  switch (a.provider) {
    case "ocean":
      return `https://ocean.xyz/stats/${encodeURIComponent(a.address ?? "")}`;
    case "public-pool":
      return `https://web.public-pool.io/#/app/${encodeURIComponent(
        a.address ?? ""
      )}`;
    case "rigly":
      return "https://blockparty.rigly.io/";
    default:
      return "https://pool.braiins.com/dashboard/";
  }
}

export function poolName(p: PoolProvider): string {
  return p === "ocean"
    ? "OCEAN"
    : p === "public-pool"
    ? "public-pool.io"
    : p === "rigly"
    ? "Rigly Block Party"
    : "Braiins Pool";
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** Diff-1 shares to TiH: a share is 2^32 hashes, a TiH 2^40. */
export function sharesToTih(shares: number): number {
  return shares / 256;
}
const btcToSats = (v: unknown): number => Math.round(num(v) * 1e8);

/** Hashes per second for a value in a Braiins hash_rate_unit. */
export function unitToHs(value: unknown, unit: string | undefined): number {
  const scale: Record<string, number> = {
    "h/s": 1,
    "kh/s": 1e3,
    "mh/s": 1e6,
    "gh/s": 1e9,
    "th/s": 1e12,
    "ph/s": 1e15,
    "eh/s": 1e18,
  };
  return num(value) * (scale[(unit ?? "gh/s").toLowerCase()] ?? 1e9);
}

/**
 * Hashes per second from a ckpool rate string such as "709G" or "2.33P"
 * (SI suffix, no unit). A bare number is H/s.
 */
export function parseCkRate(v: unknown): number {
  const m = /^\s*([0-9.]+(?:e[+-]?\d+)?)\s*([kmgtpez])?\s*$/i.exec(
    String(v ?? "")
  );
  if (!m) return 0;
  const scale: Record<string, number> = {
    k: 1e3,
    m: 1e6,
    g: 1e9,
    t: 1e12,
    p: 1e15,
    e: 1e18,
    z: 1e21,
  };
  return num(m[1]) * (m[2] ? scale[m[2].toLowerCase()] : 1);
}

export class PoolApiError extends Error {
  constructor(
    public code: "network" | "auth" | "http" | "format" | "blocked",
    msg = ""
  ) {
    super(msg || code);
  }
}

async function getJson(
  fetchFn: Fetch,
  url: string,
  headers?: Record<string, string>
): Promise<any> {
  let res: Response;
  try {
    res = await fetchFn(url, headers ? { headers } : undefined);
  } catch (e: any) {
    throw new PoolApiError("network", e?.message);
  }
  if (res.status === 401 || res.status === 403) throw new PoolApiError("auth");
  if (!res.ok) throw new PoolApiError("http", `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new PoolApiError("format");
  }
}

/**
 * OCEAN: hashrate per worker, sats earned over 30 days, and the shares in
 * the TIDES window, for the worker when given (statsnap/<addr>.<worker>),
 * else for the whole address.
 */
export async function fetchOcean(
  address: string,
  worker = "",
  fetchFn: Fetch = fetch,
  since?: number
): Promise<PoolStats> {
  const a = encodeURIComponent(address);
  const w = worker ? `${a}.${encodeURIComponent(worker)}` : "";
  const from = since && since > 0 ? Math.floor(since) : 0;
  // earnpay/<addr>/<start>/<end> takes unix seconds; the end runs a day
  // past now so nothing credited today is cut off.
  const until = Math.floor(Date.now() / 1000) + 86_400;
  const [rate, full, earn, snap, workerSnap, earnSince] = await Promise.all([
    getJson(fetchFn, `${OCEAN_API}/user_hashrate/${a}`),
    getJson(fetchFn, `${OCEAN_API}/user_hashrate_full/${a}`),
    getJson(fetchFn, `${OCEAN_API}/earnpay/${a}`),
    getJson(fetchFn, `${OCEAN_API}/statsnap/${a}`),
    w ? getJson(fetchFn, `${OCEAN_API}/statsnap/${w}`) : null,
    from
      ? getJson(fetchFn, `${OCEAN_API}/earnpay/${a}/${from}/${until}`)
      : null,
  ]);
  const sinceSent = from ? oceanSince(earnSince, from) : undefined;
  // OCEAN answers {"error": "..."} for a worker or address it doesn't know.
  const counted: PoolCount | undefined = workerSnap?.result
    ? {
        tih: sharesToTih(num(workerSnap.result.shares_in_tides)),
        scope: "worker",
        window: "tides",
      }
    : snap?.result && num(snap.result.shares_in_tides) > 0
    ? {
        tih: sharesToTih(num(snap.result.shares_in_tides)),
        scope: "account",
        window: "tides",
      }
    : undefined;
  const earnings: any[] = Array.isArray(earn?.result?.earnings)
    ? earn.result.earnings
    : [];
  const earnedSats = earnings.reduce(
    (s, e) => s + num(e?.satoshis_net_earned),
    0
  );
  const payouts = oceanPayouts(earn?.result?.payouts);
  // statsnap's "unpaid" (BTC): credited by OCEAN, not paid out yet.
  const balance =
    snap?.result && snap.result.unpaid !== undefined
      ? { balanceSats: btcToSats(snap.result.unpaid) }
      : {};
  // OCEAN answers {"error": "..."} for an address with no live workers.
  if (!rate?.result) {
    return {
      hashrate: 0,
      workers: [],
      earnedSats,
      ...balance,
      payouts,
      ...(sinceSent ? { sinceSent } : {}),
      counted,
      empty: earnedSats === 0 && !counted?.tih && !payouts.length,
    };
  }
  const workersObj = full?.result?.workers ?? {};
  const workers: PoolWorker[] = Object.entries(workersObj).map(
    ([name, v]: [string, any]) => {
      const w = Array.isArray(v) ? v[0] : v;
      return { name, hashrate: num(w?.hashrate_300s) };
    }
  );
  workers.sort((x, y) => y.hashrate - x.hashrate);
  return {
    hashrate: num(rate.result.hashrate_300s),
    hashrate24h: num(rate.result.hashrate_86400s),
    workers,
    lastShare: num(rate.result.lastest_share_ts) || undefined,
    earnedSats,
    ...balance,
    payouts,
    ...(sinceSent ? { sinceSent } : {}),
    counted,
  };
}

/** OCEAN's earnpay over a chosen window: sats credited per block and
 * sats paid out, counting only entries at or after `from`. */
export function oceanSince(body: any, from: number): PoolSince {
  const earnings: any[] = Array.isArray(body?.result?.earnings)
    ? body.result.earnings
    : [];
  const earnedSats = earnings
    .filter((e) => oceanTs(e?.ts) >= from)
    .reduce((s, e) => s + num(e?.satoshis_net_earned), 0);
  const paidSats = oceanPayouts(body?.result?.payouts)
    .filter((p) => p.ts >= from)
    .reduce((s, p) => s + p.sats, 0);
  return { from, earnedSats, paidSats };
}

/** An OCEAN timestamp (UTC, often without a zone) in unix seconds; 0
 * when it doesn't parse. */
function oceanTs(raw: unknown): number {
  const t = String(raw ?? "");
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

/** OCEAN's earnpay payouts (UTC timestamps without a zone), newest
 * first; entries without a txid or amount are left out. */
export function oceanPayouts(raw: unknown): PoolPayout[] {
  const list: any[] = Array.isArray(raw) ? raw : [];
  return list
    .map((p) => {
      return {
        ts: oceanTs(p?.ts),
        txid: String(p?.on_chain_txid ?? ""),
        sats: num(p?.total_satoshis_net_paid),
      };
    })
    .filter((p) => /^[0-9a-f]{64}$/i.test(p.txid) && p.sats > 0)
    .sort((x, y) => y.ts - x.ts);
}

/**
 * public-pool: live workers by name (sessions summed), best difficulty,
 * and the worker's shares over the last 24 hours. Its chart gives each
 * 10-minute bucket as shares × 2^32 / 600 (H/s), so the shares come back
 * exactly: TiH = Σ data × 600 / 2^40.
 */
export async function fetchPublicPool(
  address: string,
  worker = "",
  fetchFn: Fetch = fetch
): Promise<PoolStats> {
  const a = encodeURIComponent(address);
  const [body, group] = await Promise.all([
    getJson(fetchFn, `${PUBLIC_POOL_API}/client/${a}`),
    worker
      ? getJson(
          fetchFn,
          `${PUBLIC_POOL_API}/client/${a}/${encodeURIComponent(worker)}`
        ).catch(() => null)
      : null,
  ]);
  const chart: any[] = Array.isArray(group?.chartData) ? group.chartData : [];
  const counted: PoolCount | undefined = group
    ? {
        tih: chart.reduce((s, c) => s + (num(c?.data) * 600) / 2 ** 40, 0),
        scope: "worker",
        window: "24h",
      }
    : undefined;
  const byName = new Map<string, PoolWorker>();
  for (const s of Array.isArray(body?.workers) ? body.workers : []) {
    const name = String(s?.name ?? "");
    const seen = Date.parse(s?.lastSeen ?? "");
    const w = byName.get(name) ?? { name, hashrate: 0 };
    w.hashrate += num(s?.hashRate);
    if (Number.isFinite(seen)) {
      w.lastShare = Math.max(w.lastShare ?? 0, Math.floor(seen / 1000));
    }
    byName.set(name, w);
  }
  const workers = [...byName.values()].sort((x, y) => y.hashrate - x.hashrate);
  const lastShare = Math.max(0, ...workers.map((w) => w.lastShare ?? 0));
  return {
    hashrate: workers.reduce((s, w) => s + w.hashrate, 0),
    workers,
    lastShare: lastShare || undefined,
    bestDifficulty: num(body?.bestDifficulty) || undefined,
    counted,
    empty: workers.length === 0 && !body?.bestDifficulty,
  };
}

/**
 * Braiins: profile (hashrate, balance, today's reward), workers, and the
 * account's shares per day (hash_rate_daily total_shares), summed.
 */
export async function fetchBraiins(
  token: string,
  fetchFn: Fetch = fetch
): Promise<PoolStats> {
  const headers = { "Pool-Auth-Token": token.trim() };
  const [profile, workersBody, daily] = await Promise.all([
    getJson(fetchFn, `${BRAIINS_API}/accounts/profile/json/btc/`, headers),
    getJson(fetchFn, `${BRAIINS_API}/accounts/workers/json/btc/`, headers),
    getJson(
      fetchFn,
      `${BRAIINS_API}/accounts/hash_rate_daily/json/btc`,
      headers
    ).catch(() => null),
  ]).catch((e) => {
    // Braiins answers no CORS preflight, so a browser never sees its
    // answer: say so rather than "couldn't reach".
    throw e?.code === "network" ? new PoolApiError("blocked", e.message) : e;
  });
  const days: any[] = Array.isArray(daily?.btc) ? daily.btc : [];
  const counted: PoolCount | undefined = days.length
    ? {
        tih: sharesToTih(days.reduce((s, d) => s + num(d?.total_shares), 0)),
        scope: "account",
        window: "days",
        days: days.length,
      }
    : undefined;
  const p = profile?.btc;
  if (!p) throw new PoolApiError("format");
  const unit = p.hash_rate_unit;
  const raw = workersBody?.btc?.workers ?? {};
  const workers: PoolWorker[] = Object.entries(raw).map(
    ([name, w]: [string, any]) => ({
      // Braiins names workers "username.label"
      name: name.includes(".") ? name.slice(name.indexOf(".") + 1) : name,
      hashrate: unitToHs(w?.hash_rate_5m, w?.hash_rate_unit ?? unit),
      lastShare: num(w?.last_share) || undefined,
    })
  );
  workers.sort((x, y) => y.hashrate - x.hashrate);
  const lastShare = Math.max(0, ...workers.map((w) => w.lastShare ?? 0));
  return {
    hashrate: unitToHs(p.hash_rate_5m, unit),
    hashrate24h: unitToHs(p.hash_rate_24h, unit),
    workers,
    lastShare: lastShare || undefined,
    earnedSats: btcToSats(p.today_reward),
    balanceSats: btcToSats(p.current_balance),
    counted,
    username: profile?.username,
  };
}

/**
 * Rigly Block Party: the party's workers on solo.ckpool.org, from Rigly's
 * list. Finds this address's worker (Rigly's address, a dot, the payout
 * address) and reports its hashrate, best share and every share ckpool
 * counted for it, plus the party's total and this worker's part of the
 * block reward if the party found a block now.
 */
export async function fetchRigly(
  address: string,
  fetchFn: Fetch = fetch
): Promise<PoolStats> {
  const body = await getJson(fetchFn, RIGLY_WORKERS_API);
  const data = body?.data;
  if (!data || !Array.isArray(data.workers)) throw new PoolApiError("format");
  const overview = data.overview ?? {};
  const want = riglyWorkerName(address).toLowerCase();
  const mine = data.workers.find(
    (w: any) => String(w?.workername ?? "").toLowerCase() === want
  );
  const party: PartyStats = {
    hashrate: parseCkRate(overview.hashrate5m),
    miners: num(overview.workers) || data.workers.length,
    sharePct: num(mine?.percentage),
    rewardSats: btcToSats(mine?.reward_share_btc),
  };
  if (!mine) return { hashrate: 0, workers: [], party, empty: true };
  const hashrate =
    parseCkRate(mine.hashrate_5m_display) || num(mine.hashrate_5m_th) * 1e12;
  const lastShare = num(mine.lastshare) || undefined;
  return {
    hashrate,
    hashrate24h: parseCkRate(mine.hashrate_1d),
    workers: [{ name: address.trim(), hashrate, lastShare }],
    lastShare,
    bestDifficulty: num(mine.bestever) || undefined,
    // ckpool counts accepted difficulty: diff-1 shares.
    counted: num(mine.shares)
      ? { tih: sharesToTih(num(mine.shares)), scope: "worker", window: "all" }
      : undefined,
    party,
  };
}

export function fetchPoolStats(
  a: PoolAccount,
  fetchFn: Fetch = fetch,
  since?: number
): Promise<PoolStats> {
  switch (a.provider) {
    case "ocean":
      return fetchOcean(a.address ?? "", a.worker ?? "", fetchFn, since);
    case "public-pool":
      return fetchPublicPool(a.address ?? "", a.worker ?? "", fetchFn);
    case "rigly":
      return fetchRigly(a.address ?? "", fetchFn);
    default:
      return fetchBraiins(a.token ?? "", fetchFn);
  }
}

/** The highlighted worker's hashrate, or null when it isn't mining. */
export function workerHashrate(
  stats: PoolStats | undefined,
  label: string | undefined
): number | null {
  if (!stats || !label) return null;
  const w = stats.workers.find(
    (x) => x.name.toLowerCase() === label.toLowerCase()
  );
  return w ? w.hashrate : null;
}

/** Pool host of each provider, as it appears in a stratum URL. */
const PROVIDER_HOSTS: Record<Exclude<PoolProvider, "rigly">, RegExp> = {
  ocean: /(^|\.)ocean\.xyz$/i,
  "public-pool": /(^|\.)public-pool\.io$/i,
  braiins: /(^|\.)braiins\.com$/i,
};

/** The host of a stratum URL, without port ("" if it isn't a URL). */
export function poolHost(poolUrl: string): string {
  const m = /^[a-z0-9+]+:\/\/([^/:]+)/i.exec((poolUrl ?? "").trim());
  return m ? m[1].toLowerCase() : "";
}

export function providerForPoolUrl(poolUrl: string): PoolProvider | null {
  const host = poolHost(poolUrl);
  if (!host) return null;
  // Block Party mines at solo.ckpool.org, which isn't only Rigly's: it
  // is told apart by the worker name (see sentToAccount).
  const found = (
    Object.keys(PROVIDER_HOSTS) as (keyof typeof PROVIDER_HOSTS)[]
  ).find((p) => PROVIDER_HOSTS[p].test(host));
  return found ?? null;
}

/** TiH the wallet's redemptions sent to one pool and worker. */
export type PoolSent = {
  /** Pool host, e.g. "mine.ocean.xyz". */
  host: string;
  poolUrl: string;
  workerName: string;
  tih: number;
  /** Redemptions that sent hashes there. */
  redemptions: number;
  /** Some of it is still being delivered. */
  active: boolean;
  /** Unix seconds the first of those redemptions began, when known. */
  since?: number;
  /** A worker the user added on the pool card; nothing sent to it yet. */
  added?: boolean;
};

type SentEntry = {
  poolUrl: string;
  workerName: string;
  chargedTih: number | null;
  active: boolean;
  poolTih: { pool_url: string; worker_name: string; tih: number }[];
  /** "YYYY-MM-DD HH:mm:ss", local time, as the history saves it. */
  date?: string;
  paidDate?: string;
};

/** A history date ("YYYY-MM-DD HH:mm:ss", local time) in unix seconds;
 * 0 when it doesn't parse. */
export function historySeconds(d: string | undefined): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec(
    d ?? ""
  );
  if (!m) return 0;
  const t = new Date(
    +m[1],
    +m[2] - 1,
    +m[3],
    +m[4],
    +m[5],
    +(m[6] ?? 0)
  ).getTime();
  return Math.floor(t / 1000);
}

/**
 * TiH sent to each pool and worker, from the wallet's redemptions: the
 * mine's per-pool totals when it reported them, otherwise (finished
 * redemptions only) what delivery cost, all at the redemption's pool.
 * Largest first.
 */
export function tihSentByPool(entries: SentEntry[]): PoolSent[] {
  const byKey = new Map<string, PoolSent>();
  const addTo = (
    poolUrl: string,
    workerName: string,
    tih: number,
    active: boolean,
    seen: Set<string>,
    at: number
  ) => {
    const host = poolHost(poolUrl) || poolUrl;
    const key = `${host}\u0000${workerName}`;
    const row = byKey.get(key) ?? {
      host,
      poolUrl,
      workerName,
      tih: 0,
      redemptions: 0,
      active: false,
    };
    row.tih += tih;
    row.active = row.active || active;
    if (at > 0 && (!row.since || at < row.since)) row.since = at;
    if (!seen.has(key)) {
      row.redemptions += 1;
      seen.add(key);
    }
    byKey.set(key, row);
  };
  for (const e of entries ?? []) {
    const seen = new Set<string>();
    const at = historySeconds(e.date);
    if (e.poolTih?.length) {
      for (const p of e.poolTih) {
        if (p.tih > 0)
          addTo(p.pool_url, p.worker_name, p.tih, e.active, seen, at);
      }
    } else if (!e.active && e.chargedTih && e.chargedTih > 0 && e.poolUrl) {
      addTo(e.poolUrl, e.workerName, e.chargedTih, false, seen, at);
    }
  }
  return [...byKey.values()].sort((a, b) => b.tih - a.tih);
}

/** When the first of these rows' redemptions began (unix seconds). */
export function sentSince(rows: PoolSent[]): number | undefined {
  const times = rows.map((r) => r.since ?? 0).filter((t) => t > 0);
  return times.length ? Math.min(...times) : undefined;
}

/**
 * Each redemption's TiH at one pool host, with when it ran: from its
 * start to its end (now while it is still open). As tihSentByPool counts
 * it: the mine's report for that host, else what a finished redemption
 * to that host cost.
 */
export type SentSpan = { from: number; to: number; tih: number };

export function sentSpans(
  entries: SentEntry[],
  host: string,
  now = Date.now() / 1000
): SentSpan[] {
  const want = host.toLowerCase();
  const out: SentSpan[] = [];
  for (const e of entries ?? []) {
    let tih = 0;
    if (e.poolTih?.length) {
      for (const p of e.poolTih) {
        if (p.tih > 0 && poolHost(p.pool_url) === want) tih += p.tih;
      }
    } else if (
      !e.active &&
      e.chargedTih &&
      e.chargedTih > 0 &&
      poolHost(e.poolUrl) === want
    ) {
      tih = e.chargedTih;
    }
    const from = historySeconds(e.date);
    if (tih <= 0 || !from) continue;
    const end = e.active ? now : historySeconds(e.paidDate) || from;
    out.push({ from, to: Math.max(from, end), tih });
  }
  return out;
}

/**
 * Realized hash price: sats a pool paid for hashes over TiH sent, as
 * msat per PiH (the unit Hashu prices in). Null with nothing earned or
 * nothing sent: no price to show.
 */
export function realizedMsatPerPih(sats: number, tih: number): number | null {
  if (!(sats > 0) || !(tih > 0)) return null;
  return (sats * 1000 * 1024) / tih;
}

/**
 * The rows of tihSentByPool that went to this pool account: same pool,
 * and for address-keyed pools the same payout address. Braiins workers
 * are "username.label", matched against the account's username once known.
 */
export function sentToAccount(
  rows: PoolSent[],
  a: PoolAccount,
  username?: string
): PoolSent[] {
  if (a.provider === "rigly") {
    const want = riglyWorkerName(a.address ?? "").toLowerCase();
    return rows.filter(
      (r) =>
        poolHost(r.poolUrl) === RIGLY_POOL_HOST &&
        r.workerName.trim().toLowerCase() === want
    );
  }
  return rows.filter((r) => {
    if (providerForPoolUrl(r.poolUrl) !== a.provider) return false;
    const { address } = splitWorkerName(r.workerName);
    if (needsAddress(a.provider)) return address === a.address;
    return !username || address.toLowerCase() === username.toLowerCase();
  });
}

/**
 * A pool card the wallet adds by itself, for a pool its redemptions sent
 * hashes to that no card the user added covers yet. It shows only the
 * wallet's own records (pool, worker, TiH sent) and calls no pool.
 */
export type AutoPoolCard = {
  /** Stable key, used to hide the card: provider and payout address
   * when the pool is read by address, else the pool host. */
  key: string;
  host: string;
  poolUrl: string;
  /** The pool's display name: a known pool's, else its host. */
  name: string;
  /** A pool this wallet can read stats from, when it is one. */
  provider: PoolProvider | null;
  /** Payout address (address pools) or account name (Braiins), else "". */
  owner: string;
  /** Worker names the redemptions mined as, most TiH first. */
  workers: string[];
  tih: number;
  redemptions: number;
  /** Some of it is still being delivered. */
  active: boolean;
  /** The rows of tihSentByPool on this card, most TiH first. */
  sent: PoolSent[];
  /** A full card for this pool, prefilled, when the wallet can read the
   * pool's own stats without a secret. Adding it is the user's choice. */
  setup: Omit<PoolAccount, "id"> | null;
  /** Hashpool: the mine whose stratum this is. Its unconverted ehash
   * (pending, per day) shows on this card. */
  mintUrl?: string;
};

/** A Hashpool mine in the wallet, and the stratum its shares come from. */
export type HashpoolStratum = { mintUrl: string; host: string; port: number };

export const HASHPOOL_NAME = "Hashpool";

/** Hashpool's hosted mint, filled in when the user adds Hashpool as a
 * pool. Its stratum card (under Pools) comes from the mint's settings. */
export const HASHPOOL_MINT_URL = "https://mint.hashpool.dev";

/**
 * The auto cards with Hashpool's stratum cards tied to their mines: the
 * card of a Hashpool mine's stratum host gets the mine's URL (its
 * unconverted ehash shows there, not on the mine's card under Mints), and
 * a Hashpool mine whose stratum has no card yet gets an empty one, so
 * that ehash always has a card. Hidden cards stay hidden.
 */
export function withHashpoolCards(
  cards: AutoPoolCard[],
  stratums: HashpoolStratum[],
  hidden: string[] = []
): AutoPoolCard[] {
  const out = cards.map((c) => {
    const s = stratums.find((x) => x.host === c.host);
    return s ? { ...c, name: HASHPOOL_NAME, mintUrl: s.mintUrl } : c;
  });
  for (const s of stratums) {
    const key = `host:${s.host}`;
    if (out.some((c) => c.host === s.host) || hidden.includes(key)) continue;
    out.push({
      key,
      host: s.host,
      poolUrl: `stratum+tcp://${s.host}:${s.port}`,
      name: HASHPOOL_NAME,
      provider: null,
      owner: "",
      workers: [],
      tih: 0,
      redemptions: 0,
      active: false,
      sent: [],
      setup: null,
      mintUrl: s.mintUrl,
    });
  }
  return out;
}

/**
 * The auto cards plus a card for each pool the user added by its stratum
 * URL (Add pool > Custom), for a pool no card covers yet. Such a card
 * starts empty and shows the TiH this wallet sends there, from its own
 * records; it calls no pool. Hidden cards stay hidden.
 */
export function withCustomPools(
  cards: AutoPoolCard[],
  poolUrls: string[],
  hidden: string[] = []
): AutoPoolCard[] {
  const out = [...cards];
  for (const poolUrl of poolUrls) {
    const host = poolHost(poolUrl);
    const key = `host:${host}`;
    if (!host || hidden.includes(key) || out.some((c) => c.host === host))
      continue;
    out.push({
      key,
      host,
      poolUrl,
      name: poolNameForHost(host),
      provider: null,
      owner: "",
      workers: [],
      tih: 0,
      redemptions: 0,
      active: false,
      sent: [],
      setup: null,
    });
  }
  return out;
}

/** The display name of a pool host: the pool picker's name without its
 * "(solo, lottery)" note, else the host. */
export function poolNameForHost(host: string): string {
  const preset = POOL_PRESETS.find((p) => poolHost(p.url) === host);
  return preset ? preset.name.replace(/\s*\(.*\)$/, "") : host;
}

/** The name of the pool a redemption went to, for sentences ("Mined 4
 * PiH at Braiins Pool"): Hashpool for a Hashpool mine's stratum, a known
 * pool's name (Rigly told apart by worker name), else its host. "" when
 * the URL has no host. */
export function poolDisplayName(
  poolUrl: string,
  workerName = "",
  hashpools: HashpoolStratum[] = []
): string {
  const host = poolHost(poolUrl ?? "");
  if (!host) return "";
  if (hashpools.some((h) => h.host === host)) return HASHPOOL_NAME;
  const { provider } = autoKeyOf({
    host,
    poolUrl,
    workerName,
  } as PoolSent);
  return provider ? poolName(provider) : poolNameForHost(host);
}

/** Which auto card a row of tihSentByPool belongs to. */
export function autoKeyOf(r: PoolSent): {
  key: string;
  provider: PoolProvider | null;
  owner: string;
} {
  const host = poolHost(r.poolUrl) || r.host;
  const { address, label } = splitWorkerName(r.workerName);
  if (
    host === RIGLY_POOL_HOST &&
    address === RIGLY_BLOCK_PARTY_PREFIX &&
    isBtcAddress(label)
  ) {
    return { key: `rigly:${label}`, provider: "rigly", owner: label };
  }
  const provider = providerForPoolUrl(r.poolUrl);
  if (provider && needsAddress(provider) && isBtcAddress(address)) {
    return { key: `${provider}:${address}`, provider, owner: address };
  }
  return {
    key: `host:${host}`,
    provider,
    owner: provider === "braiins" ? address : "",
  };
}

/**
 * Auto pool cards: what the wallet's redemptions sent, grouped by pool
 * (and payout address, for pools read by address), leaving out what a
 * card the user added already shows and the cards they hid. Largest first.
 */
export function autoPoolCards(
  rows: PoolSent[],
  accounts: PoolAccount[],
  hidden: string[] = []
): AutoPoolCard[] {
  const claimed = new Set<PoolSent>();
  for (const a of accounts ?? []) {
    for (const r of sentToAccount(rows, a)) claimed.add(r);
  }
  const hide = new Set(hidden ?? []);
  const byKey = new Map<string, AutoPoolCard>();
  const workerTih = new Map<string, Map<string, number>>();
  for (const r of rows ?? []) {
    if (claimed.has(r) || (r.tih <= 0 && !r.added)) continue;
    const { key, provider, owner } = autoKeyOf(r);
    if (hide.has(key)) continue;
    const host = poolHost(r.poolUrl) || r.host;
    const card = byKey.get(key) ?? {
      key,
      host,
      poolUrl: r.poolUrl,
      name: provider ? poolName(provider) : poolNameForHost(host),
      provider,
      owner,
      workers: [],
      tih: 0,
      redemptions: 0,
      active: false,
      sent: [],
      setup: null,
    };
    card.sent.push(r);
    card.tih += r.tih;
    card.redemptions += r.redemptions;
    card.active = card.active || r.active;
    byKey.set(key, card);
    const w = workerTih.get(key) ?? new Map<string, number>();
    w.set(r.workerName, (w.get(r.workerName) ?? 0) + r.tih);
    workerTih.set(key, w);
  }
  const cards = [...byKey.values()];
  for (const c of cards) {
    c.sent.sort((a, b) => b.tih - a.tih);
    const w = workerTih.get(c.key) as Map<string, number>;
    c.workers = [...w.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
    if (c.provider && needsAddress(c.provider) && c.owner) {
      c.setup = {
        provider: c.provider,
        address: c.owner,
        ...(hasWorkerLabel(c.provider)
          ? { worker: splitWorkerName(c.workers[0]).label }
          : {}),
      };
    }
  }
  return cards.sort((a, b) => b.tih - a.tih);
}

/** An auto card's account line: the payout address or account, else its
 * first worker (and how many more), else the pool host. */
export function autoCardWho(
  card: AutoPoolCard,
  more: (worker: string, n: number) => string
): string {
  if (card.owner) return shortAddress(card.owner);
  const base = shortAddress(card.workers[0] || card.host);
  const n = card.workers.length - 1;
  return n > 0 ? more(base, n) : base;
}

/**
 * A worker name split the way its pool reads it: the account the pool
 * pays, and the label after it. Most pools pay the part before the first
 * dot ("account.label"). Rigly Block Party is the other way round: the
 * part before the dot is Rigly's own address, and the account is the
 * payout address after it, with no label.
 */
export function workerParts(
  poolUrl: string,
  workerName: string
): { account: string; label: string } {
  const { address, label } = splitWorkerName(workerName);
  if (
    poolHost(poolUrl) === RIGLY_POOL_HOST &&
    address === RIGLY_BLOCK_PARTY_PREFIX &&
    isBtcAddress(label)
  ) {
    return { account: label, label: "" };
  }
  return { account: address, label };
}

/** One worker on a pool card: a worker name the wallet redeemed to. */
export type CardWorker = PoolSent & { label: string };

/** A pool card's workers, grouped by the account the pool pays. */
export type CardAccount = {
  account: string;
  tih: number;
  workers: CardWorker[];
};

/**
 * The workers on a pool card, grouped by account, most TiH first, from
 * the wallet's own records (rows of tihSentByPool already on the card).
 */
export function cardAccounts(rows: PoolSent[]): CardAccount[] {
  const byAccount = new Map<string, CardAccount>();
  for (const r of rows ?? []) {
    if (r.tih <= 0 && !r.added) continue;
    const { account, label } = workerParts(r.poolUrl, r.workerName);
    const g = byAccount.get(account) ?? { account, tih: 0, workers: [] };
    g.tih += r.tih;
    g.workers.push({ ...r, label });
    byAccount.set(account, g);
  }
  const groups = [...byAccount.values()];
  for (const g of groups) g.workers.sort((a, b) => b.tih - a.tih);
  return groups.sort((a, b) => b.tih - a.tih);
}

/** The pool choice in settings that sends redemptions to a pool and
 * worker: a known pool's preset (with its current URL), else "other". */
export type PoolChoice = {
  poolId: string;
  /** The stratum URL for "other"; "" for a preset, which has its own. */
  poolUrl: string;
  workerName: string;
};

export function poolChoiceFor(
  poolUrl: string,
  workerName: string,
  hashpools: HashpoolStratum[] = []
): PoolChoice {
  const host = poolHost(poolUrl);
  const worker = (workerName ?? "").trim();
  // A Hashpool mine's stratum is picked as that mine (shown as Hashpool
  // in the pool picker, and its mining key follows key rotation), not as
  // a typed-in "Other pool".
  const hashpool = host && hashpools.find((h) => h.host === host);
  if (hashpool) {
    return {
      poolId: hashpoolPoolId(hashpool.mintUrl),
      poolUrl: (poolUrl ?? "").trim(),
      workerName: worker,
    };
  }
  if (
    workerParts(poolUrl, worker).account !== splitWorkerName(worker).address
  ) {
    return { poolId: RIGLY_BLOCK_PARTY_ID, poolUrl: "", workerName: worker };
  }
  const preset = POOL_PRESETS.find(
    (p) => !p.workerPrefix && host && poolHost(p.url) === host
  );
  return preset
    ? { poolId: preset.id, poolUrl: "", workerName: worker }
    : {
        poolId: OTHER_POOL_ID,
        poolUrl: (poolUrl ?? "").trim(),
        workerName: worker,
      };
}

/** The preset pool each card provider mines at. */
export const PROVIDER_POOL_ID: Record<PoolProvider, string> = {
  ocean: "ocean",
  "public-pool": "public-pool",
  braiins: "braiins",
  rigly: RIGLY_BLOCK_PARTY_ID,
};

/**
 * The pool choice for a card the wallet hasn't redeemed to yet, built
 * from the card itself: the payout address, or the Braiins username once
 * the pool has told us, with no label (the mine labels it with its name). null when the card
 * doesn't say enough (a Braiins card whose username is unknown).
 */
export function accountPoolChoice(
  a: PoolAccount,
  username?: string
): PoolChoice | null {
  const poolId = PROVIDER_POOL_ID[a.provider];
  if (a.provider === "rigly") {
    return {
      poolId,
      poolUrl: "",
      workerName: riglyWorkerName(a.address ?? ""),
    };
  }
  const account = needsAddress(a.provider) ? a.address : username;
  if (!account) return null;
  // No label: the mine adds its own name as the worker label.
  return { poolId, poolUrl: "", workerName: account };
}

/** The pool and worker the settings send redemptions to. */
export type PoolSetting = {
  hashuPoolId: string;
  hashuPoolUrl: string;
  hashuWorkerName: string;
  hashuWorkerPassword: string;
  hashuFallbackPools: SavedPool[];
};

export const sameWorker = (a: string, b: string) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** Whether the settings send redemptions to this pool and worker. */
export function isDefaultPool(
  s: Pick<PoolSetting, "hashuPoolId" | "hashuPoolUrl" | "hashuWorkerName">,
  poolUrl: string,
  workerName: string
): boolean {
  const host = poolHost(resolvePoolUrl(s.hashuPoolId, s.hashuPoolUrl ?? ""));
  return (
    !!host &&
    host === poolHost(poolUrl) &&
    sameWorker(s.hashuWorkerName, workerName)
  );
}

/** The stratum URL a choice sends to. */
export function choiceUrl(c: PoolChoice): string {
  return resolvePoolUrl(c.poolId, c.poolUrl);
}

/**
 * Makes a choice the pool redemptions go to, as if its card moved to the
 * top: the pool it replaces becomes backup 1 and the backups move down
 * one (at most MAX_FALLBACK_POOLS kept). A backup that is now the main
 * pool leaves the backups. The worker password stays when the pool is
 * the same one, else it is cleared (the old one goes with its pool),
 * unless `password` is given (an added worker's own).
 */
export function setDefaultPool(
  s: PoolSetting,
  c: PoolChoice,
  password?: string
): void {
  const url = choiceUrl(c);
  const oldUrl = resolvePoolUrl(s.hashuPoolId, s.hashuPoolUrl ?? "");
  const samePool = poolHost(oldUrl) === poolHost(url);
  const sameEntry = samePool && sameWorker(s.hashuWorkerName, c.workerName);
  const old: SavedPool = {
    poolId: s.hashuPoolId,
    poolUrl: s.hashuPoolUrl ?? "",
    workerName: s.hashuWorkerName ?? "",
    workerPassword: s.hashuWorkerPassword ?? "",
  };
  s.hashuPoolId = c.poolId;
  s.hashuPoolUrl = c.poolUrl;
  s.hashuWorkerName = c.workerName;
  if (password !== undefined && password !== "")
    s.hashuWorkerPassword = password;
  else if (!samePool) s.hashuWorkerPassword = "";
  const backups = s.hashuFallbackPools ?? [];
  const kept = backups.filter(
    (b) =>
      !(
        poolHost(resolvePoolUrl(b.poolId, b.poolUrl ?? "")) === poolHost(url) &&
        sameWorker(b.workerName, c.workerName)
      )
  );
  const demoted =
    !sameEntry && poolHost(oldUrl) && (old.workerName ?? "").trim()
      ? [old]
      : [];
  const next = [...demoted, ...kept].slice(0, MAX_FALLBACK_POOLS);
  const changed =
    next.length !== backups.length || next.some((b, i) => b !== backups[i]);
  if (changed) s.hashuFallbackPools = next;
}

/**
 * The worker the first card at a pool's host shows (cards in their
 * order), the default for the Redeem to pool worker field. "" when no
 * card at that host has one.
 */
export function cardWorkerAt(
  cards: { choice?: PoolChoice | null }[],
  poolUrl: string
): string {
  const host = poolHost(poolUrl);
  if (!host) return "";
  for (const c of cards) {
    if (!c.choice || !c.choice.workerName.trim()) continue;
    if (poolHost(choiceUrl(c.choice)) === host) return c.choice.workerName;
  }
  return "";
}

/** The name a pool choice shows: its preset's, else its host. */
export function choiceName(c: PoolChoice): string {
  const preset = poolPreset(c.poolId);
  return preset
    ? preset.name.replace(/\s*\(.*\)$/, "")
    : poolHost(c.poolUrl) || c.poolUrl;
}

/** Where an open redemption is mining, as a sent row: the last pool the
 * mine reported for it, else the pool it was asked to mine to. */
export function redemptionPoolRow(e: SentEntry): PoolSent {
  const last = e.poolTih?.length ? e.poolTih[e.poolTih.length - 1] : null;
  const poolUrl = last?.pool_url || e.poolUrl;
  const workerName = last ? last.worker_name : e.workerName;
  return {
    host: poolHost(poolUrl) || poolUrl,
    poolUrl,
    workerName,
    tih: 0,
    redemptions: 1,
    active: e.active,
  };
}

/** The pool card that shows a redemption: a card the user added
 * ({ id }), else a card the wallet added by itself ({ auto }), else null
 * (no card covers its pool, or the user hid it). */
export function poolCardForRedemption(
  e: SentEntry,
  accounts: PoolAccount[],
  autoCards: AutoPoolCard[],
  usernames: Record<string, string | undefined> = {}
): { id: string } | { auto: string } | null {
  const row = redemptionPoolRow(e);
  for (const a of accounts ?? []) {
    if (sentToAccount([row], a, usernames[a.id]).length) return { id: a.id };
  }
  const { key } = autoKeyOf(row);
  return autoCards.some((c) => c.key === key) ? { auto: key } : null;
}

/** A pool and worker name the wallet has used: a redemption or a pool
 * card. A worker the user added may carry its password. */
export type WorkerUse = {
  poolUrl: string;
  workerName: string;
  password?: string;
};

/** The password the user gave an added worker at a pool, else "". */
export function addedPassword(
  added: WorkerUse[] = [],
  poolUrl: string,
  workerName: string
): string {
  const host = poolHost(poolUrl);
  if (!host) return "";
  const w = (added ?? []).find(
    (a) => poolHost(a.poolUrl) === host && sameWorker(a.workerName, workerName)
  );
  return w?.password ?? "";
}

/** Gives the primary pool or a backup this password, where it uses the
 * worker. Returns whether one did. */
export function setSlotPassword(
  s: PoolSetting,
  poolUrl: string,
  workerName: string,
  password: string
): boolean {
  let hit = false;
  if (isDefaultPool(s, poolUrl, workerName)) {
    s.hashuWorkerPassword = password;
    hit = true;
  }
  const host = poolHost(poolUrl);
  const backups = s.hashuFallbackPools ?? [];
  if (
    host &&
    backups.some(
      (b) =>
        poolHost(resolvePoolUrl(b.poolId, b.poolUrl ?? "")) === host &&
        sameWorker(b.workerName, workerName)
    )
  ) {
    s.hashuFallbackPools = backups.map((b) =>
      poolHost(resolvePoolUrl(b.poolId, b.poolUrl ?? "")) === host &&
      sameWorker(b.workerName, workerName)
        ? { ...b, workerPassword: password }
        : b
    );
    hit = true;
  }
  return hit;
}

/**
 * The places this wallet has named a worker, most recent first: its
 * redemptions (the worker each asked for, then the workers the mine
 * reported sending to, which cover backup pools), then the pool cards
 * the user added. Workers added on a pool card come before all of them.
 * Not the pool settings: those are the fields being
 * edited, so a half-typed name would suggest itself.
 */
export function workerUses(
  entries: SentEntry[],
  accounts: PoolAccount[] = [],
  added: WorkerUse[] = []
): WorkerUse[] {
  // Workers added on a pool card come first: the user named them to use.
  const out: WorkerUse[] = [...(added ?? [])];
  for (const e of entries ?? []) {
    out.push({ poolUrl: e.poolUrl, workerName: e.workerName });
    for (const p of e.poolTih ?? []) {
      out.push({ poolUrl: p.pool_url, workerName: p.worker_name });
    }
  }
  for (const a of accounts ?? []) {
    const c = accountPoolChoice(a);
    if (!c) continue;
    const label = a.worker?.trim();
    const workerName =
      label && a.provider !== "rigly"
        ? `${c.workerName}.${label}`
        : c.workerName;
    out.push({ poolUrl: choiceUrl(c), workerName });
  }
  return out;
}

/** The key a worker name the user removed from a pool's suggestions is
 * kept under: pool host and name, case ignored. */
export function hiddenWorkerKey(poolUrlOrHost: string, workerName: string) {
  const host = poolHost(poolUrlOrHost) || (poolUrlOrHost ?? "").toLowerCase();
  return `${host}\u0000${(workerName ?? "").trim().toLowerCase()}`;
}

/**
 * The worker names this wallet has used at a pool's host, most recent
 * first, each once (case ignored), leaving out names the user removed
 * from the list (`hidden`, keys of hiddenWorkerKey). None for a Hashpool mine's stratum:
 * there the worker is the wallet's current mining key, which the pool
 * picker fills in, and an older key would mine for a key it no longer
 * uses.
 */
export function pastWorkers(
  poolUrl: string,
  uses: WorkerUse[],
  hashpools: HashpoolStratum[] = [],
  hidden: string[] = []
): string[] {
  const host = poolHost(poolUrl);
  if (!host || hashpools.some((h) => h.host === host)) return [];
  const out: string[] = [];
  for (const u of uses ?? []) {
    const w = (u.workerName ?? "").trim();
    if (!w || poolHost(u.poolUrl) !== host) continue;
    if (hidden.includes(hiddenWorkerKey(host, w))) continue;
    if (!out.some((o) => sameWorker(o, w))) out.push(w);
  }
  return out;
}

/**
 * The rows pool cards are built from: what was sent, then a 0 TiH row for
 * each worker the user added that nothing was sent to yet. An added worker
 * with a new payout address (OCEAN, Rigly) gets a card of its own.
 */
export function withAddedWorkers(
  rows: PoolSent[],
  added: WorkerUse[] = []
): PoolSent[] {
  const out = [...(rows ?? [])];
  for (const a of added ?? []) {
    const host = poolHost(a.poolUrl);
    if (!host) continue;
    const have = out.some(
      (r) =>
        poolHost(r.poolUrl) === host && sameWorker(r.workerName, a.workerName)
    );
    if (have) continue;
    out.push({
      host,
      poolUrl: a.poolUrl,
      workerName: a.workerName,
      tih: 0,
      redemptions: 0,
      active: false,
      added: true,
    });
  }
  return out;
}

/** The stratum URL a pool card the user added sends to. */
export function accountPoolUrl(a: PoolAccount): string {
  return choiceUrl({
    poolId: PROVIDER_POOL_ID[a.provider],
    poolUrl: "",
    workerName: "",
  });
}

/** Why a worker name can't be added: "" when it can. */
export function workerNameError(workerName: string): string {
  const w = (workerName ?? "").trim();
  if (!w || w.endsWith(".")) return "empty";
  if (/\s/.test(w)) return "spaces";
  return "";
}

/**
 * The worker rows a pool card lists: its sent rows, less the workers the
 * user removed (their TiH stays on the card and in the history), then the
 * workers the user added at the card's host that nothing was sent to yet.
 */
export function cardWorkerRows(
  rows: PoolSent[],
  host: string,
  added: WorkerUse[] = [],
  hidden: string[] = []
): PoolSent[] {
  const isHidden = (w: string) => hidden.includes(hiddenWorkerKey(host, w));
  const out = (rows ?? []).filter((r) => !isHidden(r.workerName));
  for (const a of added ?? []) {
    if (!host || poolHost(a.poolUrl) !== host || isHidden(a.workerName))
      continue;
    if ((rows ?? []).some((r) => sameWorker(r.workerName, a.workerName)))
      continue;
    if (out.some((r) => sameWorker(r.workerName, a.workerName))) continue;
    out.push({
      host,
      poolUrl: a.poolUrl,
      workerName: a.workerName,
      tih: 0,
      redemptions: 0,
      active: false,
      added: true,
    });
  }
  return out;
}
