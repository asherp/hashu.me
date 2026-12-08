/**
 * hashu.me: buy TiH vouchers with bitcoin on-chain from a Hashu mint.
 *
 * A Hashu mint sells over the NUT-04 method `btc` (`onchain` before cdk
 * 0.18 took that name for NUT-26) with a fixed TiH
 * amount (hashu-mint/src/onchain.rs). This is not NUT-26, which Cashu.me's
 * own on-chain code speaks: there the quote is amountless and tracks
 * `amount_paid`/`amount_issued`. Here the quote is like a Lightning one:
 *
 *   POST /v1/mint/quote/btc  { amount: <TiH>, unit: "tih", pubkey? }
 *     -> { quote, request: "bitcoin:<addr>?amount=<btc>", amount, unit,
 *          amount_paid, amount_issued (cdk 0.18; older mines send
 *          state: UNPAID | PAID | ISSUED), expiry, address, amount_sats,
 *          amount_btc, amount_tih, confirmations, network }
 *   GET  /v1/mint/quote/btc/{quote}  (same shape)
 *   POST /v1/mint/btc  { quote, outputs, signature? }
 *
 * The wallet holds no bitcoin. It shows the address and amount, the buyer
 * pays from any Bitcoin wallet, and the mint marks the quote PAID once the
 * payment has its confirmations. The order is saved to payment history
 * (IndexedDB) before the address is shown, and every pending order is
 * checked again when the app starts, so closing the app loses nothing. The
 * mint keeps an order open past its expiry until the payment confirms, so
 * the wallet keeps checking for up to MAX_AGE_MS.
 */
import { defineStore } from "pinia";
import type { Wallet } from "@cashu/cashu-ts";
import * as nobleSecp256k1 from "@noble/secp256k1";
import { bytesToHex } from "@noble/hashes/utils";
import { currentDateStr } from "src/js/utils";
import { notifyApiError, notifySuccess } from "src/js/notify";
import { useWalletNotificationsStore } from "src/stores/walletNotifications";
import { PaymentMethod } from "src/stores/walletTypes";
import { useMintsStore } from "./mints";
import { useProofsStore } from "./proofs";
import { useUiStore } from "./ui";
import { useTransactionWorkerStore } from "./transactionWorker";
import { usePaymentHistoryStore } from "./paymentHistory";
import type { InvoiceHistory } from "./wallet";

/** NUT-04 method name the Hashu mint registers. */
export const HASHU_ONCHAIN_METHOD = "btc";
/** The same rail's name on mines built before cdk 0.18. */
export const LEGACY_ONCHAIN_METHOD = "onchain";

/** The name `mintUrl` sells its on-chain rail under (from its info). */
export function hashuOnchainMethod(mintUrl: string): string {
  const mint = useMintsStore().mints.find((m: any) => m.url === mintUrl);
  const nut4: any = mint?.info?.nuts?.[4] || mint?.info?.nuts?.["4"];
  const listed = (name: string) =>
    Array.isArray(nut4?.methods) &&
    nut4.methods.some((m: any) => m.method === name);
  return !listed(HASHU_ONCHAIN_METHOD) && listed(LEGACY_ONCHAIN_METHOD)
    ? LEGACY_ONCHAIN_METHOD
    : HASHU_ONCHAIN_METHOD;
}

/** How long the wallet keeps checking an unpaid order. */
export const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** Poll cadence: often while a payment is likely on its way, then less. */
const FAST_POLL_MS = 30_000;
const SLOW_POLL_MS = 5 * 60_000;
const FAST_WINDOW_MS = 3 * 60 * 60 * 1000;
const TICK_MS = 15_000;

/** The quote as the Hashu mint returns it (cdk custom quote + extra). */
export type HashuOnchainQuote = {
  quote: string;
  request: string;
  amount: number | null;
  unit?: string | null;
  state: "UNPAID" | "PAID" | "ISSUED" | string;
  expiry?: number | null;
  pubkey?: string;
  address?: string;
  amount_sats?: number;
  amount_btc?: string;
  amount_tih?: number;
  confirmations?: number;
  network?: string;
};

export type CheckResult = "unpaid" | "minted" | "issued" | "error";

/** The address in a BIP-21 `bitcoin:<address>?…` request. */
export function bip21Address(request: string): string {
  const rest = (request || "").replace(/^bitcoin:/i, "");
  return rest.split("?")[0];
}

/** "testnet4" -> "Testnet4"; mainnet names come back as "Bitcoin". */
export function networkLabel(network?: string): string {
  const n = (network || "").toLowerCase();
  if (!n || n === "bitcoin" || n === "mainnet") return "Bitcoin";
  if (n === "testnet4") return "Testnet4";
  if (n === "testnet" || n === "testnet3") return "Testnet3";
  if (n === "signet") return "Signet";
  if (n === "regtest") return "Regtest";
  return network as string;
}

