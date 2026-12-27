import { defineStore } from "pinia";
import { useWalletStore } from "./wallet";
import { useMintsStore } from "./mints";
import { useLocalStorage } from "@vueuse/core";
import { notifyError, notifySuccess } from "../js/notify";
import { HistoryToken, useTokensStore } from "./tokens";
import { currentDateStr } from "src/js/utils";
import { useProofsStore } from "./proofs";
import {
  buildPaymentRowsFromLegacyInvoice,
  LegacyInvoiceHistory,
  usePaymentHistoryStore,
} from "./paymentHistory";
import { cashuDb } from "./dexie";
import { deserializeProofs, JSONInt } from "@cashu/cashu-ts";
import { normalizeCashuQuoteAmounts } from "src/js/cashu-amount";
import {
  restoreHistoryRows,
  restoreSettings,
  sharesEntries,
  SHARES_KEY,
  walletShares,
  type BackupPart,
  type ParsedBackup,
} from "src/js/backup-restore";
import { useRedemptionSharesStore } from "./redemptionShares";
import {
  asBackupFile,
  backupFileName,
  BackupLockedError,
  openBackup,
  sealBackup,
} from "src/js/backup-file";
import { Dialog } from "quasar";

/** Ask for a backup file's password; null when cancelled. */
export function askBackupPassword(): Promise<string | null> {
  return new Promise((resolve) => {
    Dialog.create({
      title: "Password",
      prompt: { model: "", type: "password" },
      cancel: true,
    })
      .onOk((v: string) => resolve(v || null))
      .onCancel(() => resolve(null))
      .onDismiss(() => resolve(null));
  });
}
import { downloadText } from "src/js/download";
import { COPY_KEY } from "src/js/history-copy";

export function stringifyBackupTable(rows: unknown[]): string {
  const serialized = JSONInt.stringify(rows);
  if (serialized === undefined) {
    throw new Error("Could not serialize wallet backup table");
  }
  return serialized;
}

export function parseBackupTable(value: string): any[] {
  const parsed = JSONInt.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error("Invalid wallet backup table");
  }
  return parsed;
}

