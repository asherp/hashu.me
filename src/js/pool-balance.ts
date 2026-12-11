/**
 * hashu.me: what the big balance shows on the Pools tab, for the pool
 * card the user selected (or the top card). Like a mine with two units,
 * a pool has up to two pages, swiped like the unit carousel:
 *
 * 1. Pending: what the pool owes and hasn't paid yet ("Pending at
 *    OCEAN"), when the wallet can read it, or "—" when it can't
 *    (Braiins answers no browser; other pools report nothing).
 *    Hashpool: the ehash this wallet holds, 0 included.
 * 2. Lifetime: the hashes the pool accepted from this wallet's
 *    redemptions ("Lifetime work accepted by OCEAN"), in TiH.
 *
 * The first page is always a balance (or "—"), never the lifetime
 * total: a big number on top reads as what you hold there.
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
  /** No pending number: the pool reports none, or (reading) the wallet
   * hasn't read the pool account yet. */
  | { kind: "unreported"; name: string; reading: boolean }
  /** Hashes the pool accepted from this wallet's redemptions. */
  | { kind: "accepted"; name: string; tih: number };

/** The part of a pool card (PoolListCard) the balance needs. */
export type BalanceCard = {
  account?: PoolAccount;
  auto?: AutoPoolCard;
  workers: { tih: number }[];
};

/** A pool's balance pages: pending first, then lifetime accepted. */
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
  if (mintUrl) {
    // Hashpool: the wallet's own ehash, so 0 is a real 0.
    pages.push({ kind: "pending-ehash", name, mintUrl, shares });
  } else if (typeof owed === "number") {
    pages.push({ kind: "pending-sats", name, sats: owed });
  } else if (provider === "braiins") {
    // The wallet can't read what Braiins owes (no CORS).
    pages.push({ kind: "unreadable", name });
  } else {
    pages.push({ kind: "unreported", name, reading: !!card.account });
  }
  if (tih > 0) pages.push({ kind: "accepted", name, tih });
  return pages;
}
