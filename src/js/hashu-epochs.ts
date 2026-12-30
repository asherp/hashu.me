/**
 * Epoch-dated vouchers on a Hashu mint (hashu #126).
 *
 * With epochs on, a Hashu mint rotates its TiH keyset at every Bitcoin
 * difficulty epoch (2,016 blocks, about two weeks), so each voucher carries
 * the epoch it was sold for in its keyset id. The mint publishes the map at
 * `GET /v1/hashu/epochs`:
 *
 * - the current epoch's keyset is the active one. It is what the standard
 *   NUT-04 Lightning flow mints, and stock Cashu wallets treat it as normal.
 * - future epochs inside the seller's horizon have keysets listed as
 *   inactive. They are bought through Hashu's own quote API and can't be
 *   swapped, sent or redeemed until their epoch starts.
 * - past epochs' vouchers have expired but stay valid. A mine with a
 *   designated pool seals them: they pay that pool's ehash only. On a mine
 *   without one, the `epoch` melt converts them 1:1 to the current epoch
 *   (or the next with room).
 * - keysets from before epochs were turned on are perpetual.
 */

/** NUT-05 melt method that converts vouchers between epochs. */
export const EPOCH_METHOD = "epoch";

/**
 * NUT-05 melt method that claims an expired epoch's share of what its
 * designated pool paid (hashu #228). With a designated pool, a mine seals
 * each epoch when it ends: its vouchers no longer convert or redeem, the
 * mine mines their hashes into the pool, and holders claim a pro-rata
 * share of the pool's pay (Hashpool ehash) once that work is done.
 */
export const CLAIM_METHOD = "expired";

/** Blocks in a Bitcoin difficulty epoch. */
export const EPOCH_SIZE = 2016;
/**
 * The tiny per-epoch indicator: the whole TiH held in that epoch as bits,
 * most significant first with no leading zeros, the way a redemption of
 * that amount starts out on the share transfer bar. Empty for nothing held.
 */
export function tihPixels(tih: number): number[] {
  const n = Math.max(0, Math.floor(Number(tih) || 0));
  return n > 0 ? Array.from(n.toString(2), (b) => (b === "1" ? 1 : 0)) : [];
}

/** One epoch the mint sells, from `GET /v1/hashu/epochs`. */
export type HashuEpochRow = {
  epoch: number;
  start_height: number;
  end_height: number;
  /** Estimated unix seconds (from block count, so a guess). */
  starts_at: number;
  keyset_id: string | null;
  current: boolean;
  hours_in_window?: number | null;
  capacity_tih?: number | null;
  owed_tih?: number | null;
  free_tih?: number | null;
};

/** A sealed epoch, as the index lists it under `expired_pool.sealed`. */
export type SealedEpoch = {
  epoch: number;
  /** Unspent TiH when it ended (plus change that came back later). */
  owed_tih: number;
  claimed_tih: number;
  /** TiH the mine's own redemptions were opened for. */
  mining_tih: number;
  mined: boolean;
  /** Mined and collected: claims are open. */
  settled: boolean;
  /** Ehash the pot holds, by pool unit. */
  ehash: Record<string, number>;
  /** Released early: claims get full value from the ehash held now. */
  short?: boolean;
  /** TiH a claim can take now. */
  claimable_tih?: number;
  /** The mine's operator opened claims early (see `short`). */
  released?: boolean;
  /** More ehash is being mined for what is still unclaimed. */
  mining_more?: boolean;
  /** TiH per ehash of each unit (short pots). */
  tih_per?: Record<string, number>;
};

/** Where a mine mines expired epochs (hashu #228). */
export type ExpiredPool = {
  /** The pool's mint, where its pay is held (e.g. a Hashpool mint). */
  mint: string;
  stratum: string;
  /** Sealed epochs by keyset id. */
  sealed: Record<string, SealedEpoch>;
};

