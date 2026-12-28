// hashu.me: after the browser cleared the wallet's database, bring the
// hashes back from the seed on their own, as Restore hashes would, for
// every mine the wallet knows (the mine list lives in localStorage and
// survives). Runs in the background; if a mine can't be reached, it tries
// again at the next start.
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { useWalletStore } from "src/stores/wallet";
import { useMintsStore } from "src/stores/mints";
import { useRestoreStore } from "src/stores/restore";

export const useAutoRestoreStore = defineStore("autoRestore", {
  state: () => ({
    /** The loss (lostAt) still to restore for, 0 = nothing to do. */
    pendingFor: useLocalStorage<number>("hashu.storage.autoRestoreFor", 0),
    /** The loss whose hashes all came back (lostAt), 0 = none. */
    doneFor: useLocalStorage<number>("hashu.storage.autoRestoreDone", 0),
    running: false,
  }),
  actions: {
    /** The database was found cleared at `at`: restore at the next run. */
    queue(at: number) {
      if (at > 0) this.pendingFor = at;
    },
    /** Restores every known mine from the seed. True when all went. */
    async run(): Promise<boolean> {
      if (!this.pendingFor || this.running) return false;
      const mnemonic = useWalletStore().mnemonic;
      const mints = useMintsStore();
      if (!mnemonic || !mints.mints.length) return false;
      const restore = useRestoreStore();
      const otherSeed = restore.mnemonicToRestore;
      const active = mints.activeMintUrl;
      this.running = true;
      let ok = true;
      try {
        restore.mnemonicToRestore = mnemonic;
        for (const m of [...mints.mints]) {
          try {
            await restore._restoreMint(m.url);
          } catch (e) {
            ok = false;
            console.warn("auto restore", m.url, e);
          }
        }
      } finally {
        restore.mnemonicToRestore = otherSeed;
        if (active && mints.activeMintUrl !== active) {
          await mints.activateMintUrl(active).catch(() => undefined);
        }
        this.running = false;
      }
      if (ok) {
        this.doneFor = this.pendingFor;
        this.pendingFor = 0;
      }
      return ok;
    },
  },
});
