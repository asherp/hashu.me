/**
 * Bring redemptions back from the seed.
 *
 * Seed restore (NUT-09) rebuilds every voucher secret the wallet ever made
 * and drops the spent ones. The spent ones paid for its redemptions, and a
 * Hashu mine looks redemptions up by them
 * (`POST /v1/hashu/redemptions/restore`): only the wallet that made a
 * secret can show it, and the mine answers a melt only when shown all of
 * its inputs. The answers become History rows like the ones the wallet
 * writes when it redeems; shares are then fetched from the mine again.
 */
import { date } from "quasar";
import { PaymentMethod } from "src/stores/walletTypes";
import { HASHRATE_METHOD } from "src/js/hashu-redeem";

/** A redemption as the mine answers it. */
export type RestoredRedemption = {
  redemption: string;
  quote: string;
  request: string;
  unit: string;
  amount: number;
  fee_reserve: number;
  state: "PENDING" | "PAID" | string;
  created_time: number;
  paid_time?: number | null;
  spent_tih?: number | null;
};

/** Most secrets per call (the mine takes up to 20,000). */
export const SECRETS_PER_CALL = 10_000;

export function restoreUrl(mintUrl: string): string {
  return `${mintUrl.replace(/\/+$/, "")}/v1/hashu/redemptions/restore`;
}

/**
 * Ask the mine at `mintUrl` which redemptions `secrets` paid for. A mine
 * without the route (not Hashu, or older) answers none.
 */
export async function findRedemptions(
  mintUrl: string,
  secrets: string[],
  fetchFn: typeof fetch = fetch
): Promise<RestoredRedemption[]> {
  const found = new Map<string, RestoredRedemption>();
  for (let i = 0; i < secrets.length; i += SECRETS_PER_CALL) {
    const res = await fetchFn(restoreUrl(mintUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secrets: secrets.slice(i, i + SECRETS_PER_CALL),
      }),
    });
    if (res.status === 404 || res.status === 405) return [];
    if (!res.ok) throw new Error(`redemption lookup: HTTP ${res.status}`);
    const body = await res.json();
    for (const r of body?.redemptions ?? []) {
      if (r?.quote && typeof r.request === "string") found.set(r.quote, r);
    }
  }
  return [...found.values()];
}

function dateStr(unixSeconds: number): string {
  return date.formatDate(new Date(unixSeconds * 1000), "YYYY-MM-DD HH:mm:ss");
}

/**
 * The History row the wallet would have written for `r` (see
 * `addOutgoingPendingInvoiceToHistory` and `meltGeneric`).
 */
export function historyInvoiceFor(r: RestoredRedemption, mintUrl: string) {
  const total = r.amount + r.fee_reserve;
  const paid = r.state === "PAID";
  const spent = paid ? r.spent_tih ?? total : total;
  return {
    amount: -spent,
    request: r.request,
    quote: r.quote,
    memo: "Redeemed to pool",
    date: dateStr(r.created_time),
    status: paid ? "paid" : "pending",
    paidDate: paid && r.paid_time ? dateStr(r.paid_time) : undefined,
    mint: mintUrl,
    unit: r.unit,
    meltQuote: {
      quote: r.quote,
      request: r.request,
      unit: r.unit,
      amount: r.amount,
      fee_reserve: r.fee_reserve,
      state: r.state,
      fee_paid: paid ? Math.max(0, spent - r.amount) : undefined,
      method: HASHRATE_METHOD,
    },
    type: PaymentMethod.Hashrate,
  };
}

/** Redemptions in `found` that History doesn't have yet. */
export function missingRedemptions(
  found: RestoredRedemption[],
  knownQuotes: Iterable<string>
): RestoredRedemption[] {
  const known = new Set(knownQuotes);
  return found.filter((r) => !known.has(r.quote));
}
