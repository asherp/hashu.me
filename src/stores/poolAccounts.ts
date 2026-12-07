import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import {
  type PoolAccount,
  type PoolStats,
  MIN_REFRESH_MS,
  PoolApiError,
  fetchPoolStats,
  validatePoolAccount,
} from "src/js/pool-accounts";

type Entry = {
  stats?: PoolStats;
  fetchedAt?: number;
  loading?: boolean;
  /** "network" | "auth" | "http" | "format" from the last failed fetch. */
  error?: string;
};

function newId(): string {
  return `pa_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

/**
 * hashu.me: the pool accounts shown as pool cards under Accounts > Pools
 * (see src/js/pool-accounts.ts). The accounts persist; their stats are
 * fetched while the tab is open and kept only in memory.
 */
export const usePoolAccountsStore = defineStore("poolAccounts", {
  state: () => ({
    accounts: useLocalStorage<PoolAccount[]>("hashu.poolAccounts", []),
    /** Keys of auto pool cards the user hid (see autoPoolCards). */
    hiddenAuto: useLocalStorage<string[]>("hashu.poolAccountsHidden", []),
    /** Card keys in the order the user last dragged them to (see
     * src/js/pool-order.ts); the settings decide the top cards. */
    cardOrder: useLocalStorage<string[]>("hashu.poolCardOrder", []),
    byId: {} as Record<string, Entry>,
    /** The pool card the user tapped last (open, outlined); kept only
     * while the app runs. Selecting doesn't change where redemptions go. */
    selectedCard: "",
  }),
  actions: {
    /** Adds an account, or returns an error key and adds nothing. */
    add(a: Omit<PoolAccount, "id">): string | PoolAccount {
      const account: PoolAccount = {
        id: newId(),
        provider: a.provider,
        ...(a.address ? { address: a.address.trim() } : {}),
        ...(a.token ? { token: a.token.trim() } : {}),
        ...(a.worker?.trim() ? { worker: a.worker.trim() } : {}),
      };
      const err = validatePoolAccount(account);
      if (err) return err;
      const dup = this.accounts.some(
        (x) =>
          x.provider === account.provider &&
          (account.address
            ? x.address === account.address
            : x.token === account.token)
      );
      if (dup) return "duplicate";
      this.accounts = [...this.accounts, account];
      return account;
    },
    /** Hides an auto pool card; it stays hidden. */
    hideAuto(key: string) {
      if (!this.hiddenAuto.includes(key)) {
        this.hiddenAuto = [...this.hiddenAuto, key];
      }
    },
    remove(id: string) {
      this.accounts = this.accounts.filter((a) => a.id !== id);
      const rest = { ...this.byId };
      delete rest[id];
      this.byId = rest;
    },
    /**
     * Fetches one account's stats, at most once per the pool's interval.
     * `since` (unix seconds, the wallet's first redemption to the
     * account) also asks OCEAN what it credited and paid since then.
     */
    async refresh(id: string, force = false, since?: number): Promise<void> {
      const account = this.accounts.find((a) => a.id === id);
      if (!account) return;
      const have = this.byId[id] ?? {};
      if (have.loading) return;
      if (
        !force &&
        have.fetchedAt &&
        Date.now() - have.fetchedAt < MIN_REFRESH_MS[account.provider]
      ) {
        return;
      }
      this.byId = { ...this.byId, [id]: { ...have, loading: true } };
      try {
        const stats = await fetchPoolStats(account, fetch, since);
        this.byId = {
          ...this.byId,
          [id]: { stats, fetchedAt: Date.now(), loading: false },
        };
      } catch (e: any) {
        this.byId = {
          ...this.byId,
          [id]: {
            ...have,
            fetchedAt: Date.now(),
            loading: false,
            error: e instanceof PoolApiError ? e.code : "network",
          },
        };
      }
    },
    async refreshAll(
      force = false,
      sinceFor?: (a: PoolAccount) => number | undefined
    ): Promise<void> {
      await Promise.all(
        this.accounts.map((a) => this.refresh(a.id, force, sinceFor?.(a)))
      );
    },
  },
});
