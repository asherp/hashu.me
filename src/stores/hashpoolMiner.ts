import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import type { SerializedBlindedSignature } from "@cashu/cashu-ts";
import { useMintsStore } from "./mints";
import { useProofsStore } from "./proofs";
import { useTokensStore } from "./tokens";
import { useHashpoolStore } from "./hashpool";
import {
  HASHPOOL_MINT_METHOD,
  type HashpoolConversion,
  epochStage,
  isShareUnit,
  parseShareUnit,
} from "src/js/hashpool";
import { useSettingsStore } from "./settings";
import {
  DEFAULT_WORKER,
  defaultStratum,
  deriveMinerKey,
  fetchKeyEarned,
  fetchMintableQuotes,
  hashpoolPoolId,
  type KeyEarned,
  MAX_KEY_INDEX,
  mintableAmount,
  movedCounters,
  normalizeMintUrl,
  payoutMsat,
  stratumUser,
  type MinerKey,
} from "src/js/hashpool-miner";
import { sumProofAmounts } from "src/js/proofs";
import { restoreSwept, sweepOf, type SweepRequest } from "src/js/ehash-sweep";
import {
  parseHashrateRequest,
  redemptionId,
  redemptionUrl,
} from "src/js/hashu-redeem";
import { usePaymentHistoryStore } from "./paymentHistory";
import { poolHost, setDefaultPool } from "src/js/pool-accounts";
import {
  ehashSwapUrl,
  nothingSpent,
  swappableEhash,
  tihForEhash,
  type EhashSwapResult,
} from "src/js/ehash-swap";

// wallet.ts pulls in modules that use this store at load time.
async function walletStore() {
  const { useWalletStore } = await import("./wallet");
  return useWalletStore();
}

type MinerSettings = {
  worker: string;
  stratumHost: string;
  stratumPort: number;
  /** BIP-32 index of the key mined to now (0 until "New mining key"). */
  keyIndex: number;
};

/**
 * Unused key indexes past the current one that collecting also checks, so
 * ehash on a newer key is found again if this wallet's settings were lost
 * (the index lives only in local storage).
 */
export const KEY_GAP = 2;

export type CollectResult = { minted: number; quotes: number; failed: number };
export type ConvertResult = { msat: number; epochs: number; failed: number };

/** Least time between automatic syncs of one mine. */
const AUTO_SYNC_MS = 10 * 60 * 1000;

/** Most outputs per swap request. */
const MAX_SWAP_OUTPUTS = 64;

/**
 * Earn shares at a Hashpool mine with this wallet's own key, collect them
 * as proofs, and swap paid epochs for msat, on the user's say-so or
 * automatically per Settings (see hashpool-miner.ts).
 */
