import {
  Amount,
  type CompleteMeltOptions,
  MeltQuoteBolt11Response,
  MeltQuoteBolt12Response,
  MeltQuoteOnchainResponse,
  MeltQuoteState,
  OutputData,
  type SerializedBlindedSignature,
  type ProofLike,
  Wallet,
  type AmountLike,
  CheckStateEnum,
  HttpResponseError,
  isMintOperationError,
} from "@cashu/cashu-ts";
import {
  notify,
  notifyApiError,
  notifySuccess,
  notifyWarning,
} from "src/js/notify";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { PaymentMethod } from "src/stores/walletTypes";
import { useMintsStore, WalletProof } from "./mints";
import { usePaymentHistoryStore } from "./paymentHistory";
import { useProofsStore } from "./proofs";
import { type MutexPriority, useUiStore } from "src/stores/ui";
import { cashuAmountToNumber } from "src/js/cashu-amount";
import { parseHashrateRequest } from "src/js/hashu-redeem";
import { useWalletNotificationsStore } from "src/stores/walletNotifications";
import { chimeFinished } from "src/js/share-chime";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";

let isUnloading = false;
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    isUnloading = true;
  });
}

type AppOnchainFeeOption = {
  fee_index: number;
  fee_reserve: number;
  estimated_blocks: number;
};

type AppBlindedSignature = Omit<SerializedBlindedSignature, "amount"> & {
  amount: number;
};

export type AppMeltQuote = {
  quote: string;
  amount: number;
  fee_reserve: number;
  unit?: string;
  state?: MeltQuoteState;
  expiry?: number;
  request?: string;
  payment_preimage?: string | null;
  fee_paid?: number;
  fee_options?: AppOnchainFeeOption[];
  selected_fee_index?: number | null;
  outpoint?: string | null;
  change?: AppBlindedSignature[];
};

type CheckMeltQuoteFn = (quoteId: string) => Promise<
  {
    state: MeltQuoteState;
  } & (
    | MeltQuoteBolt11Response
    | MeltQuoteBolt12Response
    | MeltQuoteOnchainResponse
  )
>;

export type CheckOutgoingMeltQuoteFn = (
  wallet: Wallet,
  quoteId: string
) => Promise<
  MeltQuoteBolt11Response | MeltQuoteBolt12Response | MeltQuoteOnchainResponse
>;

const proofsStore = useProofsStore();

/** Quote tag for vouchers the mint holds pending for a melt this wallet
 * no longer tracks (it answered "Token Pending" when we spent them).
 * They stay reserved until a later check sees them freed or spent. */
export const MINT_LOCKED = "mint-locked";

/** How long a melt the mint doesn't show yet may still be on its way. A
 * quote checked while the melt request is in flight reads UNPAID, so the
 * vouchers are only given back once the melt is older than this. */
export const MELT_GRACE_MS = 2 * 60_000;

/** The mint said the inputs are already pending in another operation. */
export function isTokenPendingError(error: any): boolean {
  return (
    error?.code === 11002 ||
    /token (is )?pending/i.test(String(error?.message ?? ""))
  );
}

/** Say that the mint holds some of the vouchers a payment tried to use
 * (for a melt the wallet lost track of), and return the error to throw.
 * Marked as already shown, so callers don't toast it again. */
export function heldByMintError(message: string): Error {
  const error: any = new Error(message);
  error.notified = true;
  notifyWarning(message);
  return error;
}

/** The mint answered the melt request with a refusal, so it did not take
 * the inputs. A network error, timeout or 5xx leaves that unknown: the
 * mint may still be working on the request. */
export function meltRefused(error: any): boolean {
  if (isMintOperationError(error)) return true;
  if (error instanceof HttpResponseError) {
    return (
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408 &&
      error.status !== 429
    );
  }
  return false;
}

