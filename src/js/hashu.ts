import {
  DEFAULT_MONEY_UNIT,
  formatPricePer,
  priceInMoneyUnit,
  toMoney,
  type Money,
  type MoneyUnit,
} from "src/js/money";
import { shallowRef } from "vue";
import { SHARE_UNIT_PREFIX, formatShares } from "src/js/hashpool";
/**
 * Hashu defaults for the hashu.me fork of Cashu.me.
 *
 * Hashu mints issue Chaumian hash vouchers in the `tih` unit:
 * 1 TiH (tebihash) = 2^40 hashes. Amounts stay integer TiH in proofs,
 * tokens and amount inputs; the wallet can *display* them in a larger
 * unit, the way Cashu wallets show sats as BTC.
 */

/** Hashu's own mint, suggested on first start. */
export const DEFAULT_MINT_URL = "https://mine.hashu.io";

/**
 * The dev build of the wallet (hashu.me's dev branch) is served on a
 * dev.* host, e.g. dev.hashu.io. Its header shows a "Dev" badge so it
 * isn't mistaken for the released wallet: it uses the same mines.
 */
export function isDevHost(host: string | undefined): boolean {
  return (host ?? "").toLowerCase().startsWith("dev.");
}

/**
 * Cashu.me's multi-mint swaps (Settings > Mints "Swap", and the Receive
 * dialog's "Swap to a trusted mine") melt vouchers to Lightning at one mint
 * and pay a mint quote at another. Hashu mints never melt to Lightning and
 * vouchers are not fungible across suppliers, so these swaps cannot work:
 * every entry point is hidden while this is false. Flip it to restore them.
 */
export const MULTI_MINT_SWAPS_ENABLED = false;

/** Voucher unit as it appears in mint keysets and tokens. */
export const UNIT_TIH = "tih";

/** Label shown next to TiH amounts. */
export const UNIT_TIH_LABEL = "TiH";

/**
 * How to write a mint unit for people: "TiH" for tih (Cashu.me upper-cases
 * units, which would give "TIH"), "mSAT" for msat, else upper case.
 */
export function unitName(unit: string): string {
  const u = (unit || "").toLowerCase();
  if (u === UNIT_TIH) return UNIT_TIH_LABEL;
  // A Hashpool epoch unit (hash_<pool key>_<epoch id>) is too long to show.
  if (u.startsWith(SHARE_UNIT_PREFIX)) return "Ehash";
  if (u === "msat") return "mSAT";
  return unit.toUpperCase();
}

/** Hashes in one TiH (2^40). */
export const HASHES_PER_TIH = 2 ** 40;

/** TiH in one PiH (2^10). Hashu mints price vouchers in msat per PiH. */
export const TIH_PER_PIH = 1024;

/** TiH in one terahash-hour (1 TH/s for 3,600 s = 3.6e15 hashes), ≈ 3,274. */
export const TIH_PER_THH = 3.6e15 / HASHES_PER_TIH;

/** TiH in one petahash-hour (1,000 THh), ≈ 3.27 million. */
export const TIH_PER_PHH = 1000 * TIH_PER_THH;

/** TiH in one exahash-hour (1,000 PHh), ≈ 3.27 billion. */
export const TIH_PER_EHH = 1000 * TIH_PER_PHH;

/** TiH in one terahash-day (1 TH/s for 24 h = 24 THh), ≈ 78,580. */
export const TIH_PER_THD = 24 * TIH_PER_THH;

/** TiH in one petahash-day (1,000 THd), ≈ 78.6 million. */
export const TIH_PER_PHD = 1000 * TIH_PER_THD;

/** TiH in one exahash-day (1,000 PHd), ≈ 78.6 billion. */
export const TIH_PER_EHD = 1000 * TIH_PER_PHD;

/**
 * TiH in one ehash at a Hashpool `share_scale` (the log2 of the share
 * difficulty one ehash stands for): 2^(scale + 32 − 40). null when the
 * scale is unknown or the epoch is flat (null scale: one ehash per share,
 * whatever its difficulty), since then ehash has no fixed size in hashes.
 */
export function tihPerEhash(shareScale: unknown): number | null {
  if (typeof shareScale !== "number" || !Number.isInteger(shareScale)) {
    return null;
  }
  return 2 ** (shareScale - 8);
}

