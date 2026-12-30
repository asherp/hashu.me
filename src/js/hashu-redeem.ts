import {
  HASHES_PER_TIH,
  isDisplayUnit,
  isEnergyDisplayUnit,
  energyJPerTh,
  assumedMark,
  type DeliveryTier,
  type DisplayUnit,
  type MintDelivery,
} from "src/js/hashu";

/**
 * Redeeming TiH vouchers as hashrate on a Hashu mint.
 *
 * A Hashu mint offers the NUT-05 melt method `hashrate` for its `tih`
 * unit. The melt quote's `request` is a JSON string naming the pool and
 * worker that should receive the hashrate. The quote's `amount` is the
 * floor the redeemer pays however little is delivered; its `fee_reserve`
 * is the rest, refunded as NUT-08 change for whatever goes undelivered.
 * So the wallet's normal melt flow (blank outputs for the fee reserve,
 * change on settle) handles redemption with change back.
 *
 * The melt stays PENDING while shares go to the pool, typically minutes
 * to hours, then turns PAID when the redemption completes or is stopped.
 */

/** NUT-05 method name for hashrate redemption. */
export const HASHRATE_METHOD = "hashrate";

/** Pools the Hashu checkout offers, with a worker name hint for each. */
export type PoolPreset = {
  id: string;
  name: string;
  url: string;
  worker: string;
  hint: string;
  /**
   * Fixed first part of the worker name. The user types only what comes
   * after the dot (their BTC payout address) and the wallet sends
   * `${workerPrefix}.${input}`.
   */
  workerPrefix?: string;
};

/**
 * Rigly Block Party: everyone mines solo on solo.ckpool.org under Rigly's
 * address, with their own payout address after the dot. Rigly shares a
 * block it finds by each worker's contribution. Rigly says the address
 * rarely changes; this is the one place to update it.
 * https://blockparty.rigly.io/
 */
export const RIGLY_BLOCK_PARTY_PREFIX = "3Gk1GfP3bHA6M2ZzK5mHdqbWN1iNsqAenH";
export const RIGLY_BLOCK_PARTY_ID = "rigly-block-party";

/**
 * Mirrors the checkout page's pool list (hashu-cli/src/checkout.html,
 * guides at /redeem/<id>.html on the mint).
 */
export const POOL_PRESETS: PoolPreset[] = [
  {
    id: "ocean",
    name: "OCEAN",
    url: "stratum+tcp://mine.ocean.xyz:3334",
    worker: "bc1q…",
    hint: "Your BTC address, plus an optional .label (without one, the mine's name is the label). No account needed.",
  },
  {
    id: "braiins",
    name: "Braiins Pool",
    url: "stratum+ssl://stratum.braiins.com:3443",
    worker: "username",
    hint: "Your Braiins account username, plus an optional .label (without one, the mine's name is the label). Connects over TLS.",
  },
  {
    id: "viabtc",
    name: "ViaBTC",
    url: "stratum+tcp://btc.viabtc.io:3333",
    worker: "subaccount",
    hint: "Your ViaBTC sub-account, plus an optional .label. Check the spelling: ViaBTC accepts unknown names.",
  },
  {
    id: "f2pool",
    name: "F2Pool",
    url: "stratum+tcp://btc.f2pool.com:1314",
    worker: "account",
    hint: "Your F2Pool account name, plus an optional .label. Check the spelling: F2Pool accepts unknown names.",
  },
  {
    id: "foundry",
    name: "Foundry USA",
    url: "stratum+tcp://btc.foundryusapool.com:3333",
    worker: "account",
    hint: "Your Foundry account, plus an optional .label. Take the exact URL from your Foundry portal.",
  },
  {
    id: "ckpool-solo",
    name: "solo.ckpool.org (solo, lottery)",
    url: "stratum+tcp://solo.ckpool.org:3333",
    worker: "bc1q…",
    hint: "Your BTC address, plus an optional .label. Pays only if a block is found.",
  },
  {
    id: "public-pool",
    name: "public-pool.io (solo, lottery)",
    url: "stratum+ssl://public-pool.io:4333",
    worker: "bc1q…",
    hint: "Your BTC address, plus an optional .label. Pays only if a block is found.",
  },
  {
    id: RIGLY_BLOCK_PARTY_ID,
    name: "Rigly Block Party (solo, shared)",
    url: "stratum+tcp://solo.ckpool.org:3333",
    worker: "bc1q…",
    hint: "Only your BTC payout address. Rigly's address goes in front.",
    workerPrefix: RIGLY_BLOCK_PARTY_PREFIX,
  },
];

/** Loose check for a mainnet or testnet BTC address (base58 or bech32). */
export function isBtcAddress(s: string): boolean {
  const a = (s ?? "").trim();
  return (
    /^(bc1|tb1|bcrt1)[02-9ac-hj-np-z]{8,87}$/i.test(a) ||
    /^[13mn2][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)
  );
}

/**
 * What the worker field shows for a saved worker name: for a pool with a
 * fixed prefix, only the part after `prefix.`.
 */