/**
 * Bring `proofs` in line with what the mint says about them: unspent ones
 * are freed, spent ones removed, and ones the mint holds pending (in a
 * melt still running) stay reserved under {@link MINT_LOCKED}. Throws, and
 * changes nothing, when the mint can't be asked.
 */
export async function syncProofStates(
  wallet: Wallet,
  proofs: WalletProof[]
): Promise<{ unspent: number; pending: number; spent: number }> {
  const counts = { unspent: 0, pending: 0, spent: 0 };
  if (!proofs.length) return counts;
  const states = await wallet.checkProofsStates(
    proofs.map(({ reserved, quote, ...rest }) => rest) as any
  );
  const unspent: WalletProof[] = [];
  const pending: WalletProof[] = [];
  const spent: WalletProof[] = [];
  proofs.forEach((p, i) => {
    const state = states[i]?.state;
    if (state === CheckStateEnum.SPENT) spent.push(p);
    else if (state === CheckStateEnum.PENDING) pending.push(p);
    else unspent.push(p);
  });
  if (unspent.length) await proofsStore.setReserved(unspent, false);
  if (pending.length) await proofsStore.setReserved(pending, true, MINT_LOCKED);
  if (spent.length) await proofsStore.removeProofs(spent);
  counts.unspent = proofsStore.sumProofs(unspent);
  counts.pending = proofsStore.sumProofs(pending);
  counts.spent = proofsStore.sumProofs(spent);
  return counts;
}

/** Check vouchers set aside as {@link MINT_LOCKED}: free or drop them once
 * the melt holding them has ended. Quiet; a failed check waits for the
 * next one. */
export async function releaseMintLockedProofs(this: any): Promise<void> {
  const locked = (proofsStore.proofs as WalletProof[]).filter(
    (p) => p.reserved && p.quote === MINT_LOCKED
  );
  if (!locked.length) return;
  const mints = useMintsStore().mints;
  const groups = new Map<
    string,
    { mint: string; unit: string; proofs: WalletProof[] }
  >();
  for (const p of locked) {
    const mint = mints.find((m: any) =>
      m.keysets?.some((k: any) => k.id === p.id)
    );
    const keyset = mint?.keysets?.find((k: any) => k.id === p.id);
    if (!mint || !keyset) continue;
    const key = `${mint.url} ${keyset.unit}`;
    const g = groups.get(key) ?? {
      mint: mint.url,
      unit: keyset.unit,
      proofs: [],
    };
    g.proofs.push(p);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    try {
      const wallet = await this.mintWallet(g.mint, g.unit);
      await syncProofStates(wallet, g.proofs);
    } catch (error) {
      console.warn("could not check vouchers held by the mint", error);
    }
  }
}

function amountToNumber(value: AmountLike | undefined): number {
  if (value === undefined) return 0;
  return cashuAmountToNumber(value);
}

export function normalizeMeltQuote(
  quote:
    | MeltQuoteBolt11Response
    | MeltQuoteBolt12Response
    | MeltQuoteOnchainResponse
): AppMeltQuote {
  const { change, ...rest } = quote as any;
  const normalized: AppMeltQuote = {
    ...(rest as any),
    amount: amountToNumber(quote.amount),
    fee_reserve:
      "fee_reserve" in quote
        ? amountToNumber(quote.fee_reserve)
        : amountToNumber(
            quote.fee_options.find(
              (option) => option.fee_index === quote.selected_fee_index
            )?.fee_reserve ?? quote.fee_options[0]?.fee_reserve
          ),
    payment_preimage:
      "payment_preimage" in quote ? quote.payment_preimage : null,
  };
  if (change) {
    normalized.change = change.map((signature) => ({
      ...signature,
      amount: amountToNumber(signature.amount),
    }));
  }
  if ("fee_options" in quote) {
    normalized.fee_options = quote.fee_options.map((option) => ({
      ...option,
      fee_reserve: amountToNumber(option.fee_reserve),
    }));
    normalized.selected_fee_index = quote.selected_fee_index;
    normalized.outpoint = quote.outpoint;
  }
  return normalized;
}

