/**
 * hashu.me: the Accounting page's realized hash price rows. One per pool
 * this wallet's redemptions sent hashes to and that reports what it paid
 * for them: OCEAN accounts (sats credited since the first redemption
 * there) and Hashpool mines (sats from converted epochs). Real figures
 * only: a pool that reported nothing yet gets a row without a price.
 */
import { hashpoolRealized, type HashpoolConversion } from "src/js/hashpool";
import {
  type PoolAccount,
  type PoolSent,
  type PoolStats,
  type SentSpan,
  poolName,
  realizedMsatPerPih,
  sentToAccount,
  shortAddress,
} from "src/js/pool-accounts";

export type RealizedRow = {
  key: string;
  /** Pool name, e.g. "OCEAN", "Hashpool". */
  name: string;
  /** Whose account: the payout address, or the mine's host. */
  who: string;
  /** msat per PiH, null until the pool paid anything for these hashes. */
  msatPerPih: number | null;
  /** msat the pool credited or paid for them. */
  msat: number;
  /** msat the pool reports paying out of it (OCEAN; 0 otherwise). */
  paidMsat: number;
  /** TiH counted against that. */
  tih: number;
  /** Converted Hashpool epochs (0 for OCEAN). */
  epochs: number;
  /** Unix seconds the window starts (0: unknown). */
  since: number;
  /** Stats still loading for the first time. */
  loading: boolean;
};

/** OCEAN accounts this wallet sent hashes to. */
export function oceanRealizedRows(
  accounts: PoolAccount[],
  byId: Record<string, { stats?: PoolStats; loading?: boolean }>,
  sent: PoolSent[]
): RealizedRow[] {
  const out: RealizedRow[] = [];
  for (const a of accounts ?? []) {
    if (a.provider !== "ocean") continue;
    const entry = byId[a.id] ?? {};
    const stats = entry.stats;
    const tih = sentToAccount(sent, a, stats?.username).reduce(
      (s, r) => s + r.tih,
      0
    );
    if (!(tih > 0)) continue;
    const since = stats?.sinceSent;
    const sats = since?.earnedSats ?? 0;
    out.push({
      key: `ocean:${a.id}`,
      name: poolName(a.provider),
      who: shortAddress(a.address ?? ""),
      msatPerPih: realizedMsatPerPih(sats, tih),
      msat: sats * 1000,
      paidMsat: (since?.paidSats ?? 0) * 1000,
      tih,
      epochs: 0,
      since: since?.from ?? 0,
      loading: !stats && !!entry.loading,
    });
  }
  return out;
}

/** A Hashpool mine this wallet redeemed to: its conversions and spans. */
export type HashpoolSource = {
  mintUrl: string;
  conversions: HashpoolConversion[];
  spans: SentSpan[];
};

export function hashpoolRealizedRows(sources: HashpoolSource[]): RealizedRow[] {
  const out: RealizedRow[] = [];
  for (const src of sources ?? []) {
    const sentTih = src.spans.reduce((s, x) => s + x.tih, 0);
    if (!(sentTih > 0)) continue;
    const r = hashpoolRealized(src.conversions, src.spans);
    const msatPerPih = r ? realizedMsatPerPih(r.msat / 1000, r.tih) : null;
    out.push({
      key: `hashpool:${src.mintUrl}`,
      name: "Hashpool",
      who: src.mintUrl.replace(/^https?:\/\//, "").replace(/\/+$/, ""),
      msatPerPih,
      msat: msatPerPih === null ? 0 : r!.msat,
      paidMsat: 0,
      tih: msatPerPih === null ? sentTih : r!.tih,
      epochs: msatPerPih === null ? 0 : r!.epochs,
      since: msatPerPih === null ? 0 : r!.from,
      loading: false,
    });
  }
  return out;
}
