// hashu.me: keeps History's second copy (src/js/history-copy.ts) in step
// with the database, and puts it back when the wallet starts with an empty
// History.
import { defineStore } from "pinia";
import { liveQuery } from "dexie";
import { cashuDb } from "src/stores/dexie";
import { stringifyBackupTable } from "src/stores/storage";
import { restoreHistoryRows, TABLE_KEYS } from "src/js/backup-restore";
import { normalizeCashuQuoteAmounts } from "src/js/cashu-amount";
import { COPY_KEY, decodeCopy, encodeCopy } from "src/js/history-copy";
import { noteWriteFailure } from "src/js/storage-full";

/** Wait after a History change before copying. */
export const COPY_DEBOUNCE_MS = 2_000;

let timer: ReturnType<typeof setTimeout> | null = null;
let watch: { unsubscribe(): void } | null = null;

async function historyCount(): Promise<number> {
  const [p, e] = await Promise.all([
    cashuDb.paymentHistory.count(),
    cashuDb.ecashHistory.count(),
  ]);
  return p + e;
}

export const useHistoryCopyStore = defineStore("historyCopy", {
  state: () => ({
    /** The copy couldn't be written (e.g. localStorage is full). */
    error: "",
  }),
  actions: {
    /** Copies History now. An empty History never replaces a copy. */
    async save(): Promise<boolean> {
      try {
        if ((await historyCount()) === 0) return false;
        const tables: Record<string, string> = {};
        for (const [name, key] of Object.entries(TABLE_KEYS)) {
          tables[key] = stringifyBackupTable(
            await (cashuDb as any)[name].toArray()
          );
        }
        localStorage.setItem(COPY_KEY, await encodeCopy(tables));
        this.error = "";
        return true;
      } catch (e: any) {
        // Keep the older copy: better than none.
        this.error = String(e?.message ?? e);
        noteWriteFailure(e);
        console.warn("history copy", e);
        return false;
      }
    },
    /**
     * At start, before anything adds rows: when History is empty, adds the
     * copy's rows back. Returns how many History rows came back.
     */
    async restoreIfEmpty(): Promise<number> {
      if ((await historyCount()) > 0) return 0;
      const data = await decodeCopy(localStorage.getItem(COPY_KEY));
      if (!data) return 0;
      const added = await restoreHistoryRows(
        data,
        cashuDb,
        normalizeCashuQuoteAmounts
      );
      return added.paymentHistory + added.ecashHistory;
    },
    /** Copy after History changes while the wallet is open. */
    start() {
      if (watch) return;
      watch = liveQuery(async () => [
        await cashuDb.paymentHistory.toArray(),
        await cashuDb.ecashHistory.toArray(),
        await cashuDb.mintQuotes.count(),
        await cashuDb.meltQuotes.count(),
      ]).subscribe({
        next: () => this.schedule(),
        error: (e: unknown) => console.warn("history copy watch", e),
      });
    },
    schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        this.save();
      }, COPY_DEBOUNCE_MS);
    },
    stop() {
      watch?.unsubscribe();
      watch = null;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  },
});
