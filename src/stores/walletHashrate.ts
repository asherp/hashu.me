import type { Wallet } from "@cashu/cashu-ts";
import { MeltQuoteState } from "@cashu/cashu-ts";
import { useMintsStore, type WalletProof } from "./mints";
import { type MutexPriority } from "src/stores/ui";
import { PaymentMethod } from "src/stores/walletTypes";
import { notifyApiError } from "src/js/notify";
import { type AppMeltQuote, normalizeMeltQuote } from "./walletMelt";
import {
  HASHRATE_METHOD,
  hashrateRequest,
  randomNonce,
  stopHashFor,
  stopSecretFor,
  type FallbackPoolRequest,
  poolTihOf,
  samePoolTih,
  type PoolTih,
  type RedemptionProgress,
  servingBackup,
} from "src/js/hashu-redeem";
import { UNIT_TIH, minersOffline } from "src/js/hashu";
import { hashpoolKeyOf } from "src/js/hashu-redeem";
import { normalizeMintUrl } from "src/js/hashpool-miner";
import { sweepSecretFor } from "src/js/ehash-sweep";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import { usePriceStore } from "src/stores/price";
import { i18n } from "src/boot/i18n";

/** cdk's code for every refused hashrate quote ("Unit unsupported"),
 * whatever the mine's reason. */
const QUOTE_REFUSED = 11013;

/**
 * What a refused hashrate quote means, as the error to show. cdk turns
 * the mine's reason into 11013 "Unit unsupported", so on that code the
 * wallet asks the mine whether its miners are offline (the usual cause)
 * and otherwise says only that the mine refused.
 */
export async function quoteRefusal(error: any, mintUrl: string): Promise<any> {
  const t = i18n.global.t;
  if (/rigs have been offline/i.test(String(error?.message ?? ""))) {
    return new Error(t("RedeemPoolDialog.errors.offline"));
  }
  if (Number(error?.code) !== QUOTE_REFUSED) return error;
  const price = usePriceStore();
  try {
    await price.fetchHashuInfo(mintUrl);
  } catch {
    // Keep what the wallet last heard.
  }
  return new Error(
    minersOffline(price.hashuDelivery[mintUrl])
      ? t("RedeemPoolDialog.errors.offline")
      : t("RedeemPoolDialog.errors.refused")
  );
}

/** Save the mint's per-pool totals with the redemption's history entry,
 * so the wallet keeps a record of which pools got its hashes after the
 * mint stops reporting them. Writes only when they changed. */
export async function rememberPoolTih(
  quote: string,
  saved: PoolTih[],
  progress: RedemptionProgress | null | undefined
): Promise<void> {
  const next = poolTihOf(progress);
  if (!next.length || samePoolTih(saved, next)) return;
  try {
    await usePaymentHistoryStore().updatePayment(quote, { poolTih: next });
  } catch (e) {
    console.warn("could not save per-pool totals", e);
  }
}

/** Save which backup pool the mint says the rigs are on ("" for the main
 * pool) with the redemption's history entry, so views without the live
 * progress (the balance chip) name the pool getting the work. Skips a
 * report with no rig on it, and writes only on a change. */
export async function rememberBackup(
  quote: string,
  saved: string,
  progress: RedemptionProgress | null | undefined
): Promise<void> {
  if (progress?.serving_pool == null) return;
  const next = servingBackup(progress)?.pool_url ?? "";
  if (next === (saved ?? "")) return;
  try {
    await usePaymentHistoryStore().updatePayment(quote, { backupUrl: next });
  } catch (e) {
    console.warn("could not save the backup pool", e);
  }
}

/**
 * The request's `ehash_sweep` when mine `mine` sweeps the Hashpool pool
 * the redemption goes to and the worker is this wallet's own key there:
 * the mine then mines to its own key and passes the ehash on, so the
 * pool's unpaid first minutes for a new key are the mine's, paid once.
 */
export async function sweepFor(
  mine: string,
  poolUrl: string,
  workerName: string,
  seed: Uint8Array,
  nonce: string
): Promise<{ mint: string; secret: string } | undefined> {
  const listed = usePriceStore().hashuEhashSweep[mine] ?? [];
  if (!listed.length) return undefined;
  const k = hashpoolKeyOf(
    poolUrl,
    workerName,
    usePoolAccountsStore().hashpoolStratums
  );
  if (!k) return undefined;
  const norm = (u: string) => {
    try {
      return normalizeMintUrl(u);
    } catch {
      return "";
    }
  };
  const mint = listed.find((m) => norm(m) === norm(k.mintUrl));
  if (!mint) return undefined;
  try {
    if (!(await useHashpoolMinerStore().ownKey(k.mintUrl, k.pub)))
      return undefined;
  } catch {
    return undefined;
  }
  return { mint, secret: sweepSecretFor(seed, nonce) };
}

