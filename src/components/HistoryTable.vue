<template>
  <div class="q-pa-xs" style="max-width: 500px; margin: 0 auto">
    <q-list ref="list">
      <q-item
        v-for="transaction in paginatedTransactions"
        :key="getTransactionKey(transaction)"
        data-testid="history-row"
        clickable
        v-ripple
        class="q-px-sm q-py-sm"
      >
        <!-- Icon Section -->
        <q-item-section avatar style="min-width: 40px">
          <q-avatar size="32px">
            <PickaxeIcon
              v-if="transaction.method === PaymentMethod.Hashrate"
              class="transaction-icon"
              data-testid="history-redemption-icon"
            />
            <HashuLogoIcon
              v-else-if="
                isEcashTransaction(transaction) && isTihTransaction(transaction)
              "
              class="transaction-icon"
              data-testid="history-hashes-icon"
            />
            <PickaxeIcon
              v-else-if="
                isEcashTransaction(transaction) &&
                isShareTransaction(transaction)
              "
              class="transaction-icon"
              data-testid="history-shares-icon"
            />
            <CoinsIcon
              v-else-if="isEcashTransaction(transaction)"
              class="transaction-icon"
              data-testid="history-ecash-icon"
            />
            <BitcoinIcon
              v-else-if="isOnchainTransaction(transaction)"
              class="transaction-icon"
            />
            <ZapIcon v-else class="transaction-icon" />
          </q-avatar>
        </q-item-section>

        <!-- Main Content Section -->
        <q-item-section
          data-testid="history-details"
          @click="showTransactionDialog(transaction)"
        >
          <q-item-label class="row items-center justify-between">
            <!-- Transaction Label -->
            <div class="col text-left">
              <span class="transaction-label text-weight-medium">
                {{ getTransactionLabel(transaction) }}
              </span>
            </div>

            <!-- Amount -->
            <div class="text-right">
              <div
                class="amount-text text-weight-bold"
                :class="{
                  'text-amount-positive':
                    transaction.amount >= 0 && transaction.status !== 'pending',
                  'text-grey-6': transaction.status === 'pending',
                }"
              >
                <span v-if="transaction.amount >= 0">+</span
                >{{ formatBalance(transaction.amount, transaction.unit) }}
              </div>
            </div>
          </q-item-label>

          <q-item-label
            caption
            class="q-mt-none row items-center justify-between"
          >
            <!-- Date -->
            <div class="text-grey-6">
              {{
                $t("HistoryTable.row.date_label", {
                  value: formattedDate(transaction.date),
                })
              }}
            </div>

            <!-- Status or empty space for consistent height -->
            <div class="text-grey-6 text-caption">
              <span
                v-if="
                  transaction.status === 'pending' &&
                  !(isUnpaidInvoice(transaction) && !transaction.label)
                "
                >Pending</span
              >
              <span v-else-if="transaction.swap" data-testid="history-swap-from"
                >-{{
                  formatBalance(transaction.swap.amount, transaction.swap.unit)
                }}</span
              >
              <span v-else>&nbsp;</span>
            </div>
          </q-item-label>
        </q-item-section>

        <!-- Actions Section -->
        <q-item-section
          v-if="transaction.status === 'pending'"
          side
          top
          style="min-width: 40px"
        >
          <q-btn
            flat
            dense
            round
            data-testid="history-check"
            :icon="transaction.longPressActive ? 'arrow_circle_down' : 'sync'"
            @click="
              transaction.longPressActive
                ? handleLongPress(transaction)
                : checkTransactionStatus(transaction)
            "
            @mousedown="startLongPress(transaction)"
            @mouseup="endLongPress(transaction)"
            @touchstart="startLongPress(transaction)"
            @touchend="endLongTap(transaction)"
            class="cursor-pointer"
            size="sm"
          >
            <q-tooltip>{{
              transaction.longPressActive
                ? $t("HistoryTable.actions.receive.tooltip_text")
                : $t("HistoryTable.actions.check_status.tooltip_text")
            }}</q-tooltip>
          </q-btn>
        </q-item-section>
      </q-item>
    </q-list>

    <!-- Filter Controls -->
    <div class="text-center q-mt-md">
      <q-btn
        rounded
        outline
        dense
        @click="filterPending = !filterPending"
        :color="filterPending ? 'primary' : 'grey'"
        :label="
          $t(
            filterPending
              ? 'HistoryTable.actions.show_all.label'
              : 'HistoryTable.actions.filter_pending.label'
          )
        "
        class="q-ml-sm q-px-md"
        size="sm"
      />
      <q-btn
        v-if="filterPending"
        rounded
        outline
        dense
        @click="filterPendingEcash = !filterPendingEcash"
        :color="filterPendingEcash ? 'primary' : 'grey'"
        label="Vouchers only"
        class="q-ml-sm q-px-md"
        size="sm"
      />
    </div>

    <!-- Empty State -->
    <div v-if="paginatedTransactions.length === 0" class="text-center q-mt-lg">
      <q-item-label caption class="text-primary">{{
        $t("HistoryTable.empty_text")
      }}</q-item-label>
    </div>

    <!-- Pagination -->
    <div v-else-if="maxPages > 1" class="text-center q-mt-md">
      <div style="display: flex; justify-content: center">
        <q-pagination
          v-model="currentPage"
          :max="maxPages"
          :max-pages="5"
          direction-links
          boundary-links
          @input="handlePageChange"
        />
      </div>
    </div>
  </div>
