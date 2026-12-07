import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import {
  type HashpoolEpoch,
  epochForUnit,
  epochLabel,
  epochStage,
  estimateShareMsat,
  fetchHashpoolEpochs,
  isHashpoolMintInfo,
} from "src/js/hashpool";
import { useMintsStore } from "./mints";
import { useSettingsStore } from "./settings";
import { DEFAULT_DISPLAY_UNIT, formatEhash, isDisplayUnit } from "src/js/hashu";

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
