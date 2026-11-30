/**
 * Buy hashes with sats held at another mine (one way: sats into Hashu).
 *
 * Sats or msat ecash at any mine that pays Lightning invoices, such as a
 * Hashpool mine's mining rewards, can pay a Hashu mine's buy invoice: the
 * wallet asks the Hashu mine for a TiH quote, pays its invoice by melting
 * at the source mine, then mints the vouchers. Hashu mines never pay
 * Lightning, so the other direction does not exist.
 */
import { TIH_PER_PIH, UNIT_TIH, invoiceSats } from "src/js/hashu";

/** Hashu's purchase floor: 1 PiH. */
export const MIN_BUY_TIH = TIH_PER_PIH;

/** Units the wallet can spend on hashes. */
export const BUY_SOURCE_UNITS = ["sat", "msat"] as const;

export function isBuySourceUnit(unit: string | undefined | null): boolean {
  return (BUY_SOURCE_UNITS as readonly string[]).includes(
    (unit || "").toLowerCase()
  );
}

type MethodList = { method?: string; unit?: string; disabled?: boolean }[];

function methods(info: any, nut: 4 | 5): MethodList {
  const n = info?.nuts?.[nut] ?? info?.nuts?.[String(nut)];
  if (!n || n.disabled === true || !Array.isArray(n.methods)) return [];
  return n.methods.filter((m: any) => m && m.disabled !== true);
}

/** The mine sells TiH over Lightning (NUT-04 bolt11, unit tih). */
export function sellsTihOverLightning(mint: { info?: any }): boolean {
  return methods(mint.info, 4).some(
    (m) => m.method === "bolt11" && m.unit === UNIT_TIH
  );
}

/** The mine pays Lightning invoices from `unit` (NUT-05 bolt11). */
export function paysLightningFrom(mint: { info?: any }, unit: string): boolean {
  return methods(mint.info, 5).some(
    (m) => m.method === "bolt11" && (!m.unit || m.unit === unit)
  );
}

/** Whole sats a balance in `unit` (sat or msat) is worth, rounded down. */
export function balanceSats(amount: number, unit: string): number {
  return unit.toLowerCase() === "msat" ? Math.floor(amount / 1000) : amount;
}

/** Sats as an amount in `unit`, the way a melt quote states it. */
export function satsInUnit(sats: number, unit: string): number {
  return unit.toLowerCase() === "msat" ? sats * 1000 : sats;
}

/**
 * The most whole TiH whose Lightning price (`invoiceSats`) fits in
 * `budgetSats`; 0 when that is below the 1 PiH floor or there is no price.
 */
export function tihForBudget(budgetSats: number, msatPerPih: number): number {
  if (!(budgetSats >= 1) || !(msatPerPih > 0)) return 0;
  let tih = Math.floor((budgetSats * 1000 * TIH_PER_PIH) / msatPerPih);
  // Float rounding: settle on the exact boundary.
  while (tih > 0 && invoiceSats(tih, msatPerPih) > budgetSats) tih--;
  while (invoiceSats(tih + 1, msatPerPih) <= budgetSats) tih++;
  return tih >= MIN_BUY_TIH ? tih : 0;
}