/**
 * TiH in one ehash today at the ehash pool the wallet counts in (see
 * ehashShareScale in stores/hashpool.ts), read from that pool's open day,
 * or null while no such day is known: no ehash pool, epochs not fetched
 * yet, or a flat day. There is no built-in figure: each pool defines
 * ehash itself, and Hashpool sets the scale per day.
 */
const ehashTihNow = shallowRef<number | null>(null);

/** Set today's ehash size from a Hashpool `share_scale` (null: unknown). */
export function setEhashShareScale(shareScale: unknown): void {
  ehashTihNow.value = tihPerEhash(shareScale);
}

/** TiH in one ehash today, or null while unknown. */
export function ehashTih(): number | null {
  return ehashTihNow.value;
}

/**
 * Energy units. Hashes have no fixed energy: it depends on the rigs. A
 * mine may state its rigs' efficiency (J/TH, `efficiency` in
 * /checkout/api/info); amounts at that mine can then show as energy. The
 * figure in force is the active mine's (set by src/boot/energy.ts), or
 * one passed for an amount with {@link atEfficiency} (another mine's, or
 * the efficiency its delivered work was mined at). With none, an energy
 * unit converts at the efficiency the user assumes (Settings > Units),
 * and only the efficiency itself is marked "*" ({@link ASSUMED_MARK});
 * with no assumed figure either, it shows hashes.
 */
export const J_PER_ENERGY_UNIT = {
  WH: 3600,
  KWH: 3.6e6,
  MWH: 3.6e9,
  GWH: 3.6e12,
  J: 1,
  KJ: 1e3,
  MJ: 1e6,
  GJ: 1e9,
  TJ: 1e12,
} as const;
export type EnergyDisplayUnit = keyof typeof J_PER_ENERGY_UNIT;

export function isEnergyDisplayUnit(u: unknown): u is EnergyDisplayUnit {
  return (
    typeof u === "string" &&
    Object.prototype.hasOwnProperty.call(J_PER_ENERGY_UNIT, u)
  );
}

/** J/TH of the active mine's rigs as its operator states it, or null. */
const jPerThNow = shallowRef<number | null>(null);
/** Set by {@link atEfficiency} while it runs. */
let jPerThOverride: { jPerTh: number | null } | null = null;
/** J/TH the user assumes where a mine states none (Settings > Units). */
const assumedJPerTh = shallowRef<number | null>(null);

/** Marks a figure worked out at the assumed efficiency, not a stated one. */
export const ASSUMED_MARK = "*";

function statedJPerTh(v: unknown): number | null {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? n : null;
}

/** Auto scale (Settings > Units) for energy units: each amount picks its
 * own size, like SI prefixes (4.42 MJ, not 4,422 kJ). */
let energyAutoScale = true;

/** Turn per-amount auto scale of energy units on or off. */
export function setEnergyAutoScale(on: boolean): void {
  energyAutoScale = on;
}

/** Set the active mine's stated J/TH (null: it states none). */
export function setEnergyEfficiency(jPerTh: unknown): void {
  jPerThNow.value = statedJPerTh(jPerTh);
}

/** Set the J/TH to assume where a mine states none (null: none). */
export function setAssumedEfficiency(jPerTh: unknown): void {
  assumedJPerTh.value = statedJPerTh(jPerTh);
}

/** The J/TH assumed where a mine states none, or null. */
export function assumedEnergyJPerTh(): number | null {
  return assumedJPerTh.value;
}

/** The active mine's J/TH (ignoring {@link atEfficiency}): stated, else
 * assumed, else null. */
export function activeEnergyJPerTh(): number | null {
  return jPerThNow.value ?? assumedJPerTh.value;
}

function statedNow(): number | null {
  return jPerThOverride ? jPerThOverride.jPerTh : jPerThNow.value;
}

/** The J/TH energy units convert at now: stated, else assumed, else null. */
export function energyJPerTh(): number | null {
  return statedNow() ?? assumedJPerTh.value;
}

/** True when energy units convert at the assumed J/TH right now. */
export function energyAssumed(): boolean {
  return statedNow() === null && assumedJPerTh.value !== null;
}

/**
 * Run `fn` with energy units converting at `jPerTh` (null or missing:
 * none stated, so the assumed J/TH, or hashes): for amounts at another mine,
 * or work delivered at the efficiency of the rigs that mined it.
 */