export type HashuEpochIndex = {
  tip_height: number;
  epoch: number;
  blocks_left: number;
  /** Estimated unix seconds when the current epoch ends. */
  ends_at: number;
  horizon_hours?: number;
  epochs: HashuEpochRow[];
  keysets: Record<
    string,
    { epoch: number | null; perpetual: boolean; active: boolean }
  >;
  /** The mine's designated pool for expired epochs, if it has one. */
  expired_pool?: ExpiredPool | null;
  /** Estimated unix seconds when the current epoch stops selling, so
   * buyers have time to redeem; null or absent: it sells to the end. */
  sales_close_at?: number | null;
  /** The current epoch has stopped selling (later epochs still sell). */
  sales_closed?: boolean;
};

/** What a keyset's vouchers are, relative to the mint's current epoch. */
export type EpochStatus = "perpetual" | "current" | "future" | "expired";

export type EpochBalanceRow = {
  status: EpochStatus;
  /** null for perpetual vouchers. */
  epoch: number | null;
  keysetIds: string[];
  amount: number;
  /** Estimated unix seconds: start for future epochs, end for current. */
  at?: number;
};

export function epochsUrl(mintUrl: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/v1/hashu/epochs`;
}

/** Fetch a mint's epoch index; null when the mint has no epochs. */
export async function fetchEpochIndex(
  mintUrl: string,
  fetcher: typeof fetch = fetch
): Promise<HashuEpochIndex | null> {
  let res: Response;
  try {
    res = await fetcher(epochsUrl(mintUrl), {
      headers: { Accept: "application/json" },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  try {
    const body = await res.json();
    if (typeof body?.epoch !== "number" || !Array.isArray(body?.epochs)) {
      return null;
    }
    return body as HashuEpochIndex;
  } catch {
    return null;
  }
}

/** Epoch of a keyset per the index; undefined if the index doesn't know it. */
export function keysetEpoch(
  index: HashuEpochIndex,
  keysetId: string
): number | null | undefined {
  const k = index.keysets?.[keysetId];
  if (k) return k.perpetual ? null : k.epoch;
  const row = index.epochs.find((e) => e.keyset_id === keysetId);
  return row ? row.epoch : undefined;
}

/** Estimated unix seconds when `epoch` starts (index gives a few). */
export function epochStartsAt(
  index: HashuEpochIndex,
  epoch: number
): number | undefined {
  const row = index.epochs.find((e) => e.epoch === epoch);
  if (row) return row.starts_at;
  if (epoch === index.epoch + 1) return index.ends_at;
  return undefined;
}

/**
 * The mint's current epoch, moved forward if the index is old and the
 * estimated start of a later epoch has passed. The mint is the judge:
 * this only decides what the wallet tries to spend.
 */
export function effectiveEpoch(
  index: HashuEpochIndex,
  nowS: number = Date.now() / 1000
): number {
  let current = index.epoch;
  for (const row of index.epochs) {
    if (row.epoch > current && row.starts_at <= nowS) current = row.epoch;
  }
  if (current === index.epoch && index.ends_at <= nowS) current += 1;
  return current;
}

export function epochStatus(
  index: HashuEpochIndex,
  keysetId: string,
  nowS: number = Date.now() / 1000
): EpochStatus | undefined {
  const epoch = keysetEpoch(index, keysetId);
  if (epoch === undefined) return undefined;
  if (epoch === null) return "perpetual";
  const current = effectiveEpoch(index, nowS);
  if (epoch > current) return "future";
  if (epoch < current) return "expired";
  return "current";
}

/** Keyset ids whose vouchers can't be spent yet (future epochs). */
export function lockedKeysetIds(
  index: HashuEpochIndex,
  nowS: number = Date.now() / 1000
): string[] {
  const ids = new Set<string>([
    ...Object.keys(index.keysets ?? {}),
    ...index.epochs.map((e) => e.keyset_id).filter((k): k is string => !!k),
  ]);
  return [...ids].filter((id) => epochStatus(index, id, nowS) === "future");
}

/** Keyset ids whose epoch has ended: their vouchers are claimed or
 * refreshed from the mine card, not spent, so balances leave them out. */
export function endedKeysetIds(
  index: HashuEpochIndex,
  nowS: number = Date.now() / 1000
): string[] {
  const ids = new Set<string>([
    ...Object.keys(index.keysets ?? {}),
    ...index.epochs.map((e) => e.keyset_id).filter((k): k is string => !!k),
  ]);
  return [...ids].filter((id) => epochStatus(index, id, nowS) === "expired");
}

/**
 * Group proofs by epoch, in display order: current, future (soonest
 * first), expired (newest first), perpetual. Proofs whose keyset the
 * index doesn't know count as perpetual.
 */
export function epochBalances(
  index: HashuEpochIndex,
  proofs: { id: string; amount: number }[],
  nowS: number = Date.now() / 1000
): EpochBalanceRow[] {
  const rows = new Map<string, EpochBalanceRow>();
  const current = effectiveEpoch(index, nowS);
  for (const p of proofs) {
    const status = epochStatus(index, p.id, nowS) ?? "perpetual";
    const epoch = status === "perpetual" ? null : keysetEpoch(index, p.id)!;
    const key = `${status}:${epoch}`;
    let row = rows.get(key);
    if (!row) {
      row = { status, epoch, keysetIds: [], amount: 0 };
      if (status === "future" && epoch !== null) {
        row.at = epochStartsAt(index, epoch);
      } else if (status === "current") {
        row.at =
          current === index.epoch
            ? index.ends_at
            : epochStartsAt(index, current + 1);
      }
      rows.set(key, row);
    }
    if (!row.keysetIds.includes(p.id)) row.keysetIds.push(p.id);
    row.amount += p.amount;
  }
  return sortRows([...rows.values()]);
}

const ROW_ORDER: Record<EpochStatus, number> = {
  current: 0,
  future: 1,
  expired: 2,
  perpetual: 3,
};

/** Display order: current, future (soonest first), expired (newest
 * first), perpetual. */
function sortRows(rows: EpochBalanceRow[]): EpochBalanceRow[] {
  return rows.sort((a, b) => {
    if (a.status !== b.status) return ROW_ORDER[a.status] - ROW_ORDER[b.status];
    if (a.status === "future") return (a.epoch ?? 0) - (b.epoch ?? 0);
    return (b.epoch ?? 0) - (a.epoch ?? 0);
  });
}

/**
 * `rows` plus an empty row for each future epoch the mint sells that the
 * wallet holds nothing in yet, so it can be picked (and bought) too.
 */
export function withBuyableRows(
  index: HashuEpochIndex,
  rows: EpochBalanceRow[],
  nowS: number = Date.now() / 1000
): EpochBalanceRow[] {
  const held = new Set(
    rows.filter((r) => r.status === "future").map((r) => r.epoch)
  );
  const current = effectiveEpoch(index, nowS);
  const extra: EpochBalanceRow[] = buyableEpochs(index)
    .filter((e) => e.epoch > current && !held.has(e.epoch))
    .map((e) => ({
      status: "future",
      epoch: e.epoch,
      keysetIds: e.keyset_id ? [e.keyset_id] : [],
      amount: 0,
      at: e.starts_at,
    }));
  return extra.length ? sortRows([...rows, ...extra]) : rows;
}

/** Future epochs the mint will sell now, with room left. */
export function buyableEpochs(index: HashuEpochIndex): HashuEpochRow[] {
  return index.epochs.filter(
    (e) => !e.current && !!e.keyset_id && (e.free_tih ?? 0) > 0
  );
}

/** Request string of an `epoch` melt. */
export function convertRequest(
  epoch: "auto" | number,
  amountTih: number,
  nonce: string
): string {
  return JSON.stringify({ epoch, amount_tih: amountTih, nonce });
}

/** Short date for an estimated epoch boundary, e.g. "Dec 3". */
export function formatEpochDate(
  unixS: number | undefined,
  locale?: string
): string {
  if (!unixS) return "";
  return new Date(unixS * 1000).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
  });
}

/** Date and time for an estimated epoch boundary, e.g. "Dec 3, 2:00 PM":
 * the hour matters to a buyer near the end. */
export function formatEpochWhen(
  unixS: number | undefined,
  locale?: string
): string {
  if (!unixS) return "";
  return new Date(unixS * 1000).toLocaleString(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** How far off an epoch boundary is, for a row's caption: the date
 * when it is a day or more away, whole hours within a day, and minutes
 * in steps of 10 within the last hour (never under 10). */
export type EpochCountdown =
  | { unit: "date" }
  | { unit: "hours"; n: number }
  | { unit: "minutes"; n: number };

export function epochCountdown(atS: number, nowS: number): EpochCountdown {
  const left = atS - nowS;
  if (left >= 24 * 3600) return { unit: "date" };
  const minutes = Math.max(10, Math.round(left / 600) * 10);
  if (minutes < 60) return { unit: "minutes", n: minutes };
  return {
    unit: "hours",
    n: Math.max(1, Math.min(23, Math.round(left / 3600))),
  };
}

/** Expired epoch `epoch`'s seal, if the mine mined it into its pool. */
export function sealedEpoch(
  index: HashuEpochIndex | undefined,
  epoch: number | null
): { keysetId: string; sealed: SealedEpoch; pool: ExpiredPool } | null {
  const pool = index?.expired_pool;
  if (!pool || epoch === null) return null;
  for (const [keysetId, sealed] of Object.entries(pool.sealed ?? {})) {
    if (sealed.epoch === epoch) return { keysetId, sealed, pool };
  }
  return null;
}

/** Request string of an `expired` melt. */
export function claimRequest(
  epoch: number,
  amountTih: number,
  nonce: string
): string {
  return JSON.stringify({ epoch, amount_tih: amountTih, nonce });
}

/**
 * Ehash a claim of `amountTih` would get, by unit: its pro-rata share of
 * what the pot holds, rounded down (all of it for the last claim). An
 * estimate: the mine sets aside what earlier claims haven't fetched yet.
 */
export function expectedShare(
  sealed: SealedEpoch,
  amountTih: number
): Record<string, number> {
  if (fullValue(sealed)) {
    // Full value, oldest unit first, up to what is held now.
    let left = Math.min(amountTih, Math.max(sealed.claimable_tih ?? 0, 0));
    const out: Record<string, number> = {};
    for (const unit of Object.keys(sealed.ehash ?? {}).sort()) {
      const rate = sealed.tih_per?.[unit];
      if (!rate) continue;
      const n = Math.min(Math.floor(left / rate), sealed.ehash[unit]);
      if (n > 0) {
        out[unit] = n;
        left -= n * rate;
      }
    }
    return out;
  }
  const left = Math.max(sealed.owed_tih - sealed.claimed_tih, 0);
  const out: Record<string, number> = {};
  for (const [unit, held] of Object.entries(sealed.ehash ?? {})) {
    const n =
      left === 0 || amountTih >= left
        ? held
        : Math.floor((held * amountTih) / left);
    if (n > 0) out[unit] = n;
  }
  return out;
}

/** Claims on `sealed` are paid full value (it settled short). */
export function fullValue(sealed: SealedEpoch | undefined): boolean {
  return !!sealed?.short && Object.keys(sealed.tih_per ?? {}).length > 0;
}

/**
 * The vouchers of `proofs` a claim spends now: all of them, except on a
 * full-value pot, where only the largest that fit the ehash it holds now
 * (`claimable_tih`) are taken. A claim gives no change.
 */
export function claimProofs<P extends { amount: number }>(
  sealed: SealedEpoch | undefined,
  proofs: P[]
): P[] {
  if (!fullValue(sealed)) return proofs;
  let room = Math.max(sealed!.claimable_tih ?? 0, 0);
  const picked: P[] = [];
  for (const p of [...proofs].sort((a, b) => b.amount - a.amount)) {
    if (p.amount <= room) {
      picked.push(p);
      room -= p.amount;
    }
  }
  return picked;
}

/** A sealed epoch with ehash to claim now. */
export function canClaim(sealed: SealedEpoch | undefined): boolean {
  if (!sealed?.settled) return false;
  return !fullValue(sealed) || (sealed.claimable_tih ?? 0) > 0;
}

/**
 * An expired epoch that converts 1:1: one the mine didn't seal (`sealed`
 * undefined). A sealed epoch pays its pool's ehash only.
 */
export function canConvert(sealed: SealedEpoch | undefined): boolean {
  return !sealed;
}

/** Host of a URL, for short labels ("mint.hashpool.dev"). */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
