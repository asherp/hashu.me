// Automatic MRR renting (`/api/autorent` on the mine): the words the
// Rentals tab shows for its proposals, rentals and refusals. Same rules as
// the mine's own dashboard card.

import { fmtHashes, fmtThs } from "./format";

export type ArSettings = {
  auto: boolean;
  lanes: number;
  lane_hours: number;
  max_sats_per_rental: number;
  max_sats_per_day: number;
  /** Rent enough to finish each redemption within this, hours. */
  finish_within_hours: number;
  fee_bps: number;
};

export type ArStatus = {
  has_key: boolean;
  /** Shortest finish_within_hours the mine accepts. */
  min_finish_within_hours?: number;
  settings: ArSettings;
  pool: {
    url?: string;
    user?: string;
    default_url?: string | null;
    default_user?: string | null;
    pass_set?: boolean;
    /** Password is the mine's own for rentals (not typed in). */
    pass_auto?: boolean;
    /** Only with ?reveal=1. */
    pass?: string;
    /** Enough to rent; Save pool is optional. */
    ready?: boolean;
    saved?: boolean;
  };
  paused_until_ms?: number | null;
  last_check?: {
    backlog_tih: number;
    need_ths: number;
    have_ths: number;
    /** Daily budget that would cover waiting redemptions, when more. */
    budget_for_gap_sats?: number | null;
  } | null;
  /** What half the budget buys, in total and per base rig. */
  base_ths?: number;
  lane_ths?: number[];
  next_check_ms?: number | null;
  running?: any[];
  running_ths?: number;
  spent_24h_sats?: number;
  /** What the unspent budget would rent now. */
  for_sale?: { rigs: number; cost_sats: number; tih: number } | null;
  /** The part of it for sale now (0 with Auto purchase off). */
  for_sale_tih?: number;
  error?: string | null;
  proposals?: any[];
  renting?: string[];
  rentals?: any[];
  log?: any[];
  /** Rental cost by size and finish target; null when stale. */
  price_surface?: PriceSurface | null;
};

/** One order size and finish target of the price surface. */
export type SurfaceCell = {
  kind: "too_soon" | "own" | "rent" | "over";
  rigs: number;
  ths: number;
  cost_sats: number;
  leftover_pih: number;
  own_pih?: number;
  sats_per_pih: number | null;
  net_sats_per_pih: number | null;
  finish_s: number | null;
};

/** Rental cost by order size (rows) and finish target (columns). */
export type PriceSurface = {
  at_ms: number;
  sizes_pih: number[];
  hours: number[];
  cells: SurfaceCell[][];
  hashprice_msat_per_pih: number | null;
  connect_s: number;
  /** The operator's Finish within: later targets don't set a price. */
  finish_within_hours?: number | null;
  /** What each size sells for, sats per PiH: the hashprice if the own
   * rigs finish it within Finish within, else its cheapest rental. */
  row_sats_per_pih?: (number | null)[];
};

/** What a grid cell shows: text, tint 0..1 (dearer = more), tooltip. */
export type SurfaceShown = {
  text: string;
  kind: SurfaceCell["kind"];
  tint: number | null;
  title: string;
  /** The row's cheapest price within Finish within (ties: soonest). */
  best?: boolean;
  /** Past Finish within. */
  past?: boolean;
};

/** Slider positions for Finish within, 1 min to 24 h on a log scale. */
export const FINISH_STEPS = 60;
const FIN_MIN = 1 / 60;
const FIN_MAX = 24;

/** Finish within at slider position `x`: whole minutes under an hour,
 * quarter hours above. */
export function finishAt(x: number): number {
  const h = FIN_MIN * (FIN_MAX / FIN_MIN) ** (x / FINISH_STEPS);
  return h < 1 ? Math.max(1, Math.round(h * 60)) / 60 : Math.round(h * 4) / 4;
}

/** The slider position nearest `h` hours. */
export function finishPosOf(h: number): number {
  const c = Math.min(FIN_MAX, Math.max(FIN_MIN, h || FIN_MIN));
  return Math.round(
    (FINISH_STEPS * Math.log(c / FIN_MIN)) / Math.log(FIN_MAX / FIN_MIN)
  );
}

