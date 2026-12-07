/**
 * hashu.me: what the big balance shows on the Pools tab, for the pool
 * card the user selected (or the top card).
 *
 * A pool holds nothing the wallet can spend, so this is never a spendable
 * balance. It is what the pool owes and hasn't paid yet ("Pending at
 * OCEAN"), when the wallet can read that; "—" when it can't (Braiins
 * answers no browser); else the hashes the wallet sent there, labeled as
 * sent ("Sent to public-pool.io"). Only real numbers: the pool's own
 * report, the wallet's ehash, or the wallet's redemption records.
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
  /** Hashes this wallet's redemptions sent to the pool. */
  | { kind: "sent"; name: string; tih: number };

/** The part of a pool card (PoolListCard) the balance needs. */
export type BalanceCard = {
  account?: PoolAccount;
  auto?: AutoPoolCard;
  workers: { tih: number }[];
};

export function poolBalance(
  card: BalanceCard | undefined,
  stats?: PoolStats,
  shares: PendingShares = []
): PoolBalance {
  if (!card) return { kind: "none" };
  const provider = card.account?.provider ?? card.auto?.provider ?? null;
  const name = card.account
    ? poolName(card.account.provider)
    : card.auto?.name ?? "";
  const mintUrl = card.auto?.mintUrl;
  if (mintUrl && shares.some((s) => s.amount > 0)) {
    return { kind: "pending-ehash", name, mintUrl, shares };
  }
  const owed = stats?.balanceSats;
  if (typeof owed === "number" && owed > 0) {
    return { kind: "pending-sats", name, sats: owed };
  }
  const tih = card.workers.reduce((s, w) => s + w.tih, 0);
  // Braiins: the wallet can't read what it owes (no CORS).
  if (provider === "braiins" && typeof owed !== "number") {
    return { kind: "unreadable", name };
  }
  if (tih > 0) return { kind: "sent", name, tih };
  // Nothing sent: the pool's own answer, 0 owed, when it gave one.
  if (typeof owed === "number") return { kind: "pending-sats", name, sats: 0 };
  return { kind: "sent", name, tih: 0 };
}
