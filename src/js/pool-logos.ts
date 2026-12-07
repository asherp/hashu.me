/**
 * hashu.me: logos of known pools, bundled with the wallet (no request to
 * the pool or anyone else to show one). Taken from each pool's own site
 * (favicon or app icon), 96 px PNG; Hashpool's is the SVG favicon of its
 * wallet (vnprc/hashpool miner-wallet/src/favicon.svg, MIT/Apache-2.0).
 */
import braiins from "src/assets/pools/braiins.png";
import ocean from "src/assets/pools/ocean.png";
import publicPool from "src/assets/pools/public-pool.png";
import viabtc from "src/assets/pools/viabtc.png";
import f2pool from "src/assets/pools/f2pool.png";
import ckpool from "src/assets/pools/ckpool.png";
import hashpool from "src/assets/pools/hashpool.svg";
import { poolHost, type PoolProvider } from "src/js/pool-accounts";

const BY_HOST: [RegExp, string][] = [
  [/(^|\.)braiins\.com$/i, braiins],
  [/(^|\.)ocean\.xyz$/i, ocean],
  [/(^|\.)public-pool\.io$/i, publicPool],
  [/(^|\.)viabtc\.(io|com)$/i, viabtc],
  [/(^|\.)f2pool\.com$/i, f2pool],
  [/(^|\.)ckpool\.org$/i, ckpool],
  // stratum.hashpool.dev, and its mint and wallet.
  [/(^|\.)hashpool\.dev$/i, hashpool],
];

const BY_PROVIDER: Partial<Record<PoolProvider, string>> = {
  braiins,
  ocean,
  "public-pool": publicPool,
};

/** The logo of the pool at `poolUrl` (a stratum URL or a bare host), or
 * null when it isn't a pool the wallet knows. */
export function poolLogo(poolUrl: string): string | null {
  const host = poolHost(poolUrl) || (poolUrl ?? "").trim().toLowerCase();
  if (!host) return null;
  return BY_HOST.find(([re]) => re.test(host))?.[1] ?? null;
}

/** The logo for a pool card's provider (Rigly has its own icon). */
export function providerLogo(
  p: PoolProvider | null | undefined
): string | null {
  return (p && BY_PROVIDER[p]) || null;
}

/**
 * A bundled logo for a mine or mint the wallet knows by its domain (today
 * Hashpool's mint.hashpool.dev), for when the mint's own info has no
 * icon. Matched on the URL only, never on what the mint says about itself,
 * so a look-alike mint can't borrow the logo.
 */
export function knownMintLogo(mintUrl: string): string | null {
  let host = "";
  try {
    host = new URL(mintUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  return /(^|\.)hashpool\.dev$/i.test(host) ? hashpool : null;
}