export function atEfficiency<T>(jPerTh: unknown, fn: () => T): T {
  const prev = jPerThOverride;
  jPerThOverride = { jPerTh: statedJPerTh(jPerTh) };
  try {
    return fn();
  } finally {
    jPerThOverride = prev;
  }
}

/** J in one TiH (2^40 hashes) at `jPerTh` J per TH (10^12 hashes). */
export function joulesPerTih(jPerTh: number): number {
  return (jPerTh * HASHES_PER_TIH) / 1e12;
}

/** Units the wallet can show TiH amounts in, as TiH per display unit. */
export const DISPLAY_UNITS = {
  TiH: 1,
  PiH: TIH_PER_PIH,
  EiH: TIH_PER_PIH * TIH_PER_PIH,
  // A share that could be a block is hundreds of ZiH (2^70 hashes).
  ZiH: TIH_PER_PIH * TIH_PER_PIH * TIH_PER_PIH,
  THH: TIH_PER_THH,
  PHH: TIH_PER_PHH,
  EHH: TIH_PER_EHH,
  THD: TIH_PER_THD,
  PHD: TIH_PER_PHD,
  EHD: TIH_PER_EHD,
  // The same day units, written the way hashrate markets quote hashprice
  // (Luxor's Hashrate Index: $/PH/s/Day).
  THSD: TIH_PER_THD,
  PHSD: TIH_PER_PHD,
  EHSD: TIH_PER_EHD,
} as const;

/**
 * Every unit the wallet can show TiH amounts in: the fixed ones above and
 * EHASH, Hashpool's ehash, whose size in TiH is whatever today's Hashpool
 * day says (see {@link ehashTih}).
 */
export type DisplayUnit =
  | keyof typeof DISPLAY_UNITS
  | EnergyDisplayUnit
  | "EHASH";

export const ALL_DISPLAY_UNITS: DisplayUnit[] = [
  ...(Object.keys(DISPLAY_UNITS) as DisplayUnit[]),
  ...(Object.keys(J_PER_ENERGY_UNIT) as DisplayUnit[]),
  "EHASH",
];

/**
 * The unit amounts are really shown in: `unit`, except EHASH while today's
 * ehash size is unknown, and energy units while no efficiency is stated
 * (see {@link energyJPerTh}), which show TiH rather than a guessed size.
 */
export function usableDisplayUnit(unit: DisplayUnit): DisplayUnit {
  if (unit === "EHASH" && ehashTih() === null) return "TiH";
  if (isEnergyDisplayUnit(unit) && energyJPerTh() === null) return "TiH";
  return unit;
}

/** TiH in one of `unit` (as {@link usableDisplayUnit} resolves it). */
export function tihPerDisplayUnit(unit: DisplayUnit): number {
  const u = usableDisplayUnit(unit);
  if (u === "EHASH") return ehashTih() as number;
  if (isEnergyDisplayUnit(u)) {
    return J_PER_ENERGY_UNIT[u] / joulesPerTih(energyJPerTh() as number);
  }
  return DISPLAY_UNITS[u];
}

/**
 * How each display unit is written. Ids stay as stored in settings; time
 * units read SI-style, with H for hash and lower-case h/d for hour/day.
 */
export const DISPLAY_UNIT_LABELS: Record<DisplayUnit, string> = {
  TiH: "TiH",
  PiH: "PiH",
  EiH: "EiH",
  ZiH: "ZiH",
  THH: "THh",
  PHH: "PHh",
  EHH: "EHh",
  THD: "THd",
  PHD: "PHd",
  EHD: "EHd",
  THSD: "TH/s/Day",
  PHSD: "PH/s/Day",
  EHSD: "EH/s/Day",
  WH: "Wh",
  KWH: "kWh",
  MWH: "MWh",
  GWH: "GWh",
  J: "J",
  KJ: "kJ",
  MJ: "MJ",
  GJ: "GJ",
  TJ: "TJ",
  EHASH: "ehash",
};

/** The written form of a display unit, e.g. "THd" for THD. */
export function displayUnitLabel(unit: DisplayUnit): string {
  return DISPLAY_UNIT_LABELS[unit] ?? unit;
}

/**
 * How a TiH amount is typed in the display unit: TiH per typed unit and its
 * label, or null when amounts are typed in whole TiH (display unit TiH).
 */