export function workerInputFor(poolId: string, workerName: string): string {
  const prefix = poolPreset(poolId)?.workerPrefix;
  const w = workerName ?? "";
  return prefix && w.startsWith(`${prefix}.`) ? w.slice(prefix.length + 1) : w;
}

/**
 * The worker name to save for what the user typed: for a pool with a
 * fixed prefix, `prefix.input` (a pasted full name is kept as it is).
 * Empty input stays empty, so "no worker yet" still reads as empty.
 */
export function workerNameFor(poolId: string, input: string): string {
  const prefix = poolPreset(poolId)?.workerPrefix;
  const v = (input ?? "").trim();
  if (!prefix || !v) return input ?? "";
  return v.startsWith(`${prefix}.`) ? v : `${prefix}.${v}`;
}

/**
 * Past worker names as a pool's worker field shows them: for a pool with
 * a fixed prefix, the part after it, and only names that pool would take.
 */
export function workerOptionsFor(poolId: string, names: string[]): string[] {
  const prefix = poolPreset(poolId)?.workerPrefix;
  const ok = prefix
    ? (names ?? []).filter((n) => workerNameValid(poolId, n))
    : names ?? [];
  return ok.map((n) => workerInputFor(poolId, n));
}

/**
 * Whether a worker name will do for this pool: non-empty, and for a pool
 * with a fixed prefix, exactly `prefix.<BTC address>` (Rigly reads the
 * part after the dot as the payout address, so a label would break it).
 */
export function workerNameValid(poolId: string, workerName: string): boolean {
  const w = (workerName ?? "").trim();
  if (!w) return false;
  const prefix = poolPreset(poolId)?.workerPrefix;
  if (!prefix) return true;
  return w.startsWith(`${prefix}.`) && isBtcAddress(w.slice(prefix.length + 1));
}

/** A backup pool in a melt request (`fallback_pools`). */
export type FallbackPoolRequest = {
  pool_url: string;
  worker_name: string;
  worker_password?: string;
};

export type HashrateRequest = {
  pool_url: string;
  worker_name: string;
  worker_password?: string;
  amount_tih: number;
  nonce?: string;
  fallback_pools?: FallbackPoolRequest[];
  stop_hash?: string;
};

/** Most backup pools a Hashu mint takes after the main one. */
export const MAX_FALLBACK_POOLS = 3;

/** A backup pool as saved in settings (same shape as the main pool). */
export type SavedPool = {
  poolId: string;
  poolUrl: string;
  workerName: string;
  workerPassword: string;
};

/** A blank backup pool entry for settings. */
export function emptySavedPool(): SavedPool {
  return {
    poolId: OTHER_POOL_ID,
    poolUrl: "",
    workerName: "",
    workerPassword: "",
  };
}

/**
 * The saved backup pools that are filled in well enough to send: a
 * stratum URL the proxy can dial and a worker name. Half-filled entries
 * are skipped rather than failing the redemption. At most `max`.
 */
export function fallbackPoolsFor(
  saved: SavedPool[] | undefined,
  max: number = MAX_FALLBACK_POOLS
): FallbackPoolRequest[] {
  const out: FallbackPoolRequest[] = [];
  for (const p of saved ?? []) {
    const url = resolvePoolUrl(p.poolId, p.poolUrl ?? "");
    const worker = (p.workerName ?? "").trim();
    if (!isStratumUrl(url) || !workerNameValid(p.poolId, worker)) continue;
    const f: FallbackPoolRequest = {
      pool_url: url.trim(),
      worker_name: worker,
    };
    const pw = p.workerPassword?.trim();
    if (pw) f.worker_password = pw;
    out.push(f);
    if (out.length >= max) break;
  }
  return out;
}

/** Pool choice id for a pool that isn't in POOL_PRESETS. */
export const OTHER_POOL_ID = "other";

export function poolPreset(poolId: string): PoolPreset | undefined {
  return POOL_PRESETS.find((p) => p.id === poolId);
}

/** The stratum URL for a saved pool choice: the preset's, else the custom one. */
export function resolvePoolUrl(poolId: string, customUrl: string): string {
  return poolPreset(poolId)?.url ?? customUrl.trim();
}

/** Lowercase host and port of a pool URL or a `host[:port]` entry. */
function poolHostPort(s: string): { host: string; port: number | null } | null {
  const rest = s.includes("://") ? s.split("://")[1] : s;
  const hp = rest.split("/")[0];
  let host = hp;
  let port: number | null = null;
  const v6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(hp);
  if (v6) {
    host = v6[1];
    port = v6[2] ? Number(v6[2]) : null;
  } else if (hp.includes("[")) {
    return null;
  } else {
    const i = hp.lastIndexOf(":");
    if (i >= 0) {
      host = hp.slice(0, i);
      if (!/^\d{1,5}$/.test(hp.slice(i + 1))) return null;
      port = Number(hp.slice(i + 1));
    }
  }
  host = host.replace(/\.+$/, "").toLowerCase();
  return host ? { host, port } : null;
}

/**
 * Whether a mine with pool list `listed` (`redeem_pools` in its info:
 * `host` or `host:port` entries) redeems to `url`. No list: any pool.
 * Matches the mine's own check.
 */
