import { defineStore } from "pinia";
import { useMintsStore } from "./mints";
import { useProofsStore } from "./proofs";
import type { SerializedBlindedSignature } from "@cashu/cashu-ts";
import { useWalletStore } from "./wallet";
import { usePriceStore } from "./price";
import { sumProofAmounts } from "src/js/proofs";
import { UNIT_TIH, type PriceTier } from "src/js/hashu";
import {
  balanceSats,
  paysLightningFrom,
  refusedPaymentText,
  reserveMsat,
  routeHintFeeMsat,
  tihForBudget,
} from "src/js/buy-hashes";
import { getShortUrl } from "src/js/wallet-helpers";
import { nothingSpent, sameMint } from "src/js/ehash-swap";
import type { AppMeltQuote } from "./walletMelt";

export type BuyStage = "form" | "quoted" | "paying" | "done";

/** Times to look for the Hashu mine's paid invoice after the melt. */
const MINT_CHECKS = 10;
const MINT_CHECK_MS = 2000;

/**
 * Quotes to try when the fee reserve pushes the total over the balance.
 * Each retry spends less by what didn't fit; a Hashu mine's invoice can
 * also round a sat above the wallet's estimate, so two weren't enough.
 */
const QUOTE_TRIES = 5;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Outputs a mine takes in one swap (Hashpool advertises 1000). */
const MAX_SWAP_OUTPUTS = 1000;

// wallet.ts pulls in modules that use this store at load time.
async function epochsStore() {
  const { useEpochsStore } = await import("./epochs");
  return useEpochsStore();
}

/** A purchase paid by sending sat ecash to the Hashu mine (hashu #237). */
export type EcashQuote = { quote: string; amount_sats: number };

const checkoutApi = (mineUrl: string, path: string) =>
  `${mineUrl.replace(/\/+$/, "")}/checkout/api/sats/${path}`;