export function hashTypingUnit(
  unit: unknown
): { factor: number; label: string } | null {
  if (!isDisplayUnit(unit)) return null;
  const u = usableDisplayUnit(unit);
  if (u === "TiH") return null;
  return { factor: tihPerDisplayUnit(u), label: displayUnitLabel(u) };
}

/**
 * The typing buffer for a TiH amount something else set (slider, payment
 * request, reset), in units of `factor` TiH. Keeps what was typed when it
 * already rounds to the amount, so "1." or "1.50" survive.
 */
export function hashTypingBuffer(
  amount: unknown,
  buffer: string,
  factor: number
): string {
  const tih = Number(amount) || 0;
  const typed = Number(buffer);
  if (buffer !== "" && !isNaN(typed)) {
    if (Math.round(typed * factor) === tih) return buffer;
  } else if (tih === 0) return buffer;
  return tih ? String(Number((tih / factor).toFixed(3))) : "";
}

export const DEFAULT_DISPLAY_UNIT: DisplayUnit = "TiH";

/**
 * Display units that differ only in scale, smallest first. Auto scale moves
 * within the chosen unit's family, so a THd user sees THd or PHd and a TiH
 * user sees TiH, PiH or EiH.
 */
const DISPLAY_UNIT_FAMILIES: DisplayUnit[][] = [
  ["TiH", "PiH", "EiH", "ZiH"],
  ["THH", "PHH", "EHH"],
  ["THD", "PHD", "EHD"],
  ["THSD", "PHSD", "EHSD"],
  ["WH", "KWH", "MWH", "GWH"],
  ["J", "KJ", "MJ", "GJ", "TJ"],
  ["EHASH"],
];

/**
 * The unit in `unit`'s family that suits an amount of `tih`: the largest
 * one the amount holds at least one of, else the smallest. Zero keeps
 * `unit` as chosen.
 */
export function autoScaleDisplayUnit(
  unit: DisplayUnit,
  tih: number | bigint
): DisplayUnit {
  unit = usableDisplayUnit(unit);
  const amount = Math.abs(Number(tih));
  if (!amount) return unit;
  const family = DISPLAY_UNIT_FAMILIES.find((f) => f.includes(unit)) ?? [unit];
  let best = family[0];
  for (const candidate of family) {
    if (amount >= tihPerDisplayUnit(candidate)) best = candidate;
  }
  return best;
}

/**
 * Unit systems (Settings > Units), like metric and imperial: each has its
 * own hash units and the speed that goes with them. Binary counts
 * hashes with IEC prefixes (TiH, TiH/s); Decimal counts hashrate over
 * time with SI prefixes (THh, THd, TH/s); Energy counts what the hashes draw at a mine's stated J/TH (Wh, J, W).
 */
export type UnitSystem = "binary" | "decimal" | "energy";

export const UNIT_SYSTEMS: Record<UnitSystem, DisplayUnit[]> = {
  binary: ["TiH", "PiH", "EiH", "ZiH"],
  decimal: ["THH", "PHH", "EHH", "THD", "PHD", "EHD", "THSD", "PHSD", "EHSD"],
  energy: ["WH", "KWH", "MWH", "GWH", "J", "KJ", "MJ", "GJ", "TJ"],
};

export const ALL_UNIT_SYSTEMS = Object.keys(UNIT_SYSTEMS) as UnitSystem[];

/** Each system's unit before the user picks one. */
export const DEFAULT_SYSTEM_UNIT: Record<UnitSystem, DisplayUnit> = {
  binary: "TiH",
  decimal: "THD",
  energy: "KWH",
};

/** The system `unit` belongs to; ehash (a pool's share count) and
 * unknown values count as Binary. */
export function unitSystemOf(unit: unknown): UnitSystem {
  for (const sys of ALL_UNIT_SYSTEMS) {
    if (UNIT_SYSTEMS[sys].includes(unit as DisplayUnit)) return sys;
  }
  return "binary";
}

export function isDisplayUnit(unit: unknown): unit is DisplayUnit {
  return (
    typeof unit === "string" && ALL_DISPLAY_UNITS.includes(unit as DisplayUnit)
  );
}

/** Convert an integer TiH amount to the display unit. */
export function tihToDisplay(
  tih: number | bigint,
  unit: DisplayUnit = DEFAULT_DISPLAY_UNIT
): number {
  return Number(tih) / tihPerDisplayUnit(unit);
}

