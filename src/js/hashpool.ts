/**
 * Hashpool mints (vnprc/hashpool), shown next to Hashu mines.
 *
 * A Hashpool mint pays miners for their shares in "ehash": Cashu proofs in
 * one unit per daily mining epoch, named `hash_<pool key>_<epoch id>`.
 * When the pool's payout for an epoch lands, the mint publishes that
 * epoch's pot at `GET /v1/ehash/epochs`, and holders swap the epoch's
 * shares for msat ecash at the same mint, pro rata to the pot.
 *
 * These are not Hashu vouchers: an amount is a difficulty-weighted share
 * count. In a weighted epoch (the mint lists a `share_scale`) one ehash is
 * the work of one share at difficulty 2^share_scale, so the wallet can show
 * it in the chosen hash unit (see formatEhash in hashu.ts); in a flat epoch
 * (no scale) it stays a plain ehash count. The wallet calls them "ehash",
 * as Hashpool does (only for Hashpool units: Hashu's own vouchers are never
 * ehash).
 */

/** Every Hashpool epoch unit starts with this. */
export const SHARE_UNIT_PREFIX = "hash_";

/** NUT-04 method a Hashpool mint issues shares with. */
export const HASHPOOL_MINT_METHOD = "ehash";

/** True for a Hashpool epoch unit (`hash_<pool key>_<epoch id>`). */
export function isShareUnit(unit: string | undefined | null): boolean {
  return (unit || "").toLowerCase().startsWith(SHARE_UNIT_PREFIX);
}

export type ShareUnit = {
  /** Pool key, hex, as it appears in the unit. */
  poolKey: string;
  /** Epoch id: unix seconds × 2^20 plus a counter. */
  id: number;
  /** When the epoch began, if the id decodes to a plausible time. */
  startedAt: Date | null;
};

/**
 * Split a Hashpool unit into pool key and epoch id. The id's upper bits
 * are the epoch's start in unix seconds (id / 2^20), as the Hashpool
 * wallet reads them.
 */
export function parseShareUnit(unit: string): ShareUnit | null {
  const m = /^hash_([0-9a-f]+)_(\d+)$/i.exec(unit || "");
  if (!m) return null;
  const id = Number(m[2]);
  if (!Number.isSafeInteger(id)) return null;
  const seconds = Math.floor(id / 2 ** 20);
  return {
    poolKey: m[1].toLowerCase(),
    id,
    startedAt: seconds >= 1e9 ? new Date(seconds * 1000) : null,
  };
}

/** A mint is a Hashpool mint when it issues shares with method `ehash`. */
export function isHashpoolMintInfo(info: any): boolean {
  const methods = info?.nuts?.[4]?.methods;
  return (
    Array.isArray(methods) &&
    methods.some((m: any) => m?.method === HASHPOOL_MINT_METHOD)
  );
}

/** One epoch, as `GET /v1/ehash/epochs` lists it. */
export type HashpoolEpoch = {
  unit: string;
  /** 1, 2, 3, … in the order the pool opened them. */
  number: number;
  state?: string;
  /** Shares the mint issued in this epoch; null while it is open. */
  issued_total: number | null;
  /** Shares already swapped for msat. */
  spent_total: number | null;
  /** The epoch's payout in sats; null until it lands. */
  pot_sats: number | null;
  /** msat already paid out of the pot. */
  paid_msat: number | null;
  /** Unix seconds the epoch closed; null while it is open. */
  settled_at: number | null;
  /** log2 of the share difficulty one ehash stands for (13: 32 TiH,
   * 1 ehash = 2^(share_scale − 8) TiH);
   * null for a flat epoch (one ehash per share) or an older mint. */
  share_scale: number | null;
};

/**
 * The day still mining (not settled yet), the latest if a list somehow
 * holds more than one; undefined when none is listed.
 */
export function openEpoch(
  epochs: HashpoolEpoch[] | null | undefined
): HashpoolEpoch | undefined {
  let open: HashpoolEpoch | undefined;
  for (const e of epochs ?? []) {
    if (e.settled_at == null && (!open || e.number > open.number)) open = e;
  }
  return open;
}

/** Where an epoch is in its life, as the wallet shows it. */
export type EpochStage = "mining" | "waiting" | "paid";

/**
 * Mining while the epoch is open, waiting once it closed but before the
 * pool's payout landed, paid once the mint has a pot to swap against.
 */
export function epochStage(epoch: HashpoolEpoch): EpochStage {
  if (epoch.pot_sats != null && epoch.paid_msat != null) return "paid";
  if (epoch.settled_at == null) return "mining";
  return "waiting";
}

function isNumOrNull(v: unknown): boolean {
  return v === null || v === undefined || typeof v === "number";
}

/** Keep only well-formed rows; a bad row is dropped, not trusted. */
export function parseEpochs(body: any): HashpoolEpoch[] | null {
  if (!body || !Array.isArray(body.epochs)) return null;
  return body.epochs
    .filter(
      (e: any) =>
        e &&
        typeof e.unit === "string" &&
        isShareUnit(e.unit) &&
        Number.isSafeInteger(e.number) &&
        isNumOrNull(e.issued_total) &&
        isNumOrNull(e.spent_total) &&
        isNumOrNull(e.pot_sats) &&
        isNumOrNull(e.paid_msat) &&
        isNumOrNull(e.settled_at) &&
        (e.share_scale == null || Number.isInteger(e.share_scale))
    )
    .map((e: any) => ({
      unit: e.unit,
      number: e.number,
      state: typeof e.state === "string" ? e.state : undefined,
      issued_total: e.issued_total ?? null,
      spent_total: e.spent_total ?? null,
      pot_sats: e.pot_sats ?? null,
      paid_msat: e.paid_msat ?? null,
      settled_at: e.settled_at ?? null,
      share_scale: e.share_scale ?? null,
    }));
}