function toMeltQuote(
  quote: AppMeltQuote
):
  | MeltQuoteBolt11Response
  | MeltQuoteBolt12Response
  | MeltQuoteOnchainResponse {
  const normalized = {
    ...quote,
    amount: Amount.from(quote.amount),
  } as any;
  if (quote.fee_options) {
    delete normalized.fee_reserve;
    delete normalized.payment_preimage;
    normalized.fee_options = quote.fee_options.map((option) => ({
      ...option,
      fee_reserve: Amount.from(option.fee_reserve),
    }));
    return normalized;
  }
  return {
    ...normalized,
    fee_reserve: Amount.from(quote.fee_reserve),
  };
}

export async function meltGeneric(
  this: any,
  proofs: WalletProof[],
  quote: AppMeltQuote,
  mintWallet: Wallet,
  silent: boolean | undefined,
  checkQuote: CheckMeltQuoteFn,
  method: PaymentMethod = PaymentMethod.Bolt11,
  completeMeltOptions?: CompleteMeltOptions,
  releaseMutex = false,
  mutexPriority: MutexPriority = "normal"
) {
  const uIStore = useUiStore();
  const amount = quote.amount + quote.fee_reserve;

  let sendProofs: ProofLike[] = [];
  let meltSent = false;
  try {
    const { sendProofs: _sendProofs } = await this.send(
      proofs,
      mintWallet,
      amount,
      false,
      true,
      mutexPriority
    );
    sendProofs = _sendProofs;
    if (sendProofs.length == 0) {
      throw new Error("could not split proofs.");
    }
  } catch (error: any) {
    console.error(error);
    if (!silent && !error?.notified) notifyApiError(error, "Payment failed");
    throw error;
  }

  this.payInvoiceData.paying = true;
  await uIStore.lockMutex(mutexPriority);
  try {
    await this.addOutgoingPendingInvoiceToHistory(
      quote,
      mintWallet.mint.mintUrl,
      mintWallet.unit,
      method
    );
    await proofsStore.setReserved(sendProofs, true, quote.quote);

    if (releaseMutex) {
      uIStore.unlockMutex();
    }
    let data;
    let paidMeltQuote: AppMeltQuote | null = null;

    try {
      data = await this.retryOnceOnRecoverableError(
        mintWallet.keysetId,
        async () => {
          const preparedQuote = toMeltQuote(quote);
          const preview = await mintWallet.prepareMelt(
            method,
            preparedQuote,
            sendProofs,
            { keysetId: mintWallet.keysetId }
          );
          await this.setMeltChangeOutputData(quote.quote, preview.outputData);
          meltSent = true;
          return await mintWallet.completeMelt(
            preview,
            undefined,
            completeMeltOptions
          );
        }
      );
      paidMeltQuote = normalizeMeltQuote(data.quote);
      await this.updateOutgoingInvoiceInHistory(paidMeltQuote);
      if (data.outputData?.length) {
        await this.setMeltChangeOutputData(quote.quote, data.outputData);
      }
    } catch (error) {
      throw error;
    } finally {
      if (releaseMutex) {
        await uIStore.lockMutex(mutexPriority);
      }
    }

    if (data.quote.state != MeltQuoteState.PAID) {
      throw new Error("Invoice not paid.");
    }

    if (data.change != null) {
      await proofsStore.addMissingProofs(data.change);
    }

    await proofsStore.removeProofs(sendProofs);

    const amount_paid = amount - proofsStore.sumProofs(data.change ?? []);
    useUiStore().vibrate();
    if (!silent) {
      notifySuccess(
        this.t("wallet.notifications.paid_lightning", {
          amount: uIStore.formatCurrency(amount_paid, mintWallet.unit),
        })
      );
    }

    const finalMeltQuote = paidMeltQuote || quote;
    finalMeltQuote.fee_paid = Math.max(0, amount_paid - finalMeltQuote.amount);
    await this.updateOutgoingInvoiceInHistory(finalMeltQuote, {
      status: "paid",
      amount: -amount_paid,
    });
    await this.clearMeltChangeOutputData(quote.quote);
    useTransactionWorkerStore().removeOutgoingInvoiceFromChecker?.(quote.quote);

    this.payInvoiceData.invoice = { sat: 0, memo: "", request: "" };
    this.payInvoiceData.show = false;
    return data;
  } catch (error: any) {
    if (isUnloading) {
      throw error;
    }
    const meltQuote = normalizeMeltQuote(await checkQuote(quote.quote));
    await this.updateOutgoingInvoiceInHistory(meltQuote);

    if (
      meltQuote.state == MeltQuoteState.PAID ||
      meltQuote.state == MeltQuoteState.PENDING
    ) {
      // if (meltQuote.state == MeltQuoteState.PENDING) {
      //   this.payInvoiceData.meltQuote.error = this.t(
      //     "wallet.notifications.payment_pending_refresh"
      //   );
      // }
      this.payInvoiceData.show = false;
      // comment out "pending" notification now that we have onchain
      // notify(this.t("wallet.notifications.payment_pending_refresh"));
      throw error;
    }
    if (meltSent && !meltRefused(error)) {
      // No answer from the mint (network error, timeout, 5xx): the melt
      // may still arrive there after the check above. Keep the payment
      // and its vouchers; the background checker settles it, and gives
      // the vouchers back only once the mint has clearly not taken them.
      console.error(error);
      this.payInvoiceData.show = false;
      useTransactionWorkerStore().addOutgoingInvoiceToChecker?.(quote.quote);
      throw error;
    }
    // Refused, or never sent: this quote didn't take the inputs. Ask the
    // mint about them rather than assume: inputs held by another melt
    // ("Token Pending") must stay out of the spendable balance.
    let held = 0;
    try {
      // On "Token Pending", check the rest of the balance too: the melt
      // holding these may hold others the wallet still counts.
      const secrets = new Set(sendProofs.map((p) => p.secret));
      const toCheck = isTokenPendingError(error)
        ? [
            ...(sendProofs as WalletProof[]),
            ...proofs.filter((p) => !p.reserved && !secrets.has(p.secret)),
          ]
        : (sendProofs as WalletProof[]);
      held = (await syncProofStates(mintWallet, toCheck)).pending;
    } catch {
      await proofsStore.setReserved(sendProofs, false);
    }
    await this.removeOutgoingInvoiceFromHistory(quote.quote);
    useTransactionWorkerStore().removeOutgoingInvoiceFromChecker?.(quote.quote);
    console.error(error);
    if (held > 0 && isTokenPendingError(error)) {
      throw heldByMintError(
        this.t("wallet.notifications.vouchers_held_by_mint", {
          amount: uIStore.formatCurrency(held, mintWallet.unit),
        })
      );
    }
    if (!silent) notifyApiError(error, "Payment failed");
    throw error;
  } finally {
    this.payInvoiceData.paying = false;
    uIStore.unlockMutex();
  }
}

