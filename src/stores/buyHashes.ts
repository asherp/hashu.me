import { defineStore } from "pinia";
import { useMintsStore } from "./mints";
import { useWalletStore } from "./wallet";
import { usePriceStore } from "./price";
import { sumProofAmounts } from "src/js/proofs";
import { UNIT_TIH } from "src/js/hashu";
import { balanceSats, tihForBudget } from "src/js/buy-hashes";
import type { AppMeltQuote } from "./walletMelt";

export type BuyStage = "form" | "quoted" | "paying" | "done";

/** Times to look for the Hashu mine's paid invoice after the melt. */
const MINT_CHECKS = 10;
const MINT_CHECK_MS = 2000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Buy hashes at a Hashu mine with sats or msat held at another mine, by
 * paying the Hashu mine's buy invoice from that mine (see buy-hashes.ts).
 */
export const useBuyHashesStore = defineStore("buyHashes", {
  state: () => ({
    show: false,
    fromUrl: "",
    fromUnit: "sat",
    toUrl: "",
    /** Sats to spend, fee included. */
    budgetSats: 0,
    stage: "form" as BuyStage,
    tih: 0,
    mintQuote: "",
    meltQuote: null as AppMeltQuote | null,
    error: "",
  }),
  getters: {
    /** What the source mine holds in the source unit, spendable now. */
    sourceBalance(): number {
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === this.fromUrl);
      if (!mint) return 0;
      return sumProofAmounts(mints.mintUnitProofs(mint, this.fromUnit));
    },
    sourceSats(): number {
      return balanceSats(this.sourceBalance, this.fromUnit);
    },
    msatPerPih(): number {
      return usePriceStore().hashuPrices[this.toUrl]?.msatPerPih || 0;
    },
    /** Sats the source mine will take at most: invoice + fee reserve. */
    quotedTotalSats(): number {
      const q = this.meltQuote;
      if (!q) return 0;
      const total = q.amount + q.fee_reserve;
      return this.fromUnit === "msat" ? Math.ceil(total / 1000) : total;
    },
  },
  actions: {
    open(fromUrl: string, fromUnit: string, toUrl: string) {
      this.fromUrl = fromUrl;
      this.fromUnit = fromUnit;
      this.toUrl = toUrl;
      this.budgetSats = this.sourceSats;
      this.reset();
      this.show = true;
      usePriceStore().fetchHashuPrice(toUrl);
    },
    reset() {
      this.stage = "form";
      this.tih = 0;
      this.mintQuote = "";
      this.meltQuote = null;
      this.error = "";
    },
    /**
     * Ask the Hashu mine for a TiH invoice that fits the budget, and the
     * source mine for what paying it costs. If the source mine's fee
     * reserve pushes the total over the balance, retry once with less.
     */
    async quote(): Promise<boolean> {
      const wallet = useWalletStore();
      this.reset();
      if (!(this.msatPerPih > 0)) {
        this.error = "This mine's price isn't known yet. Try again shortly.";
        return false;
      }
      let budget = Math.min(this.budgetSats, this.sourceSats);
      try {
        const toWallet = await wallet.mintWallet(this.toUrl, UNIT_TIH, true);
        const fromWallet = await wallet.mintWallet(
          this.fromUrl,
          this.fromUnit,
          true
        );
        for (let attempt = 0; attempt < 2; attempt++) {
          const tih = tihForBudget(budget, this.msatPerPih);
          if (!tih) {
            this.error = "That's below the 1 PiH minimum after fees.";
            return false;
          }
          const mq = await wallet.requestMintBolt11(tih, toWallet);
          const melt: AppMeltQuote = await wallet.meltQuote(
            fromWallet,
            mq.request
          );
          const total = melt.amount + melt.fee_reserve;
          const have = this.sourceBalance;
          if (total <= have) {
            this.tih = tih;
            this.mintQuote = mq.quote;
            this.meltQuote = melt;
            this.stage = "quoted";
            return true;
          }
          // Leave room for the reserve and try once more.
          const over = Math.ceil(
            (total - have) / (this.fromUnit === "msat" ? 1000 : 1)
          );
          budget -= over;
        }
        this.error = "Not enough to cover the Lightning fee reserve.";
        return false;
      } catch (e: any) {
        this.error = e?.message || String(e);
        return false;
      }
    },
    /** Pay the invoice from the source mine, then mint the vouchers. */
    async pay(): Promise<boolean> {
      const wallet = useWalletStore();
      const mints = useMintsStore();
      if (this.stage !== "quoted" || !this.meltQuote) return false;
      const mint = mints.mints.find((m) => m.url === this.fromUrl);
      if (!mint) return false;
      this.stage = "paying";
      this.error = "";
      try {
        const fromWallet = await wallet.mintWallet(
          this.fromUrl,
          this.fromUnit,
          true
        );
        await wallet.melt(
          mints.mintUnitProofs(mint, this.fromUnit),
          this.meltQuote,
          fromWallet,
          true
        );
      } catch (e: any) {
        this.stage = "quoted";
        this.error = e?.message || String(e);
        return false;
      }
      // The invoice is paid; the vouchers arrive once the Hashu mine sees
      // it. If that takes longer than this loop, the wallet's invoice
      // checker mints them later from the pending invoice.
      for (let i = 0; i < MINT_CHECKS; i++) {
        try {
          await wallet.checkInvoiceBolt11(this.mintQuote, false);
          this.stage = "done";
          return true;
        } catch {
          await sleep(MINT_CHECK_MS);
        }
      }
      this.stage = "done";
      this.error =
        "Paid. The hashes will appear as soon as the mine confirms the payment.";
      return true;
    },
  },
});
