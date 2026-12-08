import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import {
  type HashpoolEpoch,
  epochForUnit,
  epochLabel,
  epochStage,
  estimateShareMsat,
  fetchHashpoolEpochs,
  formatShares,
  isHashpoolMintInfo,
  isShareUnit,
  openEpoch,
} from "src/js/hashpool";
import { useMintsStore } from "./mints";
import { useSettingsStore } from "./settings";
import {
  DEFAULT_DISPLAY_UNIT,
  formatEhash,
  isDisplayUnit,
  setEhashShareScale,
} from "src/js/hashu";

/** Ehash the wallet holds in one Hashpool day's unit. */
export type ShareHolding = { unit: string; amount: number };

/** How long a fetched epoch list is trusted before refetching. */
const MAX_AGE_MS = 5 * 60 * 1000;

type Stored = { epochs: HashpoolEpoch[]; fetchedAt: number };

/**
 * Epoch lists of the Hashpool mints in this wallet (see src/js/hashpool.ts),
 * used to name mining-share units and tell open epochs from paid ones.
 */
export const useHashpoolStore = defineStore("hashpool", {
  state: () => ({
    byMint: useLocalStorage<Record<string, Stored>>(
      "hashu.hashpool.epochs",
      {}
    ),
  }),
  getters: {
    epochs: (state) => (mintUrl: string) => state.byMint[mintUrl]?.epochs ?? [],
    /**
     * The `share_scale` of a share unit's epoch, from whichever mint's
     * list names it (units carry the pool key, so they are unique), else
     * null: not fetched yet, or a flat epoch.
     */
    shareScale: (state) => (unit: string) => {
      for (const stored of Object.values(state.byMint)) {
        const epoch = epochForUnit(unit, stored?.epochs);
        if (epoch) return epoch.share_scale ?? null;
      }
      return null;
    },
    /** URLs of the ehash pools' mints in this wallet (Hashpool and
     * any other pool paying ehash), in the wallet's order. */
    ehashMints(): string[] {
      return useMintsStore()
        .mints.filter((m) => isHashpoolMintInfo(m.info))
        .map((m) => m.url);
    },
    /**
     * Today's `share_scale` at one ehash pool: the scale of its open day
     * (the one still mining). Each pool defines ehash for itself, so this
     * is never taken from another pool. Null when the mint isn't an ehash
     * pool in this wallet, its open day isn't known, or that day is flat.
     */
    ehashShareScaleAt(state) {
      return (mintUrl: string): number | null => {
        if (!this.ehashMints.includes(mintUrl)) return null;
        const scale = openEpoch(state.byMint[mintUrl]?.epochs)?.share_scale;
        return Number.isInteger(scale) ? (scale as number) : null;
      };
    },
    /**
     * The ehash pool the ehash display unit counts in: the one picked in
     * Settings > Units, else the wallet's only ehash pool. Empty when
     * there is none, or several and none picked.
     */
    ehashMint(): string {
      const picked = useSettingsStore().hashuEhashMint;
      if (picked && this.ehashMints.includes(picked)) return picked;
      return this.ehashMints.length === 1 ? this.ehashMints[0] : "";
    },
    /** Today's `share_scale` at that pool (see ehashShareScaleAt). */
    ehashShareScale(): number | null {
      return this.ehashMint ? this.ehashShareScaleAt(this.ehashMint) : null;
    },
    /** The mint's epoch entry for a share unit, if known. */
    epoch() {
      return (mintUrl: string, unit: string) =>
        epochForUnit(unit, this.epochs(mintUrl));
    },
  },
  actions: {
    isHashpoolMint(mintUrl: string): boolean {
      const mint = useMintsStore().mints.find((m) => m.url === mintUrl);
      return isHashpoolMintInfo(mint?.info);
    },
    /** Fetch the mint's epochs if it is a Hashpool mint and the copy is old. */
    async refresh(mintUrl: string, force = false): Promise<void> {
      if (!mintUrl || !this.isHashpoolMint(mintUrl)) return;
      const have = this.byMint[mintUrl];
      if (!force && have && Date.now() - have.fetchedAt < MAX_AGE_MS) return;
      const epochs = await fetchHashpoolEpochs(mintUrl);
      if (epochs) {
        this.byMint = {
          ...this.byMint,
          [mintUrl]: { epochs, fetchedAt: Date.now() },
        };
      }
      this.syncEhashRate();
    },
    /** Pass today's ehash scale to the formatters (src/js/hashu.ts). */
    syncEhashRate(): void {
      setEhashShareScale(this.ehashShareScale);
    },
    /** "Day 13 · mining now", "Day 12 · waiting for payout", … */
    describe(mintUrl: string, unit: string, locale?: string): string {
      const epochs = this.epochs(mintUrl);
      const label = epochLabel(unit, epochs, locale);
      const epoch = epochForUnit(unit, epochs);
      if (!epoch) return label;
      const stage = epochStage(epoch);
      const words =
        stage === "mining"
          ? "mining now"
          : stage === "waiting"
          ? "waiting for payout"
          : "paid";
      return `${label} · ${words}`;
    },
    /**
     * Ehash the wallet holds at a Hashpool mine and hasn't converted to
     * sats yet, one entry per day's unit that holds some. This is pay the
     * pool owes for work done, shown on the stratum's pool card.
     */
    pendingShares(mintUrl: string): ShareHolding[] {
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === mintUrl);
      if (!mint) return [];
      const units = [
        ...new Set(mint.keysets.map((k) => k.unit).filter(isShareUnit)),
      ];
      return units
        .map((unit) => ({
          unit,
          amount: mints
            .mintUnitProofs(mint, unit)
            .reduce((s: number, p: any) => s + Number(p.amount), 0),
        }))
        .filter((h) => h.amount > 0);
    },
    /** Estimated msat for the paid days among `rows`. */
    pendingMsat(mintUrl: string, rows: ShareHolding[]): number {
      return rows.reduce(
        (s, r) => s + this.estimateMsat(mintUrl, r.unit, r.amount),
        0
      );
    },
    /** Estimated msat for `amount` shares of a paid epoch, else 0. */
    estimateMsat(mintUrl: string, unit: string, amount: number): number {
      return estimateShareMsat(this.epoch(mintUrl, unit), amount);
    },
  },
});

/**
 * An amount of a Hashpool share unit in the wallet's chosen hash unit
 * (Settings > Units), scaled per amount when Auto scale is on: "5,216 TiH",
 * "5.09 PiH", or "163 ehash" with the ehash unit chosen or while the
 * epoch's scale is unknown. See formatEhash.
 */
export function formatShareAmount(
  value: number | bigint,
  unit: string,
  locale?: string
): string {
  const settings = useSettingsStore();
  const chosen = isDisplayUnit(settings.hashuDisplayUnit)
    ? settings.hashuDisplayUnit
    : DEFAULT_DISPLAY_UNIT;
  return formatEhash(
    value,
    locale,
    chosen,
    useHashpoolStore().shareScale(unit),
    settings.hashuAutoScaleUnit
  );
}

/**
 * Ehash held across several Hashpool days, as one amount: in the chosen
 * hash unit when the days share one scale (the usual case), else as a
 * plain ehash count.
 */
export function formatShareTotal(
  rows: ShareHolding[],
  locale?: string
): string {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const hashpool = useHashpoolStore();
  const scales = rows.map((r) => hashpool.shareScale(r.unit));
  if (rows.length && scales.every((x) => x === scales[0])) {
    return formatShareAmount(total, rows[0].unit, locale);
  }
  return formatShares(total, locale);
}
