import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import type { SerializedBlindedSignature } from "@cashu/cashu-ts";
import { useMintsStore } from "./mints";
import { useProofsStore } from "./proofs";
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
  fetchMintableQuotes,
  mintableAmount,
  movedCounters,
  payoutMsat,
  stratumUser,
  type MinerKey,
} from "src/js/hashpool-miner";
import { sumProofAmounts } from "src/js/proofs";

// wallet.ts pulls in modules that use this store at load time.
async function walletStore() {
  const { useWalletStore } = await import("./wallet");
  return useWalletStore();
}

type MinerSettings = {
  worker: string;
  stratumHost: string;
  stratumPort: number;
};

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
    error: "",
  }),
  actions: {
    minerSettings(mintUrl: string): MinerSettings {
      const s = this.settings[mintUrl];
      const d = defaultStratum(mintUrl);
      return {
        worker: s?.worker || DEFAULT_WORKER,
        stratumHost: s?.stratumHost || d.host,
        stratumPort: s?.stratumPort || d.port,
      };
    },
    saveSettings(mintUrl: string, s: Partial<MinerSettings>) {
      this.settings = {
        ...this.settings,
        [mintUrl]: { ...this.minerSettings(mintUrl), ...s },
      };
    },
    async key(mintUrl: string): Promise<MinerKey> {
      const wallet = await walletStore();
      if (!wallet.mnemonic) throw new Error("wallet has no seed words yet");
      return deriveMinerKey(wallet.mnemonic, mintUrl);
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

    /** Mint every share quote the mine has credited to this wallet's key. */
    async collect(mintUrl: string): Promise<CollectResult> {
      const wallet = await walletStore();
      const mints = useMintsStore();
      const mint = mints.mints.find((m) => m.url === mintUrl);
      const mintPubkey = (mint?.info as any)?.pubkey;
      if (!mint || !mintPubkey) throw new Error("mine info has no pubkey");
      const key = await this.key(mintUrl);
      const quotes = await fetchMintableQuotes(mintUrl, key, mintPubkey);
      const result: CollectResult = { minted: 0, quotes: 0, failed: 0 };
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
      this.lastCollect = result;
      return result;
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
      const msat = await this.swapToMsat(mintUrl, proofs, epoch);
      this.recordConversion(mintUrl, {
        unit,
        ehash: sumProofAmounts(proofs),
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
    ): Promise<number> {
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
          return msat;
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
