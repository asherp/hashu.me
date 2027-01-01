<template>
  <div class="row q-col-gutter-y-md justify-center q-pt-sm q-pb-md">
    <div class="col-12 col-sm-11 col-md-8 text-center q-gutter-y-md">
      <StorageFullBanner />
      <LostDataBanner />
      <FinishSetupBanner />
      <NoMintWarnBanner v-if="mints.length == 0" />
      <BalanceView v-else :set-tab="setTab" />
      <div
        class="row items-center justify-center no-wrap q-mb-none q-mx-none q-px-none q-pt-lg q-pb-md position-relative"
      >
        <div class="col-6 q-mb-md flex justify-center items-center">
          <q-btn
            rounded
            dense
            data-testid="wallet-receive"
            class="q-px-md q-mr-md wallet-action-btn"
            color="primary"
            @click="openReceive"
          >
            <div class="button-content">
              <span>{{ $t("WalletPage.actions.receive.label") }}</span>
            </div>
          </q-btn>
        </div>

        <transition appear enter-active-class="animated pulse">
          <div class="scan-button-container">
            <q-btn size="lg" outline color="primary" flat @click="showCamera">
              <ScanIcon size="2em" />
            </q-btn>
          </div>
        </transition>

        <!-- button to showSendDialog -->
        <div class="col-6 q-mb-md flex justify-center items-center">
          <q-btn
            rounded
            dense
            data-testid="wallet-send"
            class="q-px-md q-ml-md wallet-action-btn"
            color="primary"
            @click="openSend"
          >
            <div class="button-content">
              <span>{{ $t("WalletPage.actions.send.label") }}</span>
            </div>
          </q-btn>
        </div>
        <ReceiveDialog v-model="showReceiveDialog" />
        <SendDialog v-model="showSendDialog" />
        <!-- hashu.me: Send for the future epoch picked on a mine's card -->
        <EpochSendDialog v-model="showEpochSendDialog" />
      </div>
      <!-- ///////////////////////////////////////////
      ////////////////// TABLES /////////////////
      /////////////////////////////////////////// -->
      <q-expansion-item expand-icon-class="hidden" v-model="expandHistory">
        <template v-slot:header="{ expanded }">
          <q-item-section class="item-center text-center">
            <span
              ><q-icon
                color="primary"
                :name="expanded ? 'keyboard_arrow_up' : 'keyboard_arrow_down'"
            /></span>
          </q-item-section>
        </template>
        <q-tabs
          v-model="tab"
          no-caps
          :class="$q.dark.isActive ? 'bg-dark' : 'bg-white'"
        >
          <!-- hashu.me: one tab per kind of account. History and
               Redemptions open from the burger menu. -->
          <q-tab
            v-for="t in walletTabs"
            :key="t"
            :name="t"
            class="text-secondary"
            :data-testid="`tab-${t}`"
            :label="$t(`WalletPage.tabs.${t}.label`)"
          ></q-tab>
        </q-tabs>

        <q-tab-panels
          :class="$q.dark.isActive ? 'bg-dark' : 'bg-white'"
          v-model="tab"
          animated
        >
          <q-tab-panel
            v-for="t in walletTabs"
            :key="t"
            :name="t"
            class="q-px-sm"
          >
            <MintSettings :kind="t" />
          </q-tab-panel>
        </q-tab-panels>
      </q-expansion-item>

      <div style="margin-bottom: 0rem">
        <div class="row q-pt-sm">
          <div class="col-12 q-pt-xs">
            <q-btn
              class="q-mx-xs q-px-sm q-my-sm"
              outline
              size="0.6rem"
              v-if="
                getPwaDisplayMode() == 'browser' &&
                deferredPWAInstallPrompt != null
              "
              color="primary"
              @click="triggerPwaInstall()"
              ><b>{{ $t("WalletPage.install.text") }}</b
              ><q-tooltip>{{
                $t("WalletPage.install.tooltip")
              }}</q-tooltip></q-btn
            >
          </div>
        </div>
      </div>

      <iOSPWAPrompt />
      <AndroidPWAPrompt />
    </div>

    <!-- BOTTOM LIGHTNING BUTTONS -->

    <!-- DIALOGS  -->

    <!-- INPUT PARSER  -->
    <PayInvoiceDialog v-model="payInvoiceData.show" />
    <RedeemPoolDialog />
    <BuyHashesDialog />
    <MineTermsDialog />
    <HashpoolMinerDialog />
    <PoolMineDialog />
    <PoolActionSheet
      v-model="showPoolReceiveSheet"
      testid="pool-receive-sheet"
      :title="$t('PoolSheets.receive_title', { pool: shownPoolName })"
      :rows="poolReceiveRows"
      @pick="onPoolReceive"
    />
    <PoolActionSheet
      v-model="showPoolSendSheet"
      testid="pool-send-sheet"
      :title="$t('PoolSheets.send_title', { pool: shownPoolName })"
      :rows="poolSendRows"
      :empty="$t('PoolSheets.send_empty', { pool: shownPoolName })"
      @pick="onPoolSend"
    />
    <PoolPayoutsDialog />
    <PoolSwapDialog />

    <!-- hashu.me: History and Redemptions, opened from the burger menu -->
    <q-dialog
      v-model="showListSheet"
      maximized
      no-route-dismiss
      transition-show="slide-up"
      transition-hide="slide-down"
    >
      <q-card
        class="column no-wrap"
        :class="$q.dark.isActive ? 'bg-dark' : 'bg-white'"
        :data-testid="`list-sheet-${listSheet}`"
      >
        <q-toolbar class="q-pt-sm">
          <q-btn
            flat
            round
            dense
            icon="arrow_back_ios_new"
            color="primary"
            data-testid="list-sheet-close"
            @click="listSheet = ''"
          />
          <q-toolbar-title class="text-weight-medium">
            {{ listSheet ? $t(`WalletPage.tabs.${listSheet}.label`) : "" }}
          </q-toolbar-title>
        </q-toolbar>
        <div class="col scroll">
          <div class="q-px-md q-pb-xl" style="max-width: 800px; margin: 0 auto">
            <template v-if="listSheet === 'history'">
              <HistoryTable v-if="historyHydrated" />
              <q-skeleton
                v-else
                type="rect"
                height="260px"
                class="q-mx-auto"
                style="max-width: 500px"
              />
            </template>
            <RedemptionsTable
              v-else-if="listSheet === 'redemptions' && historyHydrated"
            />
          </div>
        </div>
      </q-card>
    </q-dialog>

    <!-- QR CODE SCANNER  -->
    <q-dialog v-model="camera.show" backdrop-filter="blur(2px) brightness(60%)">
      <QrcodeReader @decode="decodeQR" />
    </q-dialog>

    <!-- WELCOME DIALOG  -->
    <WelcomeDialog
      :welcome-dialog="welcomeDialog"
      :trigger-pwa-install="triggerPwaInstall"
      :set-tab="setTab"
      :get-pwa-display-mode="getPwaDisplayMode"
      :set-welcome-dialog-seen="setWelcomeDialogSeen"
    />

    <!-- INVOICE DETAILS  -->
    <CreateInvoiceDialog v-model="showCreateInvoiceDialog" />
    <InvoiceDetailDialog v-model="showInvoiceDetails" />

    <!-- SEND TOKENS DIALOG  -->
    <SendTokenDialog v-model="showSendTokens" />

    <!-- RECEIVE TOKENS DIALOG  -->
    <ReceiveTokenDialog v-model="showReceiveTokens" />
  </div>
