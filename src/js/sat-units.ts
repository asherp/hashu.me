/**
 * hashu.me: sat and msat are the same money. A mine or pool that issues
 * both (Hashpool's mine pays out in msat and also lists sat) shows them as
 * one balance, in msat so no fraction of a sat is lost.
 *
 * Cashu can't swap across units, so a send or payment still spends one of
 * them: the "primary" unit, the one holding more.
 */

export const SAT_UNITS = ["sat", "msat"] as const;

export function isSatUnit(unit: string | undefined | null): boolean {
  const u = String(unit ?? "").toLowerCase();
  return u === "sat" || u === "msat";
}

/** `amount` of `unit` (sat or msat) in msat. */
export function toMsat(amount: number, unit: string): number {
  return String(unit).toLowerCase() === "msat" ? amount : amount * 1000;
}

/**
 * Which of sat and msat stands for both: the one holding more value,
 * sat on a tie (and when neither holds anything). Undefined when `units`
 * has neither.
 */
export function primarySatUnit(
  units: string[],
  balance: (unit: string) => number
): string | undefined {
  const sat = units.find((u) => u.toLowerCase() === "sat");
  const msat = units.find((u) => u.toLowerCase() === "msat");
  if (!sat || !msat) return sat ?? msat;
  return toMsat(balance(msat), msat) > toMsat(balance(sat), sat) ? msat : sat;
}

/** True when `units` lists both sat and msat. */
export function hasBothSatUnits(units: string[]): boolean {
  const lower = units.map((u) => u.toLowerCase());
  return lower.includes("sat") && lower.includes("msat");
}

/**
 * A mint's balances per unit, with sat and msat as one row in msat (at
 * the place of the first of them) when it lists both.
 */
export function mergeSatBalances(
  units: string[],
  balances: Record<string, number>
): { unit: string; amount: number; displayUnit: string }[] {
  const merge = hasBothSatUnits(units);
  const rows: { unit: string; amount: number; displayUnit: string }[] = [];
  for (const unit of units) {
    const amount = balances[unit] || 0;
    if (!merge || !isSatUnit(unit)) {
      rows.push({ unit, amount, displayUnit: unit });
      continue;
    }
    const row = rows.find((r) => isSatUnit(r.unit));
    if (row) row.amount += toMsat(amount, unit);
    else rows.push({ unit, amount: toMsat(amount, unit), displayUnit: "msat" });
  }
  return rows;
}
