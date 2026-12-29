import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import {
  type AutoPoolCard,
  type PoolChoice,
  type HashpoolStratum,
  type PoolAccount,
  type PoolSent,
  type PoolStats,
  MIN_REFRESH_MS,
  PoolApiError,
  accountPoolChoice,
  autoPoolCards,
  fetchPoolStats,
  poolChoiceFor,
  sentToAccount,
  tihSentByPool,
  validatePoolAccount,
  withCustomPools,
  withHashpoolCards,
  poolHost,
  pastWorkers,
  hiddenWorkerKey,
  workerUses,
  withAddedWorkers,
  workerNameError,
  poolDisplayName,
  type WorkerUse,
  cardWorkerAt,
  addedPassword,
} from "src/js/pool-accounts";
import {
  type OrderCard,
  applyCardOrder,
  cardRank,
  sortCards,
} from "src/js/pool-order";
import {
  isStratumUrl,
  redemptionEntries,
  resolvePoolUrl,
} from "src/js/hashu-redeem";
import { isHashpoolMintInfo } from "src/js/hashpool";
import { hashpoolPoolId } from "src/js/hashpool-miner";
import { useWalletStore } from "./wallet";
import { useMintsStore } from "./mints";
import { useSettingsStore } from "./settings";
import { useHashpoolMinerStore } from "./hashpoolMiner";

/** A card under Pools: one the user added, or one the wallet added. */
export type PoolListCard = OrderCard & {
  account?: PoolAccount;
  auto?: AutoPoolCard;
};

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
/**
 * A Hashpool card nothing was sent to yet stands for the main pool when
 * that is its mine (the default on a new wallet), so it ranks as Primary.
 */
function hashpoolMainChoice(
  c: AutoPoolCard,
  s: { hashuPoolId: string; hashuPoolUrl: string; hashuWorkerName: string }
): PoolChoice | null {
  if (!c.mintUrl || s.hashuPoolId !== hashpoolPoolId(c.mintUrl)) return null;
  const workerName = (s.hashuWorkerName ?? "").trim();
  if (!workerName) return null;
  return { poolId: s.hashuPoolId, poolUrl: s.hashuPoolUrl ?? "", workerName };
}