</template>
<style>
* {
  touch-action: manipulation;
}

.keypad {
  display: grid;
  grid-gap: 8px;
  grid-template-columns: repeat(4, 1fr);
  grid-template-rows: repeat(4, 1fr);
}

.keypad .btn {
  height: 100%;
}

.keypad .btn-confirm {
  grid-area: 1 / 4 / 5 / 4;
}

.wallet-action-btn {
  min-width: 140px;
  width: auto;
  white-space: nowrap;
  font-size: 1.2rem;
}

.button-content {
  display: flex;
  align-items: center;
  white-space: nowrap;
}

/* Apply equal widths to wallet action buttons after render */
.equal-width-buttons {
  display: flex;
  justify-content: space-between;
}

.scan-button-container {
  position: absolute;
  z-index: 1;
  padding-bottom: 15px;
}
</style>
<script lang="ts">
import { date } from "quasar";
import * as _ from "underscore";
import { shortenString } from "src/js/string-utils";
import { sumProofAmounts } from "src/js/proofs";
import token from "src/js/token";

// Vue components
import BalanceView from "components/BalanceView.vue";
import MintSettings from "components/MintSettings.vue";
import HistoryTable from "components/HistoryTable.vue";
import RedemptionsTable from "components/RedemptionsTable.vue";
import NoMintWarnBanner from "components/NoMintWarnBanner.vue";
import WelcomeDialog from "components/WelcomeDialog.vue";
import FinishSetupBanner from "components/FinishSetupBanner.vue";
import SendTokenDialog from "components/SendTokenDialog.vue";
import PayInvoiceDialog from "components/PayInvoiceDialog.vue";
import RedeemPoolDialog from "components/RedeemPoolDialog.vue";
import BuyHashesDialog from "components/BuyHashesDialog.vue";
import MineTermsDialog from "components/MineTermsDialog.vue";
import { gateBuy } from "src/stores/mineTerms";
import HashpoolMinerDialog from "components/HashpoolMinerDialog.vue";
import PoolMineDialog from "components/PoolMineDialog.vue";
import PoolActionSheet, {
  type PoolActionRow,
} from "components/PoolActionSheet.vue";
import PoolPayoutsDialog from "components/PoolPayoutsDialog.vue";
import PoolSwapDialog from "components/PoolSwapDialog.vue";
import InvoiceDetailDialog from "components/InvoiceDetailDialog.vue";
import CreateInvoiceDialog from "components/CreateInvoiceDialog.vue";
import SendDialog from "components/SendDialog.vue";
import EpochSendDialog from "components/EpochSendDialog.vue";
import { useEpochsStore } from "src/stores/epochs";
import ReceiveDialog from "components/ReceiveDialog.vue";
import QrcodeReader from "components/QrcodeReader.vue";
import iOSPWAPrompt from "components/iOSPWAPrompt.vue";
import AndroidPWAPrompt from "components/AndroidPWAPrompt.vue";