/** "45 min", "6 h", "1.25 h". */
export function fmtFinish(h: number): string {
  return h < 1 ? `${Math.round(h * 60)} min` : `${+h.toFixed(2)} h`;
}

/** "30m", "2h". */
export function surfHours(h: number): string {
  return h < 1 ? `${Math.round(h * 60)}m` : `${h}h`;
}

/**
 * Every cell as shown, `net` for the cost less leftover time at the
 * hashprice. Tint runs on a log scale between the cheapest and dearest
 * cell shown.
 */
/**
 * The grid's cells. Cost (Rentals tab): what the mine pays, own rigs at
 * hashprice. With `markup` (Prices tab, a multiplier such as 1.14): what a
 * customer would pay, own rigs at the size's price, markup included.
 */
export function surfaceGrid(
  p: PriceSurface,
  net: boolean,
  markup?: number
): SurfaceShown[][] {
  const customer = markup != null;
  const mk = markup ?? 1;
  const val = (c: SurfaceCell) => {
    if (c.kind !== "rent") return null;
    const v = net && !customer ? c.net_sats_per_pih : c.sats_per_pih;
    return v == null ? null : v * mk;
  };
  const vals = p.cells
    .flat()
    .map(val)
    .filter((v): v is number => v != null && v > 0);
  const lo = vals.length ? Math.log(Math.min(...vals)) : 0;
  const hi = vals.length ? Math.log(Math.max(...vals)) : 0;
  const num = (v: number) =>
    Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v).toLocaleString();
  const when = (s: number | null) =>
    s == null
      ? ""
      : s < 3600
      ? ` · done in ${Math.round(s / 60)} min`
      : ` · done in ${(s / 3600).toFixed(1)} h`;
  const connect = Math.round(p.connect_s / 60);
  // Cost: own rigs at hashprice. Price: at the size's price, as the mine
  // sells it (the hashprice if it sent none), markup included.
  const hp =
    p.hashprice_msat_per_pih != null ? p.hashprice_msat_per_pih / 1000 : null;
  const sells = (i: number) =>
    customer ? p.row_sats_per_pih?.[i] ?? null : null;
  const ownAt = (i: number) => {
    const v = sells(i) ?? hp;
    return v == null ? null : v * mk;
  };
  const cap = p.finish_within_hours ?? Infinity;
  const past = (j: number) => p.hours[j] > cap + 1e-9;
  const price = (c: SurfaceCell, i: number) =>
    c.kind === "own" ? ownAt(i) : val(c);
  const best = p.cells.map((row, i) => {
    const vs = row.map((c, j) => (past(j) ? null : price(c, i)));
    const shown = vs.map((v) => (v == null ? null : num(v)));
    const ok = vs.filter((v): v is number => v != null);
    return ok.length ? shown.indexOf(num(Math.min(...ok))) : -1;
  });
  return p.cells.map((row, i) =>
    row.map((c, j) => {
      const at = `${p.sizes_pih[i].toLocaleString()} PiH in ${surfHours(
        p.hours[j]
      )}`;
      const gone = past(j) ? { past: true } : {};
      if (c.kind === "too_soon")
        return {
          text: "×",
          kind: c.kind,
          tint: null,
          title: `${at}: rentals need ${connect} min to connect`,
          ...gone,
        };
      if (c.kind === "own") {
        const v = ownAt(i);
        const isBest = v != null && j === best[i];
        return {
          text: v != null ? num(v) : "own",
          kind: c.kind,
          tint: null,
          best: isBest,
          title:
            `${at}: your rigs are enough${when(c.finish_s)}` +
            (sells(i) != null
              ? " · priced as this size sells"
              : hp != null
              ? customer
                ? " · hashprice plus markup"
                : " · at hashprice"
              : "") +
            (isBest ? " · cheapest for this size" : ""),
          ...gone,
        };
      }
      const v = val(c);
      if (c.kind === "over" || v == null)
        return {
          text: "–",
          kind: "over",
          tint: null,
          title: `${at}: over your limits`,
          ...gone,
        };
      const tint = v > 0 && hi > lo ? (Math.log(v) - lo) / (hi - lo) : 0;
      const mine = c.own_pih
        ? ` + ${Math.round(
            c.own_pih
          ).toLocaleString()} PiH from your rigs at hashprice`
        : "";
      const left =
        c.net_sats_per_pih != null && c.leftover_pih > 0
          ? ` · ${Math.round(c.leftover_pih).toLocaleString()} PiH left over`
          : "";
      const isBest = j === best[i];
      return {
        ...gone,
        text: num(v),
        kind: c.kind,
        tint,
        best: isBest,
        title:
          `${at}: ${c.rigs} rig${c.rigs === 1 ? "" : "s"}, ${fmtThs(c.ths)}, ` +
          `${c.cost_sats.toLocaleString()} sats${mine}${left}${when(
            c.finish_s
          )}` +
          (isBest ? " · cheapest for this size" : ""),
      };
    })
  );
}