export async function checkOutgoingInvoiceGeneric(
  this: any,
  quote: string,
  verbose = true,
  checkQuote: CheckOutgoingMeltQuoteFn
) {
  const uIStore = useUiStore();
  const mintStore = useMintsStore();
  const invoice = this.invoiceHistory.find((i: any) => i.quote === quote);
  if (!invoice) {
    throw new Error("invoice not found");
  }
  const mintWallet = await this.mintWallet(invoice.mint, invoice.unit);
  const mint = mintStore.mints.find((m: any) => m.url === invoice.mint);
  if (!mint) {
    throw new Error("mint not found");
  }
  const proofs = await proofsStore.getProofsForQuote(quote);
  try {
    const meltQuote = normalizeMeltQuote(await checkQuote(mintWallet, quote));
    await this.updateOutgoingInvoiceInHistory(meltQuote);
    if (meltQuote.state == MeltQuoteState.PENDING) {
      console.log("### mintQuote not paid yet");
      if (verbose) {
        notify(this.t("wallet.notifications.invoice_still_pending"));
      }
      throw new Error("invoice not paid yet.");
    } else if (meltQuote.state == MeltQuoteState.UNPAID) {
      // A melt whose request is still on its way reads UNPAID too. Give
      // it time before treating it as failed.
      const age = Date.now() - Date.parse(invoice.date);
      if (Number.isFinite(age) && age < MELT_GRACE_MS) {
        throw new Error("Not at the mine yet; checking again shortly.");
      }
      // Its vouchers go back by what the mint says about them: ones
      // another melt holds stay set aside, spent ones are dropped.
      await syncProofStates(mintWallet, proofs);
      await this.removeOutgoingInvoiceFromHistory(quote);
      useTransactionWorkerStore().removeOutgoingInvoiceFromChecker?.(quote);
      notifyWarning(this.t("wallet.notifications.lightning_payment_failed"));
    } else if (meltQuote.state == MeltQuoteState.PAID) {
      const finalizeData = await this.finalizePaidMeltInvoice(
        quote,
        mintWallet,
        meltQuote,
        proofs,
        true
      );
      const amount = (
        invoice.type === PaymentMethod.Hashrate
          ? uIStore.formatAmountFit
          : uIStore.formatCurrency
      )(finalizeData.amountPaid, invoice.unit);
      // hashu.me: a redemption names the pool its hashes went to.
      let pool: string | null = null;
      if (invoice.type === PaymentMethod.Hashrate) {
        const req = parseHashrateRequest(invoice.request || meltQuote.request);
        const accounts = usePoolAccountsStore();
        pool = req ? accounts.poolNameOf(req.pool_url, req.worker_name) : "";
        // A Hashpool key's card line is re-read and its ehash collected.
        if (req) {
          void useHashpoolMinerStore()
            .afterRedemption(
              req.pool_url,
              req.worker_name ?? "",
              accounts.hashpoolStratums
            )
            .catch(() => undefined);
        }
        // Tell a wallet in the background (issue #43).
        useWalletNotificationsStore().notifyRedemptionFinished(
          finalizeData.amountPaid,
          invoice.unit,
          pool,
          quote
        );
        // Its luckiest shares as a finishing chime, with share sounds on.
        void chimeFinished(
          invoice.mint,
          invoice.request || meltQuote.request
        ).catch(() => false);
      }
      if (finalizeData.spentProofs?.length == proofs.length) {
        useUiStore().vibrate();
        notifySuccess(
          pool == null
            ? this.t("wallet.notifications.sent", { amount })
            : pool
            ? this.t("wallet.notifications.mined_at", { amount, pool })
            : this.t("wallet.notifications.mined", { amount })
        );
      }
      useTransactionWorkerStore().removeOutgoingInvoiceFromChecker?.(quote);
    }
  } catch (error: any) {
    if (verbose) {
      notifyApiError(error);
    }
    console.log("Could not check quote", invoice.quote, error);
    throw error;
  }
}

