import { defineStore } from "pinia";
import { useSettingsStore } from "./settings";
import { useLocalStorage } from "@vueuse/core";
import axios from "axios";
import {
  noRigRunning,
  parseMineEfficiency,
  type MineEfficiency,
} from "src/js/energy";
import { toMoneyUnit, type Money } from "src/js/money";
import {
  epochPrices,
  hashpriceUrl,
  hashuInfoUrl,
  parsePriceTiers,
  parseSeller,
  tierMsatPerPih,
  type HashuMintPrice,
  type PriceTier,
  type MineSeller,
  type MintDelivery,
} from "src/js/hashu";

export const usePriceStore = defineStore("price", {
  state: () => ({
    bitcoinPrice: useLocalStorage("cashu.price.bitcoinPrice", 0 as number),
    bitcoinPriceLastUpdated: useLocalStorage(
      "cashu.price.bitcoinPriceLastUpdated",
      0 as number
    ),
    bitcoinPriceMinRefreshInterval: 60_000,
    bitcoinPrices: useLocalStorage(
      "cashu.price.bitcoinPrices",
      {} as Record<string, number>
    ),
    // hashu.me: msat per PiH by mint URL, from each Hashu mint's
    // /checkout/api/info. Missing for mints that don't publish a price.
    hashuPrices: useLocalStorage(
      "hashu.price.msatPerPih",
      {} as Record<
        string,
        {
          msatPerPih: number;
          /** Price by purchase size; one tier or none: msatPerPih. */
          tiers?: PriceTier[];
          minRedeemTih?: number;
          usdtPerPih?: number;
          updated: number;
        }
      >
    ),
    // hashu.me: msat per PiH by mint URL and epoch, from each mine's
    // /v1/hashu/hashprice: what that epoch's hashes sell for now. Not
    // persisted; without it the mine's one price applies.
    hashuEpochPrices: {} as Record<string, Record<number, number>>,
    // Delivery figures by mint URL, for redemption time estimates. Not
    // persisted: they go stale in minutes.
    hashuDelivery: {} as Record<string, MintDelivery & { updated: number }>,
    // Backup pools each Hashu mint takes per redemption (0 = none, so the
    // wallet leaves them out of the request). Not persisted.
    hashuMaxFallbackPools: {} as Record<string, number>,
    // Mints whose redemptions take a stop key (stop, pause, resume from
    // the wallet). Not persisted.
    hashuRedeemerControls: {} as Record<string, boolean>,
    // Mints that test a pool before a redemption (pool-check API). Not
    // persisted.
    hashuPoolCheck: {} as Record<string, boolean>,
    /** Pools each mine redeems to (`redeem_pools`); absent: any pool. */
    hashuRedeemPools: {} as Record<string, string[]>,
    // On-chain rail of each Hashu mint (`onchain` in /checkout/api/info):
    // network, confirmations and the smallest order in sats. Missing when
    // the mint has the rail off. Not persisted.
    hashuOnchain: {} as Record<
      string,
      { network: string; confirmations: number; minSats: number }
    >,
    // What each Hashu mint can sell now, for the buy amount slider. Not
    // persisted: stock moves with every sale. availableTih null = the mint
    // does not cap sales by capacity.
    // Ehash pools each Hashu mine swaps for TiH (`ehash_mints` in
    // /checkout/api/info); missing or empty: none. Not persisted.
    hashuEhashMints: {} as Record<string, string[]>,
    /** Per Hashu mine: ehash pools whose redemptions it mines to its own
     * key and passes on (`ehash_sweep` in its info). */
    hashuEhashSweep: {} as Record<string, string[]>,
    // Sat mints each Hashu mine takes ecash from (`sat_mints`), and
    // whether it holds that ecash and melts it in batches (`sats_held`):
    // then a purchase sends ecash with no Lightning fee. Not persisted.
    hashuSatMints: {} as Record<string, string[]>,
    hashuSatsHeld: {} as Record<string, boolean>,
    // Efficiency each Hashu mine states for its rigs (`efficiency` in
    // /checkout/api/info). Kept between visits, and while no rig is
    // running (the mine then states nothing, but its stated rigs haven't
    // changed). Dropped when a running rig has no stated figure: energy
    // is never guessed.
    hashuEfficiency: useLocalStorage(
      "hashu.price.efficiency",
      {} as Record<string, MineEfficiency>
    ),
    // Seller each Hashu mine names, with its terms link (`seller` in
    // /checkout/api/info); null when it names none. Kept between visits so
    // a cached price can't skip the terms on a first buy.
    hashuSeller: useLocalStorage(
      "hashu.price.seller",
      {} as Record<string, MineSeller | null>
    ),
    hashuStock: {} as Record<
      string,
      {
        availableTih: number | null;
        maxTih?: number;
        minBuyTih?: number;
        updated: number;
      }
    >,
  }),
  actions: {
    fetchBitcoinPrice: async function () {
      const settingsStore = useSettingsStore();
      if (!settingsStore.getBitcoinPrice) {
        this.bitcoinPrice = 0;
        this.bitcoinPriceLastUpdated = 0;
        this.bitcoinPrices = {};
        console.log("Not fetching bitcoin price, disabled in settings");
        return;
      }
      if (
        Date.now() - this.bitcoinPriceLastUpdated <
        this.bitcoinPriceMinRefreshInterval
      ) {
        console.log(
          `Not fetching bitcoin price, last updated ${
            Date.now() - this.bitcoinPriceLastUpdated
          }ms ago: ${this.bitcoinPrice}`
        );
        return;
      }
      try {
        const { data } = await axios.get(
          "https://api.coinbase.com/v2/exchange-rates?currency=BTC"
        );
        this.bitcoinPrices = data.data.rates;
        // Update the main bitcoinPrice to current selected currency for backward compatibility
        this.bitcoinPrice =
          data.data.rates[settingsStore.bitcoinPriceCurrency] ||
          data.data.rates.USD;
        this.bitcoinPriceLastUpdated = Date.now();
      } catch (error) {
        console.error("Failed to fetch bitcoin price:", error);
      }
    },
    /** Fetch a Hashu mint's voucher price; quietly skips non-Hashu mints. */
    fetchHashuPrice: async function (mintUrl: string) {
      if (!mintUrl) return;
      const cached = this.hashuPrices[mintUrl];
      if (
        cached &&
        Date.now() - cached.updated < this.bitcoinPriceMinRefreshInterval
      ) {
        return;
      }
      await this.fetchHashuInfo(mintUrl);
    },
    /** Fetch a Hashu mint's info now: its price and delivery figures. */
    fetchHashuInfo: async function (mintUrl: string) {
      if (!mintUrl) return;
      try {
        const { data } = await axios.get<HashuMintPrice>(
          hashuInfoUrl(mintUrl),
          { timeout: 5000 }
        );
        this.hashuRedeemerControls = {
          ...this.hashuRedeemerControls,
          [mintUrl]: data?.redeemer_controls === true,
        };
        this.hashuPoolCheck = {
          ...this.hashuPoolCheck,
          [mintUrl]: data?.pool_check === true,
        };
        const redeemPools = { ...this.hashuRedeemPools };
        if (Array.isArray(data?.redeem_pools))
          redeemPools[mintUrl] = data.redeem_pools.filter(
            (p): p is string => typeof p === "string"
          );
        else delete redeemPools[mintUrl];
        this.hashuRedeemPools = redeemPools;
        this.hashuMaxFallbackPools = {
          ...this.hashuMaxFallbackPools,
          [mintUrl]: Math.max(
            0,
            Math.floor(Number(data?.max_fallback_pools) || 0)
          ),
        };
        const pools = Array.isArray((data as any)?.ehash_mints)
          ? ((data as any).ehash_mints as unknown[]).filter(
              (u): u is string => typeof u === "string"
            )
          : [];
        const ehash = { ...this.hashuEhashMints };
        if (pools.length) ehash[mintUrl] = pools;
        else delete ehash[mintUrl];
        this.hashuEhashMints = ehash;
        const sweeps = Array.isArray((data as any)?.ehash_sweep)
          ? ((data as any).ehash_sweep as unknown[]).filter(
              (u): u is string => typeof u === "string"
            )
          : [];
        const sweep = { ...this.hashuEhashSweep };
        if (sweeps.length) sweep[mintUrl] = sweeps;
        else delete sweep[mintUrl];
        this.hashuEhashSweep = sweep;
        const satMints = Array.isArray((data as any)?.sat_mints)
          ? ((data as any).sat_mints as unknown[]).filter(
              (u): u is string => typeof u === "string"
            )
          : [];
        const sats = { ...this.hashuSatMints };
        if (satMints.length) sats[mintUrl] = satMints;
        else delete sats[mintUrl];
        this.hashuSatMints = sats;
        this.hashuSatsHeld = {
          ...this.hashuSatsHeld,
          [mintUrl]: (data as any)?.sats_held === true,
        };
        // null: the mine names no seller (known, unlike a missing entry).
        this.hashuSeller = {
          ...this.hashuSeller,
          [mintUrl]: parseSeller(data?.seller, mintUrl),
        };
        const rawEff = (data as any)?.efficiency;
        const eff = parseMineEfficiency(rawEff);
        const effs = { ...this.hashuEfficiency };
        if (eff) effs[mintUrl] = eff;
        else if (noRigRunning(rawEff)) {
          // Nothing to state with every rig idle (a restart, a pause):
          // keep the last stated figure, with no power drawn now.
          if (effs[mintUrl]) effs[mintUrl] = { ...effs[mintUrl], watts: 0 };
        } else delete effs[mintUrl];
        this.hashuEfficiency = effs;
        const oc = data?.onchain;
        const onchain = { ...this.hashuOnchain };
        if (oc && typeof oc === "object") {
          onchain[mintUrl] = {
            network: String(oc.network || ""),
            confirmations: Math.max(
              1,
              Math.floor(Number(oc.confirmations) || 1)
            ),
            minSats: Math.max(0, Math.floor(Number(oc.min_sats) || 0)),
          };
        } else {
          delete onchain[mintUrl];
        }
        this.hashuOnchain = onchain;
        if (data && typeof data === "object" && "available_tih" in data) {
          const av = data.available_tih;
          this.hashuStock = {
            ...this.hashuStock,
            [mintUrl]: {
              availableTih:
                av == null ? null : Math.max(0, Math.floor(Number(av) || 0)),
              maxTih: Number(data.max_tih) || undefined,
              minBuyTih: Number(data.min_buy_tih) || undefined,
              updated: Date.now(),
            },
          };
        }
        const d = data?.delivery;
        // hashrate_hs is null while the mint has seen no shares yet.
        if (d && typeof d === "object") {
          this.hashuDelivery = {
            ...this.hashuDelivery,
            [mintUrl]: {
              hashrate_hs: Number(d.hashrate_hs) || 0,
              window_s: d.window_s,
              // Newer mines keep these private (null).
              queue_tih: d.queue_tih == null ? null : Number(d.queue_tih) || 0,
              open_redemptions:
                d.open_redemptions == null
                  ? null
                  : Number(d.open_redemptions) || 0,
              rigs: d.rigs == null ? null : Number(d.rigs) || 0,
              start_in_s:
                d.start_in_s == null ? null : Math.max(0, Number(d.start_in_s)),
              min_run_s:
                d.min_run_s == null ? null : Math.max(0, Number(d.min_run_s)),
              rigs_down_since_ms:
                d.rigs_down_since_ms == null
                  ? null
                  : Number(d.rigs_down_since_ms) || null,
              finish_curve: parseFinishCurve(d.finish_curve),
              available_hashrate_hs:
                Number(d.available_hashrate_hs) > 0
                  ? Number(d.available_hashrate_hs)
                  : null,
              updated: Date.now(),
            },
          };
        }
        const msatPerPih = Number(data?.msat_per_pih);
        if (!Number.isFinite(msatPerPih) || msatPerPih <= 0) return;
        this.hashuPrices = {
          ...this.hashuPrices,
          [mintUrl]: {
            msatPerPih,
            tiers: parsePriceTiers(data?.price_tiers),
            minRedeemTih: Number(data?.min_redeem_tih) || undefined,
            usdtPerPih: Number(data?.usdt_per_pih) || undefined,
            updated: Date.now(),
          },
        };
      } catch (error) {
        console.debug(`No Hashu info from ${mintUrl}:`, error);
        return;
      }
      await this.fetchHashuEpochPrices(mintUrl);
    },
    /** Fetch a Hashu mine's price per epoch; older mines lack the route. */
    fetchHashuEpochPrices: async function (mintUrl: string) {
      try {
        const { data } = await axios.get(hashpriceUrl(mintUrl), {
          timeout: 5000,
        });
        this.hashuEpochPrices = {
          ...this.hashuEpochPrices,
          [mintUrl]: epochPrices(data),
        };
      } catch (error) {
        console.debug(`No hash price per epoch from ${mintUrl}:`, error);
      }
    },
    /**
     * hashu.me: the Monetary unit setting with the rates it needs: USD per
     * BTC from the price feed (Coinbase), and for prices the mint's own
     * USDT price when it publishes one.
     */
    money: function (mintUrl?: string): Money {
      const unit = toMoneyUnit(useSettingsStore().moneyUnit);
      return {
        unit,
        usdPerBtc: Number(this.bitcoinPrices?.USD) || undefined,
        usdtPerPih: mintUrl
          ? this.hashuPrices[mintUrl]?.usdtPerPih || undefined
          : undefined,
      };
    },
    msatPerPihForMint: function (mintUrl: string): number {
      return this.hashuPrices[mintUrl]?.msatPerPih || 0;
    },
    /**
     * What `epoch`'s hashes sell for at `mintUrl`, msat per PiH: the
     * mine's own price for that epoch when it publishes one, else its one
     * price. 0 when neither is known.
     */
    msatPerPihFor: function (mintUrl: string, epoch?: number | null): number {
      if (epoch != null) {
        const msat = this.hashuEpochPrices[mintUrl]?.[epoch];
        if (msat && msat > 0) return msat;
      }
      return this.msatPerPihForMint(mintUrl);
    },
    /**
     * What a purchase of `tih` pays at `mintUrl`, msat per PiH: its size
     * tier, or `epoch`'s own price where that differs from the mine's
     * price now. 0 when unknown.
     */
    msatPerPihForAmount: function (
      mintUrl: string,
      tih: number,
      epoch?: number | null
    ): number {
      const p = this.hashuPrices[mintUrl];
      const byEpoch = this.msatPerPihFor(mintUrl, epoch);
      if (!p || byEpoch !== p.msatPerPih) return byEpoch;
      return tierMsatPerPih(p.tiers, tih, p.msatPerPih);
    },
    updateBitcoinPriceForCurrentCurrency: function () {
      const settingsStore = useSettingsStore();
      // Update the main bitcoinPrice to reflect the current selected currency
      this.bitcoinPrice =
        this.bitcoinPrices[settingsStore.bitcoinPriceCurrency] ||
        this.bitcoinPrice;
    },
  },
  getters: {
    currentCurrencyPrice(): number {
      const settingsStore = useSettingsStore();
      return (
        this.bitcoinPrices[settingsStore.bitcoinPriceCurrency] ||
        this.bitcoinPrice
      );
    },
  },
});

/** A mine's `delivery.finish_curve`: `[tih, seconds]` pairs with both
 * numbers finite and at least 0, amounts rising; anything else dropped. */
export function parseFinishCurve(v: unknown): [number, number][] {
  if (!Array.isArray(v)) return [];
  const out: [number, number][] = [];
  for (const p of v) {
    if (!Array.isArray(p)) continue;
    const a = Number(p[0]);
    const s = Number(p[1]);
    if (!Number.isFinite(a) || !Number.isFinite(s) || a <= 0 || s < 0) continue;
    if (out.length && a <= out[out.length - 1][0]) continue;
    out.push([a, s]);
  }
  return out;
}
