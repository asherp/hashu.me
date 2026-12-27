// hashu.me: keeps History's second copy (src/js/history-copy.ts) in step
// with the database, and puts it back when the wallet starts with an empty
// History.
import { defineStore } from "pinia";
import { liveQuery } from "dexie";
import { cashuDb } from "src/stores/dexie";
import { stringifyBackupTable } from "src/stores/storage";
import { restoreHistoryRows, TABLE_KEYS } from "src/js/backup-restore";
import { normalizeCashuQuoteAmounts } from "src/js/cashu-amount";
import {
  COPY_BUDGET,
  COPY_KEY,
  decodeCopy,
  encodeWithin,
  SHARES_COPY_KEY,
} from "src/js/history-copy";
import { sharesDb } from "src/stores/redemptionShares";
import { headerHashValue } from "src/js/share-proofs";
import { hexToBytes } from "@noble/hashes/utils";
import { noteWriteFailure } from "src/js/storage-full";

/** Wait after a History change before copying. */
export const COPY_DEBOUNCE_MS = 2_000;

let timer: ReturnType<typeof setTimeout> | null = null;
let watch: { unsubscribe(): void } | null = null;

/** Every held share that proves work, luckiest (lowest hash) first. */
export async function luckiestShares(): Promise<any[]> {
  const ranked: { row: any; hash: bigint }[] = [];
  for (const row of await sharesDb.shares.toArray()) {
    if (row.bad || !/^[0-9a-fA-F]{160}$/.test(row.header ?? "")) continue;
    ranked.push({ row, hash: headerHashValue(hexToBytes(row.header)) });
  }
  ranked.sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));
  return ranked.map((r) => r.row);
}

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
    /** Share of History rows the copy holds (1 = all; less when full). */
    kept: 1,
    /** Mined shares the copy holds, luckiest first. */
    shares: 0,
  }),
  actions: {
    /** Copies History now. An empty History never replaces a copy. */
    async save(): Promise<boolean> {
      try {
        if ((await historyCount()) === 0) return false;
        const rows: Record<string, any[]> = {};
        for (const [name, key] of Object.entries(TABLE_KEYS)) {
          rows[key] = await (cashuDb as any)[name].toArray();
        }
        const { text, kept, shares } = await encodeWithin(
          rows,
          stringifyBackupTable,
          COPY_BUDGET,
          await luckiestShares()
        );
        if (!text) {
          this.error = "too_big";
          return false;
        }
        localStorage.setItem(COPY_KEY, text);
        this.kept = kept;
        this.shares = shares;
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
      // The luckiest shares, where the shares database lost them too. The
      // full set comes back from the mine when the redemption syncs.
      try {
        const lucky = JSON.parse(data[SHARES_COPY_KEY] ?? "[]");
        if (Array.isArray(lucky) && lucky.length) {
          const have = await sharesDb.shares.bulkGet(
            lucky.map((s: any) => [s.key, s.seq])
          );
          const missing = lucky.filter((_s: any, i: number) => !have[i]);
          if (missing.length) await sharesDb.shares.bulkPut(missing);
        }
      } catch (e) {
        console.warn("history copy shares", e);
      }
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
