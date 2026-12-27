// hashu.me: whether the browser keeps the wallet's storage, and whether it
// has cleared the wallet's database (see src/js/storage-health.ts).
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { cashuDb } from "src/stores/dexie";
import {
  detectLostDatabase,
  LOST_AT_KEY,
  LOST_PERSISTED_KEY,
  LOST_SINCE_KEY,
  storagePersisted,
} from "src/js/storage-health";
import { requestPersistentStorage } from "src/js/persist-storage";

export const useStorageHealthStore = defineStore("storageHealth", {
  state: () => ({
    /** true: kept; false: the browser may clear it; null: unknown. */
    persisted: null as boolean | null,
    /** When the database was last found cleared (ms), 0 = never. */
    lostAt: useLocalStorage<number>(LOST_AT_KEY, 0),
    /** The lostAt the user closed the warning for. */
    lostSeen: useLocalStorage<number>("hashu.storage.lostSeen", 0),
    /** The last start before the loss that found data (ms), 0 = unknown. */
    lostSince: useLocalStorage<number>(LOST_SINCE_KEY, 0),
    /** Whether storage was protected then: "1", "0" or "" (unknown). */
    lostPersisted: useLocalStorage<string>(LOST_PERSISTED_KEY, ""),
    /** History rows the wallet's own copy brought back, and for which
     * lostAt (0 = none). */
    restoredRows: useLocalStorage<number>("hashu.storage.restoredRows", 0),
    restoredFor: useLocalStorage<number>("hashu.storage.restoredFor", 0),
  }),
  getters: {
    showLostWarning(): boolean {
      return this.lostAt > 0 && this.lostSeen !== this.lostAt;
    },
    /** History came back from the copy after the last loss. */
    historyRestored(): boolean {
      return (
        this.lostAt > 0 &&
        this.restoredFor === this.lostAt &&
        this.restoredRows > 0
      );
    },
  },
  actions: {
    async refreshPersisted() {
      this.persisted = await storagePersisted();
    },
    /** Asks the browser again to keep storage. */
    async requestPersist() {
      await requestPersistentStorage();
      await this.refreshPersisted();
    },
    /** Run at start, before anything rebuilds history. Returns when the
     * database was found cleared at this start, else null. */
    async checkDatabase(): Promise<number | null> {
      const [proofs, paymentHistory, ecashHistory, persisted] =
        await Promise.all([
          cashuDb.proofs.count(),
          cashuDb.paymentHistory.count(),
          cashuDb.ecashHistory.count(),
          storagePersisted(),
        ]);
      this.persisted = persisted;
      const at = detectLostDatabase(
        { proofs, paymentHistory, ecashHistory },
        localStorage,
        Date.now(),
        persisted
      );
      if (at !== null) {
        this.lostSince = Number(localStorage.getItem(LOST_SINCE_KEY)) || 0;
        this.lostPersisted = localStorage.getItem(LOST_PERSISTED_KEY) ?? "";
        this.lostAt = at;
      }
      return at;
    },
    /** `rows` History rows came back from the wallet's copy. */
    noteRestored(rows: number) {
      if (rows <= 0) return;
      this.restoredRows = rows;
      this.restoredFor = this.lostAt;
    },
    dismissLostWarning() {
      this.lostSeen = this.lostAt;
    },
  },
});
