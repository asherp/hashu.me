// hashu.me: per-card settings pages (CardSettingsPage). Which cards have
// settings of their own, the route to each card's page, and what the
// page's Workers section needs.
import type { PoolSent } from "src/js/pool-accounts";

export const CARD_SETTINGS_PATH = "/cardsettings";

export type CardSettingsRoute = {
  path: string;
  query: Record<string, string>;
};

/** A mine/mint card's settings page, or null when it has nothing to set:
 * a Hashu mine with epochs (expired epochs) or Hashpool's mint
 * (auto-convert to sats). A plain sat mint has none. */
export function mintSettingsRoute(
  url: string,
  opts: { epochs: boolean; hashpool: boolean }
): CardSettingsRoute | null {
  if (!opts.epochs && !opts.hashpool) return null;
  return { path: CARD_SETTINGS_PATH, query: { mint: url } };
}

/** A pool card's settings page: every pool card has workers to manage. */
export function poolSettingsRoute(id: string): CardSettingsRoute {
  return { path: CARD_SETTINGS_PATH, query: { pool: id } };
}

/** An automatic pool card's settings page. */
export function autoPoolSettingsRoute(key: string): CardSettingsRoute {
  return { path: CARD_SETTINGS_PATH, query: { auto: key } };
}

export type CardWorkers = {
  rows: PoolSent[];
  owner: string;
  poolUrl: string;
  /** "hashpool": a worker is a mining key; "rigly": a payout address. */
  kind: string;
  payoutPool: string;
  mintUrl: string;
};

/** The Workers section's inputs, the same as the card used to pass. */
export function cardSettingsWorkers(c: {
  rows: PoolSent[];
  owner: string;
  poolUrl: string;
  provider: string;
  host?: string;
  mintUrl?: string;
  riglyHost?: string;
}): CardWorkers {
  let kind = "";
  if (c.mintUrl) kind = "hashpool";
  else if (
    c.provider === "rigly" ||
    (!!c.riglyHost && !!c.host && c.host === c.riglyHost)
  )
    kind = "rigly";
  return {
    rows: c.rows,
    owner: c.owner,
    poolUrl: c.poolUrl,
    kind,
    payoutPool: c.provider,
    mintUrl: c.mintUrl || "",
  };
}