export function epochsUrl(mintUrl: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/v1/ehash/epochs`;
}

/** The mint's epoch list, or null if it can't be read. */
export async function fetchHashpoolEpochs(
  mintUrl: string,
  fetcher: typeof fetch = fetch
): Promise<HashpoolEpoch[] | null> {
  try {
    const res = await fetcher(epochsUrl(mintUrl), {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return parseEpochs(await res.json());
  } catch {
    return null;
  }
}

export function epochForUnit(
  unit: string,
  epochs: HashpoolEpoch[] | undefined | null
): HashpoolEpoch | undefined {
  return epochs?.find((e) => e.unit === unit);
}

/**
 * Roughly what `amount` shares of a paid epoch swap for, in msat: their
 * share of the pot. The mint's exact figure also depends on what was
 * already swapped (rounding), so this is an estimate. 0 until paid.
 */
export function estimateShareMsat(
  epoch: HashpoolEpoch | undefined,
  amount: number
): number {
  if (!epoch || epochStage(epoch) !== "paid") return 0;
  const issued = epoch.issued_total ?? 0;
  if (issued <= 0 || amount <= 0) return 0;
  return Math.floor((amount * (epoch.pot_sats ?? 0) * 1000) / issued);
}

/**
 * "Day 13", or "Day of Dec 6" when the mint doesn't list the epoch.
 * Hashpool epochs are called days so they don't read as Hashu's
 * difficulty epochs. Each one closes when the pool's upstream (Braiins)
 * payout lands, about once a day, so a missed payout makes one day span
 * longer.
 */
export function epochLabel(
  unit: string,
  epochs: HashpoolEpoch[] | undefined | null,
  locale?: string
): string {
  const epoch = epochForUnit(unit, epochs);
  if (epoch) return `Day ${epoch.number.toLocaleString(locale)}`;
  const started = parseShareUnit(unit)?.startedAt;
  if (started) {
    return `Day of ${started.toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
    })}`;
  }
  return "Day";
}

/** "1,234 ehash" (Hashpool's own name for its share tokens). */
export function formatShares(value: number | bigint, locale?: string): string {
  return `${new Intl.NumberFormat(locale).format(value)} ehash`;
}

/**
 * Newest epoch first, so the open epoch leads and older ones follow.
 * Units that don't parse sort last.
 */
export function compareShareUnits(a: string, b: string): number {
  const ia = parseShareUnit(a)?.id ?? -1;
  const ib = parseShareUnit(b)?.id ?? -1;
  return ib - ia;
}

/**
 * One swap of an epoch's ehash for msat, as this wallet saved it: the
 * epoch's time span goes with it, so the TiH sent in that span can be
 * set against the sats.
 */
export type HashpoolConversion = {
  unit: string;
  ehash: number;
  msat: number;
  /** Unix seconds of the swap. */
  ts: number;
  /** Unix seconds the epoch began and closed (0 when unknown). */
  start: number;
  end: number;
};

/** What a span of TiH sent to the pool looks like (see sentSpans). */
type Span = { from: number; to: number; tih: number };

export type HashpoolRealized = {
  /** msat the converted epochs paid this wallet. */
  msat: number;
  /** Epochs converted (each counted once). */
  epochs: number;
  /** TiH this wallet's redemptions sent to the pool while those epochs
   * were open; a redemption across an epoch's edge counts by time. */
  tih: number;
  /** First epoch start and last epoch close, unix seconds. */
  from: number;
  to: number;
};

/**
 * Realized price inputs at a Hashpool mine: msat from converted epochs,
 * and the TiH sent to the pool during those epochs. Conversions without
 * a known span are left out (no window to match). Null with no usable
 * conversions.
 */
export function hashpoolRealized(
  conversions: HashpoolConversion[],
  spans: Span[]
): HashpoolRealized | null {
  const known = (conversions ?? []).filter(
    (c) => c.start > 0 && c.end > c.start && c.msat > 0
  );
  if (!known.length) return null;
  // One window per epoch, however many swaps it took.
  const windows = new Map<string, { start: number; end: number }>();
  for (const c of known) windows.set(c.unit, { start: c.start, end: c.end });
  const ws = [...windows.values()];
  let tih = 0;
  for (const s of spans ?? []) {
    const len = s.to - s.from;
    for (const w of ws) {
      if (len <= 0) {
        if (s.from >= w.start && s.from < w.end) tih += s.tih;
        continue;
      }
      const overlap = Math.min(s.to, w.end) - Math.max(s.from, w.start);
      if (overlap > 0) tih += (s.tih * overlap) / len;
    }
  }
  return {
    msat: known.reduce((t, c) => t + c.msat, 0),
    epochs: ws.length,
    tih,
    from: Math.min(...ws.map((w) => w.start)),
    to: Math.max(...ws.map((w) => w.end)),
  };
}
