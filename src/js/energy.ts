/**
 * hashu.me: energy units. A mine may publish the efficiency of its rigs as
 * its operator states it (`efficiency` in /checkout/api/info, the same as
 * GET /v1/hashu/efficiency), and a redemption the efficiency of the rigs
 * that mined its delivered work (`delivered_efficiency`). With those the
 * wallet can show hashes as energy (J, Wh) and hashrates as power (W).
 *
 * Hashes have no fixed energy: it depends on the rigs. So energy is only
 * ever shown where the mine states a figure, never guessed. An unredeemed
 * balance is not mined yet, so its energy is approximate (≈, at the mine's
 * rigs today); delivered work keeps the figure of the rigs that mined it.
 */
import { HASHES_PER_TIH } from "./hashu";

/** Energy display setting: off, or the family amounts are shown in. */
export type EnergyUnit = "off" | "J" | "Wh";
export const ENERGY_UNITS: EnergyUnit[] = ["off", "Wh", "J"];
export const DEFAULT_ENERGY_UNIT: EnergyUnit = "off";

export function isEnergyUnit(u: unknown): u is EnergyUnit {
  return typeof u === "string" && (ENERGY_UNITS as string[]).includes(u);
}

/** Joules in one watt-hour. */
export const J_PER_WH = 3600;

/** A mine's stated efficiency now. */
export type MineEfficiency = {
  /** J per TH (10^12 hashes), as the operator states it. */
  jPerTh: number;
  /** Power its rigs draw now at that efficiency, W; null if not given. */
  watts: number | null;
};

/** A redemption's delivered work at the efficiency of the rigs that mined it. */
export type DeliveredEfficiency = {
  jPerTh: number;
  /** Energy behind the work delivered so far, J. */
  joules: number;
};

function positive(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** J per TiH (2^40 hashes) at `jPerTh`. */
export function jPerTih(jPerTh: number): number {
  return (jPerTh * HASHES_PER_TIH) / 1e12;
}

/**
 * A mine's `efficiency` object, or null when it states none (no object,
 * or j_per_th null because some rig has no stated figure).
 */
export function parseMineEfficiency(raw: unknown): MineEfficiency | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const jPerTh = positive(r.j_per_th);
  if (jPerTh === null) return null;
  const w = r.watts == null ? null : Number(r.watts);
  return {
    jPerTh,
    watts: w !== null && Number.isFinite(w) && w >= 0 ? w : null,
  };
}

/**
 * A redemption's `delivered_efficiency`, or null when the mine gives none
 * (a share came from a rig without a stated figure, or an older mine).
 * Energy is the mine's `kwh` when given, else J/TH × the TiH delivered.
 */
export function parseDeliveredEfficiency(
  raw: unknown,
  filledTih: number
): DeliveredEfficiency | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const jPerTh = positive(r.j_per_th);
  if (jPerTh === null) return null;
  const kwh = Number(r.kwh);
  const joules =
    r.kwh != null && Number.isFinite(kwh) && kwh >= 0
      ? kwh * 1000 * J_PER_WH
      : jPerTih(jPerTh) * Math.max(0, Number(filledTih) || 0);
  return { jPerTh, joules };
}

/** Joules for `tih` TiH at `jPerTh`. */
export function tihToJoules(tih: number | bigint, jPerTh: number): number {
  return Number(tih) * jPerTih(jPerTh);
}

const PREFIXES = ["", "k", "M", "G", "T", "P", "E"];

/** `value` with the SI prefix that suits it, 3 significant digits. */
function siFormat(value: number, base: string, locale?: string): string {
  let v = Math.abs(value) > 0 && Number.isFinite(value) ? value : 0;
  let i = 0;
  while (Math.abs(v) >= 1000 && i < PREFIXES.length - 1) {
    v /= 1000;
    i++;
  }
  const options: Intl.NumberFormatOptions =
    v === 0 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 3 };
  return `${new Intl.NumberFormat(locale, options).format(v)} ${
    PREFIXES[i]
  }${base}`;
}

/**
 * Energy in the chosen family, scaled to its size: "4.2 kWh", "15.1 MJ".
 * `approx` puts "≈ " in front (for hashes not mined yet).
 */
export function formatEnergy(
  joules: number,
  unit: "J" | "Wh",
  locale?: string,
  approx = false
): string {
  const v = unit === "Wh" ? joules / J_PER_WH : joules;
  return `${approx ? "≈ " : ""}${siFormat(v, unit, locale)}`;
}

/** Power scaled to its size: "350 W", "1.2 kW". */
export function formatPower(watts: number, locale?: string): string {
  return siFormat(watts, "W", locale);
}

/** "21.5 J/TH" */
export function formatJPerTh(jPerTh: number, locale?: string): string {
  return `${new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 3,
  }).format(jPerTh)} J/TH`;
}