/** What a proposal or rental is for: "Base rig 2" or "Redemptions". */
export function arFor(x: { kind?: string; lane?: number } | null | undefined) {
  return x?.kind === "lane" ? `Base rig ${(x.lane ?? 0) + 1}` : "Redemptions";
}

/** Who placed a rental, " · Auto" or " · Manual" (Rent here or on MRR);
 *  empty when the mine doesn't know (older rentals). */
export function arPlaced(x: { placed?: string } | null | undefined) {
  const w = { auto: "Auto", manual: "Manual" }[x?.placed || ""];
  return w ? ` · ${w}` : "";
}

/** Whether a running rental of the mine's is mining there now: text, and
 *  whether it's a problem. Null when the mine doesn't say (older mines,
 *  ended or hand-made rentals). */
export function arLink(
  x: { link?: string } | null | undefined
): { text: string; bad: boolean } | null {
  switch (x?.link) {
    case "counted":
      return { text: "connected", bad: false };
    case "uncounted":
      return { text: "wrong password, not counted", bad: true };
    case "offline":
      return { text: "not connected", bad: true };
    default:
      return null;
  }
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

/** "8.9 + 18 + 35 TH/s, 6 h each": the base rigs half the budget buys. */
export function arBase(d: ArStatus): string {
  const s = d.settings;
  if (!s.lanes) return "No base";
  const sizes = d.lane_ths || [];
  if (!sizes.length) return "Waiting for MRR prices";
  const r = (x: number) => (x < 10 ? x.toFixed(1) : String(Math.round(x)));
  return `${sizes.map(r).join(" + ")} TH/s, ${s.lane_hours} h each`;
}

/** Every running rental on the account. */
export function arRunning(d: ArStatus): string {
  const live = (d.rentals || []).filter((x) => !x.ended);
  const ths = live.reduce((a, x) => a + (x.ths || 0), 0);
  const n = live.length;
  return `${fmtThs(ths)} on ${n} rental${n === 1 ? "" : "s"}`;
}

/** "Placed" row: running rentals by who placed them, "1 auto, 0 manual"
 * (plus those from before the mine recorded it). Null with none running. */
export function arPlacedCounts(d: ArStatus): string | null {
  const live = (d.rentals || []).filter((x) => !x.ended);
  if (!live.length) return null;
  const n = (p?: string) => live.filter((x) => x.placed === p).length;
  const unknown = n(undefined);
  return (
    `${n("auto")} auto, ${n("manual")} manual` +
    (unknown ? `, ${unknown} unknown` : "")
  );
}

/** "For sale" row: hashes sold against the unspent budget, or what Auto
 * purchase would add. Null when the budget rents nothing. */
export function arForSale(d: ArStatus): string | null {
  const f = d.for_sale;
  if (!f || !(f.tih > 0)) return null;
  if (!d.settings.auto) return `Auto purchase on: +${fmtHashes(f.tih)}`;
  const n = f.rigs;
  return `${fmtHashes(d.for_sale_tih ?? 0)} on ${n} rig${
    n === 1 ? "" : "s"
  } the budget rents`;
}