/**
 * The signatures the mint holds for a melt's blanks (NUT-09 restore), with
 * the blanks they belong to, in the same order: what
 * `createMeltChangeProofs` pairs up. Blanks the mint never signed are left
 * out.
 */
export async function restoreMeltChange(
  mintWallet: Wallet,
  outputData: OutputData[]
): Promise<{
  outputData: OutputData[];
  signatures: SerializedBlindedSignature[];
}> {
  const { outputs, signatures } = await mintWallet.mint.restore({
    outputs: outputData.map((o) => o.blindedMessage),
  });
  const byB = new Map(outputData.map((o) => [o.blindedMessage.B_, o]));
  const paired: OutputData[] = [];
  const sigs: SerializedBlindedSignature[] = [];
  outputs.forEach((o, i) => {
    const blank = byB.get(o.B_);
    if (blank && signatures[i]) {
      paired.push(blank);
      sigs.push(signatures[i]);
    }
  });
  return { outputData: paired, signatures: sigs };
}

export async function finalizePaidMeltInvoice(
  this: any,
  quote: string,
  mintWallet: Wallet,
  meltQuote: AppMeltQuote,
  proofs: WalletProof[],
  checkSpentProofs = true
) {
  const invoice = this.invoiceHistory.find((i: any) => i.quote === quote);
  if (!invoice) throw new Error("invoice not found");

  let returnedChange = 0;
  const outputDataRecords =
    invoice.meltChangeOutputData ?? invoice.meltOutputData;
  if (meltQuote.change?.length && !outputDataRecords?.length) {
    throw new Error("missing melt change recovery data");
  }
  let outputData: OutputData[] = (outputDataRecords ?? []).map((output: any) =>
    OutputData.deserialize(output)
  );
  let signatures: SerializedBlindedSignature[] = meltQuote.change ?? [];
  if (!signatures.length && meltQuote.fee_reserve > 0 && outputData.length) {
    // hashu.me: a mine on cdk 0.18.7 signs a stopped redemption's change
    // but leaves it out of the quote answer. Ask for it by NUT-09 restore
    // before the blanks are dropped, or the change is lost to the wallet.
    try {
      ({ outputData, signatures } = await restoreMeltChange(
        mintWallet,
        outputData
      ));
    } catch (error) {
      // No answer: try again on the next check. A refusal (no NUT-09)
      // means there is nothing more to get.
      if (!(error instanceof HttpResponseError)) throw error;
      console.warn("melt change restore refused", quote, error);
    }
  }
  if (signatures.length) {
    const changeProofs = mintWallet.createMeltChangeProofs(
      outputData,
      signatures.map((signature) => ({
        ...signature,
        amount: Amount.from(signature.amount),
      }))
    );
    if (changeProofs.length) {
      await proofsStore.addMissingProofs(changeProofs);
      returnedChange = proofsStore.sumProofs(changeProofs);
    }
  }

  let spentProofs;
  if (checkSpentProofs) {
    // The outgoing invoice below is the ledger entry for this melt. Recording
    // its spent inputs as an ecash send as well would double-count it.
    spentProofs = await this.checkProofsSpendable(proofs, mintWallet, false);
  } else {
    await proofsStore.removeProofs(proofs);
    spentProofs = proofs;
  }

  const actualFee = Math.max(0, meltQuote.fee_reserve - returnedChange);
  meltQuote.fee_paid = actualFee;
  const amountPaid = meltQuote.amount + actualFee;
  await this.updateOutgoingInvoiceInHistory(meltQuote, {
    status: "paid",
    amount: -amountPaid,
  });
  await this.clearMeltChangeOutputData(quote);
  return { amountPaid, returnedChange, spentProofs };
}

export async function setMeltChangeOutputData(
  this: any,
  quote: string,
  outputData: any[]
) {
  const serialized = outputData.map((output) => OutputData.serialize(output));
  this.invoiceHistory
    .filter((i: any) => i.quote === quote)
    .forEach((i: any) => {
      i.meltChangeOutputData = serialized;
      i.meltOutputData = [];
    });
  const updated = await usePaymentHistoryStore().updatePayment(quote, {
    meltChangeOutputData: serialized,
    meltOutputData: [],
  });
  if (updated) {
    this.syncPaymentHistoryCache?.();
  }
}

export async function clearMeltChangeOutputData(this: any, quote: string) {
  this.invoiceHistory
    .filter((i: any) => i.quote === quote)
    .forEach((i: any) => {
      i.meltChangeOutputData = [];
      i.meltOutputData = [];
    });
  const updated = await usePaymentHistoryStore().updatePayment(quote, {
    meltChangeOutputData: [],
    meltOutputData: [],
  });
  if (updated) {
    this.syncPaymentHistoryCache?.();
  }
}