</template>
<script lang="ts">
import * as _ from "underscore";
import { defineComponent } from "vue";
import { shortenString } from "src/js/string-utils";
import { formatDistanceToNow, parseISO } from "date-fns";
import { useTokensStore } from "src/stores/tokens";
import { mapState, mapWritableState, mapActions } from "pinia";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { useWalletStore } from "src/stores/wallet";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useUiStore } from "src/stores/ui";
import { useTransactionWorkerStore } from "src/stores/transactionWorker";
import token from "../js/token";
import { notify } from "src/js/notify";
import {
  Bitcoin as BitcoinIcon,
  Pickaxe as PickaxeIcon,
  Zap as ZapIcon,
  Coins as CoinsIcon,
} from "lucide-vue-next";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";
import { PaymentMethod, UnifiedTransactionType } from "src/stores/walletTypes";
import { useHashuOnchainStore } from "src/stores/hashuOnchain";
import { mintQuoteForHistoryInvoice } from "src/js/invoice-history";
import { UNIT_TIH } from "src/js/hashu";
import { decode as decodeBolt11 } from "light-bolt11-decoder";
import { isShareUnit } from "src/js/hashpool";
import { MIN_PAGE_SIZE, rowsThatFit } from "src/js/history-page-size";

export default defineComponent({
  name: "HistoryTable",
  components: {
    BitcoinIcon,
    CoinsIcon,
    HashuLogoIcon,
    PickaxeIcon,
    ZapIcon,
  },
  mixins: [windowMixin],
  props: {},
  data: function () {
    return {
      PaymentMethod,
      currentPage: 1,
      pageSize: MIN_PAGE_SIZE,
      filterPending: false,
      filterPendingEcash: false,
      cachedUnifiedTransactions: [],
    };
  },
  watch: {
    filterPending: function () {
      this.currentPage = 1;
      // Reset ecash filter when pending filter is turned off
      if (!this.filterPending) {
        this.filterPendingEcash = false;
      }
    },
    filterPendingEcash: function () {
      this.currentPage = 1;
    },
    // Watch for any changes in historyTokens (additions, updates, deletions)
    historyTokens: {
      handler: function () {
        this.updateUnifiedTransactions();
      },
      deep: true,
      immediate: true,
    },
    // Watch for any changes in invoiceHistory (additions, updates, deletions)
    invoiceHistory: {
      handler: function () {
        this.updateUnifiedTransactions();
      },
      deep: true,
      immediate: true,
    },
  },
  computed: {
    ...mapState(useTokensStore, ["historyTokens"]),
    ...mapState(useWalletStore, ["invoiceHistory"]),
    ...mapWritableState(useReceiveTokensStore, [
      "showReceiveTokens",
      "receiveData",
    ]),
    ...mapWritableState(useSendTokensStore, [
      "showSendTokens",
      "sendData",
      "showLockInput",
    ]),
    ...mapWritableState(useUiStore, [
      "showInvoiceDetails",
      "showRedeemPoolDialog",
      "redeemPoolQuote",
    ]),
    ...mapWritableState(useWalletStore, ["invoiceData", "payInvoiceData"]),

    // Use cached unified transactions for better performance
    unifiedTransactions() {
      return this.cachedUnifiedTransactions;
    },

    // Filter transactions first, then paginate
    filteredTransactions() {
      if (this.filterPendingEcash) {
        return this.unifiedTransactions.filter(
          (transaction) =>
            transaction.status === "pending" &&
            transaction.type === UnifiedTransactionType.Ecash
        );
      }
      if (this.filterPending) {
        return this.unifiedTransactions.filter(
          (transaction) => transaction.status === "pending"
        );
      }
      return this.unifiedTransactions;
    },

    maxPages() {
      return Math.ceil(this.filteredTransactions.length / this.pageSize);
    },

    paginatedTransactions() {
      const start = (this.currentPage - 1) * this.pageSize;
      const end = start + this.pageSize;
      return this.filteredTransactions.slice(start, end);
    },
  },
  methods: {
    ...mapActions(useWalletStore, [
      "checkTokenSpendable",
      "checkInvoiceBolt11",
      "checkOutgoingInvoice",
      "checkOfferAndMintBolt12",
      "checkOnchainAndMint",
    ]),
    ...mapActions(useTransactionWorkerStore, [
      "addInvoiceToChecker",
      "addBolt12OfferToChecker",
      "addOutgoingInvoiceToChecker",
      "addOutgoingTokenToChecker",
    ]),

    handleLongPress(transaction) {
      console.debug("### handleLongPress called");
      if (this.isEcashTransaction(transaction)) {
        transaction.longPressActive = false;
        this.receiveToken(transaction.token);
      }
    },

    startLongPress(transaction) {
      if (this.isEcashTransaction(transaction)) {
        transaction.longPressActive = false;
        this.longPressTimeout = setTimeout(() => {
          transaction.longPressActive = true;
        }, 1000); // 1 second long press
      }
    },

    endLongPress(transaction) {
      console.debug("### endLongPress called");
      clearTimeout(this.longPressTimeout);
    },

    endLongTap(transaction) {
      console.debug("### endLongTap called");
      clearTimeout(this.longPressTimeout);
      if (transaction.longPressActive) {
        this.handleLongPress(transaction);
      }
    },

    formattedDate(date_str) {
      const date = parseISO(date_str);
      return formatDistanceToNow(date, { addSuffix: false });
    },

    shortenString: function (s) {
      return shortenString(s, 20, 10);
    },

    fitPageSize() {
      const list = this.$refs.list?.$el;
      if (!list) return;
      const row = list.querySelector('[data-testid="history-row"]');
      const size = rowsThatFit(
        window.innerHeight,
        list.getBoundingClientRect().top,
        row?.offsetHeight
      );
      if (size === this.pageSize) return;
      // Keep the first row on screen in view after resizing.
      const first = (this.currentPage - 1) * this.pageSize;
      this.pageSize = size;
      this.currentPage = Math.floor(first / size) + 1;
    },

    handlePageChange(page) {
      this.currentPage = page;
    },

    receiveToken(tokenStr) {
      this.receiveData.tokensBase64 = tokenStr;
      this.showReceiveTokens = true;
    },

    getTransactionKey(transaction) {
      return transaction.id;
    },

    isEcashTransaction(transaction) {
      return transaction.type === UnifiedTransactionType.Ecash;
    },

    isLightningTransaction(transaction) {
      return transaction.type === UnifiedTransactionType.Lightning;
    },

    isOnchainTransaction(transaction) {
      return transaction.type === UnifiedTransactionType.Onchain;
    },

    getTransactionIcon(transaction) {
      return transaction.type === UnifiedTransactionType.Lightning
        ? "flash_on"
        : "account_balance_wallet";
    },

    getTransactionIconColor(transaction) {
      return transaction.type === UnifiedTransactionType.Lightning
        ? "orange"
        : "blue";
    },

    getDefaultLabel(transaction) {
      // An invoice we made that nobody has paid yet: nothing was bought or
      // received, so say so instead of "Purchased".
      if (this.isUnpaidInvoice(transaction)) {
        return this.isExpiredInvoice(transaction)
          ? this.$t("HistoryTable.row.labels.expired")
          : this.$t("HistoryTable.row.labels.unpaid");
      }
      if (transaction.method === PaymentMethod.HashuOnchain) {
        return this.$t("HistoryTable.row.labels.purchased");
      }
      if (transaction.type === UnifiedTransactionType.Onchain) {
        return "On-chain";
      }
      // hashu.me: name the row by what happened to the hashes, not by the
      // rail. Redeeming to a pool is "Mined", buying over Lightning is
      // "Purchased", and vouchers moving between wallets are "Received" or
      // "Sent".
      const incoming = transaction.amount >= 0;
      if (transaction.swap) {
        return this.$t("HistoryTable.row.labels.swap");
      }
      if (transaction.method === PaymentMethod.Hashrate) {
        return this.$t("HistoryTable.row.labels.mined");
      }
      if (transaction.type === UnifiedTransactionType.Lightning) {
        // Only hashes are bought; sats paid in at a sat mint are received.
        if (incoming) {
          return this.isTihTransaction(transaction)
            ? this.$t("HistoryTable.row.labels.purchased")
            : this.$t("HistoryTable.row.labels.received");
        }
        return this.$t("HistoryTable.row.labels.paid");
      }
      return incoming
        ? this.$t("HistoryTable.row.labels.received")
        : this.$t("HistoryTable.row.labels.sent");
    },

    /** Incoming Lightning or on-chain invoice still waiting for payment. */
    isUnpaidInvoice(transaction) {
      return (
        transaction.status === "pending" &&
        transaction.amount >= 0 &&
        transaction.method !== PaymentMethod.Hashrate &&
        (transaction.type === UnifiedTransactionType.Lightning ||
          transaction.method === PaymentMethod.HashuOnchain)
      );
    },

    /**
     * Past the quote's expiry (or the BOLT11 invoice's). On-chain orders are
     * left out: the mine still credits a payment that confirms late.
     */
    isExpiredInvoice(transaction, now = Date.now()) {
      if (transaction.method === PaymentMethod.HashuOnchain) return false;
      let expiry = Number(transaction.mintQuote?.expiry) || 0;
      if (!expiry && transaction.request) {
        try {
          const sections = decodeBolt11(transaction.request).sections;
          const at = (name) => sections.find((x) => x.name === name)?.value;
          const ts = Number(at("timestamp"));
          if (ts) expiry = ts + (Number(at("expiry")) || 3600);
        } catch {
          // Not a BOLT11 invoice (e.g. BOLT12 offer): no expiry known.
        }
      }
      return expiry > 0 && expiry * 1000 < now;
    },

    /** Hashu vouchers (TiH), as opposed to sats or another mint unit. */
    isTihTransaction(transaction) {
      return (transaction.unit || "").toLowerCase() === UNIT_TIH;
    },

    /** Hashpool mining shares (a `hash_…` epoch unit). */
    isShareTransaction(transaction) {
      return isShareUnit(transaction.unit);
    },

    getTransactionLabel(transaction) {
      return transaction.label || this.getDefaultLabel(transaction);
    },

    checkTransactionStatus(transaction) {
      if (transaction.type === UnifiedTransactionType.Ecash) {
        // If it's an incoming ecash transaction, open receive dialog
        if (transaction.amount > 0) {
          this.receiveToken(transaction.token);
        } else {
          // For outgoing ecash transactions, check spendable status
          this.checkTokenSpendable(transaction);
        }
      } else if (transaction.method === PaymentMethod.HashuOnchain) {
        useHashuOnchainStore().check(useWalletStore(), transaction.quote, true);
      } else if (transaction.type === UnifiedTransactionType.Onchain) {
        if (transaction.amount < 0) {
          this.checkOutgoingInvoice(transaction.quote, true);
        } else if (transaction.method === PaymentMethod.OnchainSubpayment) {
          this.checkOnchainAndMint(
            mintQuoteForHistoryInvoice(transaction),
            true
          );
        } else {
          this.checkOnchainAndMint(transaction.quote, true);
        }
      } else if (transaction.type === UnifiedTransactionType.Lightning) {
        const isBolt12 =
          transaction.method === PaymentMethod.Bolt12 ||
          transaction.method === PaymentMethod.Bolt12Subpayment;

        if (transaction.amount < 0) {
          this.checkOutgoingInvoice(transaction.quote, true);
        } else if (isBolt12) {
          this.checkOfferAndMintBolt12(
            mintQuoteForHistoryInvoice(transaction),
            true
          );
        } else if (transaction.amount > 0) {
          this.checkInvoiceBolt11(transaction.quote, true);
        }
      }
    },

    showTransactionDialog(transaction) {
      if (transaction.method === PaymentMethod.Hashrate) {
        // hashu.me: a redemption opens its own sheet (pool, mint, delivered,
        // change), not the Lightning invoice view.
        this.redeemPoolQuote = transaction.quote;
        this.showRedeemPoolDialog = true;
        return;
      }
      if (transaction.type === UnifiedTransactionType.Ecash) {
        // For pending incoming tokens, open receive dialog instead
        if (transaction.status === "pending" && transaction.amount > 0) {
          this.receiveToken(transaction.token);
        } else {
          this.showTokenDialog(transaction);
        }
      } else if (
        transaction.type === UnifiedTransactionType.Lightning ||
        transaction.type === UnifiedTransactionType.Onchain
      ) {
        this.showInvoiceDialog(transaction);
      }
    },

    showTokenDialog: function (historyToken) {
      if (historyToken.token === undefined) {
        notify(this.$i18n.t("HistoryTable.old_token_not_found_error_text"));
        return;
      }
      const tokensBase64 = historyToken.token;
      console.log("##### showTokenDialog");
      const tokenObj = token.decodeMeta(tokensBase64);
      this.sendData.tokens = token.getProofs(tokenObj);
      this.sendData.tokensBase64 = _.clone(tokensBase64);
      this.sendData.paymentRequest = historyToken.paymentRequest;
      this.sendData.historyAmount = historyToken.amount;
      this.sendData.historyToken = historyToken;
      if (historyToken.status === "pending" && historyToken.amount < 0) {
        this.addOutgoingTokenToChecker(tokensBase64, true);
      }
      this.showSendTokens = true;
    },

    showInvoiceDialog: async function (invoice) {
      this.invoiceData = invoice;
      this.showInvoiceDetails = true;
      if (invoice.status === "pending") {
        if (invoice.method === PaymentMethod.HashuOnchain) {
          const store = useHashuOnchainStore();
          store.check(useWalletStore(), invoice.quote, false);
          store.start(useWalletStore());
          return;
        }
        if (
          invoice.method === PaymentMethod.Onchain ||
          invoice.method === PaymentMethod.OnchainSubpayment
        ) {
          if (invoice.amount < 0) {
            this.checkOutgoingInvoice(invoice.quote, false);
          } else if (invoice.method === PaymentMethod.OnchainSubpayment) {
            this.checkOnchainAndMint(
              mintQuoteForHistoryInvoice(invoice),
              false,
              false
            );
          } else {
            this.checkOnchainAndMint(invoice.quote, false, false);
          }
          return;
        }
        const isBolt12 =
          invoice.method === PaymentMethod.Bolt12 ||
          invoice.method === PaymentMethod.Bolt12Subpayment;

        if (invoice.amount < 0) {
          this.addOutgoingInvoiceToChecker(invoice.quote, true);
          this.checkOutgoingInvoice(invoice.quote, true);
        } else if (isBolt12) {
          this.addBolt12OfferToChecker(
            mintQuoteForHistoryInvoice(invoice),
            true
          );
          this.checkOfferAndMintBolt12(
            mintQuoteForHistoryInvoice(invoice),
            false,
            false
          );
        } else if (invoice.amount > 0) {
          this.addInvoiceToChecker(invoice.quote, true);
          try {
            await this.checkInvoiceBolt11(invoice.quote, false, false);
          } catch (e) {
            // Handle error
          }
        }
      }
    },

    // Efficiently update and sort unified transactions only when needed
    updateUnifiedTransactions() {
      const transactions = [];

      // Add token transactions (ecash)
      this.historyTokens.forEach((token) => {
        transactions.push({
          ...token,
          type: UnifiedTransactionType.Ecash,
          id: token.id,
          label: token.label,
        });
      });

      // Add invoice transactions (lightning)
      this.invoiceHistory.forEach((invoice) => {
        const paymentMethod =
          invoice.method ||
          invoice.paymentType ||
          invoice.type ||
          PaymentMethod.Bolt11;
        transactions.push({
          ...invoice,
          type:
            paymentMethod === PaymentMethod.Onchain ||
            paymentMethod === PaymentMethod.OnchainSubpayment ||
            paymentMethod === PaymentMethod.HashuOnchain
              ? UnifiedTransactionType.Onchain
              : UnifiedTransactionType.Lightning,
          method: paymentMethod,
          id: invoice.id ? `payment-${invoice.id}` : `invoice-${invoice.quote}`,
          label: invoice.label,
        });
      });

      // Sort by date (newest first) and cache the result
      this.cachedUnifiedTransactions = transactions.sort(
        (a, b) => new Date(b.date) - new Date(a.date)
      );
    },
  },
  mounted() {
    window.addEventListener("resize", this.fitPageSize);
    // The sheet slides in; measure once it has settled.
    this.$nextTick(this.fitPageSize);
    this.fitTimer = setTimeout(this.fitPageSize, 400);
  },
  beforeUnmount() {
    window.removeEventListener("resize", this.fitPageSize);
    clearTimeout(this.fitTimer);
  },
});
</script>

<style scoped>
.transaction-label {
  border-radius: 4px;
  font-size: 1rem;
  transition: background-color 0.2s ease;
}

.transaction-label:hover {
  background-color: rgba(0, 0, 0, 0.04);
}

.transaction-icon {
  width: 20px;
  height: 20px;
  color: var(--q-primary);
}

.amount-text {
  font-size: 1rem;
  line-height: 1.2;
}

.text-amount-positive {
  color: hsl(120, 88%, 58%);
}
</style>
