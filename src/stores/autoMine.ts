/**
 * hashu.me: "Auto mine", one switch per mine card. While it is on, the
 * wallet redeems that mine's current-epoch vouchers to the Primary pool
 * (with its backups and saved worker) as soon as they reach the mine's
 * redemption floor: new purchases, received hashes and redemption change
 * keep mining without a tap on Mine. Future-epoch vouchers wait until
 * their epoch starts; expired ones are left alone. It waits while any
 * redemption at that mine is still open (started by hand or by itself),
 * so it never runs two at once. Off by default.
 */
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { watch } from "vue";
import { MintClass, useMintsStore, type WalletProof } from "./mints";
import { useProofsStore } from "./proofs";
import { useEpochsStore } from "./epochs";
import { useMineTermsStore } from "./mineTerms";
import { usePriceStore } from "./price";
import { useSettingsStore } from "./settings";
import { useWalletStore } from "./wallet";
import { mintSupportsPaymentMethod } from "src/js/mint-payment-methods";
import { PaymentMethod } from "src/stores/walletTypes";
import axios from "axios";
import {
  fallbackPoolsFor,
  isStratumUrl,
  poolListed,
  redemptionEntries,
  poolCheckAllows,
  poolCheckUrl,
  resolvePoolUrl,
  workerNameValid,
  type PoolCheckResult,
} from "src/js/hashu-redeem";
import { epochStatus } from "src/js/hashu-epochs";
import { TIH_PER_PIH, UNIT_TIH, minersOffline } from "src/js/hashu";
import { notifySuccess, notifyWarning } from "src/js/notify";
import { useUiStore } from "./ui";
import { i18n } from "src/boot/i18n";

/** How often the wallet looks again without a balance change. */
export const AUTO_MINE_TICK_MS = 60_000;
/** Wait after a failed try before trying that mine again. */
export const AUTO_MINE_RETRY_MS = 5 * 60_000;

const t = (key: string, args?: Record<string, unknown>) =>
  (i18n.global.t as any)(key, args ?? {}) as string;

/** The Primary pool from settings, or null when it isn't usable. */
export function primaryPool(): {
  poolUrl: string;
  workerName: string;
  workerPassword?: string;
} | null {
  const s = useSettingsStore();
  const poolUrl = resolvePoolUrl(s.hashuPoolId, s.hashuPoolUrl ?? "");
  const workerName = (s.hashuWorkerName ?? "").trim();
  if (!isStratumUrl(poolUrl)) return null;
  if (!workerNameValid(s.hashuPoolId, workerName)) return null;
  return {
    poolUrl,
    workerName,
    workerPassword: s.hashuWorkerPassword || undefined,
  };
}

/** The mine redeems hashes to pools (a Hashu mine). */
export function canAutoMine(mint: any): boolean {
  return mintSupportsPaymentMethod(
    mint,
    PaymentMethod.Hashrate,
    "melt",
    UNIT_TIH
  );
}

/**
 * The vouchers auto mine may spend at `mintUrl`: spendable TiH, and on a
 * mine with epochs only the current epoch's.
 */
export function currentEpochProofs(mintUrl: string): WalletProof[] {
  const mint = useMintsStore().mints.find((m) => m.url === mintUrl);
  if (!mint) return [];
  const proofs = new MintClass(mint).unitProofs(UNIT_TIH);
  const index = useEpochsStore().index(mintUrl);
  if (!index) return proofs;
  const now = Date.now() / 1000;
  return proofs.filter((p) => epochStatus(index, p.id, now) === "current");
}

const sameUrl = (u: string) => (u ?? "").replace(/\/+$/, "").toLowerCase();

/** A redemption at `mintUrl` is still open (running or paused). */
export function redemptionOpen(mintUrl: string): boolean {
  const url = sameUrl(mintUrl);
  const history = ((useWalletStore() as any).invoiceHistory as any[]) ?? [];
  return redemptionEntries(history).some(
    (e) => e.active && sameUrl(e.mint) === url
  );
}

/** Why auto mine didn't start: shown once, then retried quietly. */
class HeldError extends Error {}

/**
 * Ask the mine to test the pool, as Redeem to pool does, and apply the
 * Unencrypted pools setting. Throws HeldError when auto mine must wait:
 * the test failed, the mine refuses the pool, or the link is plain and
 * plain links are blocked (the redeemer must redeem by hand). A test that
 * can't run (network, busy mine) doesn't hold it, like the Redeem sheet.
 */
async function poolTestFor(
  mintUrl: string,
  pool: { poolUrl: string; workerName: string; workerPassword?: string }
): Promise<"clear" | "plain"> {
  let c: PoolCheckResult;
  try {
    const { data } = await axios.post<PoolCheckResult>(
      poolCheckUrl(mintUrl),
      {
        pool_url: pool.poolUrl,
        worker_name: pool.workerName,
        worker_password: pool.workerPassword,
      },
      { timeout: 25000 }
    );
    c = data;
  } catch (error: any) {
    const msg = error?.response?.status === 400 && error?.response?.data?.error;
    if (msg) throw new HeldError(t("AutoMine.held_refused", { error: msg }));
    return "clear";
  }
  const policy = useSettingsStore().hashuPlainPools;
  if (!poolCheckAllows(c, policy)) {
    throw new HeldError(
      c.ok && !c.refused
        ? t("AutoMine.held_plain")
        : t("AutoMine.held_failed", {
            error: c.refusal || c.error || c.stage || "",
          })
    );
  }
  return c.encrypted || policy === "allow" ? "clear" : "plain";
}

const sum = (ps: { amount: number }[]) =>
  ps.reduce((a, p) => a + Number(p.amount), 0);

