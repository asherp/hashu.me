import { formatSats, moneyUnitTicker, toMoneyUnit } from "src/js/money";
import {
  UNIT_TIH,
  formatTih,
  isDisplayUnit,
  DEFAULT_DISPLAY_UNIT,
  autoScaleDisplayUnit,
} from "src/js/hashu";
import { defineStore } from "pinia";

let reloadInterval: ReturnType<typeof setInterval> | undefined;
import { ACCOUNT_KINDS, type AccountKind } from "src/js/account-kind";

/** History or Redemptions, the lists the menu opens full screen. */
export function isListSheet(v: unknown): v is "history" | "redemptions" {
  return v === "history" || v === "redemptions";
}

/** The wallet tab to show for `tab`: Mines, Pools or Mints. Anything
 * else (History and Redemptions were tabs once) opens Mines. */
export function walletTab(tab: string): AccountKind {
  return (ACCOUNT_KINDS as readonly string[]).includes(tab)
    ? (tab as AccountKind)
    : "mines";
}
import { useMintsStore } from "./mints";
import { useLocalStorage } from "@vueuse/core";
import {
  notifyApiError,
  notifyError,
  notifySuccess,
  notifyWarning,
} from "../js/notify";
import { Clipboard } from "@capacitor/clipboard";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { formatBigIntCurrency } from "src/js/format-currency";
import { isShareUnit } from "src/js/hashpool";
import { formatShareAmount } from "./hashpool";

import ts from "typescript";
import { useSettingsStore } from "./settings";
import { usePriceStore } from "./price";

export type MutexPriority = "foreground" | "normal" | "background";

type MutexWaiter = {
  priority: MutexPriority;
  resolve: () => void;
};

// This is intentionally module-local: waiting promises are ephemeral and must
// never be persisted with UI state.
const mutexWaiters: MutexWaiter[] = [];

const mutexPriorityRank: Record<MutexPriority, number> = {
  foreground: 2,
  normal: 1,
  background: 0,
};

function nextEligibleMutexWaiterIndex(foregroundPaymentRequests: number) {
  let nextIndex = -1;

  for (let index = 0; index < mutexWaiters.length; index++) {
    const waiter = mutexWaiters[index];
    if (waiter.priority === "background" && foregroundPaymentRequests > 0) {
      continue;
    }
    if (
      nextIndex === -1 ||
      mutexPriorityRank[waiter.priority] >
        mutexPriorityRank[mutexWaiters[nextIndex].priority]
    ) {
      nextIndex = index;
    }
  }

  return nextIndex;
}

const unitTickerShortMap = {
  sat: "sats",
  usd: "USD",
  eur: "EUR",
  msat: "msats",
};