// pinia stores
import { mapActions, mapState, mapWritableState } from "pinia";
import { useMintsStore } from "src/stores/mints";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useTokensStore } from "src/stores/tokens";
import { rebuildHistoryFromMessages } from "src/stores/historyFromMessages";
import { useStorageHealthStore } from "src/stores/storageHealth";
import { useAutoBackupStore } from "src/stores/autoBackup";
import { useHistoryCopyStore } from "src/stores/historyCopy";
import { useAutoRestoreStore } from "src/stores/autoRestore";
import { usePaymentHistoryStore } from "src/stores/paymentHistory";
import LostDataBanner from "src/components/LostDataBanner.vue";
import StorageFullBanner from "src/components/StorageFullBanner.vue";
import { useWalletStore } from "src/stores/wallet";
import { useUiStore } from "src/stores/ui";
import { useProofsStore } from "src/stores/proofs";
import { useCameraStore } from "src/stores/camera";
import { useP2PKStore } from "src/stores/p2pk";
import { useNWCStore } from "src/stores/nwc";
// @ts-ignore
import { useNpubCashStore } from "src/stores/npubcash";
import { useNostrStore } from "src/stores/nostr";
import { usePRStore } from "src/stores/payment-request";
import { useDexieStore } from "src/stores/dexie";

import { useStorageStore } from "src/stores/storage";
import ReceiveTokenDialog from "src/components/ReceiveTokenDialog.vue";
import { useWelcomeStore } from "../stores/welcome";
import { buyAmountFromQuery } from "src/js/checkout-link";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import { notifyError, notify, notifyWarning } from "../js/notify";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useHashpoolMinerStore } from "src/stores/hashpoolMiner";
import { useSettingsStore } from "src/stores/settings";
import { hashpoolPoolId } from "src/js/hashpool-miner";
import { addedPassword, choiceUrl, setDefaultPool } from "src/js/pool-accounts";
import { canRedeemTo, cardHashpoolMint, cardName } from "src/js/pool-actions";
import { isShareUnit } from "src/js/hashpool";
import { UNIT_TIH } from "src/js/hashu";

import {
  X as XIcon,
  Banknote as BanknoteIcon,
  Zap as ZapIcon,
  Scan as ScanIcon,
} from "lucide-vue-next";

import { useMigrationsStore } from "src/stores/migrations";
import {
  ACCOUNT_KINDS,
  mintAccountKind,
  mintForTab,
} from "src/js/account-kind";
import { isListSheet, walletTab } from "src/stores/ui";
import { askAutoMineTerms, useAutoMineStore } from "src/stores/autoMine";
import { useHashuOnchainStore } from "src/stores/hashuOnchain";

declare const windowMixin: any;
declare const GIT_COMMIT: string;