/**
 * Buy hashes at a Hashu mine with sats or msat held at another mine, by
 * paying the Hashu mine's buy invoice from that mine (see buy-hashes.ts).
 * When the Hashu mine takes that mine's ecash and holds it for batch
 * melts, the wallet sends the sats as ecash instead: no Lightning fee.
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
    /**
     * Unit the invoice is paid from. An msat source whose msat melts
     * can't cover the invoice's Lightning fee pays from sat instead,
     * after turning `convertSats` of its msat into whole sats.
     */
    meltUnit: "sat",
    convertSats: 0,
    /** Set when this purchase sends ecash to the Hashu mine. */
    ecash: null as EcashQuote | null,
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
    /** Whole sats already held at the source mine next to msat. */
    satHeld(): number {
      if (this.fromUnit !== "msat") return 0;
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === this.fromUrl);
      if (!mint) return 0;
      return sumProofAmounts(mints.mintUnitProofs(mint, "sat"));
    },
    sourceSats(): number {
      return balanceSats(this.sourceBalance, this.fromUnit);
    },
    fromHost(): string {
      return getShortUrl(this.fromUrl);
    },
    msatPerPih(): number {
      return usePriceStore().hashuPrices[this.toUrl]?.msatPerPih || 0;
    },
    /** The mine's price by purchase size, if it prices by size. */
    priceTiers(): PriceTier[] | undefined {
      return usePriceStore().hashuPrices[this.toUrl]?.tiers;
    },
    /**
     * Whether the Hashu mine takes the source mine's sats as ecash and
     * holds them (melting in batches), so no Lightning fee is paid.
     */
    sendsEcash(): boolean {
      const price = usePriceStore();
      if (!price.hashuSatsHeld[this.toUrl]) return false;
      return (price.hashuSatMints[this.toUrl] ?? []).some((m) =>
        sameMint(m, this.fromUrl)
      );
    },
    /** Sats the source mine will take at most: invoice + fee reserve. */
    quotedTotalSats(): number {
      if (this.ecash) return this.ecash.amount_sats;
      const q = this.meltQuote;
      if (!q) return 0;
      const total = q.amount + q.fee_reserve;
      return this.meltUnit === "msat" ? Math.ceil(total / 1000) : total;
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
      this.meltUnit = this.fromUnit;
      this.convertSats = 0;
      this.ecash = null;
      this.error = "";
    },
    /**
     * Ask the Hashu mine for a TiH invoice that fits the budget, and the
     * source mine for what paying it costs. If the source mine's fee
     * reserve pushes the total over the balance, retry with less, and
     * leave Spend at what fit (so Max ends up balance minus the fee).
     */
    async quote(): Promise<boolean> {
      const wallet = useWalletStore();
      this.reset();
      if (!(this.msatPerPih > 0)) {
        this.error = "This mine's price isn't known yet. Try again shortly.";
        return false;
      }
      let budget = Math.min(this.budgetSats, this.sourceSats);
      if (this.sendsEcash) return this.quoteEcash(budget);
      try {
        const toWallet = await wallet.mintWallet(this.toUrl, UNIT_TIH, true);
        const fromWallet = await wallet.mintWallet(
          this.fromUrl,
          this.fromUnit,
          true
        );
        for (let attempt = 0; attempt < QUOTE_TRIES; attempt++) {
          const tih = tihForBudget(budget, this.msatPerPih, this.priceTiers);
          if (!tih) {
            this.error = "That's below the 1 PiH minimum after fees.";
            return false;
          }
          const mq = await wallet.requestMintBolt11(tih, toWallet);
          let melt: AppMeltQuote = await wallet.meltQuote(
            fromWallet,
            mq.request
          );
          let meltUnit = this.fromUnit;
          const hintFee = routeHintFeeMsat(mq.request);
          if (
            this.fromUnit === "msat" &&
            reserveMsat(melt.fee_reserve, "msat") < hintFee
          ) {
            // The source mine's msat melts reserve less than the last hop
            // to the Hashu mine charges, so its node can't route the
            // payment (mint.hashpool.dev: 2%, from 4 msat). Pay from whole
            // sats instead, whose reserve is larger.
            const mint = useMintsStore().mints.find(
              (m) => m.url === this.fromUrl
            );
            if (!mint || !paysLightningFrom(mint, "sat")) {
              this.error = `${this.fromHost} reserves too little for the Lightning fee to the Hashu mine (${hintFee} msat), so it can't pay this invoice.`;
              return false;
            }
            const satWallet = await wallet.mintWallet(
              this.fromUrl,
              "sat",
              true
            );
            melt = await wallet.meltQuote(satWallet, mq.request);
            meltUnit = "sat";
            if (reserveMsat(melt.fee_reserve, "sat") < hintFee) {
              this.error = `${this.fromHost} reserves too little for the Lightning fee to the Hashu mine (${hintFee} msat), so it can't pay this invoice.`;
              return false;
            }
          }
          const total = melt.amount + melt.fee_reserve;
          if (meltUnit === "sat" && this.fromUnit === "msat") {
            // Whole sats held, plus the msat that can become whole sats.
            const haveSats =
              this.satHeld + Math.floor(this.sourceBalance / 1000);
            if (total <= haveSats) {
              this.tih = tih;
              this.mintQuote = mq.quote;
              this.meltQuote = melt;
              this.meltUnit = "sat";
              this.convertSats = Math.max(0, total - this.satHeld);
              this.budgetSats = Math.min(this.budgetSats, budget);
              this.stage = "quoted";
              return true;
            }
            budget -= total - haveSats;
            continue;
          }
          const have = this.sourceBalance;
          if (total <= have) {
            this.tih = tih;
            this.mintQuote = mq.quote;
            this.meltQuote = melt;
            this.meltUnit = meltUnit;
            this.budgetSats = Math.min(this.budgetSats, budget);
            this.stage = "quoted";
            return true;
          }
          // Leave room for the reserve and try again with less.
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
    /**
     * Ask the Hashu mine what the TiH the budget buys cost in sats, sent
     * as ecash. Retries with less while that's more than is held.
     */
    async quoteEcash(budget: number): Promise<boolean> {
      const haveSats =
        this.fromUnit === "msat"
          ? this.satHeld + Math.floor(this.sourceBalance / 1000)
          : this.sourceBalance;
      try {
        for (let attempt = 0; attempt < QUOTE_TRIES; attempt++) {
          const tih = tihForBudget(budget, this.msatPerPih, this.priceTiers);
          if (!tih) {
            this.error = "That's below the 1 PiH minimum.";
            return false;
          }
          const res = await fetch(checkoutApi(this.toUrl, "quote"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amount_tih: tih }),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok)
            throw new Error(String(body?.error || `HTTP ${res.status}`));
          const sats = Number(body.amount_sats);
          if (!(sats > 0)) throw new Error("the mine quoted no price");
          if (sats <= haveSats) {
            this.tih = Number(body.amount_tih) || tih;
            this.ecash = { quote: String(body.quote), amount_sats: sats };
            this.convertSats =
              this.fromUnit === "msat" ? Math.max(0, sats - this.satHeld) : 0;
            this.meltUnit = "sat";
            this.budgetSats = Math.min(this.budgetSats, budget);
            this.stage = "quoted";
            return true;
          }
          budget -= sats - haveSats;
        }
        this.error = "Not enough sats for that.";
        return false;
      } catch (e: any) {
        this.error = e?.message || String(e);
        return false;
      }
    },
    /**
     * Send the quoted sats as ecash to the Hashu mine and receive the TiH
     * token it answers with.
     */
    async payEcash(): Promise<boolean> {
      const wallet = useWalletStore();
      const mints = useMintsStore();
      const proofsStore = useProofsStore();
      const q = this.ecash;
      const mint = mints.mints.find((m) => m.url === this.fromUrl);
      if (!q || !mint) return false;
      this.stage = "paying";
      this.error = "";
      if (this.convertSats > 0) {
        try {
          await this.toWholeSats(this.convertSats);
          this.convertSats = 0;
        } catch (e: any) {
          this.stage = "quoted";
          const detail = e?.message || String(e);
          this.error = `${this.fromHost} couldn't turn msat into the whole sats this payment needs (${detail}). Nothing was spent.`;
          return false;
        }
      }
      let proofs: any[];
      try {
        const satWallet = await wallet.mintWallet(this.fromUrl, "sat", true);
        proofs = (
          await wallet.send(
            mints.mintUnitProofs(mint, "sat"),
            satWallet,
            q.amount_sats
          )
        ).sendProofs;
      } catch (e: any) {
        this.stage = "quoted";
        this.error = `${this.fromHost} couldn't split off ${
          q.amount_sats
        } sat (${e?.message || e}). Nothing was spent.`;
        return false;
      }
      await proofsStore.setReserved(proofs, true);
      let res: Response | null = null;
      let body: any = {};
      try {
        res = await fetch(checkoutApi(this.toUrl, "pay"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quote: q.quote,
            mint: this.fromUrl,
            proofs: proofs.map((p: any) => ({
              id: p.id,
              amount: Number(p.amount),
              secret: p.secret,
              C: p.C,
              ...(p.witness ? { witness: p.witness } : {}),
            })),
          }),
        });
        body = await res.json().catch(() => ({}));
      } catch {
        // The answer was lost: ask whether the quote got paid.
        body = await fetch(checkoutApi(this.toUrl, `quote/${q.quote}`))
          .then((r) => r.json())
          .catch(() => ({}));
      }
      const token: string | undefined =
        typeof body?.token === "string" ? body.token : undefined;
      if (!token) {
        const msg = String(
          body?.error ||
            (res ? `payment failed: HTTP ${res.status}` : "no answer")
        );
        // Left reserved when the mine may have taken them; a later sync
        // with the source mine sorts that out.
        if (res && (nothingSpent(msg) || res.status < 500)) {
          await proofsStore.setReserved(proofs, false);
          this.stage = "quoted";
        } else {
          this.stage = "done";
        }
        this.error = msg;
        return false;
      }
      await proofsStore.removeProofs(proofs);
      const { useReceiveTokensStore } = await import("./receiveTokensStore");
      const receive = useReceiveTokensStore();
      receive.receiveData.tokensBase64 = token;
      try {
        await receive.receiveToken(token);
      } catch {
        // The TiH are the wallet's: leave the token to claim by hand.
        receive.showReceiveTokens = true;
      }
      this.stage = "done";
      return true;
    },
    /** Pay the invoice from the source mine, then mint the vouchers. */
    async pay(): Promise<boolean> {
      if (this.ecash) return this.payEcash();
      const wallet = useWalletStore();
      const mints = useMintsStore();
      if (this.stage !== "quoted" || !this.meltQuote) return false;
      const mint = mints.mints.find((m) => m.url === this.fromUrl);
      if (!mint) return false;
      this.stage = "paying";
      this.error = "";
      if (this.convertSats > 0) {
        try {
          await this.toWholeSats(this.convertSats);
          this.convertSats = 0;
        } catch (e: any) {
          this.stage = "quoted";
          const detail = e?.message || String(e);
          this.error = `${this.fromHost} couldn't turn msat into the whole sats this payment needs (${detail}). Nothing was spent.`;
          return false;
        }
      }
      const quote = this.meltQuote;
      try {
        const fromWallet = await wallet.mintWallet(
          this.fromUrl,
          this.meltUnit,
          true
        );
        await wallet.melt(
          mints.mintUnitProofs(mint, this.meltUnit),
          quote,
          fromWallet,
          true
        );
      } catch (e: any) {
        const detail = e?.message || String(e);
        if (
          (wallet as any).invoiceHistory?.some(
            (i: any) => i.quote === quote.quote
          )
        ) {
          // The mine took the payment and hasn't finished it: never offer
          // to pay again. The wallet's checker settles it, and the Hashu
          // mine's invoice checker mints the vouchers once it's paid.
          this.stage = "done";
          this.error = `${this.fromHost} is still sending the payment. The hashes arrive once it goes through; if it fails, the sats come back to ${this.fromHost}.`;
          return true;
        }
        this.stage = "quoted";
        this.error = refusedPaymentText(this.fromHost, detail);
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
    /**
     * Swap exactly `sats` × 1000 msat at the source mine for `sats` whole
     * sats (a cross-unit swap: Hashpool mints take msat in, sat out,
     * 1000:1). The msat are split off first so no sub-sat dust is left
     * behind. Outputs are deterministic, so a lost answer can be restored.
     */
    async toWholeSats(sats: number): Promise<void> {
      const wallet = useWalletStore();
      const mints = useMintsStore();
      const proofsStore = useProofsStore();
      const mint = mints.mints.find((m) => m.url === this.fromUrl);
      if (!mint) throw new Error("mine not found");
      const msatWallet = await wallet.mintWallet(this.fromUrl, "msat", true);
      const { sendProofs } = await wallet.send(
        mints.mintUnitProofs(mint, "msat"),
        msatWallet,
        sats * 1000
      );
      const satWallet = await wallet.mintWallet(this.fromUrl, "sat", true);
      const keys = satWallet.keyChain
        .getKeyset(satWallet.keysetId)
        .toMintKeys();
      if (!keys) {
        await proofsStore.setReserved(sendProofs, false);
        throw new Error("no sat keys");
      }
      const epochs = await epochsStore();
      const { outputs } = await epochs.outputsFor(keys, sats);
      if (outputs.length > MAX_SWAP_OUTPUTS) {
        await proofsStore.setReserved(sendProofs, false);
        throw new Error("too many outputs for one swap");
      }
      let res: Response;
      try {
        res = await fetch(`${this.fromUrl.replace(/\/+$/, "")}/v1/swap`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            inputs: sendProofs.map((p: any) => ({
              id: p.id,
              amount: Number(p.amount),
              secret: p.secret,
              C: p.C,
              ...(p.witness ? { witness: p.witness } : {}),
            })),
            outputs: outputs.map((o: any) => ({
              ...o.blindedMessage,
              amount: Number(o.blindedMessage.amount),
            })),
          }),
        });
      } catch (e) {
        // Unknown whether the mine saw it; a later sync sorts it out.
        await proofsStore.setReserved(sendProofs, false);
        throw e;
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        await proofsStore.setReserved(sendProofs, false);
        throw new Error(body?.detail || `HTTP ${res.status}`);
      }
      const sigs: SerializedBlindedSignature[] = body.signatures;
      await proofsStore.addProofs(epochs.toProofs(outputs, sigs, keys));
      await proofsStore.removeProofs(sendProofs as any);
    },
  },
});