function toNumber(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * The quote's state. cdk 0.18 mines report what was paid and issued
 * instead of a state; older mines send the state itself.
 */
function quoteState(raw: Record<string, any>): string {
  if (raw.state) return String(raw.state).toUpperCase();
  const paid = toNumber(raw.amount_paid) ?? 0;
  const issued = toNumber(raw.amount_issued) ?? 0;
  if (paid > 0 && issued >= paid) return "ISSUED";
  return paid > 0 ? "PAID" : "UNPAID";
}

/** Plain numbers for the fields the wallet reads and stores. */
export function normalizeHashuOnchainQuote(
  raw: Record<string, any>
): HashuOnchainQuote {
  return {
    ...raw,
    quote: String(raw.quote),
    request: String(raw.request || ""),
    amount: toNumber(raw.amount),
    state: quoteState(raw),
    expiry: toNumber(raw.expiry),
    amount_sats: toNumber(raw.amount_sats) ?? undefined,
    amount_tih: toNumber(raw.amount_tih) ?? undefined,
    confirmations: toNumber(raw.confirmations) ?? undefined,
    address: raw.address || bip21Address(String(raw.request || "")),
  };
}

/**
 * Quote calls go straight to the mint: cashu-ts reads an `onchain` quote
 * (older mines) as NUT-26, and a `btc` one as an unknown method.
 */
async function mintApi(
  mintUrl: string,
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>
): Promise<Record<string, any>> {
  const url = `${mintUrl.replace(
    /\/+$/,
    ""
  )}/v1/mint/quote/${hashuOnchainMethod(mintUrl)}${path}`;
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(
      data?.detail || data?.error || `${res.status} ${res.statusText}`
    );
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

export function isPendingHashuOnchain(
  invoice: InvoiceHistory | undefined,
  now = Date.now()
): boolean {
  if (!invoice || invoice.type !== PaymentMethod.HashuOnchain) return false;
  if (invoice.status !== "pending" || !(invoice.amount > 0)) return false;
  const age = now - Date.parse(invoice.date);
  return !(age > MAX_AGE_MS);
}

export const useHashuOnchainStore = defineStore("hashuOnchain", {
  state: () => ({
    /** Last check per quote id (ms), for pacing. Not persisted: the app
     * checks every pending order once at start. */
    lastChecked: {} as Record<string, number>,
    timer: null as ReturnType<typeof setInterval> | null,
  }),
  actions: {
    /**
     * Ask the mint for an on-chain order of `amountTih` and save it before
     * anything shows the address. Returns the saved history entry.
     */
    async requestQuote(
      walletStore: any,
      mintWallet: Wallet,
      amountTih: number
    ): Promise<InvoiceHistory> {
      try {
        await mintWallet.loadMint();
        const { supported: nut20 } = mintWallet.getMintInfo().isSupported(20);
        const privKey = nut20
          ? bytesToHex(nobleSecp256k1.utils.randomPrivateKey())
          : undefined;
        const payload: Record<string, unknown> = { amount: amountTih };
        if (privKey) {
          payload.pubkey = bytesToHex(
            nobleSecp256k1.getPublicKey(privKey, true)
          );
        }
        payload.unit = mintWallet.unit;
        const quote = normalizeHashuOnchainQuote(
          await mintApi(mintWallet.mint.mintUrl, "POST", "", payload)
        );
        const invoice: InvoiceHistory = {
          amount: amountTih,
          request: quote.request,
          quote: quote.quote,
          memo: "",
          date: currentDateStr(),
          status: "pending",
          mint: mintWallet.mint.mintUrl,
          unit: mintWallet.unit,
          type: PaymentMethod.HashuOnchain,
          method: PaymentMethod.HashuOnchain,
          direction: "mint",
          mintQuote: quote as any,
          privKey,
          network: quote.network,
        };
        // Saved first: if the app closes while the buyer pays, the order
        // is still here at the next start.
        await walletStore.addPaymentHistory(invoice);
        walletStore.invoiceData = invoice;
        this.lastChecked[quote.quote] = Date.now();
        this.start(walletStore);
        return invoice;
      } catch (error: any) {
        console.error(error);
        notifyApiError(
          error,
          walletStore.t?.("wallet.notifications.could_not_request_mint")
        );
        throw error;
      }
    },

    /**
     * Check one order and mint its vouchers once the mint says it is paid.
     * Safe to call from several places at once: only one mints.
     */
    async check(
      walletStore: any,
      quoteId: string,
      verbose = false
    ): Promise<CheckResult> {
      const invoice: InvoiceHistory | undefined =
        walletStore.invoiceHistory.find(
          (i: InvoiceHistory) =>
            i.quote === quoteId && i.type === PaymentMethod.HashuOnchain
        );
      if (!invoice) return "error";
      if (invoice.status === "paid") return "minted";
      this.lastChecked[quoteId] = Date.now();

      const worker = useTransactionWorkerStore();
      if (!worker.claimMintQuotes(invoice.mint, [quoteId])) return "unpaid";
      const uiStore = useUiStore();
      let locked = false;
      try {
        const mintWallet: Wallet = await walletStore.mintWallet(
          invoice.mint,
          invoice.unit,
          true
        );
        const quote = normalizeHashuOnchainQuote(
          await mintApi(invoice.mint, "GET", `/${encodeURIComponent(quoteId)}`)
        );
        await this.saveQuote(walletStore, invoice, quote);

        if (quote.state === "ISSUED") {
          // Issued but not here: an earlier run minted and stopped before
          // saving. The outputs were deterministic, so Restore finds them.
          await walletStore.setInvoicePaid(quoteId, { mintQuote: quote });
          return "issued";
        }
        if (quote.state !== "PAID") return "unpaid";

        await uiStore.lockMutex("background");
        locked = true;
        const mintStore = useMintsStore();
        const mint = mintStore.mints.find((m: any) => m.url === invoice.mint);
        if (!mint) throw new Error("mint not found");
        const proofs = await walletStore.retryOnceOnRecoverableError(
          mintWallet.keysetId,
          async () =>
            mintWallet.mintProofs(
              hashuOnchainMethod(invoice.mint),
              invoice.amount,
              quote,
              {
                keysetId: mintWallet.keysetId,
                privkey: invoice.privKey,
                proofsWeHave: mintStore.mintUnitProofs(mint, invoice.unit),
              },
              { type: "deterministic", counter: 0 }
            ),
          verbose
        );
        await useProofsStore().addProofs(proofs);
        await walletStore.setInvoicePaid(quoteId, {
          mintQuote: { ...quote, state: "ISSUED" },
        });
        Promise.resolve(uiStore.vibrate?.()).catch(() => {});
        notifySuccess(
          `Received ${uiStore.formatCurrency(invoice.amount, invoice.unit)}`
        );
        // In the background, a system notification too (issue #43).
        useWalletNotificationsStore().notifyReceived(
          invoice.amount,
          invoice.unit,
          invoice.mint,
          quoteId
        );
        return "minted";
      } catch (error: any) {
        if (verbose) notifyApiError(error);
        else console.debug("on-chain order check failed", error);
        return "error";
      } finally {
        if (locked) uiStore.unlockMutex();
        worker.releaseMintQuotes(invoice.mint, [quoteId]);
      }
    },

    /** Keep the latest quote state on the order (and in IndexedDB). */
    async saveQuote(
      walletStore: any,
      invoice: InvoiceHistory,
      quote: HashuOnchainQuote
    ) {
      const prev = invoice.mintQuote as any;
      invoice.mintQuote = { ...prev, ...quote } as any;
      if (walletStore.invoiceData?.quote === invoice.quote) {
        walletStore.invoiceData.mintQuote = invoice.mintQuote;
      }
      if (prev?.state === quote.state) return;
      try {
        await usePaymentHistoryStore().upsertMintQuote(
          invoice.mintQuote as any,
          PaymentMethod.HashuOnchain
        );
        walletStore.syncPaymentHistoryCache?.();
      } catch (error) {
        console.error("Could not save on-chain order", error);
      }
    },

    /** Pending orders that are due a check now. */
    dueQuotes(walletStore: any, now = Date.now()): string[] {
      return (walletStore.invoiceHistory as InvoiceHistory[])
        .filter((i) => isPendingHashuOnchain(i, now))
        .filter((i) => {
          const last = this.lastChecked[i.quote] || 0;
          const age = now - Date.parse(i.date);
          const every = age < FAST_WINDOW_MS ? FAST_POLL_MS : SLOW_POLL_MS;
          return now - last >= every;
        })
        .map((i) => i.quote);
    },

    async tick(walletStore: any) {
      const due = this.dueQuotes(walletStore);
      for (const quote of due) {
        await this.check(walletStore, quote, false);
      }
      const anyPending = (walletStore.invoiceHistory as InvoiceHistory[]).some(
        (i) => isPendingHashuOnchain(i)
      );
      if (!anyPending) this.stop();
    },

    /** Check pending orders now and keep checking while any are open. */
    start(walletStore: any) {
      const anyPending = (walletStore.invoiceHistory as InvoiceHistory[]).some(
        (i) => isPendingHashuOnchain(i)
      );
      if (!anyPending || this.timer) return;
      this.timer = setInterval(() => {
        void this.tick(walletStore);
      }, TICK_MS);
      void this.tick(walletStore);
    },

    stop() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    },
  },
});