export const useUiStore = defineStore("ui", {
  state: () => ({
    hideBalance: useLocalStorage<boolean>("cashu.ui.hideBalance", false),
    tickerLong: "Satoshis",
    showInvoiceDetails: false,
    showCreateInvoiceDialog: false,
    // hashu.me: the buy screen a mine's checkout link opened makes its
    // invoice by itself, once the amount can be bought.
    checkoutAutoCreate: false,
    showSendDialog: false,
    showReceiveDialog: false,
    showReceiveEcashDrawer: false,
    // hashu.me: redeem TiH vouchers as hashrate to a pool
    showRedeemPoolDialog: false,
    // hashu.me: Pools tab > Mine, for a pool that isn't a Hashpool mine.
    showPoolMineDialog: false,
    // Pools tab > Receive and > Send sheets, and what they open.
    showPoolReceiveSheet: false,
    showPoolSendSheet: false,
    showPoolPayoutsDialog: false,
    showPoolSwapDialog: false,
    // hashu.me: the burger menu (redemptions by pool, settings)
    showMainMenu: false,
    // Seconds left before the app reloads (header refresh button or pull
    // to refresh); 0 when no reload is pending.
    reloadCountdown: 0,
    // Melt quote of a redemption to reopen the redeem sheet on (its
    // progress), set by the Redemptions tab; empty opens the form.
    redeemPoolQuote: "",
    showNumericKeyboard: false,
    // hashu.me: the wallet's tab, one per kind of account (see walletTab).
    tab: useLocalStorage("cashu.ui.tab", "mines" as string),
    // hashu.me: the account last selected on each tab (Mines, Mints), so
    // going back to a tab shows it again.
    selectedByKind: useLocalStorage(
      "hashu.ui.selectedByKind",
      {} as Record<string, string>
    ),
    // History or Redemptions, opened full screen from the burger menu.
    listSheet: "" as "" | "history" | "redemptions",
    expandHistory: useLocalStorage("cashu.ui.expandHistory", true as boolean),
    globalMutexLock: false,
    foregroundPaymentRequests: 0,
    // Number of open BottomSheet instances (they register themselves).
    openLocalSheets: 0,
    // Bump (Date.now()) to signal all open BottomSheets to close.
    closeLocalSheetsSignal: 0,
    showDebugConsole: useLocalStorage("cashu.ui.showDebugConsole", false),
    lastBalanceCached: useLocalStorage("cashu.ui.lastBalanceCached", 0),
    multinutExperimentalWarningDismissed: useLocalStorage(
      "cashu.ui.multinutExperimentalWarningDismissed",
      false
    ),
  }),
  actions: {
    /** The header's refresh: reload the app after a 3 s countdown. Called
     * again during the countdown, it cancels. Pull to refresh starts it
     * the same way (and never cancels: see startReload). */
    reloadApp() {
      if (this.reloadCountdown > 0) {
        this.unlockMutex();
        clearInterval(reloadInterval);
        this.reloadCountdown = 0;
        return;
      }
      if (this.globalMutexLock) return;
      this.lockMutex();
      this.reloadCountdown = 3;
      reloadInterval = setInterval(() => {
        this.reloadCountdown--;
        if (this.reloadCountdown <= 0) {
          clearInterval(reloadInterval);
          this.reloadCountdown = 0;
          this.unlockMutex();
          location.reload();
        }
      }, 1000);
    },
    /** Starts the refresh unless one is already counting down. */
    startReload() {
      if (this.reloadCountdown === 0) this.reloadApp();
    },
    // Whether any dialog or bottom sheet is open.
    hasOpenDialogs() {
      return Boolean(
        this.showInvoiceDetails ||
          this.showCreateInvoiceDialog ||
          this.showSendDialog ||
          this.showReceiveDialog ||
          this.showReceiveEcashDrawer ||
          this.showRedeemPoolDialog ||
          this.showPoolMineDialog ||
          this.showPoolReceiveSheet ||
          this.showPoolSendSheet ||
          this.showPoolPayoutsDialog ||
          this.showPoolSwapDialog ||
          this.openLocalSheets > 0
      );
    },
    closeDialogs() {
      this.showInvoiceDetails = false;
      this.showCreateInvoiceDialog = false;
      this.showSendDialog = false;
      this.showReceiveDialog = false;
      this.showReceiveEcashDrawer = false;
      this.showRedeemPoolDialog = false;
      this.showPoolMineDialog = false;
      this.showPoolReceiveSheet = false;
      this.showPoolSendSheet = false;
      this.showPoolPayoutsDialog = false;
      this.showPoolSwapDialog = false;
      this.closeLocalSheetsSignal = Date.now();
    },
    async lockMutex(priority: MutexPriority = "normal") {
      await new Promise<void>((resolve) => {
        mutexWaiters.push({ priority, resolve });
        this.dispatchMutexWaiters();
      });
    },
    unlockMutex() {
      this.globalMutexLock = false;
      this.dispatchMutexWaiters();
    },
    dispatchMutexWaiters() {
      if (this.globalMutexLock) return;

      const nextIndex = nextEligibleMutexWaiterIndex(
        this.foregroundPaymentRequests
      );
      if (nextIndex === -1) return;

      const [next] = mutexWaiters.splice(nextIndex, 1);
      this.globalMutexLock = true;
      next.resolve();
    },
    beginForegroundPayment() {
      this.foregroundPaymentRequests += 1;
    },
    endForegroundPayment() {
      this.foregroundPaymentRequests = Math.max(
        0,
        this.foregroundPaymentRequests - 1
      );
      this.dispatchMutexWaiters();
    },
    setTab(tab: string) {
      this.tab = walletTab(tab);
    },
    formatSat: function (value: number) {
      // hashu.me: follows the Monetary unit setting (sat, ₿, BTC, msat).
      return formatSats(value, usePriceStore().money(), navigator.language);
    },
    fromMsat: function (value: number) {
      return new Intl.NumberFormat(navigator.language).format(value) + " msat";
    },
    /** hashu.me: like formatCurrency, but with auto scale on a TiH
     * amount gets the unit that fits it, not the wallet balance:
     * "Mined 3.94 PiH" in a wallet that holds EiH. */
    formatAmountFit: function (value: number, currency: string) {
      const settings = useSettingsStore();
      if (
        currency !== UNIT_TIH ||
        !settings.hashuAutoScaleUnit ||
        useUiStore().hideBalance
      ) {
        return useUiStore().formatCurrency(value, currency);
      }
      const chosen = isDisplayUnit(settings.hashuDisplayUnit)
        ? settings.hashuDisplayUnit
        : DEFAULT_DISPLAY_UNIT;
      return formatTih(
        value,
        navigator.language,
        autoScaleDisplayUnit(chosen, value)
      );
    },
    formatCurrency: function (
      value: number | bigint,
      currency: string,
      showBalance = false
    ) {
      if (currency == undefined) {
        currency = "sat";
      }
      if (useUiStore().hideBalance && !showBalance) {
        return "****";
      }
      if (currency == UNIT_TIH) {
        const unit = useSettingsStore().hashuUnit;
        return formatTih(
          value,
          navigator.language,
          isDisplayUnit(unit) ? unit : DEFAULT_DISPLAY_UNIT
        );
      }
      // hashu.me: Hashpool mining shares, one unit per epoch.
      if (isShareUnit(currency))
        return formatShareAmount(value, currency, navigator.language);
      if (typeof value === "bigint") {
        return formatBigIntCurrency(
          value,
          currency,
          navigator.language,
          usePriceStore().money()
        );
      }
      if (currency == "sat") return this.formatSat(value);
      if (currency == "msat") return this.fromMsat(value);
      if (currency == "usd") value = value / 100;
      if (currency == "eur") value = value / 100;
      try {
        return new Intl.NumberFormat(navigator.language, {
          style: "currency",
          currency: currency,
        }).format(value);
      } catch {
        return (
          new Intl.NumberFormat(navigator.language).format(value) +
          " " +
          String(currency)
        );
      }
      // + " " +
      // currency.toUpperCase()
    },
    toggleDebugConsole() {
      this.showDebugConsole = !this.showDebugConsole;
      if (this.showDebugConsole) {
        this.enableDebugConsole();
      } else {
        this.disableDebugConsole();
      }
    },
    enableDebugConsole() {
      if (!this.showDebugConsole) {
        return;
      }
      // enable debug terminal
      const script = document.createElement("script");
      script.src = "//cdn.jsdelivr.net/npm/eruda";
      document.body.appendChild(script);
      script.onload = function () {
        // @ts-ignore
        eruda.init();
      };
    },
    disableDebugConsole() {
      // @ts-ignore
      document.querySelector("#eruda").remove();
    },
    pasteFromClipboard: async function () {
      let text = "";
      // @ts-ignore
      if (window?.Capacitor) {
        const { value } = await Clipboard.read();
        text = value;
      } else {
        text = await navigator.clipboard.readText();
      }
      return text;
    },
    vibrate: async function () {
      // @ts-ignore
      if (window.Capacitor) {
        // Haptics.impact({ style: ImpactStyle.Light });
        Haptics.vibrate({ duration: 200 });
      } else {
        navigator.vibrate(200);
      }
    },
  },
  getters: {
    tickerShort() {
      const unit = useMintsStore().activeUnit;
      if (unit == "sat") {
        return moneyUnitTicker(toMoneyUnit(useSettingsStore().moneyUnit));
      } else {
        return unitTickerShortMap[unit as keyof typeof unitTickerShortMap];
      }
    },
    ndefSupported(): boolean {
      //console.log(`window.Capacitor.getPlatform() = ${window.Capacitor.getPlatform()}`)
      // @ts-ignore
      if (window.Capacitor.getPlatform() !== "web") {
        return false;
      }
      return "NDEFReader" in globalThis;
    },
    canPasteFromClipboard() {
      return (
        window.isSecureContext &&
        navigator.clipboard &&
        navigator.clipboard.readText
      );
    },
    webShareSupported(): boolean {
      return "share" in navigator;
    },
  },
});
