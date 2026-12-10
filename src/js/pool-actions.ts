/**
 * hashu.me: what the wallet's Send and Receive buttons do on the Pools
 * tab, for the pool card the balance shows. Receive becomes "Mine": the
 * settings to type into a miner so it mines at this pool. Send becomes
 * "Redeem": hashes from a Hashu mine sent to this pool.
 */
import { resolvePoolUrl } from "src/js/hashu-redeem";
import {
  type PoolAccount,
  type PoolChoice,
  PROVIDER_POOL_ID,
  poolHost,
  poolName,
} from "src/js/pool-accounts";

/** The parts of a pool card these actions read. */
export type ActionCard = {
  account?: PoolAccount;
  auto?: {
    key?: string;
    poolUrl: string;
    name: string;
    owner: string;
    workers: string[];
    mintUrl?: string;
  };
  choice: PoolChoice | null;
};

/** A stratum URL split the way a miner's pool settings ask for it. */
export type StratumParts = {
  url: string;
  host: string;
  /** null when the URL leaves the port out (some Stratum V2 URLs). */
  port: number | null;
  /** Stratum V1 over TLS. */
  tls: boolean;
  /** Stratum V2: the miner (or its proxy) must speak SV2. */
  v2: boolean;
};

export function stratumParts(url: string): StratumParts | null {
  const m = /^(stratum2?)\+(tcp|ssl):\/\/([^\s/:]+)(?::(\d{1,5}))?/i.exec(
    (url ?? "").trim()
  );
  if (!m) return null;
  return {
    url: url.trim(),
    host: m[3],
    port: m[4] ? Number(m[4]) : null,
    tls: m[2].toLowerCase() === "ssl",
    v2: m[1].toLowerCase() === "stratum2",
  };
}

/** The Hashpool mine whose stratum a card is, else "". */
export function cardHashpoolMint(card: ActionCard | undefined): string {
  return card?.auto?.mintUrl ?? "";
}

/** The stratum URL a card's pool takes miners at, else "". */
export function cardPoolUrl(card: ActionCard | undefined): string {
  if (!card) return "";
  if (card.choice) {
    const url = resolvePoolUrl(card.choice.poolId, card.choice.poolUrl);
    if (url) return url;
  }
  if (card.auto) return card.auto.poolUrl;
  if (card.account) {
    return resolvePoolUrl(PROVIDER_POOL_ID[card.account.provider], "");
  }
  return "";
}

/** The name a card shows for its pool. */
export function cardName(card: ActionCard | undefined): string {
  if (card?.auto) return card.auto.name;
  if (card?.account) return poolName(card.account.provider);
  return "";
}

/** What to type into a miner to mine at a card's pool. */
export type MineSetup = {
  parts: StratumParts | null;
  /** The username this wallet knows for the pool (its payout address
   * or account name, as redemptions use it), else "". */
  user: string;
};

export function mineSetup(card: ActionCard): MineSetup {
  return {
    parts: stratumParts(cardPoolUrl(card)),
    user:
      card.choice?.workerName ||
      card.auto?.workers?.[0] ||
      card.auto?.owner ||
      card.account?.address ||
      "",
  };
}

/** Whether redemptions can be pointed at a card: it knows its pool and a
 * username (a Hashpool card makes its username from the seed). */
export function canRedeemTo(card: ActionCard | undefined): boolean {
  if (!card) return false;
  if (cardHashpoolMint(card)) return true;
  return !!card.choice && !!poolHost(cardPoolUrl(card));
}

/** The pool details page query for a card (see PoolDetailsPage). */
export function cardDetailsQuery(
  card: ActionCard | undefined
): Record<string, string> | null {
  if (card?.account) return { id: card.account.id };
  if (card?.auto?.key) return { auto: card.auto.key };
  return null;
}