export function poolListed(
  url: string,
  listed: string[] | null | undefined
): boolean {
  if (!listed) return true;
  const u = poolHostPort(url.trim());
  if (!u) return false;
  return listed.some((entry) => {
    const e = poolHostPort(entry);
    return !!e && e.host === u.host && (e.port === null || e.port === u.port);
  });
}

/**
 * A stratum URL the mint's proxy can dial: Stratum V1 over TCP or TLS
 * with a port, or Stratum V2 with the pool's authority key as the path
 * (`stratum2+tcp://host[:port]/<key>`, port optional as Braiins publishes
 * it). The mint checks the key's checksum.
 */
export function isStratumUrl(url: string): boolean {
  const u = url.trim();
  return (
    /^stratum\+(tcp|ssl):\/\/[^\s/:]+:\d{1,5}\/?$/.test(u) ||
    /^stratum2\+tcp:\/\/[^\s/:]+(:\d{1,5})?\/[1-9A-HJ-NP-Za-km-z]{40,60}\/?$/.test(
      u
    )
  );
}

/**
 * The melt request string. Field order and a fresh nonce matter: the mint
 * derives the redemption id from this exact string, and refuses a second
 * melt of an identical one.
 */
export function hashrateRequest(
  poolUrl: string,
  workerName: string,
  amountTih: number,
  workerPassword?: string,
  nonce: string = randomNonce(),
  fallbackPools: FallbackPoolRequest[] = [],
  stopHash?: string
): string {
  const req: HashrateRequest = {
    pool_url: poolUrl.trim(),
    worker_name: workerName.trim(),
    amount_tih: amountTih,
  };
  const pw = workerPassword?.trim();
  if (pw) req.worker_password = pw;
  req.nonce = nonce;
  // Only when there are some: older mints refuse unknown fields.
  if (fallbackPools.length) req.fallback_pools = fallbackPools;
  if (stopHash) req.stop_hash = stopHash;
  return JSON.stringify(req);
}

export function parseHashrateRequest(
  request: string | undefined
): HashrateRequest | null {
  if (!request) return null;
  try {
    const r = JSON.parse(request);
    return typeof r?.pool_url === "string" && typeof r?.worker_name === "string"
      ? (r as HashrateRequest)
      : null;
  } catch {
    return null;
  }
}

/** A fresh request nonce: 16 hex characters. */
export function randomNonce(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Redemption id the mint uses for a melt request: hex of the first 16
 * bytes of SHA-256(request). Holds for a mint's own redemptions; supplier
 * mints (name.mint.example) hash their name in too, so their progress
 * isn't readable this way.
 */
export async function redemptionId(request: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(request)
  );
  return Array.from(new Uint8Array(digest).slice(0, 16), (x) =>
    x.toString(16).padStart(2, "0")
  ).join("");
}

function toHex(b: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(b), (x) =>
    x.toString(16).padStart(2, "0")
  ).join("");
}

/**
 * The secret that stops, pauses and resumes one redemption: HMAC-SHA256
 * of the request's nonce under the wallet seed. Nothing extra is stored:
 * the wallet derives it again from its seed and the request in its
 * history. The mint only ever sees its SHA-256 ([`stopHashFor`]) in the
 * request, and the secret itself when the redeemer uses it.
 */
export async function stopSecretFor(
  seed: Uint8Array,
  nonce: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    seed,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`hashu-stop:${nonce}`)
  );
  return toHex(mac);
}

/** The request's `stop_hash` for a stop secret: hex SHA-256 of its bytes. */
export async function stopHashFor(secretHex: string): Promise<string> {
  const bytes = new Uint8Array(
    (secretHex.match(/../g) ?? []).map((h) => parseInt(h, 16))
  );
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

/** What the redeemer can do to an open redemption. */
export type RedeemerAction = "stop" | "pause" | "resume" | "pool";

/** `POST` target for a redeemer action, next to the progress URL. */
export function redemptionActionUrl(
  progressUrl: string,
  action: RedeemerAction
): string {
  return `${progressUrl.replace(/\/+$/, "")}/${action}`;
}

/** A redemption's delivered work over time, as the mint's meter saw it. */
export type RedemptionTrack = {
  opened_ms: number;
  completed_ms?: number | null;
  /** `[Unix ms, accumulated hashes]`, oldest first. */
  points: [number, number][];
};

/** Progress as `GET /checkout/api/redemption/{id}` reports it. */
/** Whole TiH one pool got from a redemption. */
export type PoolTih = { pool_url: string; worker_name: string; tih: number };

/** The per-pool totals in a progress answer, cleaned up; empty when the
 * mint doesn't report them. */
export function poolTihOf(
  p: { pool_tih?: unknown } | null | undefined
): PoolTih[] {
  if (!p || !Array.isArray(p.pool_tih)) return [];
  return p.pool_tih
    .filter(
      (x: any) =>
        x && typeof x.pool_url === "string" && Number.isFinite(Number(x.tih))
    )
    .map((x: any) => ({
      pool_url: x.pool_url,
      worker_name: typeof x.worker_name === "string" ? x.worker_name : "",
      tih: Number(x.tih),
    }));
}

/** Same pools with the same totals, in the same order. */
export function samePoolTih(a: PoolTih[], b: PoolTih[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.pool_url === b[i].pool_url &&
        x.worker_name === b[i].worker_name &&
        x.tih === b[i].tih
    )
  );
}