/**
 * Format a TiH amount in the chosen display unit, e.g. "4,096 TiH",
 * "4 PiH" or "1.251 THh". TiH stays exact; larger units show up to three
 * decimals, or three significant digits below 1.
 */
export function formatTih(
  value: number | bigint,
  locale?: string,
  unit: DisplayUnit = DEFAULT_DISPLAY_UNIT
): string {
  // An energy unit with no stated efficiency: hashes, at a fitting size.
  if (isEnergyDisplayUnit(unit) && energyJPerTh() === null) {
    unit = autoScaleDisplayUnit("TiH", value);
  } else if (isEnergyDisplayUnit(unit) && energyAutoScale) {
    unit = autoScaleDisplayUnit(unit, value);
  }
  unit = usableDisplayUnit(unit);
  if (unit === "TiH") {
    return `${new Intl.NumberFormat(locale).format(value)} ${UNIT_TIH_LABEL}`;
  }
  const shown = tihToDisplay(value, unit);
  const options: Intl.NumberFormatOptions =
    Math.abs(shown) >= 1 || shown === 0
      ? { maximumFractionDigits: 3 }
      : { maximumSignificantDigits: 3 };
  return `${new Intl.NumberFormat(locale, options).format(
    shown
  )} ${displayUnitLabel(unit)}`;
}

/**
 * A Hashpool ehash amount in the wallet's hash unit: ehash × the TiH one
 * ehash stands for at its own day's `share_scale` (32 at scale 13), shown as
 * `formatTih` would show that many TiH ("5,216 TiH", "1.59 THh"). With the
 * ehash unit chosen, or when the scale is unknown (a flat epoch, or epochs
 * not fetched yet), it is Hashpool's own figure: "163 ehash". With
 * `autoScale`, in the member of `unit`'s family that suits the amount.
 */
export function formatEhash(
  value: number | bigint,
  locale?: string,
  unit: DisplayUnit = DEFAULT_DISPLAY_UNIT,
  shareScale?: number | null,
  autoScale = false
): string {
  const perEhash = tihPerEhash(shareScale);
  if (unit === "EHASH" || perEhash === null) return formatShares(value, locale);
  const tih = Number(value) * perEhash;
  return formatTih(
    tih,
    locale,
    autoScale ? autoScaleDisplayUnit(unit, tih) : unit
  );
}

/**
 * An estimated TiH amount (such as the expected work behind a share) in
 * `unit`, to 3 significant digits there: "65,600 TiH", "64.1 PiH". With
 * `autoScale`, in the member of `unit`'s family that fits this amount.
 */
export function formatTihApprox(
  value: number,
  locale?: string,
  unit: DisplayUnit = DEFAULT_DISPLAY_UNIT,
  autoScale = false
): string {
  unit = autoScale
    ? autoScaleDisplayUnit(unit, value)
    : usableDisplayUnit(unit);
  const shown = unit === "TiH" ? value : tihToDisplay(value, unit);
  return `${new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 3,
  }).format(shown)} ${displayUnitLabel(unit)}`;
}

/** Value of a TiH amount in sats at a mint's msat-per-PiH price. */
export function tihToSats(tih: number | bigint, msatPerPih: number): number {
  return (Number(tih) / TIH_PER_PIH) * (msatPerPih / 1000);
}

/**
 * Sats a Hashu mint bills for a Lightning purchase of `tih` at its
 * msat-per-PiH price: rounded up to a whole sat, never zero. Same formula
 * as the mint (hashu-mint pricing.rs), so it matches the invoice while the
 * price holds.
 */
/**
 * A mine's Lightning price for purchases up to `upToTih` TiH (after the
 * tier before; `null`: no cap), from its info `price_tiers`.
 */
export type PriceTier = { upToTih: number | null; msatPerPih: number };

/** `price_tiers` from a mine's info, smallest first; [] if missing or bad. */
export function parsePriceTiers(raw: unknown): PriceTier[] {
  if (!Array.isArray(raw)) return [];
  const out: PriceTier[] = [];
  for (const t of raw) {
    const m = Number(t?.msat_per_pih);
    const up = t?.up_to_tih == null ? null : Number(t.up_to_tih);
    if (!(m > 0) || (up != null && !(up > 0))) return [];
    out.push({ upToTih: up, msatPerPih: m });
  }
  return out;
}

