import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import {
  Amount,
  OutputData,
  type MintKeys,
  type SerializedBlindedSignature,
  type Wallet,
  MeltQuoteState,
} from "@cashu/cashu-ts";
import { useMintsStore, type WalletProof } from "./mints";
import { useProofsStore } from "./proofs";
import { useTokensStore } from "./tokens";
import { useSettingsStore } from "./settings";

// proofs.ts imports this store, and wallet.ts pulls in modules that call
// useProofsStore() at load time, so load the wallet store lazily.
async function walletStore() {
  const { useWalletStore } = await import("./wallet");
  return useWalletStore();
}
import { UNIT_TIH } from "src/js/hashu";
import { minesTaking, sameMint } from "src/js/ehash-swap";
import {
  CLAIM_METHOD,
  EPOCH_METHOD,
  type HashuEpochIndex,
  canClaim,
  canConvert,
  claimAmount,
  claimRequest,
  convertRequest,
  hostOf,
  sealedEpoch,
  epochBalances,
  epochStatus,
  fetchEpochIndex,
  lockedKeysetIds,
  endedKeysetIds,
  withBuyableRows,
  type EpochBalanceRow,
} from "src/js/hashu-epochs";

/** How long a fetched epoch index is trusted before refetching. */
const INDEX_MAX_AGE_MS = 10 * 60 * 1000;

type StoredIndex = { index: HashuEpochIndex; fetchedAt: number };

/** A future-epoch Lightning quote this wallet asked for. */
export type FutureEpochQuote = {
  mint: string;
  epoch: number;
  keysetId: string;
  amount: number;
};

/**
 * A conversion melted but not yet signed. Kept until the signatures are
 * back, so a reload or a dropped connection can finish it: the mint
 * answers the same outputs with the same signatures.
 */
export type PendingConversion = {
  mint: string;
  quote: string;
  amount: number;
  /** Set once the mint says where the vouchers went. */
  epoch?: number;
  keysetId?: string;
  /** First deterministic counter used for the outputs. */
  counter?: number;
};

function popcount(n: number): number {
  let c = 0;
  let x = BigInt(Math.floor(n));
  while (x > 0n) {
    c += Number(x & 1n);
    x >>= 1n;
  }
  return c;
}

function randomNonce(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Blinded messages as the mint's JSON wants them (amounts as numbers). */
function wireOutputs(outputs: OutputData[]) {
  return outputs.map((o) => ({
    ...o.blindedMessage,
    amount: Amount.from(o.blindedMessage.amount as any).toNumber(),
  }));
}

/**
 * A claim on an expired epoch melted but not yet received. Kept until the
 * tokens are in the wallet: the mine hands the same tokens over again.
 */
export type PendingClaim = {
  mint: string;
  quote: string;
  epoch: number;
  amount: number;
};

/**
 * Ehash claimed to refresh an expired epoch, still to be swapped back for
 * TiH at the mine it came from. Kept until the swap goes through, so a
 * refused or interrupted swap is retried and Auto-convert leaves it be.
 */
export type PendingRefresh = {
  mine: string;
  pool: string;
  unit: string;
  ehash: number;
  epoch: number;
};

function base(url: string): string {
  return url.replace(/\/+$/, "");
}

async function postJson(url: string, body: unknown): Promise<any> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    throw new Error(data?.detail || `${res.status} ${res.statusText}`);
  }
  return data;
}

/** What one automatic run did to an expired epoch. */
export type AutoClaimResult =
  | {
      mint: string;
      epoch: number;
      kind: "claim";
      ehash: Record<string, number>;
    }
  | {
      mint: string;
      epoch: number;
      kind: "convert";
      amount: number;
      to: number;
      /** The current epoch then (`to` is later when it was sold out). */
      current?: number;
    };

/** How often auto-claim may look at one mine (unless forced). */
export const AUTO_CLAIM_MS = 10 * 60 * 1000;