export const useAutoMineStore = defineStore("autoMine", {
  state: () => ({
    /** Mine URL -> on. Only mines switched on are listed. */
    enabled: useLocalStorage<Record<string, boolean>>("hashu.autoMine", {}),
    /** Mines with a redemption being started right now. */
    starting: {} as Record<string, boolean>,
    /** When a try at a mine last failed (ms). */
    failedAt: {} as Record<string, number>,
    /** The last hold message shown per mine, so it shows once. */
    heldNote: {} as Record<string, string>,
    started: false,
  }),
  getters: {
    isOn:
      (state) =>
      (mintUrl: string): boolean =>
        state.enabled[mintUrl] === true,
  },
  actions: {
    /** Switch auto mine at a mine. Turning it on needs a Primary pool. */
    async setOn(mintUrl: string, on: boolean): Promise<boolean> {
      if (on && !primaryPool()) {
        notifyWarning(t("AutoMine.no_pool"));
        return false;
      }
      // hashu.me: turning it on at a mine whose terms aren't agreed yet
      // asks first, so auto redemptions never wait on a hidden popup.
      const terms = useMineTermsStore();
      if (on && !(await terms.cleared(mintUrl))) {
        terms.ask(mintUrl, () => this.setOn(mintUrl, true));
        return false;
      }
      const next = { ...this.enabled };
      if (on) next[mintUrl] = true;
      else delete next[mintUrl];
      this.enabled = next;
      if (on) {
        delete this.failedAt[mintUrl];
        delete this.heldNote[mintUrl];
        await this.check(mintUrl);
      }
      return true;
    },
    /** Redeem the mine's current-epoch vouchers if they reach the floor. */
    async check(mintUrl: string): Promise<boolean> {
      if (!this.isOn(mintUrl) || this.starting[mintUrl]) return false;
      const failed = this.failedAt[mintUrl];
      if (failed && Date.now() - failed < AUTO_MINE_RETRY_MS) return false;
      const mint = useMintsStore().mints.find((m) => m.url === mintUrl);
      if (!mint || !canAutoMine(mint)) return false;
      const wallet = useWalletStore();
      if (!wallet.mnemonic) return false;
      const pool = primaryPool();
      if (!pool) return false;
      // One at a time: wait for the open redemption to finish.
      if (redemptionOpen(mintUrl)) return false;
      // Terms not agreed here (switched on before they were asked):
      // wait; the wallet asks when it opens.
      if (!(await useMineTermsStore().cleared(mintUrl))) return false;

      this.starting = { ...this.starting, [mintUrl]: true };
      try {
        const price = usePriceStore();
        await useEpochsStore().refresh(mintUrl);
        const proofs = currentEpochProofs(mintUrl);
        const amountTih = sum(proofs);
        if (!price.hashuPrices[mintUrl]) await price.fetchHashuInfo(mintUrl);
        const floor = price.hashuPrices[mintUrl]?.minRedeemTih || TIH_PER_PIH;
        if (amountTih < floor) return false;
        // The mine opens no redemption while its miners are offline.
        if (minersOffline(price.hashuDelivery[mintUrl])) return false;
        const max = price.hashuMaxFallbackPools[mintUrl] ?? 0;
        const settings = useSettingsStore();
        const link = price.hashuPoolCheck[mintUrl]
          ? await poolTestFor(mintUrl, pool)
          : "clear";
        await wallet.redeemToPool(
          {
            ...pool,
            amountTih,
            // Backups the mine doesn't redeem to are left out.
            fallbackPools: fallbackPoolsFor(settings.hashuFallbackPools)
              .filter((f) =>
                poolListed(f.pool_url, price.hashuRedeemPools[mintUrl])
              )
              .slice(0, max),
            stopKey: price.hashuRedeemerControls[mintUrl] === true,
            mintUrl,
            proofs,
          },
          "background"
        );
        const amount = useUiStore().formatCurrency(amountTih, UNIT_TIH);
        if (link === "plain") {
          notifyWarning(t("AutoMine.started_plain", { amount }));
        } else {
          notifySuccess(t("AutoMine.started", { amount }));
        }
        delete this.heldNote[mintUrl];
        return true;
      } catch (e) {
        if (e instanceof HeldError && this.heldNote[mintUrl] !== e.message) {
          this.heldNote = { ...this.heldNote, [mintUrl]: e.message };
          notifyWarning(e.message);
        }
        console.warn("auto mine: could not start", mintUrl, e);
        this.failedAt = { ...this.failedAt, [mintUrl]: Date.now() };
        return false;
      } finally {
        const next = { ...this.starting };
        delete next[mintUrl];
        this.starting = next;
      }
    },
    /** Check every mine with auto mine on, one after another. */
    async checkAll() {
      for (const url of Object.keys(this.enabled)) {
        await this.check(url);
      }
    },
    /** Check when the wallet's vouchers change and every minute. */
    start() {
      if (this.started) return () => {};
      this.started = true;
      const proofs = useProofsStore();
      const stop = watch(
        () => sum(proofs.proofs.filter((p) => !p.reserved)),
        () => void this.checkAll()
      );
      const timer = setInterval(() => void this.checkAll(), AUTO_MINE_TICK_MS);
      void this.checkAll();
      return () => {
        stop();
        clearInterval(timer);
        this.started = false;
      };
    },
  },
});

/**
 * When the wallet opens: ask for the terms of the first mine with Auto mine
 * on whose terms aren't agreed yet, so its auto redemptions can go on.
 */
export async function askAutoMineTerms(): Promise<void> {
  const autoMine = useAutoMineStore();
  const terms = useMineTermsStore();
  for (const url of Object.keys(autoMine.enabled)) {
    if (!autoMine.isOn(url) || (await terms.cleared(url))) continue;
    terms.ask(url, () => autoMine.check(url));
    return;
  }
}