/** The tier price for a purchase of `tih`, else `fallback`. */
export function tierMsatPerPih(
  tiers: PriceTier[] | undefined,
  tih: number,
  fallback: number
): number {
  const t = tiers?.find((x) => x.upToTih == null || tih <= x.upToTih);
  return t ? t.msatPerPih : fallback;
}

/** Cheapest and dearest tier price; null with fewer than two tiers. */
export function tierRange(
  tiers: PriceTier[] | undefined
): { min: number; max: number } | null {
  if (!tiers || tiers.length < 2) return null;
  const p = tiers.map((t) => t.msatPerPih);
  return { min: Math.min(...p), max: Math.max(...p) };
}

export function invoiceSats(tih: number | bigint, msatPerPih: number): number {
  const msat = (Number(tih) * msatPerPih) / TIH_PER_PIH;
  return Math.max(1, Math.ceil(msat / 1000));
}

/**
 * Smallest TiH order whose price (`invoiceSats`) reaches `minSats`: the
 * on-chain minimum of a Hashu mint, which it sets in sats. 0 when there
 * is no minimum or no price.
 */
export function minTihForSats(minSats: number, msatPerPih: number): number {
  if (!(minSats > 1) || !(msatPerPih > 0)) return 0;
  let tih = Math.floor(((minSats - 1) * 1000 * TIH_PER_PIH) / msatPerPih) + 1;
  // Float rounding: settle on the exact boundary.
  while (tih > 1 && invoiceSats(tih - 1, msatPerPih) >= minSats) tih--;
  while (invoiceSats(tih, msatPerPih) < minSats) tih++;
  return tih;
}

/**
 * A mint's msat-per-PiH price as sats per terahash-day, the way miners
 * and hashrate markets usually quote it.
 */
export function satsPerThd(msatPerPih: number): number {
  return tihToSats(TIH_PER_THD, msatPerPih);
}

/**
 * A mint's hashprice per one of the wallet's display unit, so the price
 * reads as money unit / hash unit, in the same hash unit as amounts:
 * "46 sats/THd", "46,043 sats/PHd", "₿46/THd", "0.00000046 BTC/THd".
 * Below a sat per unit (TiH, PiH) sat and ₿ prices show msat: "600 msat/PiH".
 * Hashprice is what the mine charges per hash, so energy units (Wh, J
 * sizes) price per TiH: "0.586 msat/TiH". The price per kWh is the
 * hashcost (formatHashcost). With `autoScale` (Settings > Units Auto
 * scale), a price under 1 in the money unit moves up the unit's family
 * until it reaches 1: "617 sats/EiH", "$0.286/EiH".
 */
/**
 * The unit a hashprice is shown per: `unit`, or with auto scale the next
 * larger unit of its family where the price reaches 1 in the money unit
 * (617 sats/EiH, not 0.000588 sat/TiH), else the largest.
 */
export function hashpriceUnit(
  msatPerPih: number,
  unit: DisplayUnit = DEFAULT_DISPLAY_UNIT,
  money: MoneyUnit | Money = DEFAULT_MONEY_UNIT,
  autoScale = energyAutoScale
): DisplayUnit {
  unit = usableDisplayUnit(unit);
  if (isEnergyDisplayUnit(unit)) unit = "TiH";
  if (!autoScale || !(msatPerPih > 0)) return unit;
  const family = DISPLAY_UNIT_FAMILIES.find((f) => f.includes(unit)) ?? [unit];
  const from = family.slice(family.indexOf(unit));
  return (
    from.find((u) => {
      const { msat, usd } = hashpricePer(msatPerPih, u, money);
      return priceInMoneyUnit(msat, money, usd) >= 1;
    }) ?? from[from.length - 1]
  );
}

/** msat (and dollars, with a stablecoin price) per one `u` of hashes. */
function hashpricePer(
  msatPerPih: number,
  u: DisplayUnit,
  money: MoneyUnit | Money
): { msat: number; usd?: number } {
  const { usdtPerPih } = toMoney(money);
  const perUnit = tihPerDisplayUnit(u);
  const msat = tihToSats(perUnit, msatPerPih) * 1000;
  const usd =
    usdtPerPih && usdtPerPih > 0
      ? (perUnit / TIH_PER_PIH) * usdtPerPih
      : undefined;
  return { msat, usd };
}

