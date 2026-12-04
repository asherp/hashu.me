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
  RIGLY_BLOCK_PARTY_ID,
  RIGLY_BLOCK_PARTY_PREFIX,
  isBtcAddress,
} from "src/js/hashu-redeem";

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
  fetchFn: Fetch = fetch
): Promise<PoolStats> {
  const a = encodeURIComponent(address);
  const w = worker ? `${a}.${encodeURIComponent(worker)}` : "";
  const [rate, full, earn, snap, workerSnap] = await Promise.all([
    getJson(fetchFn, `${OCEAN_API}/user_hashrate/${a}`),
    getJson(fetchFn, `${OCEAN_API}/user_hashrate_full/${a}`),
    getJson(fetchFn, `${OCEAN_API}/earnpay/${a}`),
    getJson(fetchFn, `${OCEAN_API}/statsnap/${a}`),
    w ? getJson(fetchFn, `${OCEAN_API}/statsnap/${w}`) : null,
  ]);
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
  // OCEAN answers {"error": "..."} for an address with no live workers.
  if (!rate?.result) {
    return {
      hashrate: 0,
      workers: [],
      earnedSats,
      counted,
      empty: earnedSats === 0 && !counted?.tih,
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
    counted,
  };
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
  fetchFn: Fetch = fetch
): Promise<PoolStats> {
  switch (a.provider) {
    case "ocean":
      return fetchOcean(a.address ?? "", a.worker ?? "", fetchFn);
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
};

type SentEntry = {
  poolUrl: string;
  workerName: string;
  chargedTih: number | null;
  active: boolean;
  poolTih: { pool_url: string; worker_name: string; tih: number }[];
};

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
    seen: Set<string>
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
    if (!seen.has(key)) {
      row.redemptions += 1;
      seen.add(key);
    }
    byKey.set(key, row);
  };
  for (const e of entries ?? []) {
    const seen = new Set<string>();
    if (e.poolTih?.length) {
      for (const p of e.poolTih) {
        if (p.tih > 0) addTo(p.pool_url, p.worker_name, p.tih, e.active, seen);
      }
    } else if (!e.active && e.chargedTih && e.chargedTih > 0 && e.poolUrl) {
      addTo(e.poolUrl, e.workerName, e.chargedTih, false, seen);
    }
  }
  return [...byKey.values()].sort((a, b) => b.tih - a.tih);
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
