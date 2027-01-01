/**
 * Buy hashes with sats held at another mine (one way: sats into Hashu).
 *
 * Sats or msat ecash at any mine that pays Lightning invoices, such as a
 * Hashpool mine's mining rewards, can pay a Hashu mine's buy invoice: the
 * wallet asks the Hashu mine for a TiH quote, pays its invoice by melting
 * at the source mine, then mints the vouchers. Hashu mines never pay
 * Lightning, so the other direction does not exist.
 */
import { decode as decodeBolt11 } from "light-bolt11-decoder";
import { PriceTier, TIH_PER_PIH, UNIT_TIH, invoiceSats } from "src/js/hashu";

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
export function tihForBudget(
  budgetSats: number,
  msatPerPih: number,
  tiers?: PriceTier[]
): number {
  if (tiers && tiers.length > 1) {
    // Priced by size: the most any tier's price fits, within that tier.
    let best = 0;
    let from = 0;
    for (const t of tiers) {
      let tih = tihForBudget(budgetSats, t.msatPerPih);
      if (t.upToTih != null) tih = Math.min(tih, t.upToTih);
      if (tih > from && tih > best) best = tih;
      if (t.upToTih != null) from = t.upToTih;
    }
    return best >= MIN_BUY_TIH ? best : 0;
  }
  if (!(budgetSats >= 1) || !(msatPerPih > 0)) return 0;
  let tih = Math.floor((budgetSats * 1000 * TIH_PER_PIH) / msatPerPih);
  // Float rounding: settle on the exact boundary.
  while (tih > 0 && invoiceSats(tih, msatPerPih) > budgetSats) tih--;
  while (invoiceSats(tih + 1, msatPerPih) <= budgetSats) tih++;
  return tih >= MIN_BUY_TIH ? tih : 0;
}

/**
 * Least msat the invoice's own route hints charge to reach the payee
 * (the cheapest hinted route, each hop's base + proportional fee). A
 * melt's fee reserve below this can't pay the invoice: its Lightning node
 * finds no route within budget. 0 when the invoice has no hints or can't
 * be read.
 *
 * Phoenix/phoenixd invoices, like a Hashu mine's, carry one hint through
 * ACINQ that alone costs 1,000 msat + 100 ppm.
 */
export function routeHintFeeMsat(request: string): number {
  let sections: any[];
  try {
    sections = decodeBolt11(request).sections;
  } catch {
    return 0;
  }
  const msat = Number(sections.find((s) => s?.name === "amount")?.value) || 0;
  let least = Infinity;
  for (const s of sections) {
    if (s?.name !== "route_hint" || !Array.isArray(s.value)) continue;
    const fee = s.value.reduce(
      (sum: number, hop: any) =>
        sum +
        (Number(hop?.fee_base_msat) || 0) +
        Math.ceil(
          (msat * (Number(hop?.fee_proportional_millionths) || 0)) / 1e6
        ),
      0
    );
    least = Math.min(least, fee);
  }
  return Number.isFinite(least) ? least : 0;
}

/** A melt quote's fee reserve in msat. */
export function reserveMsat(feeReserve: number, unit: string): number {
  return unit.toLowerCase() === "msat" ? feeReserve : feeReserve * 1000;
}

/**
 * The wallet's words for a buy whose payment the source mine refused:
 * which mine couldn't pay, its reason, and that nothing left the wallet.
 */
export function refusedPaymentText(host: string, detail: string): string {
  const d = (detail || "").trim();
  const why = /no route|route ?not ?found|noroute/i.test(d)
    ? "its Lightning node found no route to the Hashu mine"
    : /ran out of attempts|retries exhausted|payment failed/i.test(d)
    ? "its Lightning node couldn't get the payment through"
    : /insufficient|could not cover/i.test(d)
    ? "its Lightning node couldn't cover the amount and fees right now"
    : /expired|already paid/i.test(d)
    ? "the invoice had expired or was already paid"
    : "";
  const said = d ? ` (${host} said: ${d})` : "";
  return (
    `${host} couldn't pay the Hashu mine's invoice` +
    (why ? `: ${why}` : "") +
    `${said}. Nothing was spent: your sats are still at ${host}.`
  );
}