/** One pause of a redemption, Unix ms. */
export type PauseSpan = { from_ms: number; to_ms: number | null };

/** Milliseconds a redemption opened at `openedMs` spent hashing up to
 * `atMs`: the time since it opened, less its pauses. */
export function hashingMs(
  openedMs: number,
  pauses: PauseSpan[],
  atMs: number
): number {
  let ms = atMs - openedMs;
  for (const p of pauses) {
    const from = Math.max(p.from_ms, openedMs);
    const to = Math.min(p.to_ms ?? atMs, atMs);
    if (to > from) ms -= to - from;
  }
  return Math.max(0, ms);
}

export type RedemptionProgress = {
  state: string;
  amount_tih: number;
  filled_tih: number;
  floor_tih?: number;
  spent_tih?: number;
  change_tih?: number;
  /** Where its hashes go now (changes if the redeemer changes pools). */
  pool_url?: string;
  worker_name?: string;
  /** Backup pools the redemption listed (no passwords). */
  fallback_pools?: { pool_url: string; worker_name: string }[];
  /** Which pool is getting the hashrate: 0 = the main pool, then the
   * backups in order; null while no rig is on it. */
  serving_pool?: number | null;
  serving_pool_url?: string | null;
  serving_worker_name?: string | null;
  /** Why the rigs left the pool before the serving one (newer mines). */
  serving_pool_reason?: string | null;
  /** Whole TiH each pool got (pools it changed to and backups it failed
   * over to included), adding up to what was delivered. */
  pool_tih?: PoolTih[];
  /** True when the wallet that opened it holds a stop key. */
  can_stop?: boolean;
  /** Delivery is paused. */
  paused?: boolean;
  /** Who paused it: the wallet ("redeemer") or the mint ("operator"). */
  paused_by?: "redeemer" | "operator" | null;
  /** When it opened, Unix ms (newer mines; null when the mine didn't
   * keep its pause times). */
  opened_ms?: number | null;
  /** Every pause, Unix ms, `to_ms` null while paused (newer mines; null
   * as above). */
  pauses?: PauseSpan[] | null;
  /** Set while a stop would be refused (below the floor, or it would
   * return nothing); null when a stop would go through. */
  stop_refusal?: string | null;
  /** What a stop right now would charge and return. */
  stop_charge_tih?: number | null;
  stop_change_tih?: number | null;
  track?: RedemptionTrack | null;
  now_ms?: number;
  /** Rigs filling it now (newer mints; null once finished or paused). */
  rigs?: number | null;
  /** Open, not paused, and no rig on it: every rig is busy with earlier
   * redemptions. */
  waiting_for_rig?: boolean;
  /** While waiting for a rig, seconds until one should take it; null
   * when the mint has no estimate. */
  start_in_s?: number | null;
  /** Summed hashrate (H/s, 5 min average) of the rigs on it now, as the
   * mine's operator sees it (newer mines; null while paused, finished,
   * or before a rig has a rate). */
  rigs_hashrate_hs?: number | null;
  /** The work delivered so far at the efficiency its rigs' operator
   * states, `{basis, j_per_th, j_per_tih, kwh}` (newer mines; null when
   * any share came from a rig with no stated figure). */
  delivered_efficiency?: {
    basis?: string;
    j_per_th?: number | null;
    j_per_tih?: number | null;
    kwh?: number | null;
  } | null;
};

/** "about 8 min" style text for a start estimate: whole minutes, at
 * least one. */
export function formatStartIn(seconds: number): string {
  return formatDuration(Math.max(60, Math.round(seconds / 60) * 60));
}

/** The tier of a mine's advertised hashrate a redemption of `amountTih`
 * falls in; null when the mine sends none (older mines). */
export function deliveryTier(
  amountTih: number,
  delivery: MintDelivery
): DeliveryTier | null {
  const tiers = delivery.tiers;
  if (!tiers?.length) return null;
  return (
    tiers.find((t) => t.up_to_tih == null || amountTih <= t.up_to_tih) ??
    tiers[tiers.length - 1]
  );
}

/** Hashes per second a new redemption of `amountTih` should get: the
 * mine's figure for that size, else its whole hashrate (older mines). */
export function redeemRate(amountTih: number, delivery: MintDelivery): number {
  return (
    deliveryTier(amountTih, delivery)?.hashrate_hs ??
    (Number(delivery.hashrate_hs) || 0)
  );
}

/**
 * Seconds of hashing for `amountTih` from a mine's tiers, as a curve that
 * never falls as the amount grows.
 *
 * Per tier the time is `amount / tier hashrate`, which drops where the
 * amount crosses into the next tier (another rig joins). At each drop
 * take the average of the times just before and after it; join those
 * points with straight lines from zero; past the last drop stay level
 * until the last tier's own time catches up, then follow it. Then one
 * round of subdivision rounds the corners: duplicate every point, then
 * replace each with the average of its neighbours, twice (Chaikin), with
 * the ends kept. The points rise because rigs join biggest first.
 */
