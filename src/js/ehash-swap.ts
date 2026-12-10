/**
 * Swapping ehash for TiH at a Hashu mine (hashu #227).
 *
 * A Hashu mine whose operator trusts an ehash pool lists it in
 * `/checkout/api/info` as `ehash_mints`. The wallet posts one day's ehash
 * to the mine's `POST /checkout/api/ehash/swap` and gets a TiH token back.
 * The mine pays 1:1 by work as the pool defines it that day: one ehash of
 * a day with share scale `s` is 2^(s−8) TiH. Days without a scale (flat)
 * have no fixed work and can't be swapped.
 */
import { normalizeMintUrl } from "./hashpool-miner";

/** TiH that `ehash` of a day with share scale `scale` is worth, or null
 * when the day has no scale (or a scale under one TiH per ehash). */
export function tihForEhash(
  ehash: number,
  scale: number | null | undefined
): number | null {
  if (!Number.isInteger(scale) || (scale as number) < 8) return null;
  if (!Number.isFinite(ehash) || ehash <= 0) return null;
  return ehash * 2 ** ((scale as number) - 8);
}

/** How much of `ehash` (worth `tihPerEhash` TiH each) a mine can take:
 * no more than it has for sale (`availableTih`, null: uncapped) and no
 * more than its largest order (`maxTih`). Whole ehash only. */
export function swappableEhash(
  ehash: number,
  tihPerEhash: number,
  availableTih: number | null | undefined,
  maxTih?: number
): number {
  if (!(ehash > 0) || !(tihPerEhash > 0)) return 0;
  let cap = Infinity;
  if (availableTih != null) cap = Math.min(cap, availableTih);
  if (maxTih && maxTih > 0) cap = Math.min(cap, maxTih);
  if (cap === Infinity) return ehash;
  return Math.max(0, Math.min(ehash, Math.floor(cap / tihPerEhash)));
}

/** Same mint URL, however it is spelled. */
export function sameMint(a: string, b: string): boolean {
  try {
    return normalizeMintUrl(a) === normalizeMintUrl(b);
  } catch {
    return false;
  }
}

/** The Hashu mines (by URL) that take ehash from `poolUrl`, from each
 * mine's published `ehash_mints`. */
export function minesTaking(
  ehashMints: Record<string, string[]>,
  poolUrl: string
): string[] {
  return Object.entries(ehashMints)
    .filter(([, pools]) => pools.some((p) => sameMint(p, poolUrl)))
    .map(([mine]) => mine);
}

export function ehashSwapUrl(mineUrl: string): string {
  return `${mineUrl.replace(/\/+$/, "")}/checkout/api/ehash/swap`;
}

/** What the mine answers to a swap. */
export type EhashSwapResult = {
  swap_id: string;
  token: string;
  amount_tih: number;
  ehash: number;
  unit: string;
  share_scale: number;
};

/** Whether a refusal says the ehash was left unspent. */
export function nothingSpent(message: string): boolean {
  return /nothing was spent/i.test(message);
}