export const usePoolAccountsStore = defineStore("poolAccounts", {
  state: () => ({
    accounts: useLocalStorage<PoolAccount[]>("hashu.poolAccounts", []),
    /** Keys of auto pool cards the user hid (see autoPoolCards). */
    hiddenAuto: useLocalStorage<string[]>("hashu.poolAccountsHidden", []),
    /** Worker names the user removed from a pool's worker suggestions
     * (hiddenWorkerKey). History and pool cards keep them. */
    hiddenWorkers: useLocalStorage<string[]>("hashu.hiddenWorkers", []),
    /** Workers the user added on a pool card, newest first. They lead
     * the pool's worker suggestions; removing one hides it as well. */
    addedWorkers: useLocalStorage<WorkerUse[]>("hashu.addedWorkers", []),
    /** Stratum URLs of pools the user added by hand (Add pool > Custom). */
    customPools: useLocalStorage<string[]>("hashu.customPools", []),
    /** Card keys in the order the user last moved them to (see
     * src/js/pool-order.ts); the settings decide the top cards. */
    cardOrder: useLocalStorage<string[]>("hashu.poolCardOrder", []),
    byId: {} as Record<string, Entry>,
    /** The pool card the user tapped last (open, outlined); kept only
     * while the app runs. Selecting doesn't change where redemptions go. */
    selectedCard: "",
  }),
  getters: {
    /** TiH the wallet's redemptions sent, per pool and worker. */
    sentRows(): PoolSent[] {
      return tihSentByPool(
        redemptionEntries((useWalletStore().invoiceHistory as any[]) ?? [])
      );
    },
    /** The rows pool cards show: what was sent, and the workers the
     * user added on the cards (0 TiH until something is sent). */
    cardRows(): PoolSent[] {
      return withAddedWorkers(this.sentRows, this.addedWorkers);
    },
    /** Worker names used at a pool's host (redemptions and
     * pool cards), most recent first: the worker field's suggestions. */
    workersAt(): (poolUrl: string) => string[] {
      const uses = workerUses(
        redemptionEntries((useWalletStore().invoiceHistory as any[]) ?? []),
        this.accounts,
        this.addedWorkers
      );
      const hashpools = this.hashpoolStratums;
      const hidden = this.hiddenWorkers;
      return (poolUrl: string) => pastWorkers(poolUrl, uses, hashpools, hidden);
    },
    /** The wallet's Hashpool mines and their stratum hosts. */
    hashpoolStratums(): HashpoolStratum[] {
      const miner = useHashpoolMinerStore();
      return (useMintsStore().mints as any[])
        .filter((m) => isHashpoolMintInfo(m?.info))
        .map((m) => {
          const s = miner.minerSettings(m.url);
          return { mintUrl: m.url, host: s.stratumHost, port: s.stratumPort };
        });
    },
    /** The display name of a redemption's pool (see poolDisplayName). */
    poolNameOf(): (poolUrl: string, workerName?: string) => string {
      const hashpools = this.hashpoolStratums;
      return (poolUrl, workerName = "") =>
        poolDisplayName(poolUrl, workerName, hashpools);
    },
    /** Cards the wallet adds by itself: pools its redemptions sent to,
     * and each Hashpool mine's stratum. */
    autoCards(): AutoPoolCard[] {
      return withCustomPools(
        withHashpoolCards(
          autoPoolCards(this.cardRows, this.accounts, this.hiddenAuto),
          this.hashpoolStratums,
          this.hiddenAuto
        ),
        this.customPools,
        this.hiddenAuto
      );
    },
    cards(): PoolListCard[] {
      const accounts: PoolListCard[] = this.accounts.map((a) => {
        const username = this.byId[a.id]?.stats?.username;
        const sent = sentToAccount(this.cardRows, a, username);
        const top = sent[0];
        return {
          key: `account:${a.id}`,
          account: a,
          workers: sent,
          choice: top
            ? poolChoiceFor(top.poolUrl, top.workerName, this.hashpoolStratums)
            : accountPoolChoice(a, username),
        };
      });
      const settings = useSettingsStore();
      const autos: PoolListCard[] = this.autoCards.map((c) => ({
        key: `auto:${c.key}`,
        auto: c,
        workers: c.sent,
        choice: c.sent.length
          ? poolChoiceFor(
              c.sent[0].poolUrl,
              c.sent[0].workerName,
              this.hashpoolStratums
            )
          : hashpoolMainChoice(c, settings),
      }));
      return [...accounts, ...autos];
    },
    /** The cards in their order: primary pool first, then its backups. */
    orderedCards(): PoolListCard[] {
      return sortCards(this.cards, useSettingsStore() as any, this.cardOrder);
    },
    /** The worker a pool's card shows ("" without one): the
     * Redeem to pool worker default. */
    cardWorkerAt(): (poolUrl: string) => string {
      const cards = this.orderedCards;
      return (poolUrl: string) => cardWorkerAt(cards, poolUrl);
    },
    /** The card the balance shows: the one tapped last, else the top one. */
    shownCard(): PoolListCard | undefined {
      const list = this.orderedCards;
      return list.find((c) => c.key === this.selectedCard) ?? list[0];
    },
  },
  actions: {
    /**
     * Before a new redemption: the pool settings follow the cards. An
     * empty main worker takes its card's, and the backups are the cards
     * after the main one, in order (typed-in backups no card shows stay
     * after them). Nothing moves when the main pool has no card on top.
     */
    followCards() {
      const s = useSettingsStore() as any;
      const url = resolvePoolUrl(s.hashuPoolId, s.hashuPoolUrl ?? "");
      if (!(s.hashuWorkerName ?? "").trim()) {
        const worker = this.cardWorkerAt(url);
        if (!worker) return;
        s.hashuWorkerName = worker;
        const own = addedPassword(this.addedWorkers, url, worker);
        if (own) s.hashuWorkerPassword = own;
      }
      const cards = this.orderedCards;
      if (!cards.length || cardRank(cards[0], s) !== 0) return;
      applyCardOrder(cards, s, this.addedWorkers);
    },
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
    /** Adds a worker to a pool's list (Add pool, or a card's Add worker):
     * it shows on the card and leads the worker suggestions for that
     * pool. A password goes with it to the primary or backup slot that
     * picks it. Returns an error key, or "" when added. */
    addWorker(poolUrl: string, workerName: string, password?: string): string {
      const name = (workerName ?? "").trim();
      const err = workerNameError(name);
      if (err) return err;
      if (!poolHost(poolUrl)) return "pool";
      const key = hiddenWorkerKey(poolUrl, name);
      // No password given keeps the one it was added with before.
      const pw =
        password !== undefined
          ? password
          : this.addedWorkers.find(
              (w) => hiddenWorkerKey(w.poolUrl, w.workerName) === key
            )?.password ?? "";
      this.addedWorkers = [
        { poolUrl, workerName: name, ...(pw ? { password: pw } : {}) },
        ...this.addedWorkers.filter(
          (w) => hiddenWorkerKey(w.poolUrl, w.workerName) !== key
        ),
      ];
      this.unhideWorker(poolUrl, name);
      return "";
    },
    /** Removes a worker from its pool card and from the pool's worker
     * suggestions. Its redemptions and the TiH they sent stay. */
    removeWorker(poolUrl: string, workerName: string) {
      const key = hiddenWorkerKey(poolUrl, workerName);
      this.addedWorkers = this.addedWorkers.filter(
        (w) => hiddenWorkerKey(w.poolUrl, w.workerName) !== key
      );
      this.hideWorker(poolUrl, workerName);
    },
    /** Hides an auto pool card; it stays hidden. */
    /** Removes a worker name from a pool's worker suggestions, for good
     * (a mistyped name, say). The redemptions that used it stay. */
    hideWorker(poolUrl: string, workerName: string) {
      const key = hiddenWorkerKey(poolUrl, workerName);
      if (!poolHost(poolUrl) || this.hiddenWorkers.includes(key)) return;
      this.hiddenWorkers = [...this.hiddenWorkers, key];
    },
    /** Puts a removed worker name back on a pool's list: the user typed
     * it in again, so it was wanted after all. */
    unhideWorker(poolUrl: string, workerName: string) {
      const key = hiddenWorkerKey(poolUrl, workerName);
      if (this.hiddenWorkers.includes(key)) {
        this.hiddenWorkers = this.hiddenWorkers.filter((k) => k !== key);
      }
    },
    hideAuto(key: string) {
      if (!this.hiddenAuto.includes(key)) {
        this.hiddenAuto = [...this.hiddenAuto, key];
      }
    },
    /** Adds a card for any pool by its stratum URL; a hidden card for
     * that pool shows again. */
    addCustomPool(poolUrl: string): "invalid" | "ok" {
      const url = poolUrl.trim();
      if (!isStratumUrl(url)) return "invalid";
      const host = poolHost(url);
      if (!this.customPools.some((u) => poolHost(u) === host)) {
        this.customPools = [...this.customPools, url];
      }
      this.unhideAuto(`host:${host}`);
      return "ok";
    },
    /** Shows a hidden auto pool card again. */
    unhideAuto(key: string) {
      if (this.hiddenAuto.includes(key)) {
        this.hiddenAuto = this.hiddenAuto.filter((k) => k !== key);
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
