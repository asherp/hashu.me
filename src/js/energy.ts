/**
 * hashu.me: what mines state about their rigs' efficiency. A mine may
 * publish it as `efficiency` in /checkout/api/info (the same as GET
 * /v1/hashu/efficiency), and a redemption the efficiency of the rigs that
 * mined its delivered work (`delivered_efficiency`). Energy and power units
 * (src/js/hashu.ts, src/js/hashu-redeem.ts) convert at these figures, and
 * only where a mine states one: never guessed.
 */
import { activeEnergyJPerTh, atEfficiency, joulesPerTih } from "src/js/hashu";

/** A mine's stated efficiency now. */
export type MineEfficiency = {
  /** J per TH (10^12 hashes), as the operator states it. */
  jPerTh: number;
  /** Power its rigs draw now at that efficiency, W; null if not given. */
  watts: number | null;
};

function positive(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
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
 * True when a mine's `efficiency` says no rig is running (`rigs: 0`), so
 * it states no J/TH for want of rigs, not for want of a stated figure.
 */
export function noRigRunning(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const rigs = (raw as Record<string, unknown>).rigs;
  return rigs != null && Number(rigs) === 0;
}

/**
 * J/TH of a redemption's delivered work (`delivered_efficiency`), or null
 * when the mine gives none (a share came from a rig without a stated
 * figure, or an older mine).
 */
export function deliveredJPerTh(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  return positive((raw as Record<string, unknown>).j_per_th);
}

/** "21.5 J/TH" */
export function formatJPerTh(jPerTh: number, locale?: string): string {
  return `${new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 3,
  }).format(jPerTh)} J/TH`;
}

/**
 * Delivered work as "filled of amount", for a redemption at a mine. With
 * an energy unit (`energy`), the work done is at the J/TH of the rigs
 * that mined it (`deliveredJPerTh`) and the whole at the mine's now
 * (`mineJPerTh`; undefined: the active mine's). Those can differ, and
 * then the whole is left out (null) rather than set against a figure at
 * other rigs. Delivered work with no stated figure (null) shows both in
 * hashes. `fmt` formats TiH in the wallet's hash unit.
 */
export function deliveredParts(
  fmt: (tih: number) => string,
  filledTih: number,
  amountTih: number,
  energy: boolean,
  mineJPerTh: number | null | undefined,
  deliveredJPerTh: number | null | undefined
): { filled: string; amount: string | null } {
  const atMine = (tih: number) =>
    mineJPerTh === undefined
      ? fmt(tih)
      : atEfficiency(mineJPerTh, () => fmt(tih));
  // Nothing delivered yet: nothing was mined at other rigs, so it reads
  // like the whole (0 kJ of 105 kJ, not 0 TiH of 3.8 PiH).
  if (deliveredJPerTh === undefined || !(filledTih > 0)) {
    return { filled: atMine(filledTih), amount: atMine(amountTih) };
  }
  if (deliveredJPerTh === null) {
    return {
      filled: atEfficiency(null, () => fmt(filledTih)),
      amount: atEfficiency(null, () => fmt(amountTih)),
    };
  }
  const mine = mineJPerTh === undefined ? activeEnergyJPerTh() : mineJPerTh;
  return {
    filled: atEfficiency(deliveredJPerTh, () => fmt(filledTih)),
    amount: energy && mine !== deliveredJPerTh ? null : atMine(amountTih),
  };
}

/**
 * A mine's efficiency in the wallet's units: energy per TiH when hashes
 * count in TiH/PiH/EiH/ZiH ("26.9 J/TiH"), else per TH ("24.5 J/TH");
 * in watt-hours when the hash unit is one ("6.81 mWh/TH"), else joules.
 */
export function formatEfficiency(
  jPerTh: number,
  hashUnit: string,
  locale?: string
): string {
  const perTih = ["TiH", "PiH", "EiH", "ZiH"].includes(hashUnit);
  const wh = ["WH", "KWH", "MWH", "GWH"].includes(hashUnit);
  let v = perTih ? joulesPerTih(jPerTh) : jPerTh;
  let unit = "J";
  if (wh) {
    v /= 3600;
    unit = "Wh";
    if (v < 1) {
      v *= 1000;
      unit = "mWh";
    }
  }
  return `${new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 3,
  }).format(v)} ${unit}/${perTih ? "TiH" : "TH"}`;
}
