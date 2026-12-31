import {
  DEFAULT_DISPLAY_UNIT,
  autoScaleDisplayUnit,
  isDisplayUnit,
  isEnergyDisplayUnit,
  activeEnergyJPerTh,
  usableDisplayUnit,
  type DisplayUnit,
  type UnitSystem,
  DEFAULT_SYSTEM_UNIT,
  unitSystemOf,
} from "src/js/hashu";
import { DEFAULT_MONEY_UNIT, type MoneyUnit } from "src/js/money";
import {
  POOL_PRESETS,
  hashrateUnitFor,
  type PlainPoolPolicy,
  type SavedPool,
  type SpeedUnit,
} from "src/js/hashu-redeem";
import { defineStore } from "pinia";
import { useMintsStore } from "src/stores/mints";
import { useLocalStorage } from "@vueuse/core";
import type { ChimeStyle } from "src/js/share-notes";

const defaultNostrRelays = [
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.primal.net",
];

/** What the wallet does with expired epochs (see hashuExpiredMode). */
export type ExpiredMode = "later" | "ehash";

/** J/TH the wallet assumes where a mine states none (modern rigs). */
export const DEFAULT_ASSUMED_J_PER_TH = "17";

export const useSettingsStore = defineStore("settings", {
  state: () => {
    return {
      getBitcoinPrice: useLocalStorage<boolean>(
        "cashu.settings.getBitcoinPrice",
        true
      ),
      bitcoinPriceCurrency: useLocalStorage<string>(
        "cashu.settings.bitcoinPriceCurrency",
        "USD"
      ),
      checkSentTokens: useLocalStorage<boolean>(
        "cashu.settings.checkSentTokens",
        true
      ),
      checkIncomingInvoices: useLocalStorage<boolean>(
        "cashu.settings.checkIncomingInvoices",
        true
      ),
      periodicallyCheckIncomingInvoices: useLocalStorage<boolean>(
        "cashu.settings.periodicallyCheckIncomingInvoices",
        true
      ),
      checkInvoicesOnStartup: useLocalStorage<boolean>(
        "cashu.settings.checkInvoicesOnStartup",
        true
      ),
      useWebsockets: useLocalStorage<boolean>(
        "cashu.settings.useWebsockets",
        true
      ),
      defaultNostrRelays: useLocalStorage<string[]>(
        "cashu.settings.defaultNostrRelays",
        defaultNostrRelays
      ),
      includeFeesInSendAmount: useLocalStorage<boolean>(
        "cashu.settings.includeFeesInSendAmount",
        false
      ),
      // hashu.me: the language "Show as words" writes in (src/js/glossia.ts
      // WORDS_LANGUAGES). Reading words back tries every language.
      wordsLanguage: useLocalStorage<string>(
        "cashu.settings.wordsLanguage",
        "english/bip39"
      ),
      nfcEncoding: useLocalStorage<string>(
        "cashu.settings.nfcEncoding",
        "weburl"
      ),
      useNumericKeyboard: useLocalStorage<boolean>(
        "cashu.settings.useNumericKeyboard",
        false
      ),
      enableReceiveSwaps: useLocalStorage<boolean>(
        "cashu.settings.enableReceiveSwaps",
        true
      ),
      showNfcButtonInDrawer: useLocalStorage(
        "cashu.ui.showNfcButtonInDrawer",
        true
      ),
      autoPasteEcashReceive: useLocalStorage(
        "cashu.settings.autoPasteEcashReceive",
        true
      ),
      auditorEnabled: useLocalStorage<boolean>(
        "cashu.settings.auditorEnabled",
        true
      ),
      auditorUrl: useLocalStorage<string>(
        "cashu.settings.auditorUrl",
        "https://audit.8333.space"
      ),
      auditorApiUrl: useLocalStorage<string>(
        "cashu.settings.auditorApiUrl",
        "https://api.audit.8333.space"
      ),
      // hashu.me: unit for showing bitcoin amounts and prices (sat, ₿, BTC,
      // msat). Replaces Cashu.me's "Use ₿ symbol" toggle (cashu.settings.bip177).
      moneyUnit: useLocalStorage<MoneyUnit>(
        "hashu.settings.moneyUnit",
        DEFAULT_MONEY_UNIT
      ),
      // hashu.me: unit for showing TiH amounts (TiH, PiH, EiH, ZiH, THh, PHh, EHh, THd, PHd, EHd).
      hashuDisplayUnit: useLocalStorage<DisplayUnit>(
        "hashu.settings.displayUnit",
        DEFAULT_DISPLAY_UNIT
      ),
      // hashu.me: with the ehash display unit, the ehash pool (mint URL)
      // whose ehash amounts count in: each pool defines ehash's size itself.
      hashuEhashMint: useLocalStorage<string>("hashu.settings.ehashMint", ""),
      // hashu.me: auto scale, on by default. Shows hashes in the chosen
      // unit's family at the scale of the wallet balance (e.g. PHd instead
      // of 1,200 THd).
      hashuAutoScaleUnit: useLocalStorage<boolean>(
        "hashu.settings.autoScaleUnit",
        true
      ),
      // hashu.me: J/TH to assume for energy units where a mine states none
      // ("" = none: those amounts show hashes). Only the efficiency itself shows "*".
      // Default 17 J/TH (modern rigs). New key: the old one stored "" for
      // everyone, so the default would not reach existing wallets.
      hashuAssumedJPerTh: useLocalStorage<string>(
        "hashu.settings.assumedEfficiency",
        DEFAULT_ASSUMED_J_PER_TH
      ),
      // hashu.me: each unit system's last pick (unit + auto scale), kept
      // while another system is in use. The system in use lives in
      // hashuDisplayUnit / hashuAutoScaleUnit.
      hashuUnitPicks: useLocalStorage<
        Partial<Record<UnitSystem, { unit: DisplayUnit; auto: boolean }>>
      >("hashu.settings.unitPicks", {}),
      // hashu.me: Hashpool mines. Collect credited shares when the mine is
      // opened (on by default); swap paid epochs for msat on their own
      // (on by default, as Hashpool's own wallet does; off, the user taps
      // "Convert to sats").
      hashpoolAutoCollect: useLocalStorage<boolean>(
        "hashu.settings.hashpoolAutoCollect",
        true
      ),
      hashpoolAutoConvert: useLocalStorage<boolean>(
        "hashu.settings.hashpoolAutoConvert",
        true
      ),
      // hashu.me: each share landing on a redemption's bar plays a note
      // (src/js/share-audio.ts). Off by default.
      shareSounds: useLocalStorage<boolean>(
        "hashu.settings.shareSounds",
        false
      ),
      // ...and keep playing while the wallet is out of view, each note as
      // its share arrives (nothing is drawn then). On by default.
      shareSoundsBackground: useLocalStorage<boolean>(
        "hashu.settings.shareSoundsBackground",
        true
      ),
      // ...and how a finished redemption's chime goes (src/js/share-notes.ts
      // ChimeStyle). Low to high by default.
      shareChimeStyle: useLocalStorage<ChimeStyle>(
        "hashu.settings.shareChimeStyle",
        "rising"
      ),
      // ...and the spacing, ms: between shares' notes when many come at
      // once (a jump, a fast replay), and between a chime's notes
      // (src/js/share-audio.ts setSoundSpacing).
      shareNoteGapMs: useLocalStorage<number>(
        "hashu.settings.shareNoteGapMs",
        60
      ),
      shareChimeStepMs: useLocalStorage<number>(
        "hashu.settings.shareChimeStepMs",
        180
      ),
      // ...and the instrument they play on (src/js/share-voices.ts).
      shareVoice: useLocalStorage<string>("hashu.settings.shareVoice", "tone"),
      // ...and how loud, percent.
      shareVolume: useLocalStorage<number>("hashu.settings.shareVolume", 100),
      // hashu.me: share replay speed (src/js/share-replay.ts REPLAY_RATES),
      // one for every redemption (Asher 12-27). Real time by default.
      replayRate: useLocalStorage<number>("hashu.settings.replayRate", 1),
      // hashu.me: what happens to expired epochs while the app is open:
      // "ehash" claims the pool's ehash, "later" leaves the Claim button on
      // the mine card. Decide later by default. (A former "roll" choice,
      // 1:1 into the current epoch, reads as "later": sealed epochs pay
      // ehash only.)
      // Each mine has its own choice (hashuExpiredModes, set on the mine
      // card's settings page); this one is only what a mine with no choice
      // of its own follows: the app-wide choice wallets made before.
      hashuExpiredMode: useLocalStorage<ExpiredMode>(
        "hashu.settings.expiredEpochs",
        "later"
      ),
      // hashu.me: each mine's own expired epochs choice, by mine URL.
      hashuExpiredModes: useLocalStorage<Record<string, ExpiredMode>>(
        "hashu.settings.expiredEpochsByMine",
        {}
      ),
      // hashu.me: the pool and worker that redemptions send hashrate to.
      // Set during onboarding or in Settings > Pool, used by Redeem to pool.
      hashuPoolId: useLocalStorage<string>(
        "hashu.settings.poolId",
        POOL_PRESETS[0].id
      ),
      hashuPoolUrl: useLocalStorage<string>("hashu.settings.poolUrl", ""),
      hashuWorkerName: useLocalStorage<string>("hashu.settings.workerName", ""),
      hashuWorkerPassword: useLocalStorage<string>(
        "hashu.settings.workerPassword",
        ""
      ),
      // Backup pools, tried in order when the main pool can't be reached
      // or refuses the work. Same fields as the main pool.
      hashuFallbackPools: useLocalStorage<SavedPool[]>(
        "hashu.settings.fallbackPools",
        []
      ),
      // hashu.me: what to do when the pool test finds a plain (unencrypted)
      // stratum link: "block" asks for a second tap ("Redeem anyway") and
      // auto mine holds off; "warn" shows the warning but goes ahead;
      // "allow" goes ahead without it.
      hashuPlainPools: useLocalStorage<PlainPoolPolicy>(
        "hashu.settings.plainPools",
        "block"
      ),
      // hashu.me: talk to a mine over its .onion address (listed in its
      // info) when this browser can reach it, e.g. in Tor Browser.
      mineOnionRoutes: useLocalStorage<boolean>(
        "hashu.settings.mineOnionRoutes",
        true
      ),
      multinutEnabled: useLocalStorage<boolean>(
        "cashu.settings.multinutEnabled",
        false
      ),
      nostrMintBackupEnabled: useLocalStorage<boolean>(
        "cashu.settings.nostrMintBackupEnabled",
        true
      ),
    };
  },
  getters: {
    /** hashu.me: what happens to this mine's expired epochs: its own
     * choice, else the earlier app-wide one. */
    expiredModeFor(state): (mintUrl: string) => ExpiredMode {
      return (mintUrl) => {
        const own = state.hashuExpiredModes?.[mintUrl];
        if (own === "later" || own === "ehash") return own;
        if (own) return "later";
        return state.hashuExpiredMode === "ehash" ? "ehash" : "later";
      };
    },
    /**
     * hashu.me: the unit to show hashes in right now. The chosen display
     * unit, or with auto scale on, its family member that suits the
     * wallet balance in TiH across mints.
     */
    hashuUnit(state): DisplayUnit {
      const raw = isDisplayUnit(state.hashuDisplayUnit)
        ? state.hashuDisplayUnit
        : DEFAULT_DISPLAY_UNIT;
      // An energy unit stays chosen while the active mine states no
      // efficiency (and none is assumed): amounts at a mine that does
      // state one (atEfficiency) show energy, the rest hashes (formatTih).
      if (isEnergyDisplayUnit(raw) && activeEnergyJPerTh() === null) {
        return raw;
      }
      const chosen = usableDisplayUnit(raw);
      if (!state.hashuAutoScaleUnit) return chosen;
      return autoScaleDisplayUnit(chosen, useMintsStore().totalTihBalance);
    },
    /** hashu.me: like hashuUnit, but with auto scale the unit fits `tih`
     * itself, not the wallet balance (pool totals, worker rows). */
    hashuUnitFit(state): (tih: number | bigint) => DisplayUnit {
      return (tih) => {
        const raw = isDisplayUnit(state.hashuDisplayUnit)
          ? state.hashuDisplayUnit
          : DEFAULT_DISPLAY_UNIT;
        if (isEnergyDisplayUnit(raw) && activeEnergyJPerTh() === null) {
          return raw;
        }
        const chosen = usableDisplayUnit(raw);
        if (!state.hashuAutoScaleUnit) return chosen;
        return autoScaleDisplayUnit(chosen, tih);
      };
    },
    /** hashu.me: the unit system in use (Binary, Decimal or Energy). */
    hashuUnitSystem(state): UnitSystem {
      return unitSystemOf(state.hashuDisplayUnit);
    },
    /** hashu.me: speeds auto scale with the system's Auto scale. */
    hashuAutoScaleSpeed(state): boolean {
      return state.hashuAutoScaleUnit;
    },
    /** hashu.me: the speed unit, set by the unit system: the one that goes
     * with the hash unit (PiH -> PiH/s, THd -> TH/s, kWh -> W). With
     * hashuAutoScaleSpeed, each speed is shown in its family's best fit. */
    hashuRateUnit(): SpeedUnit {
      // Energy goes with power (shown as TH/s where none is stated).
      if (isEnergyDisplayUnit(this.hashuUnit)) return "W";
      return hashrateUnitFor(this.hashuUnit).label as SpeedUnit;
    },
  },
  actions: {
    /** hashu.me: switch unit system, keeping the old one's pick and
     * restoring the new one's (or its default). */
    setUnitSystem(sys: UnitSystem) {
      const current = this.hashuUnitSystem;
      if (sys === current) return;
      const picks = {
        ...this.hashuUnitPicks,
        [current]: {
          unit: this.hashuDisplayUnit,
          auto: this.hashuAutoScaleUnit,
        },
      };
      const next = picks[sys];
      this.hashuUnitPicks = picks;
      this.hashuDisplayUnit =
        next && unitSystemOf(next.unit) === sys
          ? next.unit
          : DEFAULT_SYSTEM_UNIT[sys];
      this.hashuAutoScaleUnit = next ? next.auto : true;
    },
    /** hashu.me: set one mine's expired epochs choice. */
    setExpiredMode(mintUrl: string, mode: ExpiredMode) {
      this.hashuExpiredModes = { ...this.hashuExpiredModes, [mintUrl]: mode };
    },
  },
});