export function tieredSeconds(
  amountTih: number,
  tiers: DeliveryTier[]
): number {
  const h = amountTih * HASHES_PER_TIH;
  const lastRate = tiers[tiers.length - 1].hashrate_hs;
  let pts: [number, number][] = [[0, 0]];
  for (let i = 0; i + 1 < tiers.length; i++) {
    const up = tiers[i].up_to_tih;
    if (up == null) break;
    const x = up * HASHES_PER_TIH;
    const y = (x / tiers[i].hashrate_hs + x / tiers[i + 1].hashrate_hs) / 2;
    pts.push([x, Math.max(y, pts[pts.length - 1][1])]);
  }
  if (pts.length === 1) return h / lastRate;
  // Level, then onto the last tier's line.
  const [lx, ly] = pts[pts.length - 1];
  const catchUp = Math.max(lx, ly * lastRate);
  if (catchUp > lx) pts.push([catchUp, ly]);
  pts.push([2 * catchUp, (2 * catchUp) / lastRate]);
  pts = subdivide(pts);
  const end = pts[pts.length - 1];
  if (h >= end[0]) return h / lastRate;
  const k = pts.findIndex(([x]) => x >= h);
  if (k <= 0) return 0;
  const [x0, y0] = pts[k - 1];
  const [x1, y1] = pts[k];
  return y0 + ((y1 - y0) * (h - x0)) / (x1 - x0);
}

/** One round of Chaikin subdivision with the ends kept: duplicate every
 * point, then replace each with the average of its neighbours, twice. */
function subdivide(pts: [number, number][]): [number, number][] {
  const avg = (l: [number, number][]) =>
    l
      .slice(1)
      .map((q, i): [number, number] => [
        (l[i][0] + q[0]) / 2,
        (l[i][1] + q[1]) / 2,
      ]);
  const d = pts.flatMap((q) => [q, q]);
  return [pts[0], ...avg(avg(d)), pts[pts.length - 1]];
}

/** Seconds a new redemption of `amountTih` should take: the wait for a
 * rig plus hashing at the rates the mine gives each size (see
 * {@link tieredSeconds}). Older mines without tiers: the whole hashrate, after what earlier
 * redemptions are still owed. Null when the mint has no hashrate now. */
export function estimateRedeemSeconds(
  amountTih: number,
  delivery: MintDelivery
): number | null {
  const tiers = delivery.tiers;
  if (tiers?.length) {
    const start = Math.max(0, Number(delivery.start_in_s) || 0);
    return start + tieredSeconds(amountTih, tiers);
  }
  const hs = Number(delivery.hashrate_hs) || 0;
  if (!(hs > 0)) return null;
  const queue = Math.max(0, Number(delivery.queue_tih) || 0);
  return ((queue + amountTih) * HASHES_PER_TIH) / hs;
}

/** Hashes per second a redemption is getting, over its last minute (the
 * checkout page's rule). 0 before there are two points to compare. */
export function trackRate(track: RedemptionTrack, endMs: number): number {
  const pts = track.points;
  if (!pts.length) return 0;
  let base = pts[0];
  for (const p of pts) if (p[0] <= endMs - 60_000) base = p;
  const last = pts[pts.length - 1];
  return endMs > base[0] ? ((last[1] - base[1]) * 1000) / (endMs - base[0]) : 0;
}

/**
 * Hashes per second an open redemption is getting: the rigs on it now as
 * the mine rates them (a 5 minute average, the number its operator sees),
 * else its delivered total over the last minute. 0 when unknown.
 */
export function redemptionRate(p: RedemptionProgress): number {
  const rigs = Number(p.rigs_hashrate_hs);
  if (Number.isFinite(rigs) && rigs > 0) return rigs;
  return p.track ? trackRate(p.track, p.now_ms ?? Date.now()) : 0;
}

/** Seconds left on an open redemption at its current rate (see
 * {@link redemptionRate}); null if unknown. */
export function secondsLeft(p: RedemptionProgress): number | null {
  if (p.state === "completed" || p.state === "settled") return null;
  const rate = redemptionRate(p);
  const remaining = (p.amount_tih - p.filled_tih) * HASHES_PER_TIH;
  return rate > 0 && remaining > 0 ? remaining / rate : null;
}

/** Seconds a paused redemption still needs at its average speed while
 * hashing (time since it opened, less its pauses); null if unknown
 * (an older mine, or nothing delivered yet). */
export function pausedSecondsLeft(p: RedemptionProgress): number | null {
  if (p.state === "completed" || p.state === "settled") return null;
  if (p.opened_ms == null || !(p.filled_tih > 0)) return null;
  const ms = hashingMs(p.opened_ms, p.pauses ?? [], p.now_ms ?? Date.now());
  const remaining = p.amount_tih - p.filled_tih;
  if (!(ms > 0) || !(remaining > 0)) return null;
  return (remaining * ms) / p.filled_tih / 1000;
}

/** A hashrate unit: its label and hashes per second in one of it. */
export type HashrateUnit = { label: string; hs: number };

