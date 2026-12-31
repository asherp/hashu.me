import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { usePriceStore } from "./price";

/**
 * Seller terms the user agreed to, by mine: the first purchase from a mine
 * asks once, in a popup before the buy screen. Kept with the terms link
 * agreed to, so a mine that moves its terms to a new link asks again.
 */
export const useMineTermsStore = defineStore("mineTerms", {
  state: () => ({
    agreed: useLocalStorage(
      "hashu.mineTerms.agreed",
      {} as Record<string, string>
    ),
    /** The mine the popup asks about, and what runs once agreed. */
    asking: null as null | { mintUrl: string; then?: () => unknown },
  }),
  actions: {
    /** Terms link to agree to before buying here; null when none is due. */
    termsDue(mintUrl: string): string | null {
      const url = usePriceStore().hashuSeller[mintUrl]?.termsUrl;
      if (!url || this.agreed[mintUrl] === url) return null;
      return url;
    },
    /** Record agreement to the mine's current terms. */
    agree(mintUrl: string) {
      const url = usePriceStore().hashuSeller[mintUrl]?.termsUrl;
      if (url) this.agreed = { ...this.agreed, [mintUrl]: url };
    },
    /** Open the popup for this mine; `then` runs once they agree. */
    ask(mintUrl: string, then?: () => unknown) {
      this.asking = { mintUrl, then };
    },
    /**
     * Before buying at a mine: run `then` now when no terms are due,
     * else ask first. Learns the mine's seller first if it isn't known.
     */
    async gate(mintUrl: string, then: () => unknown) {
      if (!mintUrl) return then();
      const price = usePriceStore();
      if (!price.hashuSeller[mintUrl]) await price.fetchHashuInfo(mintUrl);
      if (this.termsDue(mintUrl)) this.ask(mintUrl, then);
      else return then();
    },
    /** They ticked the box and tapped Continue. */
    confirm() {
      const a = this.asking;
      this.asking = null;
      if (!a) return;
      this.agree(a.mintUrl);
      return a.then?.();
    },
    cancel() {
      this.asking = null;
    },
  },
});

/**
 * Open a buy screen at a mine: Hashu (TiH) buys ask for the mine's terms
 * first on a first buy; other units open at once.
 */
export function gateBuy(
  mintUrl: string,
  unit: string,
  then: () => unknown
): Promise<unknown> | unknown {
  if (unit !== "tih") return then();
  return useMineTermsStore().gate(mintUrl, then);
}
