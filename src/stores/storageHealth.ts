// hashu.me: whether the browser keeps the wallet's storage, and whether it
// has cleared the wallet's database (see src/js/storage-health.ts).
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { cashuDb } from "src/stores/dexie";
import {
  detectLostDatabase,
  LOST_AT_KEY,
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
  }),
  getters: {
    showLostWarning(): boolean {
      return this.lostAt > 0 && this.lostSeen !== this.lostAt;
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
    /** Run at start, before anything rebuilds history. */
    async checkDatabase() {
      const [proofs, paymentHistory, ecashHistory] = await Promise.all([
        cashuDb.proofs.count(),
        cashuDb.paymentHistory.count(),
        cashuDb.ecashHistory.count(),
      ]);
      const at = detectLostDatabase(
        { proofs, paymentHistory, ecashHistory },
        localStorage
      );
      if (at !== null) this.lostAt = at;
    },
    dismissLostWarning() {
      this.lostSeen = this.lostAt;
    },
  },
});