/** Units a speed can be shown in (Settings > Units > Speed unit), with
 * hashes per second in one of each. */
export const SPEED_UNITS = {
  "TH/s": 1e12,
  "PH/s": 1e15,
  "EH/s": 1e18,
  "TiH/s": 2 ** 40,
  "PiH/s": 2 ** 50,
  "EiH/s": 2 ** 60,
  "ZiH/s": 2 ** 70,
} as const;
/** Power units, in watts: a hashrate at the stated J/TH of the rigs
 * (see energyJPerTh in src/js/hashu.ts). With none stated, a speed in one
 * shows in TH/s instead. */
export const POWER_UNITS = { W: 1, kW: 1e3, MW: 1e6, GW: 1e9 } as const;
export type PowerUnit = keyof typeof POWER_UNITS;
export type SpeedUnit = keyof typeof SPEED_UNITS | PowerUnit;

/** Every speed unit, hash rates first, then power. */
export const ALL_SPEED_UNITS: SpeedUnit[] = [
  ...(Object.keys(SPEED_UNITS) as SpeedUnit[]),
  ...(Object.keys(POWER_UNITS) as SpeedUnit[]),
];

export function isPowerUnit(u: unknown): u is PowerUnit {
  return (
    typeof u === "string" &&
    Object.prototype.hasOwnProperty.call(POWER_UNITS, u)
  );
}

/** Hashes per second in one of `unit` (power: at the stated J/TH). */
function hsPerSpeedUnit(unit: SpeedUnit): number {
  if (isPowerUnit(unit)) {
    return (POWER_UNITS[unit] * 1e12) / (energyJPerTh() as number);
  }
  return SPEED_UNITS[unit];
}

/** Speed units by family, smallest first: auto scale stays in one. */
const SPEED_FAMILIES: SpeedUnit[][] = [
  ["TH/s", "PH/s", "EH/s"],
  ["TiH/s", "PiH/s", "EiH/s", "ZiH/s"],
  ["W", "kW", "MW", "GW"],
];

/** The member of `unit`'s family that suits `hs`: the largest one it is
 * at least 1 of (the smallest below that). */
export function autoScaleSpeedUnit(unit: SpeedUnit, hs: number): SpeedUnit {
  const family = SPEED_FAMILIES.find((f) => f.includes(unit)) ?? [unit];
  if (!(hs > 0)) return unit;
  if (isPowerUnit(unit) && energyJPerTh() === null) return unit;
  let best = family[0];
  for (const c of family) if (hs >= hsPerSpeedUnit(c)) best = c;
  return best;
}

export function isSpeedUnit(u: unknown): u is SpeedUnit {
  return (
    typeof u === "string" &&
    (Object.prototype.hasOwnProperty.call(SPEED_UNITS, u) || isPowerUnit(u))
  );
}

const TH_S: HashrateUnit = { label: "TH/s", hs: 1e12 };
const PH_S: HashrateUnit = { label: "PH/s", hs: 1e15 };
const EH_S: HashrateUnit = { label: "EH/s", hs: 1e18 };

/**
 * The hashrate unit that goes with a display unit, so a rate reads in the
 * same scale as the amounts it delivers: THh/THd/TH/s/Day -> TH/s,
 * PHh/PHd/PH/s/Day -> PH/s, and the binary units per second (TiH -> TiH/s,
 * 2^40 H/s), so TiH/s times seconds is the TiH redeemed.
 */
export function hashrateUnitFor(unit: DisplayUnit): HashrateUnit {
  // Energy goes with power, while an efficiency is stated.
  if (isEnergyDisplayUnit(unit)) {
    const j = energyJPerTh();
    return j === null ? TH_S : { label: "W", hs: 1e12 / j };
  }
  switch (unit) {
    case "TiH":
      return { label: "TiH/s", hs: 2 ** 40 };
    case "PiH":
      return { label: "PiH/s", hs: 2 ** 50 };
    case "EiH":
      return { label: "EiH/s", hs: 2 ** 60 };
    case "ZiH":
      return { label: "ZiH/s", hs: 2 ** 70 };
    case "PHH":
    case "PHD":
    case "PHSD":
      return PH_S;
    case "EHH":
    case "EHD":
    case "EHSD":
      return EH_S;
    default:
      return TH_S;
  }
}

/**
 * Format a hashrate. In a speed unit (see {@link SPEED_UNITS}) it is shown
 * in that unit; with a display unit, in that unit's scale (see
 * hashrateUnitFor), e.g. "0.007 PH/s" or "6.4 TiH/s"; without either it
 * picks the SI prefix that fits, e.g. "1.2 TH/s". With `autoScale`, a
 * speed unit gives way to the member of its family that suits `hs`
 * (in binary: 14.3 TiH/s, not 0.014 PiH/s).
 */
