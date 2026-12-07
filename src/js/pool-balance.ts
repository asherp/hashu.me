/**
 * hashu.me: what the big balance shows on the Pools tab, for the pool
 * card the user selected (or the top card). Like a mine with two units,
 * a pool has up to two pages, swiped like the unit carousel:
 *
 * 1. Pending: what the pool owes and hasn't paid yet ("Pending at
 *    OCEAN"), when the wallet can read it, or "—" when it can't
 *    (Braiins answers no browser). Hashpool: the ehash not converted yet.
 * 2. Accepted: the hashes the pool accepted from this wallet's
 *    redemptions ("Accepted by OCEAN"), in TiH.
 *
 * Neither is spendable. Only real numbers: the pool's own report, the
 * wallet's ehash, or the wallet's redemption records (pool-accepted work
 * as the mine reported it, else what the redemption was charged).
 */
import {
  type AutoPoolCard,
  type PoolAccount,
  type PoolStats,
  poolName,
} from "src/js/pool-accounts";

/** A Hashpool day's ehash held at the card's mine. */
export type PendingShares = { unit: string; amount: number }[];

export type PoolBalance =
  /** No pool card yet. */
  | { kind: "none" }
  /** Sats the pool reports owing (OCEAN's unpaid). */
  | { kind: "pending-sats"; name: string; sats: number }
  /** Hashpool: ehash not converted to sats yet. */
  | {
      kind: "pending-ehash";
      name: string;
      mintUrl: string;
      shares: PendingShares;
    }
  /** The pool can't be read from a browser (Braiins). */
  | { kind: "unreadable"; name: string }
  /** Hashes the pool accepted from this wallet's redemptions. */
  | { kind: "accepted"; name: string; tih: number };

/** The part of a pool card (PoolListCard) the balance needs. */
export type BalanceCard = {
  account?: PoolAccount;
  auto?: AutoPoolCard;
  workers: { tih: number }[];
};

/** A pool's balance pages: pending first, then accepted. */
export function poolBalances(
  card: BalanceCard | undefined,
  stats?: PoolStats,
  shares: PendingShares = []
): PoolBalance[] {
  if (!card) return [{ kind: "none" }];
  const provider = card.account?.provider ?? card.auto?.provider ?? null;
  const name = card.account
    ? poolName(card.account.provider)
    : card.auto?.name ?? "";
  const tih = card.workers.reduce((s, w) => s + w.tih, 0);
  const pages: PoolBalance[] = [];
  const mintUrl = card.auto?.mintUrl;
  const owed = stats?.balanceSats;
  if (mintUrl && shares.some((s) => s.amount > 0)) {
    pages.push({ kind: "pending-ehash", name, mintUrl, shares });
  } else if (typeof owed === "number") {
    pages.push({ kind: "pending-sats", name, sats: owed });
  } else if (provider === "braiins") {
    // The wallet can't read what Braiins owes (no CORS).
    pages.push({ kind: "unreadable", name });
  }
  if (tih > 0 || !pages.length) pages.push({ kind: "accepted", name, tih });
  return pages;
}