export default {
  mixins: [windowMixin],
  components: {
    EpochSendDialog,
    BalanceView,
    MintSettings,
    HistoryTable,
    RedemptionsTable,
    NoMintWarnBanner,
    LostDataBanner,
    StorageFullBanner,
    WelcomeDialog,
    FinishSetupBanner,
    SendTokenDialog,
    ReceiveTokenDialog,
    PayInvoiceDialog,
    RedeemPoolDialog,
    BuyHashesDialog,
    MineTermsDialog,
    HashpoolMinerDialog,
    PoolMineDialog,
    PoolActionSheet,
    PoolPayoutsDialog,
    PoolSwapDialog,
    InvoiceDetailDialog,
    CreateInvoiceDialog,
    QrcodeReader,
    SendDialog,
    ReceiveDialog,
    iOSPWAPrompt,
    AndroidPWAPrompt,
    ScanIcon,
  },
  data: function () {
    return {
      // Pools > Redeem picks a mine: keep the Pools tab open for it.
      holdTab: false,
      name: "",
      mintId: "",
      mintName: "",
      deferredPWAInstallPrompt: null as any,
      action: "main",
      payments: [] as any[],
      paymentsChart: {
        show: false,
      },
      historyHydrated: false,
      welcomeDialog: {
        show: false,
      },
      baseHost: location.protocol + "//" + location.host,
      baseURL: location.protocol + "//" + location.host + location.pathname,
      credit: 0,
      newName: "",
    };
  },
  computed: {
    ...mapWritableState(useEpochsStore, {
      showEpochSendDialog: "showSendDialog",
    }),
    ...mapState(useUiStore, ["tickerShort"]),
    ...mapWritableState(useUiStore, [
      "showInvoiceDetails",
      "showBolt12OfferDetails",
      "showCreateInvoiceDialog",
      "tab",
      "listSheet",
      "showSendDialog",
      "showReceiveDialog",
      "showPoolReceiveSheet",
      "showPoolSendSheet",
    ]),
    ...mapWritableState(useUiStore, ["expandHistory"]),
    /** hashu.me: on Pools the buttons act on the pool the balance shows
     * (its Receive and Send sheets). */
    onPools(): boolean {
      return this.tab === "pools";
    },
    shownPoolName(): string {
      return cardName(usePoolAccountsStore().shownCard);
    },
    /** The Hashpool mine whose stratum the shown pool card is, else "". */
    shownHashpool(): string {
      return cardHashpoolMint(usePoolAccountsStore().shownCard);
    },
    /** Pools > Receive: ehash (Hashpool), then hashes to this pool from
     * your own miner or from vouchers, then what the pool pays. */
    poolReceiveRows(): PoolActionRow[] {
      const t = (k: string) =>
        this.$t(`PoolSheets.${k}`, { pool: this.shownPoolName });
      const rows: PoolActionRow[] = [];
      if (this.shownHashpool) {
        rows.push({
          id: "ehash",
          label: t("ehash_receive.label"),
          caption: t("ehash_receive.caption"),
          icon: "mining",
        });
      }
      rows.push(
        {
          id: "miner",
          label: t("miner.label"),
          caption: t("miner.caption"),
          icon: "mining",
        },
        {
          id: "redeem",
          label: t("redeem.label"),
          caption: t("redeem.caption"),
          icon: "hashes",
        },
        // Hashpool: collecting ehash is syncing shares.
        this.shownHashpool
          ? {
              id: "payouts",
              label: t("sync.label"),
              caption: t("sync.caption"),
              icon: "sync",
            }
          : {
              id: "payouts",
              label: t("payouts.label"),
              caption: t("payouts.caption"),
              icon: "payouts",
            }
      );
      return rows;
    },
    /** Pools > Send: a Hashpool card's ehash, as a token or swapped for
     * hashes at a Hashu mine. Other pools hold nothing in the wallet. */
    poolSendRows(): PoolActionRow[] {
      if (!this.shownHashpool) return [];
      const t = (k: string) =>
        this.$t(`PoolSheets.${k}`, { pool: this.shownPoolName });
      return [
        {
          id: "ehash",
          label: t("ehash_send.label"),
          caption: t("ehash_send.caption"),
          icon: "mining",
        },
        {
          id: "swap",
          label: t("swap.label"),
          caption: t("swap.caption"),
          icon: "hashes",
        },
      ];
    },
    /** hashu.me: Mines, Pools and Mints, one tab each. */
    walletTabs(): readonly string[] {
      return ACCOUNT_KINDS;
    },
    /** The kind of the active account; the tab follows it when it
     * changes (adding a mint, receiving from a new one). */
    activeKind(): string {
      const url = this.activeMintUrl;
      const m = (this.mints as any[]).find((x) => x.url === url);
      return m ? mintAccountKind(m) : "";
    },
    showListSheet: {
      get(): boolean {
        return !!this.listSheet;
      },
      set(open: boolean) {
        if (!open) this.listSheet = "";
      },
    },
    ...mapWritableState(useReceiveTokensStore, [
      "showReceiveTokens",
      "receiveData",
    ]),
    ...mapWritableState(useSendTokensStore, ["showSendTokens", "sendData"]),
    ...mapState(useMintsStore, [
      "activeMintUrl",
      "activeProofs",
      "keys",
      "mints",
      "activeMint",
    ]),
    ...mapWritableState(useWalletStore, [
      "invoiceHistory",
      "invoiceData",
      "payInvoiceData",
    ]),
    ...mapWritableState(useMintsStore, ["addMintData", "showAddMintDialog"]),
    ...mapState(useTokensStore, ["historyTokens"]),
    ...mapState(usePRStore, ["enablePaymentRequest"]),
    ...mapWritableState(useCameraStore, ["camera", "hasCamera"]),
    ...mapWritableState(useP2PKStore, ["showP2PKDialog"]),
    ...mapWritableState(useNWCStore, ["showNWCDialog", "nwcEnabled"]),
    pendingPaymentsExist: function () {
      return this.payments.findIndex((payment) => payment.pending) !== -1;
    },

    balance: function () {
      return sumProofAmounts(this.activeProofs.flat());
    },
  },
  methods: {
    /** The left button: Receive, or on Pools: Mine. */
    openReceive() {
      if (!this.onPools) {
        this.showReceiveDialog = true;
        return;
      }
      if (!usePoolAccountsStore().shownCard) {
        notifyWarning(this.$t("PoolMineDialog.no_pool"));
        return;
      }
      useUiStore().showPoolReceiveSheet = true;
    },
    /** A choice on Pools > Receive. */
    onPoolReceive(id: string) {
      const ui = useUiStore();
      if (id === "ehash") {
        useReceiveTokensStore().showReceiveTokens = false;
        ui.showReceiveEcashDrawer = true;
      } else if (id === "miner") {
        this.openPoolMiner();
      } else if (id === "redeem") {
        void this.openPoolRedeem();
      } else if (id === "payouts") {
        ui.showPoolPayoutsDialog = true;
      }
    },
    /** A choice on Pools > Send. */
    onPoolSend(id: string) {
      if (id === "ehash") this.sendPoolEhash();
      else if (id === "swap") useUiStore().showPoolSwapDialog = true;
    },
    /** Pools > Send > Ehash: the Hashpool day this wallet holds the most
     * ehash of, as a token (Send works on one unit at a time). */
    sendPoolEhash() {
      const url = this.shownHashpool;
      const mints = useMintsStore();
      const mint = (mints.mints as any[]).find((m) => m.url === url);
      const units: string[] = [
        ...new Set<string>(
          (mint?.keysets ?? [])
            .map((k: any) => k.unit)
            .filter((u: string) => isShareUnit(u))
        ),
      ];
      const held = (u: string) =>
        sumProofAmounts(
          mints.mintUnitProofs(mint, u).filter((p: any) => !p.reserved)
        );
      const unit = units
        .map((u) => ({ u, n: held(u) }))
        .filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n)[0]?.u;
      if (!unit) {
        notifyWarning(this.$t("PoolSheets.no_ehash"));
        return;
      }
      // Stay on Pools while Send uses the Hashpool mine.
      this.holdTab = this.activeKind !== "mints";
      mints.selectMintUrl(url, unit);
      const send = useSendTokensStore();
      Object.assign(send.sendData, {
        tokens: "",
        tokensBase64: "",
        amount: null,
        memo: "",
        p2pkPubkey: "",
        paymentRequest: undefined,
      });
      send.showLockInput = false;
      send.showSendTokens = true;
    },
    /** Pools > Receive > Point a miner here: the stratum settings. */
    openPoolMiner() {
      const card = usePoolAccountsStore().shownCard;
      if (!card) return;
      const hashpool = cardHashpoolMint(card);
      if (hashpool) {
        const miner = useHashpoolMinerStore();
        miner.dialogMint = hashpool;
        miner.showDialog = true;
        return;
      }
      useUiStore().showPoolMineDialog = true;
    },
    /** Pools > Receive > Redeem hashes here: hashes from a Hashu mine to the pool the balance
     * shows. That pool becomes where redemptions go (the top card), the
     * same as moving its card to the top. */
    async openPoolRedeem() {
      const pools = usePoolAccountsStore();
      const card = pools.shownCard;
      if (!card) {
        notifyWarning(this.$t("PoolMineDialog.no_pool"));
        return;
      }
      const mintUrl = this.mintForRedeem();
      if (!mintUrl) {
        notifyWarning(this.$t("PoolMineDialog.no_mine"));
        return;
      }
      if (canRedeemTo(card)) {
        const settings = useSettingsStore() as any;
        const hashpool = cardHashpoolMint(card);
        if (hashpool) {
          try {
            const { user } = await useHashpoolMinerStore().stratum(hashpool);
            setDefaultPool(settings, {
              poolId: hashpoolPoolId(hashpool),
              poolUrl: "",
              workerName: user,
            });
          } catch (e: any) {
            notifyError(e?.message || String(e));
            return;
          }
        } else if (card.choice) {
          setDefaultPool(
            settings,
            card.choice,
            addedPassword(
              pools.addedWorkers,
              choiceUrl(card.choice),
              card.choice.workerName
            )
          );
        }
        pools.selectedCard = card.key;
      }
      // Stay on Pools while the redeem sheet uses a mine.
      this.holdTab = this.activeKind !== "mines";
      useMintsStore().selectMintUrl(mintUrl, UNIT_TIH);
      useUiStore().showRedeemPoolDialog = true;
    },
    /** The Hashu mine Pools > Redeem spends from: the active one, else
     * the one last picked on Mines, else the first. "" when none. */
    mintForRedeem(): string {
      if (this.activeKind === "mines") return this.activeMintUrl;
      return mintForTab(
        this.mints as any[],
        "mines",
        this.activeMintUrl,
        useUiStore().selectedByKind
      );
    },
    /** The right button: Send (Mine on Mines: the picked future epoch's
     * own Send, else the usual sheet), or on Pools: Receive. */
    openSend() {
      if (this.onPools) {
        if (!usePoolAccountsStore().shownCard) {
          notifyWarning(this.$t("PoolMineDialog.no_pool"));
          return;
        }
        useUiStore().showPoolSendSheet = true;
        return;
      }
      const epochs = useEpochsStore();
      if (epochs.selectedRow(useMintsStore().activeMintUrl)) {
        epochs.showSendDialog = true;
      } else {
        this.showSendDialog = true;
      }
    },
    ...mapActions(useProofsStore, [
      "serializeProofs",
      "getProofsMint",
      "serializeProofsV2",
      "sumProofs",
      "deleteProofs",
    ]),
    ...mapActions(useMintsStore, [
      "activateMintUrl",
      "addMint",
      "assertMintError",
      "getBalance",
      "setActiveProofs",
      "setProofs",
      "getKeysForKeyset",
    ]),
    ...mapActions(useTokensStore, ["setTokenPaid", "initEcashHistory"]),
    ...mapActions(useWalletStore, [
      "setInvoicePaid",
      "mint",
      "checkPendingTokens",
      "decodeRequest",
      "initializeMnemonic",
      "initPaymentHistory",
    ]),
    ...mapActions(useCameraStore, ["closeCamera", "showCamera"]),
    ...mapActions(useNWCStore, ["listenToNWCCommands"]),
    ...mapActions(useNpubCashStore, ["initializeNpubCash"]),
    ...mapActions(useNostrStore, [
      "sendNip04DirectMessage",
      "sendNip17DirectMessage",
      "subscribeToNip04DirectMessages",
      "subscribeToNip17DirectMessages",
      "sendNip17DirectMessageToNprofile",
      "initSigner",
    ]),
    ...mapActions(useDexieStore, ["migrateToDexie"]),
    ...mapActions(useStorageStore, ["checkLocalStorage"]),
    ...mapActions(usePRStore, ["createPaymentRequest"]),
    ...mapActions(useTransactionWorkerStore, [
      "startTransactionWorker",
      "checkPendingTransactions",
    ]),
    // TOKEN METHODS
    getProofs: function (decoded_token) {
      return token.getProofs(decoded_token);
    },
    getMint: function (decoded_token) {
      return token.getMint(decoded_token);
    },
    //
    shortenString: function (s) {
      return shortenString(s, 20, 10);
    },
    getTokenList: function () {
      const amounts = this.activeProofs.map((t) => t.amount);
      const counts = {} as any;

      for (const num of amounts) {
        counts[num] = counts[num] ? counts[num] + 1 : 1;
      }
      return Object.keys(counts).map((k) => ({
        value: parseInt(k),
        count: parseInt(counts[k]),
        sum: Number(k) * counts[k],
      }));
    },

    paymentTableRowKey: function (row) {
      return row.payment_hash + row.amount;
    },
    showChart: function () {
      this.paymentsChart.show = true;
      this.$nextTick(() => {
        // generateChart(this.$refs.canvas, this.payments);
      });
    },
    focusInput(el) {
      // TODO: fix this
      // this.$nextTick(() => this.$refs[el].focus());
    },
    showParseDialog: function () {
      this.payInvoiceData.show = true;
      this.payInvoiceData.invoice = null;
      this.payInvoiceData.lnurlpay = null;
      this.payInvoiceData.domain = "";
      this.payInvoiceData.lnurlauth = null;
      this.payInvoiceData.input.request = "";
      this.payInvoiceData.input.comment = "";
      this.camera.show = false;
      this.focusInput("parseDialogInput");
    },
    showWelcomePage: function () {
      if (!useWelcomeStore().termsAccepted) {
        useWelcomeStore().showWelcome = true;
      }
      if (useWelcomeStore().showWelcome) {
        const currentQuery = window.location.search;
        const currentHash = window.location.hash;
        this.$router.push("/welcome" + currentQuery + currentHash);
      }
    },
    /** Select the account a Mines or Mints tab shows, if it isn't. */
    followTab(tab: string) {
      const url = mintForTab(
        this.mints as any[],
        tab,
        this.activeMintUrl,
        useUiStore().selectedByKind
      );
      if (url) useMintsStore().selectMintUrl(url);
    },
    setTab: function (to) {
      this.tab = walletTab(to);
    },
    decodeQR: function (res) {
      this.camera.data = res;
      this.camera.show = false;
      this.decodeRequest(res);
    },
    /////////////////////////////////// WALLET ///////////////////////////////////
    showInvoiceCreateDialog: async function () {
      console.log("##### showInvoiceCreateDialog");
      this.invoiceData.amount = "";
      this.invoiceData.request = "";
      this.invoiceData.hash = "";
      this.invoiceData.memo = "";
      // hashu.me: a first buy at a mine asks for its terms first.
      await gateBuy(this.activeMintUrl, useMintsStore().activeUnit, () => {
        this.showCreateInvoiceDialog = true;
      });
    },
    /**
     * hashu.me: a mine's checkout link: the mine's terms if due, then
     * straight to the invoice for its amount (no amount: the buy screen).
     */
    openCheckoutBuy: async function (amount: number | null) {
      this.invoiceData.amount = amount ?? "";
      this.invoiceData.request = "";
      this.invoiceData.hash = "";
      this.invoiceData.memo = "";
      await gateBuy(this.activeMintUrl, useMintsStore().activeUnit, () => {
        useUiStore().checkoutAutoCreate = !!amount;
        this.showCreateInvoiceDialog = true;
      });
    },
    showSendTokensDialog: function () {
      console.log("##### showSendTokensDialog");
      this.sendData.tokens = "";
      this.sendData.tokensBase64 = "";
      this.sendData.amount = null;
      this.sendData.memo = "";
      this.showSendTokens = true;
    },
    hideSendTokensDialog: function () {
      this.showSendTokens = false;
    },
    showReceiveTokensDialog: function () {
      this.receiveData.tokensBase64 = "";
      this.showReceiveTokens = true;
    },

    //////////////////////// MINT //////////////////////////////////////////

    // ////////////// UI HELPERS //////////////

    ////////////// WORKERS //////////////

    ////////////// UI HELPERS /////////////
    registerPWAEventHook: function () {
      // register event listener for PWA install prompt
      window.addEventListener("beforeinstallprompt", (e) => {
        // Prevent the mini-infobar from appearing on mobile
        // e.preventDefault()
        // Stash the event so it can be triggered later.
        this.deferredPWAInstallPrompt = e;
        console.log(
          `'beforeinstallprompt' event was fired.`,
          this.getPwaDisplayMode()
        );
      });
    },
    getPwaDisplayMode: function () {
      const isStandalone = window.matchMedia(
        "(display-mode: standalone)"
      ).matches;
      // @ts-ignore
      if (document.referrer.startsWith("android-app://")) {
        return "twa";
      } else if ((navigator as any).standalone || isStandalone) {
        return "standalone";
      }
      return "browser";
    },
    triggerPwaInstall: function () {
      // Show the install prompt
      // Note: this doesn't work with IOS, we do it with iOSPWAPrompt
      this.deferredPWAInstallPrompt.prompt();
      // Wait for the user to respond to the prompt
      this.deferredPWAInstallPrompt.userChoice.then((choiceResult) => {
        if (choiceResult.outcome === "accepted") {
          console.log("User accepted the install prompt");
          // @ts-ignore
          this.setWelcomeDialogSeen();
        } else {
          console.log("User dismissed the install prompt");
        }
      });
    },
    registerBroadcastChannel: async function () {
      // uses session storage to identify the tab so we can ignore incoming messages from the same tab
      if (!sessionStorage.getItem("tabId")) {
        sessionStorage.setItem(
          "tabId",
          Math.random().toString(36).substring(2) +
            new Date().getTime().toString(36)
        );
      }
      const tabId = sessionStorage.getItem("tabId");
      const channel = new BroadcastChannel("app_channel");
      channel.postMessage({ type: "new_tab_opened", senderId: tabId });
      channel.onmessage = async (event) => {
        // console.log("Received message in tab " + tabId, event.data);
        if (event.data.senderId === tabId) {
          return; // Ignore the message if it comes from the same tab
        }
        if (event.data.type == "new_tab_opened") {
          channel.postMessage({ type: "already_running", senderId: tabId });
        } else if (event.data.type == "already_running") {
          this.$router.push("/already-running");
        }
      };
    },
    equalizeButtonWidths: function () {
      this.$nextTick(() => {
        const actionBtns = document.querySelectorAll(".wallet-action-btn");
        if (actionBtns.length >= 2) {
          // Reset widths first
          actionBtns.forEach((btn) => {
            (btn as HTMLElement).style.width = "auto";
          });

          // Get the maximum width
          let maxWidth = 0;
          actionBtns.forEach((btn) => {
            maxWidth = Math.max(maxWidth, (btn as HTMLElement).offsetWidth);
          });

          // Apply the maximum width to all buttons
          actionBtns.forEach((btn) => {
            (btn as HTMLElement).style.width = `${maxWidth}px`;
          });
        }
      });
    },
    handleVisibilityChange: function () {
      if (document.visibilityState === "visible") {
        console.log("### App brought to foreground, checking NWC...");
        if (this.nwcEnabled) {
          this.listenToNWCCommands();
        }
      }
    },
  },
  watch: {
    activeKind(kind: string) {
      if (this.holdTab) {
        this.holdTab = false;
        return;
      }
      if (kind) this.setTab(kind);
    },
    // hashu.me: the balance and Send/Receive follow the tab: Mines shows
    // a mine, Mints a mint (the one last selected there).
    tab(tab: string) {
      this.followTab(tab);
    },
    activeMintUrl: {
      immediate: true,
      handler(url: string) {
        const kind = this.activeKind;
        if (!url || !kind) return;
        const ui = useUiStore();
        if (ui.selectedByKind[kind] !== url) {
          ui.selectedByKind = { ...ui.selectedByKind, [kind]: url };
        }
      },
    },
    // History and Redemptions are in the URL (?list=), so a reload
    // keeps them open and going home closes them.
    listSheet(list: string) {
      const query = { ...(this.$route?.query ?? {}) };
      if ((query.list ?? "") === list) return;
      if (list) query.list = list;
      else delete query.list;
      this.$router.replace?.({ query });
    },
    "$route.query.list": {
      handler(list: unknown) {
        this.listSheet = isListSheet(list) ? list : "";
      },
    },
  },

  mounted: function () {
    this.initializeNpubCash();
    // Ensure wallet action buttons have equal width
    this.$nextTick(this.equalizeButtonWidths);
    // Add window resize listener to handle responsive layouts
    window.addEventListener("resize", this.equalizeButtonWidths);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
  },

  beforeUnmount: function () {
    // Remove event listener when component is destroyed
    window.removeEventListener("resize", this.equalizeButtonWidths);
    document.removeEventListener(
      "visibilitychange",
      this.handleVisibilityChange
    );
  },

  created: async function () {
    // hashu.me: History and Redemptions were tabs; they're in the menu now.
    this.tab = walletTab(this.tab);
    // The tab opens on the active account's kind (it may have been added
    // while the wallet page wasn't open, e.g. during onboarding).
    if (this.activeKind) this.setTab(this.activeKind);
    const list = this.$route?.query?.list;
    this.listSheet = isListSheet(list) ? list : "";
    // @ts-ignore
    if (typeof GIT_COMMIT !== "undefined") {
      console.log(`Git commit: ${GIT_COMMIT}`);
    }

    // Initialize and run migrations
    const migrationsStore = useMigrationsStore();
    migrationsStore.initMigrations();
    await migrationsStore.runMigrations();
    await Promise.all([this.initPaymentHistory(), this.initEcashHistory()]);
    // hashu.me: find out whether the browser cleared the database, before
    // anything below adds rows back.
    const health = useStorageHealthStore();
    const autoRestore = useAutoRestoreStore();
    const lostNow = await health
      .checkDatabase()
      .catch((e) => console.warn("storage check", e));
    if (lostNow) autoRestore.queue(lostNow);
    // hashu.me: an empty History comes back from the wallet's own copy in
    // localStorage (src/js/history-copy.ts), then the copy follows History.
    const historyCopy = useHistoryCopyStore();
    try {
      const restored = await historyCopy.restoreIfEmpty();
      if (restored > 0) {
        health.noteRestored(restored);
        await usePaymentHistoryStore().refreshFromDexie();
        useWalletStore().syncPaymentHistoryCache();
      }
    } catch (e) {
      console.warn("history copy restore", e);
    }
    historyCopy.start();
    // hashu.me: hashes come back from the seed on their own after a wipe.
    autoRestore.run().catch((e) => console.warn("auto restore", e));
    // hashu.me: rows for hashes received in mine chats that history lost
    // (e.g. the browser cleared its database). Runs in the background.
    rebuildHistoryFromMessages().catch((e) =>
      console.warn("history from messages", e)
    );
    // hashu.me: rewrite the backup file the user picked, if any.
    useAutoBackupStore()
      .start()
      .catch((e) => console.warn("auto backup", e));
    this.historyHydrated = true;
    // hashu.me: Hashpool's mint and pool card, once, for wallets made
    // before they came by default. In the background: it needs the network.
    // Not during onboarding, which adds it after Hashu's own mine.
    const welcome = useWelcomeStore();
    if (welcome.termsAccepted && !welcome.showWelcome) {
      useMintsStore()
        .addDefaultPoolMint()
        .catch((e) => console.warn("default pool mint", e));
    }

    // check if another tab is open
    this.registerBroadcastChannel();

    const params = new URL(document.location as any).searchParams;
    const hash = new URL(document.location as any).hash;

    // mint url
    if (params.get("mint")) {
      const addMintUrl = params.get("mint") as string;
      await this.setTab("mines");
      this.showAddMintDialog = true;
      this.addMintData = { url: addMintUrl };
    }
    if (!localStorage.getItem("cashu.activeMintUrl")) {
      this.setTab("mines");
    }

    console.log("Mint URL " + this.activeMintUrl);
    console.log("Wallet URL " + this.baseURL);

    // get token to receive tokens from a link
    if (params.get("token") || hash.includes("token")) {
      const tokenBase64 = (params.get("token") ||
        hash.split("token=")[1]) as string;
      // make sure to react only to tokens not in the users history
      let seen = false;
      for (let i = 0; i < this.historyTokens.length; i++) {
        const thisToken = this.historyTokens[i].token;
        if (thisToken == tokenBase64 && this.historyTokens[i].amount > 0) {
          seen = true;
        }
      }
      if (!seen) {
        // show receive token dialog
        this.receiveData.tokensBase64 = tokenBase64;
        this.showReceiveTokens = true;
      }
    }

    // get lightning invoice from a link
    if (params.get("lightning")) {
      this.showParseDialog();
      this.payInvoiceData.input.request = params.get("lightning") as string;
    }

    // Clear all parameters from URL without refreshing the page
    /*
    window.history.pushState(
      {},
      document.title,
      window.location.href.split("?")[0].split("#")[0]
    );
    */
    console.log(`location.hash: ${window.location.hash}`);

    // startup tasks

    // debug console
    useUiStore().enableDebugConsole();

    // migrate to dexie
    await this.migrateToDexie();

    // check local storage
    this.checkLocalStorage();

    // PWA install hook
    this.registerPWAEventHook();

    // generate mnemonic only if onboarding is finished or path is 'new'
    try {
      const welcome = useWelcomeStore();
      if (!welcome.showWelcome || welcome.onboardingPath === "new") {
        this.initializeMnemonic();
      }
    } catch (e) {
      // fallback safe
      this.initializeMnemonic();
    }

    this.initSigner();

    // show welcome dialog
    this.showWelcomePage();

    // hashu.me: a mine's checkout link (/checkout) lands here with ?buy.
    const query = this.$route?.query ?? {};
    if ("buy" in query && !useWelcomeStore().showWelcome) {
      const rest = { ...query };
      delete rest.buy;
      // Wait for the URL change: a dialog opened before it would close.
      await this.$router.replace({ path: "/", query: rest });
      this.openCheckoutBuy(buyAmountFromQuery(query));
    }

    // listen to NWC commands if enabled
    if (this.nwcEnabled) {
      this.listenToNWCCommands();
    }

    if (this.enablePaymentRequest) {
      this.subscribeToNip17DirectMessages();
    }

    // Start background transaction reconciliation.
    this.startTransactionWorker();

    // reconnect all websockets
    this.checkPendingTransactions();

    // hashu.me: keep checking on-chain orders left open when the app closed.
    useHashuOnchainStore().start(useWalletStore());

    // hashu.me: mines with Auto mine on redeem new hashes by themselves.
    useAutoMineStore().start();
    // Auto mine waits at a mine whose terms aren't agreed: ask for them.
    askAutoMineTerms().catch((e) => console.warn("auto mine terms", e));
  },
};
</script>