export function formatHashrate(
  hs: number,
  unit?: DisplayUnit | SpeedUnit | string,
  locale?: string,
  autoScale = false
): string {
  // Energy goes with power, scaled to each speed.
  if (isEnergyDisplayUnit(unit)) {
    unit = "W";
    autoScale = true;
  }
  // Power with no stated efficiency: hashes per second instead.
  if (isPowerUnit(unit) && energyJPerTh() === null) {
    unit = "TH/s";
    autoScale = true;
  }
  if (autoScale && isSpeedUnit(unit)) unit = autoScaleSpeedUnit(unit, hs);
  if (isSpeedUnit(unit) || isDisplayUnit(unit)) {
    const u = isSpeedUnit(unit)
      ? { label: unit, hs: hsPerSpeedUnit(unit) }
      : hashrateUnitFor(unit);
    const v = hs > 0 ? hs / u.hs : 0;
    const options: Intl.NumberFormatOptions =
      v >= 100 || v === 0
        ? { maximumFractionDigits: 0 }
        : v >= 1
        ? { maximumFractionDigits: 1 }
        : { maximumSignificantDigits: 2 };
    const power = isPowerUnit(u.label);
    return `${new Intl.NumberFormat(locale, options).format(v)} ${u.label}${
      power ? assumedMark() : ""
    }`;
  }
  if (!(hs > 0)) return "0 H/s";
  const units = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s", "PH/s", "EH/s"];
  let i = 0;
  while (hs >= 1000 && i < units.length - 1) {
    hs /= 1000;
    i++;
  }
  return `${hs.toFixed(hs >= 100 ? 0 : 1)} ${units[i]}`;
}

/** A rough duration: "45 s", "12 min", "3 h 20 min", "2 d 5 h". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.floor(s / 86400);
  const h = Math.round((s % 86400) / 3600);
  return h ? `${d} d ${h} h` : `${d} d`;
}

/** What `POST /checkout/api/pool-check` says about a pool and worker. */
export type PoolCheckResult = {
  /** The pool answered and accepted the worker. */
  ok: boolean;
  transport: "plain" | "tls" | "sv2";
  /** TLS or Stratum V2. */
  encrypted: boolean;
  /** Where it failed: url, connect, subscribe or authorize. */
  stage?: string;
  error?: string;
  /** Set for a plain stratum+tcp link. */
  warning?: string;
  /** The mint takes only encrypted pools and this one isn't. */
  refused?: boolean;
  refusal?: string;
};

export function poolCheckUrl(mintUrl: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/checkout/api/pool-check`;
}

/** Whether a redemption can go ahead without asking: the pool accepted
 * the worker over an encrypted link. */
export function poolCheckClear(c: PoolCheckResult): boolean {
  return c.ok && c.encrypted && !c.refused;
}

/** Settings > Pool: what a plain (unencrypted) pool link gets. */
export type PlainPoolPolicy = "allow" | "warn" | "block";
export const PLAIN_POOL_POLICIES: PlainPoolPolicy[] = [
  "allow",
  "warn",
  "block",
];

/** Whether a redemption may go ahead without a second tap under the
 * redeemer's policy: the pool took the worker, and the link is encrypted
 * or plain links aren't blocked. */
export function poolCheckAllows(
  c: PoolCheckResult,
  policy: PlainPoolPolicy
): boolean {
  return c.ok && !c.refused && (c.encrypted || policy !== "block");
}

/** The pool, worker and password a check was for, to tell when the
 * redeemer changed them. */
export function poolCheckKey(
  poolUrl: string,
  worker: string,
  password?: string
): string {
  return [poolUrl.trim(), worker.trim(), password ?? ""].join("\n");
}

export function redemptionUrl(mintUrl: string, id: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/checkout/api/redemption/${id}`;
}

export type BalanceEta =
  | { kind: "eta"; seconds: number }
  | { kind: "empty" }
  | { kind: "below_min"; minTih: number }
  | { kind: "no_hashrate" };

/** How long redeeming a whole balance at a mint would take right now. */
export function balanceRedeemEta(
  balanceTih: number,
  delivery: MintDelivery,
  minRedeemTih?: number
): BalanceEta {
  if (!(balanceTih > 0)) return { kind: "empty" };
  if (minRedeemTih && balanceTih < minRedeemTih) {
    return { kind: "below_min", minTih: minRedeemTih };
  }
  const seconds = estimateRedeemSeconds(balanceTih, delivery);
  return seconds === null ? { kind: "no_hashrate" } : { kind: "eta", seconds };
}

/** A redemption as the wallet's history records it. */
export type RedemptionEntry = {
  quote: string;
  mint: string;
  request: string;
  poolUrl: string;
  workerName: string;
  /** TiH committed to the redemption (floor plus refundable part); shown as "Committed", a record of what went in, not a hold on the change. */
  amountTih: number;
  /** What delivery cost, once finished (the locked amount less change). */
  chargedTih: number | null;
  changeTih: number | null;
  active: boolean;
  date: string;
  paidDate?: string;
  /** TiH per pool, as last reported by the mint and saved with the
   * history entry; empty if never reported. */
  poolTih: PoolTih[];
  /** The backup pool its rigs were last on, as the mint last said; ""
   * while on the main pool or never reported. */
  backupUrl: string;
};

type HistoryLike = {
  quote?: string;
  mint?: string;
  unit?: string;
  request?: string;
  amount?: number;
  status?: string;
  date?: string;
  paidDate?: string;
  type?: string;
  method?: string;
  meltQuote?: { amount?: number; fee_reserve?: number; request?: string };
  poolTih?: unknown;
  backupUrl?: unknown;
};