export const useEpochsStore = defineStore("hashuEpochs", {
  state: () => ({
    indexes: useLocalStorage<Record<string, StoredIndex>>(
      "hashu.epochs.indexes",
      {}
    ),
    futureQuotes: useLocalStorage<Record<string, FutureEpochQuote>>(
      "hashu.epochs.futureQuotes",
      {}
    ),
    pendingConversions: useLocalStorage<PendingConversion[]>(
      "hashu.epochs.pendingConversions",
      []
    ),
    pendingClaims: useLocalStorage<PendingClaim[]>(
      "hashu.epochs.pendingClaims",
      []
    ),
    pendingRefreshes: useLocalStorage<PendingRefresh[]>(
      "hashu.epochs.pendingRefreshes",
      []
    ),
    /**
     * The future epoch picked on a mine's card: the wallet's balance, Send
     * and Receive (buy) then work in that epoch. Not kept across reloads.
     */
    selection: null as { mintUrl: string; epoch: number } | null,
    /** The selected epoch's Send dialog. */
    showSendDialog: false,
    /** Bumped every minute so time-based states (future -> current) update. */
    clock: Date.now(),
    showEpochsDialog: false,
    /** Last auto-claim run per mine (ms), to space runs out. */
    lastAutoClaim: {} as Record<string, number>,
    /**
     * Expired epochs (`<mint>#<epoch>`) whose automatic claim or conversion
     * failed: their buttons show again while auto-claim is on.
     */
    autoClaimFailed: [] as string[],
  }),
  getters: {
    index:
      (state) =>
      (mintUrl: string): HashuEpochIndex | undefined =>
        state.indexes[mintUrl]?.index,
    /** Keyset ids, across mints, whose vouchers can't be spent yet. */
    lockedIds(state): Set<string> {
      const now = state.clock / 1000;
      const ids = new Set<string>();
      for (const { index } of Object.values(state.indexes)) {
        lockedKeysetIds(index, now).forEach((id) => ids.add(id));
      }
      return ids;
    },
    /** Keyset ids, across mints, whose epoch has ended. */
    endedIds(state): Set<string> {
      const now = state.clock / 1000;
      const ids = new Set<string>();
      for (const { index } of Object.values(state.indexes)) {
        endedKeysetIds(index, now).forEach((id) => ids.add(id));
      }
      return ids;
    },
  },
  actions: {
    tick() {
      this.clock = Date.now();
    },
    /**
     * Proofs that can be spent (redeemed, sent) now: not dated to a future
     * epoch, nor to an ended one (those are claimed or refreshed from the
     * mine card). Balances count only these.
     */
    spendable<T extends { id: string }>(proofs: T[]): T[] {
      const locked = this.lockedIds;
      const ended = this.endedIds;
      if (locked.size === 0 && ended.size === 0) return proofs;
      return proofs.filter((p) => !locked.has(p.id) && !ended.has(p.id));
    },
    isLocked(keysetId: string): boolean {
      return this.lockedIds.has(keysetId);
    },
    /**
     * The epoch rows a mine's card lists: what the wallet holds by epoch,
     * plus the future epochs the mine sells that it holds nothing in.
     */
    rows(mintUrl: string): EpochBalanceRow[] {
      const index = this.index(mintUrl);
      if (!index) return [];
      return withBuyableRows(index, this.balances(mintUrl), this.clock / 1000);
    },
    /**
     * The selected future epoch's row on `mintUrl`, or undefined: none
     * picked there, or it has started (its vouchers are spendable now).
     */
    selectedRow(mintUrl: string): EpochBalanceRow | undefined {
      const s = this.selection;
      if (!s || s.mintUrl !== mintUrl) return undefined;
      return this.rows(mintUrl).find(
        (r) => r.status === "future" && r.epoch === s.epoch
      );
    },
    /** Pick future epoch `epoch` of `mintUrl`, or go back to now (null). */
    select(mintUrl: string, epoch: number | null) {
      this.selection = epoch === null ? null : { mintUrl, epoch };
    },
    /** Fetch a mint's epoch index (skipped if fresh, unless forced). */
    async refresh(
      mintUrl: string,
      force = false
    ): Promise<HashuEpochIndex | undefined> {
      const stored = this.indexes[mintUrl];
      this.tick();
      if (
        !force &&
        stored &&
        Date.now() - stored.fetchedAt < INDEX_MAX_AGE_MS
      ) {
        return stored.index;
      }
      const index = await fetchEpochIndex(mintUrl);
      if (index) {
        this.indexes = {
          ...this.indexes,
          [mintUrl]: { index, fetchedAt: Date.now() },
        };
        await this.ensureKeys(mintUrl, index);
      } else if (stored && force) {
        // The mint turned epochs off (or is unreachable): keep the last
        // index so future-dated vouchers stay marked.
      }
      useProofsStore().updateActiveProofs();
      return index ?? stored?.index;
    },
    /** Make sure the wallet holds keys for every epoch keyset listed. */
    async ensureKeys(mintUrl: string, index: HashuEpochIndex) {
      const ids = index.epochs
        .map((e) => e.keyset_id)
        .filter((k): k is string => !!k);
      for (const id of ids) {
        try {
          await this.keysFor(mintUrl, id);
        } catch (e) {
          console.warn("epochs: no keys for keyset", id, e);
        }
      }
    },
    /** Public keys of keyset `id` (fetched and stored on first use). */
    async keysFor(mintUrl: string, id: string): Promise<MintKeys> {
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === mintUrl);
      if (!mint) throw new Error("mint not found");
      const have = mint.keys?.find((k) => k.id === id);
      if (have) return have;
      const res = await fetch(`${base(mintUrl)}/v1/keys/${id}`);
      if (!res.ok) throw new Error(`keys for ${id}: ${res.status}`);
      const keys: MintKeys = (await res.json()).keysets?.[0];
      if (!keys || keys.id !== id) throw new Error(`keys for ${id}: missing`);
      mint.keys = [...(mint.keys ?? []), keys];
      if (!mint.keysets.some((k) => k.id === id)) {
        mint.keysets = [
          ...mint.keysets,
          {
            id,
            unit: keys.unit,
            active: false,
            input_fee_ppk: 0,
          } as any,
        ];
      }
      return keys;
    },
    /** Balance rows by epoch for `mintUrl`'s TiH (empty without epochs). */
    balances(mintUrl: string) {
      const index = this.index(mintUrl);
      if (!index) return [];
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === mintUrl);
      if (!mint) return [];
      const proofs = useProofsStore().proofs.filter(
        (p) =>
          !p.reserved &&
          mint.keysets.some((k) => k.id === p.id && k.unit === UNIT_TIH)
      );
      return epochBalances(index, proofs, this.clock / 1000);
    },
    /**
     * Build deterministic outputs for `amount` on keyset `keys`, reserving
     * wallet counters so a restore from the seed finds them.
     */
    async outputsFor(keys: MintKeys, amount: number, counter?: number) {
      const wallet = await walletStore();
      const n = popcount(amount);
      let start = counter;
      if (start === undefined) {
        const range = await wallet
          .getOrCreateCounterSource()
          .reserve(keys.id, n);
        start = range.start;
        wallet.syncCounterToStorage(keys.id, start + n);
      }
      const outputs = OutputData.createDeterministicData(
        amount,
        wallet.seed,
        start,
        { id: keys.id, keys: keys.keys }
      );
      return { outputs, counter: start };
    },
    toProofs(
      outputs: OutputData[],
      sigs: SerializedBlindedSignature[],
      keys: MintKeys
    ) {
      if (sigs.length !== outputs.length) {
        throw new Error(
          `mint returned ${sigs.length} signatures for ${outputs.length} outputs`
        );
      }
      return outputs.map((o, i) =>
        o.toProof(sigs[i], { id: keys.id, keys: keys.keys })
      );
    },

    // ---- buying a future epoch ------------------------------------------

    /**
     * Ask for a Lightning quote for `amount` TiH of future epoch `epoch`.
     * Same answer as a NUT-04 bolt11 quote, plus the epoch and keyset.
     */
    async requestFutureQuote(mintUrl: string, epoch: number, amount: number) {
      const data = await postJson(
        `${base(mintUrl)}/v1/hashu/epochs/${epoch}/mint/quote/bolt11`,
        { amount, unit: UNIT_TIH }
      );
      this.futureQuotes = {
        ...this.futureQuotes,
        [data.quote]: {
          mint: mintUrl,
          epoch,
          keysetId: data.keyset_id,
          amount,
        },
      };
      await this.keysFor(mintUrl, data.keyset_id);
      return data;
    },
    futureQuote(quote: string): FutureEpochQuote | undefined {
      return this.futureQuotes[quote];
    },
    /** Issue a paid future-epoch quote with that epoch's keyset. */
    async mintFutureQuote(quote: string): Promise<WalletProof[] | any[]> {
      const q = this.futureQuotes[quote];
      if (!q) throw new Error("not a future-epoch quote");
      const keys = await this.keysFor(q.mint, q.keysetId);
      const { outputs } = await this.outputsFor(keys, q.amount);
      const data = await postJson(
        `${base(q.mint)}/v1/hashu/epochs/mint/${quote}`,
        { outputs: wireOutputs(outputs) }
      );
      const proofs = this.toProofs(outputs, data.signatures, keys);
      await useProofsStore().addProofs(proofs);
      const rest = { ...this.futureQuotes };
      delete rest[quote];
      this.futureQuotes = rest;
      await this.refresh(q.mint, true);
      return proofs;
    },

    // ---- converting expired vouchers ------------------------------------

    /**
     * Convert `proofs` (all of them) to the current epoch, or the next with
     * room ("auto"), or to epoch `target`. Returns where they went.
     */
    async convert(
      mintUrl: string,
      proofs: WalletProof[],
      target: "auto" | number = "auto"
    ): Promise<{ epoch: number; amount: number }> {
      const proofsStore = useProofsStore();
      const amount = proofsStore.sumProofs(proofs);
      if (amount <= 0) throw new Error("nothing to convert");
      const mintWallet: Wallet = await (
        await walletStore()
      ).mintWallet(mintUrl, UNIT_TIH, true);
      const request = convertRequest(target, amount, randomNonce());
      const raw = await mintWallet.createMeltQuote(EPOCH_METHOD, {
        request,
        unit: UNIT_TIH,
        method: EPOCH_METHOD,
      } as any);
      const quote = raw as any;
      await proofsStore.setReserved(proofs, true, quote.quote);
      let state: MeltQuoteState | string = MeltQuoteState.UNPAID;
      try {
        const preview = await mintWallet.prepareMelt(
          EPOCH_METHOD,
          {
            ...quote,
            amount: Amount.from(quote.amount),
            fee_reserve: Amount.from(quote.fee_reserve ?? 0),
          } as any,
          proofs as any,
          { keysetId: mintWallet.keysetId }
        );
        const res = await mintWallet.completeMelt(preview);
        state = res.quote.state;
      } catch (e) {
        // The mint may have taken the inputs anyway; ask.
        const latest: any = await mintWallet.mint.checkMeltQuote(
          EPOCH_METHOD,
          quote.quote
        );
        state = latest.state;
        if (state !== MeltQuoteState.PAID) {
          await proofsStore.setReserved(proofs, false);
          throw e;
        }
      }
      if (state !== MeltQuoteState.PAID) {
        await proofsStore.setReserved(proofs, false);
        throw new Error(`conversion not settled (${state})`);
      }
      // The inputs are spent: record the conversion before anything else
      // so it can be finished after a failure.
      this.pendingConversions = [
        ...this.pendingConversions,
        { mint: mintUrl, quote: quote.quote, amount },
      ];
      await proofsStore.removeProofs(proofs);
      return this.finishConversion(quote.quote);
    },
    /** Fetch the signatures for a melted conversion and store the vouchers. */
    async finishConversion(
      quote: string
    ): Promise<{ epoch: number; amount: number }> {
      const i = this.pendingConversions.findIndex((c) => c.quote === quote);
      if (i < 0) throw new Error("unknown conversion");
      const c = { ...this.pendingConversions[i] };
      if (c.epoch === undefined || !c.keysetId) {
        const res = await fetch(
          `${base(c.mint)}/v1/hashu/epochs/convert/${quote}`
        );
        if (!res.ok) throw new Error(`conversion ${quote}: ${res.status}`);
        const info = await res.json();
        c.epoch = info.epoch;
        c.keysetId = info.keyset_id;
      }
      const keys = await this.keysFor(c.mint, c.keysetId!);
      const { outputs, counter } = await this.outputsFor(
        keys,
        c.amount,
        c.counter
      );
      if (c.counter === undefined) {
        c.counter = counter;
        this.pendingConversions = this.pendingConversions.map((p) =>
          p.quote === quote ? c : p
        );
      }
      const data = await postJson(
        `${base(c.mint)}/v1/hashu/epochs/convert/${quote}`,
        { outputs: wireOutputs(outputs) }
      );
      const proofs = this.toProofs(outputs, data.signatures, keys);
      await useProofsStore().addProofs(proofs);
      this.pendingConversions = this.pendingConversions.filter(
        (p) => p.quote !== quote
      );
      await this.refresh(c.mint, true);
      return { epoch: c.epoch!, amount: c.amount };
    },
    /** Retry conversions a reload or a dropped connection left unsigned. */
    async resumePending() {
      for (const c of [...this.pendingConversions]) {
        try {
          await this.finishConversion(c.quote);
        } catch (e) {
          console.warn("epochs: conversion still unfinished", c.quote, e);
        }
      }
      for (const c of [...this.pendingClaims]) {
        try {
          await this.finishClaim(c.quote);
        } catch (e) {
          console.warn("epochs: claim still unfinished", c.quote, e);
        }
      }
    },

    // ---- claiming sealed epochs (hashu #228) ----------------------------

    /**
     * Claim the designated pool's pay for `proofs` (all of them, every one
     * from sealed epoch `epoch`): melt them with method `expired`, then
     * receive the pool's tokens. Returns the ehash received, by unit.
     *
     * A short pot (the pool never paid in full) pays full value until its
     * ehash runs out: when `proofs` are worth more than the ehash left, the
     * claim takes all of it and the rest comes back 1:1 as change in the
     * current epoch.
     */
    async claim(
      mintUrl: string,
      proofs: WalletProof[],
      epoch: number
    ): Promise<Record<string, number>> {
      const proofsStore = useProofsStore();
      const total = proofsStore.sumProofs(proofs);
      if (total <= 0) throw new Error("nothing to claim");
      const sealed = sealedEpoch(this.index(mintUrl), epoch)?.sealed;
      const amount = claimAmount(sealed, total);
      if (amount <= 0) throw new Error("the pool's ehash is used up: convert");
      const withChange = amount < total;
      const mintWallet: Wallet = await (
        await walletStore()
      ).mintWallet(mintUrl, UNIT_TIH, true);
      const request = claimRequest(epoch, amount, randomNonce());
      const quote: any = await mintWallet.createMeltQuote(CLAIM_METHOD, {
        request,
        unit: UNIT_TIH,
        method: CLAIM_METHOD,
      } as any);
      await proofsStore.setReserved(proofs, true, quote.quote);
      let state: MeltQuoteState | string = MeltQuoteState.UNPAID;
      let preview: any;
      let change: any[] = [];
      try {
        preview = await mintWallet.prepareMelt(
          CLAIM_METHOD,
          {
            ...quote,
            amount: Amount.from(quote.amount),
            fee_reserve: Amount.from(quote.fee_reserve ?? 0),
          } as any,
          proofs as any,
          { keysetId: mintWallet.keysetId, nut08Change: withChange }
        );
        const res = await mintWallet.completeMelt(preview);
        state = res.quote.state;
        change = (res as any).change ?? [];
      } catch (e) {
        // The mine may have taken the inputs anyway; ask.
        const latest: any = await mintWallet.mint.checkMeltQuote(
          CLAIM_METHOD,
          quote.quote
        );
        state = latest.state;
        if (state !== MeltQuoteState.PAID) {
          await proofsStore.setReserved(proofs, false);
          throw e;
        }
        // Rebuild the change from the blank outputs sent.
        const sigs = latest.change ?? [];
        if (withChange && sigs.length && preview?.outputData) {
          const keys = await this.keysFor(mintUrl, sigs[0].id);
          change = this.toProofs(
            preview.outputData.slice(0, sigs.length),
            sigs,
            keys
          );
        }
      }
      if (state !== MeltQuoteState.PAID) {
        await proofsStore.setReserved(proofs, false);
        throw new Error(`claim not settled (${state})`);
      }
      if (change.length) await proofsStore.addProofs(change);
      // Spent: record the claim first so it can be finished after a failure.
      this.pendingClaims = [
        ...this.pendingClaims,
        { mint: mintUrl, quote: quote.quote, epoch, amount },
      ];
      await proofsStore.removeProofs(proofs);
      return this.finishClaim(quote.quote);
    },
    /** Fetch a melted claim's tokens from the mine and receive them. */
    async finishClaim(quote: string): Promise<Record<string, number>> {
      const c = this.pendingClaims.find((p) => p.quote === quote);
      if (!c) throw new Error("unknown claim");
      const data = await postJson(
        `${base(c.mint)}/v1/hashu/epochs/claim/${quote}`,
        {}
      );
      const tokens: Record<string, string> = data.tokens ?? {};
      if (!data.done) throw new Error("the mine hasn't handed over every unit");
      const mints = useMintsStore();
      if (data.mint && !mints.mints.some((m) => m.url === base(data.mint))) {
        await mints.addMint({ url: base(data.mint) });
      }
      const wallet = await walletStore();
      const { useReceiveTokensStore } = await import("./receiveTokensStore");
      const receive = useReceiveTokensStore();
      const got: Record<string, number> = {};
      for (const [unit, token] of Object.entries(tokens)) {
        const history = useTokensStore().historyTokens;
        if (!history.some((t) => t.token === token && t.amount > 0)) {
          receive.receiveData.tokensBase64 = token;
          await wallet.redeem();
        }
        got[unit] = data.share?.[unit] ?? 0;
      }
      this.pendingClaims = this.pendingClaims.filter((p) => p.quote !== quote);
      await this.refresh(c.mint, true);
      return got;
    },
    // ---- auto-claim ------------------------------------------------------

    /**
     * Refresh expired epoch `epoch` of `mintUrl` into the current epoch:
     * 1:1 where the mine converts it, else (a pot with ehash to pay) claim
     * its ehash and swap that back for TiH at the same mine. Before
     * claiming, the mine's live info is read: it must take that pool's
     * ehash, and only as many vouchers are claimed as its stock can swap
     * back (at least its minimum), so nothing is claimed that can't come
     * back. Null when there is nothing to do.
     */
    async refreshExpired(
      mintUrl: string,
      epoch: number
    ): Promise<{ amount: number; to: number; current?: number } | null> {
      const found = sealedEpoch(this.index(mintUrl), epoch);
      const sealed = found?.sealed;
      const current = this.index(mintUrl)?.epoch;
      if (canConvert(sealed)) {
        const proofs = this.expiredProofs(mintUrl, epoch);
        if (!proofs.length) return null;
        const res = await this.convert(mintUrl, proofs, "auto");
        return { amount: res.amount, to: res.epoch, current };
      }
      if (!found || !canClaim(sealed)) return null;
      const held = this.sealedProofs(mintUrl, epoch);
      if (!held.length) return null;
      const pool = base(found.pool.mint);
      const proofs = await this.swappableProofs(mintUrl, pool, held);
      const got = await this.claim(mintUrl, proofs, epoch);
      const added = Object.entries(got)
        .filter(([, ehash]) => ehash > 0)
        .map(([unit, ehash]) => ({ mine: mintUrl, pool, unit, ehash, epoch }));
      this.pendingRefreshes = [...this.pendingRefreshes, ...added];
      // Swapped TiH are sold like a purchase: in the current epoch.
      const amount = await this.swapBack(added);
      return { amount, to: current ?? epoch, current };
    },
    /**
     * The vouchers of `held` that `mintUrl` can swap back as TiH after
     * they are claimed as `pool` ehash: the largest first, up to its
     * stock. Throws (nothing claimed) when the mine doesn't take that
     * pool's ehash, can't be reached, or can't swap its minimum.
     */
    async swappableProofs(
      mintUrl: string,
      pool: string,
      held: WalletProof[]
    ): Promise<WalletProof[]> {
      const { usePriceStore } = await import("./price");
      const price = usePriceStore();
      // A fresh answer replaces the mine's stock entry.
      const before = price.hashuStock[mintUrl];
      await price.fetchHashuInfo(mintUrl);
      const host = mintUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "");
      const stock = price.hashuStock[mintUrl];
      if (!stock || stock === before) {
        throw new Error(`Could not reach ${host}. Nothing was claimed.`);
      }
      const takes = minesTaking(price.hashuEhashMints, pool).some((m) =>
        sameMint(m, mintUrl)
      );
      if (!takes) {
        throw new Error(
          `${host} doesn't take ehash from ${hostOf(
            pool
          )} now, so it can't be swapped back. Nothing was claimed.`
        );
      }
      const room = Math.min(
        stock.availableTih ?? Number.MAX_SAFE_INTEGER,
        stock.maxTih ?? Number.MAX_SAFE_INTEGER
      );
      const picked: WalletProof[] = [];
      let total = 0;
      for (const p of [...held].sort((a, b) => b.amount - a.amount)) {
        if (total + p.amount <= room) {
          picked.push(p);
          total += p.amount;
        }
      }
      const min = stock.minBuyTih ?? 0;
      if (!picked.length || total < min) {
        throw new Error(
          room >= min
            ? `${host} swaps at least ${min.toLocaleString()} TiH. Nothing was claimed.`
            : `${host} has only ${room.toLocaleString()} TiH for sale now. Nothing was claimed.`
        );
      }
      return picked;
    },
    /**
     * Swap ehash claimed for a refresh back for TiH at its mine. Done
     * entries are dropped; a refusal for stock (or a lost connection)
     * keeps them for the next try; any other refusal hands the ehash to
     * the wallet as ordinary ehash (its pool card can swap or convert it).
     * Throws the first error after trying them all.
     */
    async swapBack(entries: PendingRefresh[]): Promise<number> {
      const { useHashpoolMinerStore } = await import("./hashpoolMiner");
      const miner = useHashpoolMinerStore();
      let amount = 0;
      let failure: unknown = null;
      for (const e of entries) {
        try {
          amount += await miner.swapForTih(e.pool, e.unit, e.mine, e.ehash);
          this.dropRefresh(e);
        } catch (err: any) {
          failure = failure ?? err;
          const msg = String(err?.message ?? err);
          if (/swaps at least|no ehash to swap|no share scale/i.test(msg)) {
            this.dropRefresh(e);
          }
        }
      }
      if (failure) throw failure;
      return amount;
    },
    dropRefresh(e: PendingRefresh) {
      this.pendingRefreshes = this.pendingRefreshes.filter(
        (p) =>
          !(
            p.mine === e.mine &&
            p.pool === e.pool &&
            p.unit === e.unit &&
            p.epoch === e.epoch
          )
      );
    },
    /** Is `unit` ehash at `poolUrl` waiting to go back to a mine? */
    refreshPending(poolUrl: string, unit: string): boolean {
      return this.pendingRefreshes.some(
        (p) => p.unit === unit && sameMint(p.pool, poolUrl)
      );
    },
    /**
     * Settle expired epoch `epoch` of `mintUrl` the way `mode` says:
     * "ehash" claims its pool's ehash (never refreshes), "roll" refreshes
     * it into the current epoch (see refreshExpired). Null when there is
     * nothing to do: nothing held, or still being mined.
     */
    async settleExpired(
      mintUrl: string,
      epoch: number,
      mode: "ehash" | "roll"
    ): Promise<AutoClaimResult | null> {
      if (mode === "roll") {
        const res = await this.refreshExpired(mintUrl, epoch);
        return res && { mint: mintUrl, epoch, kind: "convert", ...res };
      }
      const sealed = sealedEpoch(this.index(mintUrl), epoch)?.sealed;
      if (!sealed || !canClaim(sealed)) return null;
      const proofs = this.sealedProofs(mintUrl, epoch);
      if (!proofs.length) return null;
      const ehash = await this.claim(mintUrl, proofs, epoch);
      return { mint: mintUrl, epoch, kind: "claim", ehash };
    },
    /** Did the last automatic run on this expired epoch fail? */
    autoClaimFailedFor(mintUrl: string, epoch: number | null): boolean {
      return this.autoClaimFailed.includes(`${mintUrl}#${epoch}`);
    },
    /**
     * Auto-settle, app-wide: every mine in the wallet with epochs gets its
     * expired epochs claimed as ehash or refreshed (that mine's choice),
     * whatever tab or card is showing; with "Decide later", only ehash an
     * earlier refresh claimed is swapped back. At most every 10 minutes
     * per mine unless `force` (the choice was just made). Failures are
     * kept so the card shows that epoch's buttons again. Returns what was
     * done.
     */
    async autoClaimAll(force = false): Promise<AutoClaimResult[]> {
      const settings = useSettingsStore();
      // Each mine's own choice (Decide later: null).
      const modeOf = (url: string) => {
        const m = settings.expiredModeFor(url);
        return m === "ehash" || m === "roll" ? m : null;
      };
      const done: AutoClaimResult[] = [];
      const mints = useMintsStore().mints.map((m) => m.url);
      for (const url of mints.filter((u) => this.indexes[u])) {
        const mode = modeOf(url);
        // Decide later: only ehash an earlier refresh left to swap back.
        if (!mode && !this.pendingRefreshes.some((p) => p.mine === url)) {
          continue;
        }
        const last = this.lastAutoClaim[url] ?? 0;
        if (!force && Date.now() - last < AUTO_CLAIM_MS) continue;
        this.lastAutoClaim = { ...this.lastAutoClaim, [url]: Date.now() };
        try {
          await this.refresh(url, true);
        } catch (e) {
          console.warn("epochs: auto-claim could not refresh", url, e);
          continue;
        }
        // Ehash claimed for an earlier refresh that didn't swap back yet.
        const waiting = this.pendingRefreshes.filter((p) => p.mine === url);
        if (waiting.length) {
          try {
            const amount = await this.swapBack(waiting);
            if (amount > 0) {
              const current = this.index(url)?.epoch;
              done.push({
                mint: url,
                epoch: waiting[0].epoch,
                kind: "convert",
                amount,
                to: current ?? waiting[0].epoch,
                current,
              });
            }
          } catch (e) {
            console.warn("epochs: ehash still not swapped back", url, e);
          }
        }
        if (!mode) continue;
        const expired = this.rows(url).filter(
          (r) => r.status === "expired" && r.epoch !== null && r.amount > 0
        );
        for (const row of expired) {
          const key = `${url}#${row.epoch}`;
          try {
            const res = await this.settleExpired(url, row.epoch!, mode);
            this.autoClaimFailed = this.autoClaimFailed.filter(
              (k) => k !== key
            );
            if (res) done.push(res);
          } catch (e) {
            console.error("epochs: auto-claim failed", key, e);
            if (!this.autoClaimFailed.includes(key)) {
              this.autoClaimFailed = [...this.autoClaimFailed, key];
            }
          }
        }
      }
      return done;
    },
    /** Unreserved proofs of sealed epoch `epoch` at `mintUrl`. */
    sealedProofs(mintUrl: string, epoch: number): WalletProof[] {
      const keysetId = Object.entries(
        this.index(mintUrl)?.expired_pool?.sealed ?? {}
      ).find(([, s]) => s.epoch === epoch)?.[0];
      if (!keysetId) return [];
      return useProofsStore().proofs.filter(
        (p) => !p.reserved && p.id === keysetId
      );
    },
    /** Expired proofs for `mintUrl`, to convert. */
    /** Unreserved proofs dated to future epoch `epoch` of `mintUrl`. */
    futureProofs(mintUrl: string, epoch: number): WalletProof[] {
      const id = this.index(mintUrl)?.epochs.find(
        (e) => e.epoch === epoch
      )?.keyset_id;
      if (!id || !this.isLocked(id)) return [];
      return useProofsStore().proofs.filter((p) => !p.reserved && p.id === id);
    },
    /**
     * Make a token of `amount` TiH dated to future epoch `epoch`. The mine
     * swaps future vouchers only into the same epoch, so change and the
     * token keep the epoch's keyset; the receiving Hashu wallet keeps it
     * too. With `lockPubkey` (hex, 33 bytes) the token is locked to that
     * key (NUT-11 P2PK): only its holder can claim it, so the send is
     * final even before the epoch starts, when stock wallets can't claim
     * it yet. Returns the token, its proofs and its pending history entry.
     */
    async sendFuture(
      mintUrl: string,
      epoch: number,
      amount: number,
      lockPubkey?: string
    ) {
      const proofs = this.futureProofs(mintUrl, epoch);
      if (!proofs.length) throw new Error(`no vouchers of epoch ${epoch}`);
      const keysetId = proofs[0].id;
      await this.keysFor(mintUrl, keysetId);
      const wallet = await walletStore();
      const mintWallet = await wallet.mintWallet(
        mintUrl,
        UNIT_TIH,
        true,
        keysetId
      );
      const { sendProofs } = lockPubkey
        ? await wallet.sendToLock(
            proofs,
            mintWallet,
            amount,
            lockPubkey,
            "normal",
            keysetId
          )
        : await wallet.send(
            proofs,
            mintWallet,
            amount,
            true,
            false,
            "normal",
            keysetId
          );
      const token = useProofsStore().serializeProofs(sendProofs);
      const historyToken = {
        amount: -amount,
        token,
        unit: UNIT_TIH,
        mint: mintUrl,
        status: "pending",
      } as any;
      historyToken.id = useTokensStore().addPendingToken(historyToken);
      return { token, proofs: sendProofs, historyToken };
    },
    expiredProofs(mintUrl: string, epoch?: number): WalletProof[] {
      const index = this.index(mintUrl);
      if (!index) return [];
      const now = this.clock / 1000;
      return useProofsStore().proofs.filter((p) => {
        if (p.reserved) return false;
        if (epochStatus(index, p.id, now) !== "expired") return false;
        if (epoch === undefined) return true;
        return (
          index.keysets?.[p.id]?.epoch === epoch ||
          index.epochs.some((e) => e.keyset_id === p.id && e.epoch === epoch)
        );
      });
    },
  },
});