export function formatHashprice(
  msatPerPih: number,
  unit: DisplayUnit = DEFAULT_DISPLAY_UNIT,
  locale?: string,
  money: MoneyUnit | Money = DEFAULT_MONEY_UNIT,
  autoScale = energyAutoScale
): string {
  unit = hashpriceUnit(msatPerPih, unit, money, autoScale);
  const { msat, usd } = hashpricePer(msatPerPih, unit, money);
  return formatPricePer(msat, displayUnitLabel(unit), money, locale, usd);
}

/**
 * Hashcost: the hashprice divided by the stated efficiency, as sats per
 * kWh of the rigs' power ("96 sats/kWh" at 600 msat/PiH and 20 J/TH).
 * "" with no stated J/TH (use atEfficiency for a given mine's figure).
 */
export function formatHashcost(msatPerPih: number, locale?: string): string {
  if (energyJPerTh() === null || !(msatPerPih > 0)) return "";
  const msatPerKwh = tihToSats(tihPerDisplayUnit("KWH"), msatPerPih) * 1000;
  return formatPricePer(msatPerKwh, "kWh", "sat", locale);
}

/**
 * Price info a Hashu mint publishes at `/checkout/api/info`. Only the
 * fields the wallet reads; all optional because older mints and non-Hashu
 * mints lack them.
 */
export type HashuMintPrice = {
  msat_per_pih?: number | null;
  /** USDT per PiH when the mint sells vouchers for USDT, else null. */
  usdt_per_pih?: number | null;
  min_buy_tih?: number | null;
  /** TiH the mint can sell right now; null when capacity is not enforced. */
  available_tih?: number | null;
  /** Largest single purchase in TiH. */
  max_tih?: number | null;
  min_redeem_tih?: number | null;
  /** Backup pools a redemption may list; missing on mints without them. */
  max_fallback_pools?: number | null;
  /** True when redemptions can carry a stop key (`stop_hash`), so the
   * wallet can stop, pause and resume them. Missing on older mints. */
  redeemer_controls?: boolean | null;
  /** True when the mint tests a pool before a redemption
   * (`POST /checkout/api/pool-check`). Missing on older mints. */
  pool_check?: boolean | null;
  /** True when the mint redeems only to stratum+ssl:// or stratum2+tcp://
   * pools. */
  encrypted_pools_only?: boolean | null;
  /** Pools the mine redeems to, as `host` or `host:port`; null or
   * missing: any pool. */
  redeem_pools?: string[] | null;
  delivery?: MintDelivery | null;
  /** Ehash pools whose ehash the mine swaps for TiH (hashu #227). */
  ehash_mints?: string[] | null;
  /** On-chain rail (NUT-04 method `onchain`); null when the mint has it
   * off. `min_sats` is the smallest order the mint takes. */
  onchain?: {
    network?: string;
    confirmations?: number;
    min_sats?: number;
  } | null;
  /** Who sells this mine's vouchers and their terms (`/terms/` or an
   * http(s) URL); missing when the operator set no seller. */
  seller?: { name?: string; terms_url?: string | null } | null;
};

/**
 * Where a mine serves its terms as Markdown text (`/terms.md`), when its
 * terms link is its own `/terms/` page; else null.
 */
export function termsTextUrl(termsUrl: string, mintUrl: string): string | null {
  try {
    const t = new URL(termsUrl);
    if (t.origin !== new URL(mintUrl).origin || t.pathname !== "/terms/")
      return null;
    return `${t.origin}/terms.md`;
  } catch {
    return null;
  }
}

/**
 * Markdown terms as plain text for a scroll box: headings, emphasis,
 * escapes and link syntax dropped. Never rendered as HTML.
 */
