// The mine's sales (`GET /api/sales` on the operator API).
import { fmtSats } from "./format";

/** One paid TiH quote. Money fields are null where the mine doesn't know. */
export type Sale = {
  time_s: number;
  quote: string;
  rail: string;
  tih: number;
  msat: number | null;
  usd_micro: number | null;
  coin: string | null;
  epoch: number | null;
};

export type SaleTotals = {
  count: number;
  tih: number;
  msat: number;
  usd_micro: Record<string, number>;
  /** TiH of the sales `msat` / `usd_micro` count; older mines send none. */
  msat_tih?: number;
  usd_tih?: Record<string, number>;
};

export type Sales = {
  now_ms: number;
  count: number;
  first_s: number | null;
  all: SaleTotals;
  day: SaleTotals;
  rentals: { sats_per_day: number | null; ths_unknown_cost: number };
  sales: Sale[];
};

const RAILS: Record<string, string> = {
  bolt11: "Lightning",
  btc: "On-chain",
  usdt: "USDT",
  usdc: "USDC",
  ehash: "Ehash",
  sats: "Ecash sats",
};

export function railLabel(rail: string): string {
  return RAILS[rail] || rail;
}

export function fmtCoin(micro: number, coin: string | null): string {
  const v = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(micro / 1e6);
  return `${v} ${coin || ""}`.trim();
}

/** What a sale took in: "1,220 sats", "3.10 USDT", or "–". */
export function tookIn(s: Sale): string {
  if (s.msat != null) return fmtSats(Math.round(s.msat / 1000));
  if (s.usd_micro != null) return fmtCoin(s.usd_micro, s.coin);
  return "–";
}

/** Its price per PiH, or null when the amount isn't known. */
export function pricePerPih(s: Sale): string | null {
  if (!s.tih) return null;
  if (s.msat != null)
    return `${fmtSats(Math.round((s.msat * 1024) / s.tih / 1000))}/PiH`;
  if (s.usd_micro != null)
    return `${fmtCoin((s.usd_micro * 1024) / s.tih, s.coin)}/PiH`;
  return null;
}

/** "3,020 sats + 3.10 USDT". */
export function totalTake(t: SaleTotals | undefined): string {
  if (!t) return "–";
  const parts = [fmtSats(Math.round(t.msat / 1000))];
  for (const [c, m] of Object.entries(t.usd_micro || {}))
    parts.push(fmtCoin(m, c));
  return parts.join(" + ");
}

/** Average price per PiH of the sales with a known amount: "610 sats/PiH",
 * "3.10 USDT/PiH", or null when there are none (or an older mine). */
export function hashprice(t: SaleTotals | undefined): string | null {
  if (!t) return null;
  const parts: string[] = [];
  if (t.msat_tih)
    parts.push(
      `${fmtSats(Math.round((t.msat * 1024) / t.msat_tih / 1000))}/PiH`
    );
  for (const [c, m] of Object.entries(t.usd_micro || {})) {
    const n = t.usd_tih?.[c];
    if (n) parts.push(`${fmtCoin((m * 1024) / n, c)}/PiH`);
  }
  return parts.length ? parts.join(", ") : null;
}
