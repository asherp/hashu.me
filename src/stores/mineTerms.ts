import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { usePriceStore } from "./price";

/**
 * Seller terms the user agreed to, by mine: the first purchase from a mine
 * asks once. Kept with the terms link agreed to, so a mine that moves its
 * terms to a new link asks again.
 */
export const useMineTermsStore = defineStore("mineTerms", {
  state: () => ({
    agreed: useLocalStorage(
      "hashu.mineTerms.agreed",
      {} as Record<string, string>
    ),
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
  },
});