/** "Nov 21, 14:02" this year, "Nov 21 2025" before; the input as is if
 * it isn't a "YYYY-MM-DD HH:mm:ss" date. */
export function shortDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(d ?? "");
  if (!m) return d ?? "";
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const mon = months[Number(m[2]) - 1];
  const day = Number(m[3]);
  return Number(m[1]) === new Date().getFullYear()
    ? `${mon} ${day}, ${m[4]}:${m[5]}`
    : `${mon} ${day} ${m[1]}`;
}

/** Pool host alone (no scheme, port or V2 key), for sentences. */
export function poolHost(poolUrl: string): string {
  return poolLabel(poolUrl).replace(/:\d+$/, "");
}

/** Pool host and port, without the stratum scheme or a V2 key. */
/** The backup pool a redemption's rigs are on now, or null while they
 * are on its main pool (or none, or the mine doesn't say). */
export function servingBackup(
  p: RedemptionProgress | null | undefined
): { pool_url: string; worker_name: string } | null {
  const i = Number(p?.serving_pool);
  if (!p || !(i > 0) || !p.serving_pool_url) return null;
  return {
    pool_url: p.serving_pool_url,
    worker_name:
      p.serving_worker_name ||
      p.fallback_pools?.[i - 1]?.worker_name ||
      p.worker_name ||
      "",
  };
}

export function poolLabel(poolUrl: string): string {
  const m = /^[a-z0-9+]+:\/\/([^/]+)/i.exec(poolUrl.trim());
  return m ? m[1] : poolUrl;
}

/**
 * The wallet's redemptions (hashrate melts) out of its payment history,
 * newest first. Active ones are melts still PENDING at the mint.
 */
export function redemptionEntries(history: HistoryLike[]): RedemptionEntry[] {
  const out: RedemptionEntry[] = [];
  for (const h of history ?? []) {
    if ((h.method ?? h.type) !== HASHRATE_METHOD || !h.quote) continue;
    const request = h.request || h.meltQuote?.request || "";
    const req = parseHashrateRequest(request);
    const mq = h.meltQuote;
    const locked =
      mq && mq.amount != null
        ? Number(mq.amount) + Number(mq.fee_reserve ?? 0)
        : req?.amount_tih ?? Math.abs(Number(h.amount) || 0);
    const active = h.status !== "paid";
    const charged = active ? null : Math.abs(Number(h.amount) || 0);
    out.push({
      quote: h.quote,
      mint: h.mint ?? "",
      request,
      poolUrl: req?.pool_url ?? "",
      workerName: req?.worker_name ?? "",
      amountTih: locked,
      chargedTih: charged,
      changeTih: charged == null ? null : Math.max(0, locked - charged),
      active,
      date: h.date ?? "",
      paidDate: h.paidDate,
      poolTih: poolTihOf({ pool_tih: h.poolTih }),
      backupUrl: typeof h.backupUrl === "string" ? h.backupUrl : "",
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** One pool in the menu's Redemptions section: every redemption that
 * sent hashes there (or was asked to), newest first. */
export type PoolRedemptions = {
  /** Pool host, the grouping key (scheme, port and V2 key dropped). */
  host: string;
  /** Pool URL of the newest redemption here, for its label. */
  poolUrl: string;
  entries: RedemptionEntry[];
  /** How many of them are still open at the mine. */
  active: number;
  /** TiH the mine reported delivering to this pool, summed. */
  sentTih: number;
};

/**
 * The wallet's redemptions grouped by pool, the place their hashes went.
 * A redemption that moved pools (pool change or failover) shows under
 * each pool it reported hashes for; one with no report yet sits under the
 * pool it asked for. Pools with open redemptions come first, then the
 * most recently used.
 */
export function redemptionsByPool(
  entries: RedemptionEntry[]
): PoolRedemptions[] {
  const byHost = new Map<string, PoolRedemptions>();
  const add = (poolUrl: string, e: RedemptionEntry, tih: number) => {
    const host = poolHost(poolUrl) || poolUrl;
    if (!host) return;
    let g = byHost.get(host);
    if (!g) {
      g = { host, poolUrl, entries: [], active: 0, sentTih: 0 };
      byHost.set(host, g);
    }
    g.sentTih += tih;
    if (!g.entries.includes(e)) {
      g.entries.push(e);
      if (e.active) g.active += 1;
    }
  };
  const newestFirst = [...(entries ?? [])].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : 0
  );
  for (const e of newestFirst) {
    const reported = e.poolTih.filter((p) => p.tih > 0);
    if (reported.length) {
      for (const p of reported) add(p.pool_url, e, p.tih);
    } else {
      add(e.poolUrl, e, e.active ? 0 : e.chargedTih ?? 0);
    }
  }
  return [...byHost.values()].sort((a, b) => {
    if (!!a.active !== !!b.active) return a.active ? -1 : 1;
    const da = a.entries[0]?.date ?? "";
    const db = b.entries[0]?.date ?? "";
    return da < db ? 1 : da > db ? -1 : 0;
  });
}
