// Automatic MRR renting (`/api/autorent` on the mine): the words the
// Rentals tab shows for its proposals, rentals and refusals. Same rules as
// the mine's own dashboard card.

import { fmtThs } from "./format";

export type ArSettings = {
  auto: boolean;
  base_ths: number;
  lanes: number;
  lane_hours: number;
  max_sats_per_rental: number;
  max_sats_per_day: number;
  fee_bps: number;
};

export type ArStatus = {
  has_key: boolean;
  settings: ArSettings;
  pool: { url?: string; user?: string; pass_set?: boolean; saved?: boolean };
  paused_until_ms?: number | null;
  last_check?: { backlog_tih: number; need_ths: number; have_ths: number };
  next_check_ms?: number | null;
  running?: any[];
  running_ths?: number;
  spent_24h_sats?: number;
  error?: string | null;
  proposals?: any[];
  renting?: string[];
  rentals?: any[];
  log?: any[];
};

/** What a proposal or rental is for: "Base rig 2" or "Redemptions". */
export function arFor(x: { kind?: string; lane?: number } | null | undefined) {
  return x?.kind === "lane" ? `Base rig ${(x.lane ?? 0) + 1}` : "Redemptions";
}

/** Why the mine couldn't propose a rental. */
export function arStop(x: any): string {
  switch (x.reason) {
    case "no_rig":
      return "No rig that size";
    case "price_cap":
      return `Price cap (cheapest ${x.cheapest_sats_per_th_day})`;
    case "rental_cap":
      return `Per-rental cap (cheapest ${Number(
        x.cheapest_cost_sats
      ).toLocaleString()} sats)`;
    case "daily_cap":
      return `Daily cap (needs ${Number(x.cost_sats).toLocaleString()} sats)`;
    default:
      return String(x.reason ?? "");
  }
}

/** The pill: who decides on rentals now. */
export function arPill(d: ArStatus): string {
  if (!d.has_key) return "no MRR key";
  if (!d.settings.auto) return "asks first";
  return d.paused_until_ms ? "auto paused" : "auto purchase";
}

/** "7 TH/s on 3 rigs, 6 h each · about 1,234 sats/day" (cost at the going
 * lane price: a proposal's, else a running base rig's). */
export function arBase(d: ArStatus): string {
  const s = d.settings;
  if (!s.base_ths) return "No base";
  const head = `${fmtThs(s.base_ths)} on ${s.lanes} rig${
    s.lanes === 1 ? "" : "s"
  }, ${s.lane_hours} h each`;
  const lane = [...(d.proposals || []), ...(d.running || [])].find(
    (x) => x.kind === "lane" && x.sats_per_th_day
  );
  if (!lane) return head;
  const sats = s.base_ths * lane.sats_per_th_day * (1 + s.fee_bps / 10000);
  return `${head} · about ${Math.round(sats).toLocaleString()} sats/day`;
}