export function plainTerms(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\[([^\]]*)\]\(([^)\s]*)\)/g, "$1 ($2)")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/\\([\\`*_[\]<>#|~])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A mine's seller with its terms as an absolute http(s) URL. */
export type MineSeller = { name: string; termsUrl: string | null };

/**
 * The seller a mine names in `/checkout/api/info`, with a relative terms
 * link (`/terms/`) resolved against the mine. Null without a name; a
 * terms link that isn't http(s) is dropped.
 */
export function parseSeller(raw: unknown, mintUrl: string): MineSeller | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { name?: unknown; terms_url?: unknown };
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) return null;
  let termsUrl: string | null = null;
  if (typeof r.terms_url === "string" && r.terms_url) {
    try {
      const u = new URL(r.terms_url, mintUrl.replace(/\/*$/, "/"));
      if (u.protocol === "https:" || u.protocol === "http:") termsUrl = u.href;
    } catch {
      termsUrl = null;
    }
  }
  return { name, termsUrl };
}

/**
 * What a Hashu mint reports for delivery estimates (`delivery` in
 * `/checkout/api/info`): its hashrate over the last few minutes, and the
 * TiH still owed to open redemptions, which are served before a new one.
 */
export type MintDelivery = {
  /** null from the mint until it has seen shares; stored as 0. */
  hashrate_hs: number;
  window_s?: number;
  /** TiH still owed to open redemptions and how many are open; newer
   * mines keep both private (null), their finish_curve already counts
   * them. */
  queue_tih?: number | null;
  open_redemptions?: number | null;
  /** Rigs filling the mint's redemptions now (newer mints). */
  rigs?: number | null;
  /** Seconds until a redemption opened now gets its first rig: 0 when a
   * rig is free; null when the mint has no estimate (or is older). */
  start_in_s?: number | null;
  /** Shortest run the mine plans for a redemption, seconds: it gives one
   * no more rigs than finish it in this long (newer mines). */
  min_run_s?: number | null;
  /** Unix ms since every rig has been offline long enough that the mine
   * refuses new redemptions; null while any is up (newer mines). */
  rigs_down_since_ms?: number | null;
  /** `[tih, seconds]`: when a redemption of that many TiH opened now
   * should be filled, by the mine's replay of its rig-sharing rules (if
   * no other comes in). Amounts double from the floor; empty or absent on
   * older mines. See {@link curveSeconds}. */
  finish_curve?: [number, number][];
  /** The hashrate now plus what the mine would rent with its unspent
   * budget (Auto purchase on), H/s; null when it would rent nothing or
   * on older mines. Its `finish_curve` then counts those rentals. */
  available_hashrate_hs?: number | null;
};

/** A mine's available hashrate, H/s, when it is more than the hashrate
 * now; else null. */
export function availableHashrate(
  d: MintDelivery | null | undefined
): number | null {
  const a = Number(d?.available_hashrate_hs);
  return a > (Number(d?.hashrate_hs) || 0) ? a : null;
}

/** Seconds for `tih` off a mine's `finish_curve`, linear between its
 * points (below the first: the first); null past its end or without
 * one. */
export function curveSeconds(
  curve: [number, number][] | null | undefined,
  tih: number
): number | null {
  if (!Array.isArray(curve) || !curve.length) return null;
  if (tih <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [a0, s0] = curve[i - 1];
    const [a1, s1] = curve[i];
    if (tih <= a1) return s0 + ((s1 - s0) * (tih - a0)) / (a1 - a0);
  }
  return null;
}

/** The mine's miners are offline, so it won't open a redemption: no rig
 * fills its orders, or (newer mines) it says since when they have been
 * down. Old mines without a rig count are never offline here. */
export function minersOffline(d: MintDelivery | null | undefined): boolean {
  return !!d && (d.rigs === 0 || d.rigs_down_since_ms != null);
}

/** URL of a mint's hash price per epoch (`GET /v1/hashu/hashprice`). */
export function hashpriceUrl(mintUrl: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/v1/hashu/hashprice`;
}

/**
 * msat per PiH by epoch from a mine's `/v1/hashu/hashprice` answer: what
 * a purchase of that epoch's hashes is billed now. Rows without an epoch
 * (a mine without epochs) or without a Lightning price are left out.
 */
export function epochPrices(data: unknown): Record<number, number> {
  const rates = (data as { rates?: unknown })?.rates;
  const out: Record<number, number> = {};
  if (!Array.isArray(rates)) return out;
  for (const r of rates) {
    const epoch = Number(r?.epoch);
    const msat = Number(r?.msat_per_pih);
    if (r?.epoch == null || !Number.isInteger(epoch) || epoch < 0) continue;
    if (!Number.isFinite(msat) || msat <= 0) continue;
    out[epoch] = msat;
  }
  return out;
}

/** URL of a mint's Hashu price endpoint. */
export function hashuInfoUrl(mintUrl: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/checkout/api/info`;
}