export const useStorageStore = defineStore("storage", {
  state: () => ({
    lastLocalStorageCleanUp: useLocalStorage(
      "cashu.lastLocalStorageCleanUp",
      new Date()
    ),
    /** hashu.me: when this wallet last downloaded a wallet backup (ms), 0 = never. */
    lastWalletBackup: useLocalStorage<number>("hashu.lastWalletBackup", 0),
  }),
  actions: {
    restoreFromBackup: async function (
      backup: any,
      askPassword: () => Promise<string | null> = askBackupPassword
    ) {
      const proofsStore = useProofsStore();
      const locked = asBackupFile(backup);
      if (locked?.lock === "password") {
        // hashu.me: a password file holds the whole wallet, seed too.
        const password = await askPassword();
        if (!password) return;
        try {
          backup = await openBackup(locked, { password });
        } catch (e) {
          notifyError(
            e instanceof BackupLockedError && e.reason === "newer"
              ? "Made by a newer wallet. Update first."
              : "Wrong password"
          );
          return;
        }
      }
      if (!backup) {
        notifyError("Unrecognized Backup Format!");
      } else if (locked?.lock === "seed") {
        // hashu.me: seed-locked files open in Backup & Restore.
        notifyError("Open this file with Backup & Restore > Restore from file");
      } else {
        const keys = Object.keys(backup);
        for (const key of keys) {
          // we treat some keys differently *magic*
          if (key === "cashu.dexie.db.proofs") {
            const proofs = deserializeProofs(backup[key]);
            await proofsStore.addProofs(proofs);
          } else if (key === "cashu.dexie.db.paymentHistory") {
            await cashuDb.paymentHistory.bulkPut(parseBackupTable(backup[key]));
          } else if (key === "cashu.dexie.db.mintQuotes") {
            await cashuDb.mintQuotes.bulkPut(
              parseBackupTable(backup[key]).map(normalizeCashuQuoteAmounts)
            );
          } else if (key === "cashu.dexie.db.meltQuotes") {
            await cashuDb.meltQuotes.bulkPut(
              parseBackupTable(backup[key]).map(normalizeCashuQuoteAmounts)
            );
          } else if (key === "cashu.dexie.db.ecashHistory") {
            await cashuDb.ecashHistory.bulkPut(parseBackupTable(backup[key]));
          } else if (key === SHARES_KEY) {
            // Shares go back to their own database, never localStorage.
            const file = walletShares(backup);
            const shares = useRedemptionSharesStore();
            for (const e of file ? sharesEntries(file) : []) {
              await shares.importJson(e);
            }
          } else if (key === "cashu.invoiceHistory") {
            const rows = (
              JSON.parse(backup[key]) as LegacyInvoiceHistory[]
            ).map((invoice) => buildPaymentRowsFromLegacyInvoice(invoice));
            await cashuDb.transaction(
              "rw",
              cashuDb.paymentHistory,
              cashuDb.mintQuotes,
              cashuDb.meltQuotes,
              async () => {
                for (const row of rows) {
                  if (row.mintQuote)
                    await cashuDb.mintQuotes.put(row.mintQuote);
                  if (row.meltQuote)
                    await cashuDb.meltQuotes.put(row.meltQuote);
                  await cashuDb.paymentHistory.put(row.payment);
                }
              }
            );
          } else if (key === "cashu.historyTokens") {
            const historyTokens = (
              JSON.parse(backup[key]) as HistoryToken[]
            ).map((historyToken) => ({
              ...historyToken,
              id:
                historyToken.id ||
                (globalThis.crypto?.randomUUID
                  ? globalThis.crypto.randomUUID()
                  : `${Date.now()}-${Math.random()}`),
            }));
            await cashuDb.ecashHistory.bulkPut(historyTokens);
          } else {
            localStorage.setItem(key, backup[key]);
          }
        }
        notifySuccess("Backup restored");
        window.location.reload();
      }
    },
    /**
     * hashu.me: Restore from file. Brings back only `parts` of `backup`,
     * never its vouchers (see src/js/backup-restore.ts). Returns what was
     * added; reloads the page when settings were written.
     */
    restoreParts: async function (
      backup: ParsedBackup,
      parts: BackupPart[]
    ): Promise<{ history: number; shares: number; settings: number }> {
      const out = { history: 0, shares: 0, settings: 0 };
      const sharesFile =
        backup.kind === "shares" ? backup.data : walletShares(backup.data);
      if (sharesFile && parts.includes("shares")) {
        const shares = useRedemptionSharesStore();
        for (const e of sharesEntries(sharesFile)) {
          out.shares += await shares.importJson(e);
        }
      }
      if (backup.kind === "shares") return out;
      if (parts.includes("history")) {
        const added = await restoreHistoryRows(
          backup.data,
          cashuDb,
          normalizeCashuQuoteAmounts
        );
        out.history = added.paymentHistory + added.ecashHistory;
        await usePaymentHistoryStore().refreshFromDexie();
        useWalletStore().syncPaymentHistoryCache();
        await useTokensStore().refreshEcashHistory();
      }
      if (parts.includes("settings")) {
        out.settings = restoreSettings(backup.data, localStorage).length;
      }
      return out;
    },
    /** Everything a wallet backup holds: localStorage, the Dexie tables
     * and (with `shares`) every share. */
    collectWalletState: async function (
      shares = true
    ): Promise<Record<string, string>> {
      const jsonToSave: any = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        // hashu.me: History's copy; the tables below hold the same rows.
        if (!k || k === COPY_KEY) {
          continue;
        }
        const v = localStorage.getItem(k);
        jsonToSave[k] = v;
      }
      // proofs table *magic*
      const proofs = await useProofsStore().getProofs();
      jsonToSave["cashu.dexie.db.proofs"] = JSONInt.stringify(proofs);
      jsonToSave["cashu.dexie.db.paymentHistory"] = stringifyBackupTable(
        await cashuDb.paymentHistory.toArray()
      );
      jsonToSave["cashu.dexie.db.mintQuotes"] = stringifyBackupTable(
        await cashuDb.mintQuotes.toArray()
      );
      jsonToSave["cashu.dexie.db.meltQuotes"] = stringifyBackupTable(
        await cashuDb.meltQuotes.toArray()
      );
      jsonToSave["cashu.dexie.db.ecashHistory"] = stringifyBackupTable(
        await cashuDb.ecashHistory.toArray()
      );
      // hashu.me: every share too, so one file brings redemptions back
      // whole. A backup without them beats no backup.
      if (shares)
        try {
          jsonToSave[SHARES_KEY] =
            await useRedemptionSharesStore().exportAllJson(false);
        } catch (e) {
          console.warn("Shares left out of backup", e);
        }

      return jsonToSave;
    },
    /**
     * hashu.me: the wallet as a backup file's text. Locked with the seed
     * (no seed, no vouchers inside) unless a password is given, which
     * puts everything in, the seed too.
     */
    sealWalletState: async function (password?: string): Promise<string> {
      const data = await this.collectWalletState();
      if (password) return sealBackup(data, { password });
      return sealBackup(data, { seed: useWalletStore().seed });
    },
    /**
     * Download a wallet backup. `plain` writes the old unencrypted file
     * (seed included); only the wallet's own safety copies use it.
     */
    exportWalletState: async function (
      opts: { password?: string; plain?: boolean } = {}
    ) {
      if (opts.plain) {
        const text = JSON.stringify(await this.collectWalletState());
        downloadText(`cashu_me_backup_${currentDateStr()}.json`, text);
      } else {
        downloadText(
          backupFileName(),
          await this.sealWalletState(opts.password)
        );
      }
      this.lastWalletBackup = Date.now();
      notifySuccess("Wallet backup exported");
    },
    checkLocalStorage: async function () {
      const needsCleanup = this.checkLocalStorageQuota();
      if (needsCleanup) {
        await this.cleanUpLocalStorage(true);
      } else {
        await this.cleanUpLocalStorageScheduler();
      }
    },
    checkLocalStorageQuota: function (): boolean {
      // determine if the user might have exceeded the local storage quota
      // store 10kb of data in local storage to check if it fails
      const localStorageSize = JSON.stringify(localStorage).length;
      console.log(`Local storage size: ${localStorageSize} bytes`);
      const data = new Array(10240).join("x");
      try {
        localStorage.setItem("cashu.test", data);
        localStorage.removeItem("cashu.test");
        return false;
      } catch (e) {
        console.log("Local storage quota exceeded");
        notifyError(
          "Local storage quota exceeded. Clean up your local storage."
        );
        return true;
      }
    },
    cleanUpLocalStorageScheduler: async function () {
      const cleanUpInterval = 1000 * 60 * 60 * 24 * 7; // 7 day
      const lastCleanUp = this.lastLocalStorageCleanUp;
      if (
        !lastCleanUp ||
        isNaN(new Date(lastCleanUp).getTime()) ||
        new Date().getTime() - new Date(lastCleanUp).getTime() > cleanUpInterval
      ) {
        console.log(`Last clean up: ${lastCleanUp}, cleaning up local storage`);
        await this.cleanUpLocalStorage();
      }
    },
    cleanUpLocalStorage: async function (verbose = false) {
      const walletStore = useWalletStore();
      const tokenStore = useTokensStore();
      const localStorageSizeBefore = JSON.stringify(localStorage).length;

      // delete cashu.spentProofs from local storage
      localStorage.removeItem("cashu.spentProofs");

      // from all paid invoices in this.invoiceHistory, delete the oldest so that only max 100 remain
      const max_history = 200;
      await usePaymentHistoryStore().deleteOldPaidPayments(max_history);
      walletStore.syncPaymentHistoryCache?.();

      // walk through the oldest paid tokenStore.historyTokens and delete the token
      await tokenStore.redactOldPaidTokens(max_history);

      const localStorageSizeAfter = JSON.stringify(localStorage).length;
      const localStorageSizeDiff =
        localStorageSizeBefore - localStorageSizeAfter;
      console.log(`Cleaned up ${localStorageSizeDiff} bytes of local storage`);
      if (localStorageSizeDiff > 0 && verbose) {
        notifySuccess(`Cleaned up ${localStorageSizeDiff} bytes`);
      }
      this.lastLocalStorageCleanUp = new Date();
    },
  },
  getters: {
    canPasteFromClipboard() {
      return (
        window.isSecureContext &&
        navigator.clipboard &&
        navigator.clipboard.readText
      );
    },
  },
});