export type RedeemToPoolInput = {
  poolUrl: string;
  workerName: string;
  workerPassword?: string;
  amountTih: number;
  /** Backup pools, in order. Leave empty for mints that don't take them. */
  fallbackPools?: FallbackPoolRequest[];
  /** Put a stop key in the request so the wallet can stop, pause and
   * resume it. Only for mints that advertise `redeemer_controls`: older
   * ones refuse unknown fields. */
  stopKey?: boolean;
  /** Redeem at this mine instead of the active one (auto mine). */
  mintUrl?: string;
  /** With mintUrl: the vouchers to spend (e.g. its current epoch's). */
  proofs?: WalletProof[];
};

/** Ask the active mint for a `hashrate` melt quote. */
export async function meltQuoteHashrate(
  this: any,
  input: RedeemToPoolInput
): Promise<{ quote: AppMeltQuote; request: string; mintWallet: Wallet }> {
  const mintStore = useMintsStore();
  const mintWallet: Wallet = await this.mintWallet(
    input.mintUrl || mintStore.activeMintUrl,
    UNIT_TIH,
    true
  );
  const nonce = randomNonce();
  const stopHash = input.stopKey
    ? await stopHashFor(await stopSecretFor(this.seed, nonce))
    : undefined;
  const ehashSweep = await sweepFor(
    input.mintUrl || mintStore.activeMintUrl,
    input.poolUrl,
    input.workerName,
    this.seed,
    nonce
  );
  const request = hashrateRequest(
    input.poolUrl,
    input.workerName,
    input.amountTih,
    input.workerPassword,
    nonce,
    input.fallbackPools ?? [],
    stopHash,
    ehashSweep
  );
  try {
    // cdk's custom-method handler also wants the method in the body.
    const raw = await mintWallet.createMeltQuote(HASHRATE_METHOD, {
      request,
      method: HASHRATE_METHOD,
    });
    const quote = normalizeMeltQuote(raw as any);
    quote.request = request;
    return { quote, request, mintWallet };
  } catch (error) {
    notifyApiError(
      await quoteRefusal(error, input.mintUrl || mintStore.activeMintUrl),
      "Could not start redemption"
    );
    throw error;
  }
}

/**
 * Redeem TiH to a pool: quote, then melt with blank outputs for the
 * refundable part. Returns once the mint has opened the redemption (the
 * melt is PENDING while hashrate is delivered); the transaction worker
 * finishes it and stores the change when the mint reports it PAID.
 */
export async function redeemToPool(
  this: any,
  input: RedeemToPoolInput,
  mutexPriority: MutexPriority = "normal"
): Promise<{ quote: AppMeltQuote; request: string; state: MeltQuoteState }> {
  const mintStore = useMintsStore();
  const { quote, request, mintWallet } = await this.meltQuoteHashrate(input);
  // The pending history entry records the request (pool and worker).
  this.payInvoiceData.input.request = request;
  const checkQuote = (id: string) =>
    mintWallet.mint.checkMeltQuote(HASHRATE_METHOD, id) as any;
  try {
    await this.meltGeneric(
      input.proofs ?? mintStore.activeProofs,
      quote,
      mintWallet,
      true,
      checkQuote,
      PaymentMethod.Hashrate,
      { preferAsync: true },
      false,
      mutexPriority
    );
    return { quote, request, state: MeltQuoteState.PAID };
  } catch (error) {
    // meltGeneric throws when the melt isn't PAID yet. PENDING is the
    // normal case here: the redemption is open and hashrate is flowing.
    const latest = normalizeMeltQuote(await checkQuote(quote.quote));
    if (latest.state === MeltQuoteState.PENDING) {
      return { quote, request, state: MeltQuoteState.PENDING };
    }
    if (latest.state === MeltQuoteState.PAID) {
      return { quote, request, state: MeltQuoteState.PAID };
    }
    if (!(error as any)?.notified)
      notifyApiError(error as Error, "Redemption failed");
    throw error;
  } finally {
    this.payInvoiceData.input.request = "";
  }
}

/** Check a pending redemption; on PAID, store the change. */
export async function checkOutgoingHashrate(
  this: any,
  quote: string,
  verbose = true
) {
  return this.checkOutgoingInvoiceGeneric(
    quote,
    verbose,
    (wallet: Wallet, quoteId: string) =>
      wallet.mint.checkMeltQuote(HASHRATE_METHOD, quoteId)
  );
}