export const useHashpoolMinerStore = defineStore("hashpoolMiner", {
  state: () => ({
    settings: useLocalStorage<Record<string, MinerSettings>>(
      "hashu.hashpool.miner",
      {}
    ),
    /** The "Mine to this wallet" sheet, for mine `dialogMint`. */
    showDialog: false,
    dialogMint: "",
    busy: false,
    lastAutoSync: {} as Record<string, number>,
    lastCollect: null as CollectResult | null,
    lastConvert: null as ConvertResult | null,
    /** Every epoch swap this wallet made, per mine, for the realized
     * hash price (sats received over TiH sent while the epoch ran). */
    conversions: useLocalStorage<Record<string, HashpoolConversion[]>>(
      "hashu.hashpool.conversions",
      {}
    ),
    /** Ehash each of this wallet's keys earned per day, per mine, as the
     * mine's own quote list counts it (issued quotes included). */
    earned: useLocalStorage<Record<string, Record<string, KeyEarned>>>(
      "hashu.hashpool.earned",
      {}
    ),
    /** Sweeps fetched from the pool so far, by redemption id: outputs
     * taken in, and whether the mine has finished passing ehash on. */
    swept: useLocalStorage<Record<string, { outputs: number; done: boolean }>>(
      "hashu.hashpool.swept",
      {}
    ),
    sweeping: false,
    error: "",
  }),
  actions: {
    /** The wallet's mine at ehash pool `url` (any spelling), if added. */
    poolMintOf(url: string): string | undefined {
      let want = "";
      try {
        want = normalizeMintUrl(url);
      } catch {
        return undefined;
      }
      return useMintsStore().mints.find((m: any) => {
        try {
          return normalizeMintUrl(m.url) === want;
        } catch {
          return false;
        }
      })?.url;
    },
    /** This wallet's key `pub` at Hashpool mine `mintUrl`, if it is one. */
    async ownKey(mintUrl: string, pub: string): Promise<MinerKey | null> {
      const want = (pub || "").toLowerCase();
      const last = Math.min(
        this.minerSettings(mintUrl).keyIndex + KEY_GAP,
        MAX_KEY_INDEX
      );
      for (let index = 0; index <= last; index++) {
        const k = await this.key(mintUrl, index);
        if (k.pubHex.toLowerCase() === want) return k;
      }
      return null;
    },
    /**
     * Ehash the mines passed on for redemptions this wallet sent through
     * their sweep (see src/js/ehash-sweep.ts): rebuild what each mine
     * reports, fetch it from the pool and take it in with this wallet's
     * key. Returns the ehash taken in.
     */
    async claimSwept(): Promise<number> {
      if (this.sweeping) return 0;
      const rows = [];
      for (const row of usePaymentHistoryStore().paymentHistory) {
        if (row.direction !== "melt") continue;
        const req = parseHashrateRequest(row.request);
        const sw = req?.ehash_sweep as SweepRequest | undefined;
        if (req && sw?.secret) rows.push({ row, req, sw });
      }
      // The wallet store needs the app up (i18n); don't make it for nothing.
      if (!rows.length) return 0;
      const wallet = await walletStore();
      if (!wallet.mnemonic) return 0;
      this.sweeping = true;
      let got = 0;
      try {
        for (const { row, req, sw } of rows) {
          const id = await redemptionId(row.request);
          const seen = this.swept[id] ?? { outputs: 0, done: false };
          if (seen.done) continue;
          try {
            got += await this.claimOne(row.mint, id, req.worker_name, sw, seen);
          } catch (e) {
            console.warn("hashpool: could not take in swept ehash", id, e);
          }
        }
      } finally {
        this.sweeping = false;
      }
      return got;
    },
    async claimOne(
      mine: string,
      id: string,
      worker: string,
      sw: SweepRequest,
      seen: { outputs: number; done: boolean }
    ): Promise<number> {
      const res = await fetch(redemptionUrl(mine, id), { cache: "no-store" });
      if (!res.ok) return 0;
      const progress = sweepOf(await res.json());
      if (!progress) return 0;
      const poolMint = this.poolMintOf(sw.mint);
      const holder = (worker || "").split(".")[0];
      const key = poolMint ? await this.ownKey(poolMint, holder) : null;
      if (!poolMint || !key) return 0;
      let got = 0;
      if (progress.outputs > seen.outputs) {
        const locked = await restoreSwept(
          poolMint,
          sw.secret,
          holder,
          seen.outputs,
          progress.outputs
        );
        got = await this.takeLocked(poolMint, locked, key);
      }
      this.swept = {
        ...this.swept,
        [id]: { outputs: progress.outputs, done: progress.state !== "open" },
      };
      if (got) await useHashpoolStore().refresh(poolMint);
      return got;
    },
    /** Swap proofs locked to `key` into this wallet's own, per unit; ones
     * already spent (taken in before) are skipped. */
    async takeLocked(
      mintUrl: string,
      locked: { unit: string; proof: any }[],
      key: MinerKey
    ): Promise<number> {
      const wallet = await walletStore();
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === mintUrl);
      const byUnit = new Map<string, any[]>();
      for (const l of locked) {
        byUnit.set(l.unit, [...(byUnit.get(l.unit) ?? []), l.proof]);
      }
      let got = 0;
      for (const [unit, proofs] of byUnit) {
        const mw = await wallet.mintWallet(mintUrl, unit, true);
        const states = await mw.checkProofsStates(proofs);
        const fresh = proofs.filter(
          (_, i) => (states[i] as any)?.state === "UNSPENT"
        );
        if (!fresh.length) continue;
        const mine = await mw.receive(
          fresh,
          {
            privkey: key.privHex,
            proofsWeHave: mint ? mints.mintUnitProofs(mint, unit) : [],
          },
          { type: "deterministic", counter: 0 }
        );
        await useProofsStore().addProofs(mine);
        got += sumProofAmounts(mine);
      }
      return got;
    },
    /**
     * Ehash `pubHex` earned at the mine, as rows per day; `heldOnly`
     * keeps only the days this wallet still holds ehash of (not converted
     * yet). Empty until refreshEarned has read that key.
     */
    keyEhash(
      mintUrl: string,
      pubHex: string,
      heldOnly: boolean
    ): { unit: string; amount: number }[] {
      const per = this.earned[mintUrl]?.[(pubHex || "").toLowerCase()];
      if (!per) return [];
      const held = heldOnly
        ? new Set(
            useHashpoolStore()
              .pendingShares(mintUrl)
              .map((r) => r.unit)
          )
        : null;
      return Object.entries(per)
        .filter(([unit, n]) => n > 0 && (!held || held.has(unit)))
        .map(([unit, amount]) => ({ unit, amount }));
    },
    /** Whether refreshEarned has read `pubHex` at the mine. */
    keyRead(mintUrl: string, pubHex: string): boolean {
      return !!this.earned[mintUrl]?.[(pubHex || "").toLowerCase()];
    },
    /**
     * Reads what each of `pubkeys` (this wallet's keys at the mine)
     * earned per day. Keys the wallet can't derive are skipped; a key the
     * mine can't list keeps its last count.
     */
    async refreshEarned(mintUrl: string, pubkeys: string[]): Promise<void> {
      const want = new Set(pubkeys.map((k) => (k || "").toLowerCase()));
      if (!want.size) return;
      const mint = useMintsStore().mints.find((m) => m.url === mintUrl);
      const mintPubkey = (mint?.info as any)?.pubkey;
      if (!mintPubkey) return;
      const last = Math.min(
        this.minerSettings(mintUrl).keyIndex + KEY_GAP,
        MAX_KEY_INDEX
      );
      for (let index = 0; index <= last && want.size; index++) {
        let key: MinerKey;
        try {
          key = await this.key(mintUrl, index);
        } catch {
          return;
        }
        const pub = key.pubHex.toLowerCase();
        if (!want.has(pub)) continue;
        want.delete(pub);
        try {
          const got = await fetchKeyEarned(mintUrl, key, mintPubkey);
          this.earned = {
            ...this.earned,
            [mintUrl]: { ...(this.earned[mintUrl] ?? {}), [pub]: got },
          };
        } catch (e) {
          console.error("hashpool: could not count a key's ehash", e);
        }
      }
    },
    minerSettings(mintUrl: string): MinerSettings {
      const s = this.settings[mintUrl];
      const d = defaultStratum(mintUrl);
      return {
        worker: s?.worker || DEFAULT_WORKER,
        stratumHost: s?.stratumHost || d.host,
        stratumPort: s?.stratumPort || d.port,
        keyIndex:
          Number.isInteger(s?.keyIndex) && (s?.keyIndex ?? 0) > 0
            ? (s?.keyIndex as number)
            : 0,
      };
    },
    saveSettings(mintUrl: string, s: Partial<MinerSettings>) {
      this.settings = {
        ...this.settings,
        [mintUrl]: { ...this.minerSettings(mintUrl), ...s },
      };
    },
    /** The mining key at `index`, by default the one mined to now. */
    async key(mintUrl: string, index?: number): Promise<MinerKey> {
      const wallet = await walletStore();
      if (!wallet.mnemonic) throw new Error("wallet has no seed words yet");
      return deriveMinerKey(
        wallet.mnemonic,
        mintUrl,
        index ?? this.minerSettings(mintUrl).keyIndex
      );
    },
    /**
     * Switch to a fresh mining key (the next BIP-32 index), so the pool
     * can't link shares before and after. Ehash on older keys is still
     * collected. A redemption pool set to this mine gets the new username.
     * Returns the new index.
     */
    async rotateKey(mintUrl: string): Promise<number> {
      const next = this.minerSettings(mintUrl).keyIndex + 1;
      if (next > MAX_KEY_INDEX) throw new Error("no more mining keys");
      this.saveSettings(mintUrl, { keyIndex: next });
      const settings = useSettingsStore();
      if (settings.hashuPoolId === hashpoolPoolId(mintUrl)) {
        settings.hashuWorkerName = (await this.stratum(mintUrl)).user;
      }
      return next;
    },
    /**
     * Makes this Hashpool mine the pool redemptions go to (no sign up,
     * daily payouts), with this wallet's mining login, unless a main pool
     * with a worker is set already. Returns whether it did.
     */
    async useAsMainPool(mintUrl: string): Promise<boolean> {
      const settings = useSettingsStore();
      if ((settings.hashuWorkerName ?? "").trim()) return false;
      const s = await this.stratum(mintUrl);
      if ((settings.hashuWorkerName ?? "").trim()) return false;
      setDefaultPool(settings as any, {
        poolId: hashpoolPoolId(mintUrl),
        poolUrl: `stratum+tcp://${s.host}:${s.port}`,
        workerName: s.user,
      });
      settings.hashuWorkerPassword = s.password;
      return true;
    },
    /** Username, password, host and port to type into the miner. */
    async stratum(mintUrl: string) {
      const s = this.minerSettings(mintUrl);
      const key = await this.key(mintUrl);
      return {
        host: s.stratumHost,
        port: s.stratumPort,
        user: stratumUser(key.pubHex, s.worker),
        password: "x",
      };
    },

    /** Mint every share quote the mine has credited to this wallet's keys. */
    async collect(mintUrl: string): Promise<CollectResult> {
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === mintUrl);
      const mintPubkey = (mint?.info as any)?.pubkey;
      if (!mint || !mintPubkey) throw new Error("mine info has no pubkey");
      const result: CollectResult = { minted: 0, quotes: 0, failed: 0 };
      // Every key this wallet has mined to, and a few past the current one
      // in case the index was forgotten (KEY_GAP).
      const current = this.minerSettings(mintUrl).keyIndex;
      const last = Math.min(current + KEY_GAP, MAX_KEY_INDEX);
      for (let index = 0; index <= last; index++) {
        const key = await this.key(mintUrl, index);
        const quotes = await fetchMintableQuotes(mintUrl, key, mintPubkey);
        if (quotes.length && index > this.minerSettings(mintUrl).keyIndex) {
          // Ehash on a newer key: this wallet had mined there, so resume it.
          this.saveSettings(mintUrl, { keyIndex: index });
        }
        await this.mintQuotes(mintUrl, mint, key, quotes, result);
      }
      this.lastCollect = result;
      return result;
    },

    /** Mint `quotes` (all locked to `key`) into proofs, tallying `result`. */
    async mintQuotes(
      mintUrl: string,
      mint: any,
      key: MinerKey,
      quotes: Awaited<ReturnType<typeof fetchMintableQuotes>>,
      result: CollectResult
    ): Promise<void> {
      const wallet = await walletStore();
      const mints = useMintsStore();
      for (const q of quotes) {
        const amount = mintableAmount(q);
        try {
          const mw = await wallet.mintWallet(mintUrl, q.unit, true);
          const proofs = await mw.mintProofs(
            HASHPOOL_MINT_METHOD,
            amount,
            { quote: q.quote },
            {
              privkey: key.privHex,
              proofsWeHave: mints.mintUnitProofs(mint, q.unit),
            },
            { type: "deterministic", counter: 0 }
          );
          await useProofsStore().addProofs(proofs);
          result.minted += amount;
          result.quotes += 1;
        } catch (e) {
          console.error("hashpool: could not mint quote", q.quote, e);
          result.failed += 1;
        }
      }
    },

    /**
     * Swap this wallet's shares of one paid epoch (`unit`) for msat. Only
     * on the user's say-so: shares are never converted automatically.
     */
    async convertEpoch(mintUrl: string, unit: string): Promise<number> {
      const mints = useMintsStore();
      const hashpool = useHashpoolStore();
      await hashpool.refresh(mintUrl, true);
      const mint = mints.mints.find((m) => m.url === mintUrl);
      if (!mint) throw new Error("mine not found");
      const epoch = hashpool.epoch(mintUrl, unit);
      if (!epoch || epochStage(epoch) !== "paid") {
        throw new Error("this epoch hasn't been paid yet");
      }
      const proofs = mints
        .mintUnitProofs(mint, unit)
        .filter((p: any) => !p.reserved);
      if (!proofs.length) throw new Error("no shares to convert");
      const { msat, proofs: got } = await this.swapToMsat(
        mintUrl,
        proofs,
        epoch
      );
      const ehash = sumProofAmounts(proofs);
      useTokensStore().addSwap({
        amount: msat,
        token: useProofsStore().serializeProofs(got),
        mint: mintUrl,
        unit: "msat",
        from: { amount: ehash, unit, mint: mintUrl },
      });
      this.recordConversion(mintUrl, {
        unit,
        ehash,
        msat,
        ts: Math.floor(Date.now() / 1000),
        start: Math.floor(
          (parseShareUnit(unit)?.startedAt?.getTime() ?? 0) / 1000
        ),
        end: epoch.settled_at ?? 0,
      });
      this.lastConvert = { msat, epochs: 1, failed: 0 };
      return msat;
    },

    /**
     * Swap all of one day's ehash at `poolUrl` for TiH at the Hashu mine
     * `mineUrl` (hashu #227), 1:1 by work at the day's share scale as the
     * pool publishes it. The mine checks the same scale and refuses if it
     * changed (`expect_tih`). Returns the TiH received.
     */
    async swapForTih(
      poolUrl: string,
      unit: string,
      mineUrl: string,
      /** At most this much ehash (default: all held of `unit`). */
      maxEhash?: number
    ): Promise<number> {
      const mints = useMintsStore();
      const hashpool = useHashpoolStore();
      const proofsStore = useProofsStore();
      await hashpool.refresh(poolUrl, true);
      const mint = mints.mints.find((m) => m.url === poolUrl);
      if (!mint) throw new Error("pool not found");
      const scale = hashpool.epoch(poolUrl, unit)?.share_scale;
      const held = mints
        .mintUnitProofs(mint, unit)
        .filter((p: any) => !p.reserved);
      if (!held.length) throw new Error("no ehash to swap");
      const ehashHeld = Math.min(
        sumProofAmounts(held),
        maxEhash ?? Number.MAX_SAFE_INTEGER
      );
      const per = tihForEhash(1, scale);
      if (per === null) {
        throw new Error(
          "this day has no share scale, so its ehash stands for no fixed work"
        );
      }
      // The mine sells only what it has in stock: swap no more than that.
      const { usePriceStore } = await import("./price");
      const price = usePriceStore();
      await price.fetchHashuInfo(mineUrl);
      const stock = price.hashuStock[mineUrl];
      const ehash = swappableEhash(
        ehashHeld,
        per,
        stock?.availableTih,
        stock?.maxTih
      );
      const tih = ehash * per;
      const host = mineUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "");
      if (!ehash || (stock?.minBuyTih && tih < stock.minBuyTih)) {
        throw new Error(
          ehash < ehashHeld
            ? `${host} has only ${(
                stock?.availableTih ?? 0
              ).toLocaleString()} TiH for sale now, under its smallest swap. Nothing was spent.`
            : `${host} swaps at least ${stock?.minBuyTih?.toLocaleString()} TiH. Nothing was spent.`
        );
      }
      let proofs = held;
      if (ehash < sumProofAmounts(held)) {
        // Split off just that much at the pool; the rest stays here.
        const { useWalletStore } = await import("./wallet");
        const wallet = useWalletStore();
        const mw = await wallet.mintWallet(poolUrl, unit, true);
        proofs = (await wallet.send(held as any, mw, ehash)).sendProofs;
      }
      await proofsStore.setReserved(proofs, true);
      let res: Response;
      try {
        res = await fetch(ehashSwapUrl(mineUrl), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mint: poolUrl,
            unit,
            expect_tih: tih,
            proofs: proofs.map((p: any) => ({
              id: p.id,
              amount: Number(p.amount),
              secret: p.secret,
              C: p.C,
              ...(p.witness ? { witness: p.witness } : {}),
            })),
          }),
        });
      } catch (e) {
        // Never reached the mine: nothing was taken.
        await proofsStore.setReserved(proofs, false);
        throw e;
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = String(body?.error || `swap failed: HTTP ${res.status}`);
        // Left reserved when the mine may have taken them; a later sync
        // with the pool sorts that out.
        if (nothingSpent(msg) || res.status < 500) {
          await proofsStore.setReserved(proofs, false);
        }
        throw new Error(msg);
      }
      const result = body as EhashSwapResult;
      await proofsStore.removeProofs(proofs);
      const { useReceiveTokensStore } = await import("./receiveTokensStore");
      const receive = useReceiveTokensStore();
      receive.receiveData.tokensBase64 = result.token;
      const from = {
        amount: sumProofAmounts(proofs),
        unit,
        mint: poolUrl,
      };
      try {
        await receive.receiveToken(result.token);
        useTokensStore().markSwap(result.token, from);
      } catch (e) {
        // The TiH are the wallet's: leave the token to claim by hand.
        receive.receiveData.tokensBase64 = result.token;
        receive.showReceiveTokens = true;
        throw e;
      }
      return Number(result.amount_tih) || tih;
    },

    recordConversion(mintUrl: string, c: HashpoolConversion) {
      this.conversions = {
        ...this.conversions,
        [mintUrl]: [...(this.conversions[mintUrl] ?? []), c],
      };
    },

    /** Swap every paid epoch this wallet holds shares of for msat. */
    async convertPaid(mintUrl: string): Promise<ConvertResult> {
      const mints = useMintsStore();
      const hashpool = useHashpoolStore();
      await hashpool.refresh(mintUrl, true);
      const mint = mints.mints.find((m) => m.url === mintUrl);
      if (!mint) throw new Error("mine not found");
      const result: ConvertResult = { msat: 0, epochs: 0, failed: 0 };
      const units = [
        ...new Set(mint.keysets.map((k) => k.unit).filter(isShareUnit)),
      ];
      for (const unit of units) {
        const epoch = hashpool.epoch(mintUrl, unit);
        if (!epoch || epochStage(epoch) !== "paid") continue;
        if (!mints.mintUnitProofs(mint, unit).length) continue;
        try {
          result.msat += await this.convertEpoch(mintUrl, unit);
          result.epochs += 1;
        } catch (e) {
          console.error("hashpool: could not convert epoch", unit, e);
          result.failed += 1;
        }
      }
      this.lastConvert = result;
      return result;
    },

    /**
     * One cross-unit swap: the epoch's shares in, msat out at the amount
     * the mint's formula gives. Retries once if another holder's swap
     * moved the epoch's counters first.
     */
    async swapToMsat(
      mintUrl: string,
      proofs: any[],
      epoch: any
    ): Promise<{ msat: number; proofs: any[] }> {
      const wallet = await walletStore();
      const proofsStore = useProofsStore();
      const mw = await wallet.mintWallet(mintUrl, "msat", true);
      await mw.loadMint();
      const keys = mw.keyChain.getKeyset(mw.keysetId).toMintKeys();
      if (!keys) throw new Error("mine has no msat keys");
      const total = sumProofAmounts(proofs);
      let counters = {
        spent_total: epoch.spent_total,
        paid_msat: epoch.paid_msat,
      };
      const { useEpochsStore } = await import("./epochs");
      for (let attempt = 0; attempt < 2; attempt++) {
        const msat = payoutMsat({ ...epoch, ...counters }, total);
        if (msat <= 0) throw new Error("nothing to pay for this ehash");
        const { outputs } = await useEpochsStore().outputsFor(keys, msat);
        if (outputs.length > MAX_SWAP_OUTPUTS) {
          throw new Error("payout needs too many outputs for one swap");
        }
        await proofsStore.setReserved(proofs, true);
        let res: Response;
        try {
          res = await fetch(`${mintUrl.replace(/\/+$/, "")}/v1/swap`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inputs: proofs.map((p) => ({
                id: p.id,
                amount: Number(p.amount),
                secret: p.secret,
                C: p.C,
                ...(p.witness ? { witness: p.witness } : {}),
              })),
              outputs: outputs.map((o) => ({
                ...o.blindedMessage,
                amount: Number(o.blindedMessage.amount),
              })),
            }),
          });
        } catch (e) {
          // Unknown whether the mint saw it; a later sync sorts it out.
          await proofsStore.setReserved(proofs, false);
          throw e;
        }
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          const sigs: SerializedBlindedSignature[] = body.signatures;
          const newProofs = useEpochsStore().toProofs(outputs, sigs, keys);
          await proofsStore.addProofs(newProofs);
          await proofsStore.removeProofs(proofs);
          return { msat, proofs: newProofs };
        }
        await proofsStore.setReserved(proofs, false);
        const moved = body?.code === 11020 ? movedCounters(body) : null;
        if (!moved || attempt === 1) {
          throw new Error(body?.detail || `swap failed: HTTP ${res.status}`);
        }
        counters = moved;
      }
      throw new Error("unreachable");
    },

    /**
     * When a Hashpool mine is opened, at most every 10 minutes and only
     * once the wallet has seed words: collect new shares if auto collect
     * is on, and convert paid epochs too if auto convert is on.
     */
    async autoSync(mintUrl: string) {
      const settings = useSettingsStore();
      if (!settings.hashpoolAutoCollect && !settings.hashpoolAutoConvert) {
        return;
      }
      const last = this.lastAutoSync[mintUrl] ?? 0;
      if (Date.now() - last < AUTO_SYNC_MS) return;
      if (!useHashpoolStore().isHashpoolMint(mintUrl)) return;
      if (!(await walletStore()).mnemonic) return;
      this.lastAutoSync = { ...this.lastAutoSync, [mintUrl]: Date.now() };
      await this.sync(mintUrl, {
        collect: settings.hashpoolAutoCollect,
        convert: settings.hashpoolAutoConvert,
      });
    },
    /**
     * Auto collect and auto-convert, app-wide: while the app is open, every
     * Hashpool mine in the wallet gets its new shares collected and its
     * paid days converted (each per its Settings toggle), whatever tab or
     * mine is showing. At most every 10 minutes per mine unless `force` (a
     * toggle was just turned on), and only once the wallet has seed words.
     */
    async autoSyncAll(force = false) {
      const settings = useSettingsStore();
      const collect = settings.hashpoolAutoCollect;
      const convert = settings.hashpoolAutoConvert;
      if (!collect && !convert) return;
      const hashpool = useHashpoolStore();
      const urls = useMintsStore()
        .mints.map((m) => m.url)
        .filter((u) => hashpool.isHashpoolMint(u));
      if (!urls.length) return;
      if (!(await walletStore()).mnemonic) return;
      for (const url of urls) {
        const last = this.lastAutoSync[url] ?? 0;
        if (!force && Date.now() - last < AUTO_SYNC_MS) continue;
        this.lastAutoSync = { ...this.lastAutoSync, [url]: Date.now() };
        await this.sync(url, { collect, convert });
      }
    },
    /**
     * A redemption to `poolUrl` as `workerName` finished. If that pool is
     * one of `hashpools` (this wallet's Hashpool mines), re-read what the
     * key earned, so its card line isn't an old reading, and collect it
     * with auto collect on.
     */
    async afterRedemption(
      poolUrl: string,
      workerName: string,
      hashpools: { mintUrl: string; host: string }[]
    ): Promise<void> {
      const host = poolHost(poolUrl);
      const mintUrl = host
        ? hashpools.find((h) => h.host === host)?.mintUrl
        : undefined;
      const pub = (workerName || "").split(".")[0];
      await this.claimSwept();
      if (!mintUrl || !pub) return;
      await this.refreshEarned(mintUrl, [pub]);
      if (useSettingsStore().hashpoolAutoCollect) {
        this.lastAutoSync = { ...this.lastAutoSync, [mintUrl]: Date.now() };
        await this.sync(mintUrl, { collect: true });
      }
    },
    /**
     * Collect new shares (and, with `convert`, swap paid epochs for msat).
     * Safe to call often. The Collect button calls it with the defaults.
     */
    async sync(
      mintUrl: string,
      opts: { collect?: boolean; convert?: boolean } = {}
    ) {
      const { collect = true, convert = false } = opts;
      if (this.busy) return;
      this.busy = true;
      this.error = "";
      try {
        if (collect) await this.collect(mintUrl);
        if (convert) await this.convertPaid(mintUrl);
        else await useHashpoolStore().refresh(mintUrl);
      } catch (e: any) {
        this.error = e?.message || String(e);
      } finally {
        this.busy = false;
      }
    },
  },
});
