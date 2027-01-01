<template>
  <q-dialog
    v-model="showSendDialog"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
  >
    <q-card class="drawer-card text-white full-width-card q-pb-lg">
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ $t("SendDialog.title") }}</span>
        </div>
        <q-btn
          flat
          round
          dense
          class="q-mr-sm"
          @click="showCamera"
          color="primary"
        >
          <ScanIcon />
        </q-btn>
      </q-card-section>

      <q-card-section class="q-pa-md">
        <div class="q-gutter-y-md">
          <!-- hashu.me: on a mine, mining (redeeming) comes first -->
          <div
            v-if="canRedeemHashrate"
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="send-hashrate-option"
            @click="showRedeemPool"
            @keydown.enter.prevent="showRedeemPool"
            @keydown.space.prevent="showRedeemPool"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <PickaxeIcon :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">
                  {{ $t("SendDialog.actions.hashrate.label") }}
                </div>
              </div>
            </div>
          </div>

          <div
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="send-ecash-option"
            @click="showSendTokensDialog"
            @keydown.enter.prevent="showSendTokensDialog"
            @keydown.space.prevent="showSendTokensDialog"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <HashuLogoIcon v-if="activeUnit === 'tih'" :size="24" />
                <PickaxeIcon v-else-if="activeIsShares" :size="24" />
                <CoinsIcon v-else :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">
                  {{
                    activeUnit === "tih"
                      ? $t("SendDialog.actions.ecash.label")
                      : activeIsShares
                      ? $t("SendDialog.actions.ecash.shares_label")
                      : $t("SendDialog.actions.ecash.other_label")
                  }}
                </div>
              </div>
            </div>
          </div>

          <div
            v-if="canSendLightning"
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="send-lightning-option"
            @click="showParseDialog"
            @keydown.enter.prevent="showParseDialog"
            @keydown.space.prevent="showParseDialog"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <ZapIcon :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">
                  {{ $t("SendDialog.actions.lightning.label") }}
                </div>
              </div>
            </div>
          </div>

          <div
            v-if="buyHashesTarget"
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="send-buy-hashes-option"
            @click="showBuyHashes"
            @keydown.enter.prevent="showBuyHashes"
            @keydown.space.prevent="showBuyHashes"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <HashuLogoIcon :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">
                  {{ $t("SendDialog.actions.buy_hashes.label") }}
                </div>
                <div class="text-caption text-grey-5">
                  {{ $t("SendDialog.actions.buy_hashes.caption") }}
                </div>
              </div>
            </div>
          </div>

          <div
            v-if="canSendOnchain"
            class="action-row"
            role="button"
            tabindex="0"
            data-testid="send-onchain-option"
            @click="showOnchainPayDialog"
            @keydown.enter.prevent="showOnchainPayDialog"
            @keydown.space.prevent="showOnchainPayDialog"
          >
            <div class="row items-center no-wrap">
              <div class="icon-circle">
                <BitcoinIcon :size="24" />
              </div>
              <div class="col q-ml-md">
                <div class="text-body1 text-weight-medium">On-chain</div>
              </div>
            </div>
          </div>
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { useReceiveTokensStore } from "src/stores/receiveTokensStore";
import { mapActions, mapState, mapWritableState } from "pinia";
import { useUiStore } from "src/stores/ui";
import { useWalletStore } from "src/stores/wallet";
import { useCameraStore } from "src/stores/camera";
import { useSendTokensStore } from "src/stores/sendTokensStore";
import { useSettingsStore } from "../stores/settings";
import { useMintsStore } from "src/stores/mints";
import {
  X as XIcon,
  Zap as ZapIcon,
  Coins as CoinsIcon,
  Scan as ScanIcon,
  Pickaxe as PickaxeIcon,
  Bitcoin as BitcoinIcon,
} from "lucide-vue-next";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";
import { isShareUnit } from "src/js/hashpool";
import {
  isBuySourceUnit,
  paysLightningFrom,
  sellsTihOverLightning,
} from "src/js/buy-hashes";
import { DEFAULT_MINT_URL } from "src/js/hashu";
import { useMineTermsStore } from "src/stores/mineTerms";
import { useBuyHashesStore } from "src/stores/buyHashes";
import { PaymentMethod } from "src/stores/walletTypes";
import { notifyWarning } from "src/js/notify";
import {
  ensurePaymentMintActive,
  firstMintSupportingPaymentMethods,
  mintSupportsPaymentMethod,
} from "src/js/mint-payment-methods";

export default defineComponent({
  name: "SendDialog",
  components: {
    XIcon,
    CoinsIcon,
    PickaxeIcon,
    ZapIcon,
    ScanIcon,
    BitcoinIcon,
    HashuLogoIcon,
  },
  mixins: [windowMixin],
  props: {},
  data: function () {
    return {
      currentPage: 1,
      pageSize: 5,
    };
  },
  computed: {
    ...mapState(useMintsStore, ["mints", "activeMintUrl", "activeUnit"]),
    /** Hashpool mining shares (one unit per epoch), not vouchers or sats. */
    activeIsShares: function (): boolean {
      return isShareUnit(this.activeUnit);
    },
    ...mapWritableState(useUiStore, [
      "showInvoiceDetails",
      "tab",
      "showSendDialog",
      "showReceiveDialog",
      "showRedeemPoolDialog",
    ]),
    ...mapWritableState(useWalletStore, [
      "invoiceHistory",
      "invoiceData",
      "payInvoiceData",
    ]),
    ...mapWritableState(useCameraStore, ["camera"]),
    ...mapWritableState(useSendTokensStore, [
      "showSendTokens",
      "sendData",
      "showLockInput",
    ]),
    canMakePayments: function () {
      if (!this.mints.length) {
        return false;
      } else {
        return true;
      }
    },
    canSendLightning: function (): boolean {
      return Boolean(
        firstMintSupportingPaymentMethods(
          this.mints as any,
          this.activeMintUrl as string,
          [PaymentMethod.Bolt11, PaymentMethod.Bolt12],
          "melt",
          this.activeUnit as string
        )
      );
    },
    // hashu.me: the active mint redeems this unit as hashrate (NUT-05
    // method "hashrate"), i.e. a Hashu mint with TiH active.
    canRedeemHashrate: function (): boolean {
      const mint = (this.mints as any[]).find(
        (m) => m.url === this.activeMintUrl
      );
      return Boolean(
        mint &&
          mintSupportsPaymentMethod(
            mint,
            PaymentMethod.Hashrate,
            "melt",
            this.activeUnit as string
          )
      );
    },
    /**
     * hashu.me: sats or msat here can buy hashes at a Hashu mine, by paying
     * its buy invoice from this mine (one way). The Hashu mine to buy at,
     * Hashu's own first, or "" when this doesn't apply.
     */
    buyHashesTarget: function (): string {
      const unit = this.activeUnit as string;
      if (!isBuySourceUnit(unit)) return "";
      const mints = this.mints as any[];
      const here = mints.find((m) => m.url === this.activeMintUrl);
      if (!here || !paysLightningFrom(here, unit)) return "";
      const targets = mints
        .filter((m) => m.url !== this.activeMintUrl)
        .filter((m) => sellsTihOverLightning(m))
        .map((m) => m.url);
      if (targets.includes(DEFAULT_MINT_URL)) return DEFAULT_MINT_URL;
      return targets[0] || "";
    },
    canSendOnchain: function (): boolean {
      return Boolean(
        firstMintSupportingPaymentMethods(
          this.mints as any,
          this.activeMintUrl as string,
          [PaymentMethod.Onchain],
          "melt",
          this.activeUnit as string
        )
      );
    },
  },
  methods: {
    ...mapActions(useMintsStore, ["selectMintUrl"]),
    ...mapActions(useCameraStore, ["closeCamera", "showCamera"]),
    showBuyHashes: async function () {
      this.showSendDialog = false;
      // hashu.me: a first buy at a mine asks for its terms first.
      await useMineTermsStore().gate(this.buyHashesTarget, () =>
        useBuyHashesStore().open(
          this.activeMintUrl as string,
          this.activeUnit as string,
          this.buyHashesTarget
        )
      );
    },
    showRedeemPool: function () {
      this.showSendDialog = false;
      this.showRedeemPoolDialog = true;
    },
    showParseDialog: async function () {
      const mintResult = await ensurePaymentMintActive(
        this.mints as any,
        this.activeMintUrl as string,
        this.selectMintUrl,
        [PaymentMethod.Bolt11, PaymentMethod.Bolt12],
        "melt",
        this.activeUnit as string
      );
      if (!mintResult.ok) {
        notifyWarning(
          this.$i18n.t("SendDialog.actions.lightning.error_no_mints")
        );
        this.showSendDialog = false;
        return;
      }
      this.payInvoiceData.show = true;
      this.payInvoiceData.invoice = null;
      this.payInvoiceData.lnurlpay = null;
      this.payInvoiceData.domain = "";
      this.payInvoiceData.lnurlauth = null;
      this.payInvoiceData.paymentMethod = mintResult.method;
      this.payInvoiceData.input.request = "";
      this.payInvoiceData.input.comment = "";
      this.camera.show = false;
      this.showSendDialog = false;
    },
    showOnchainPayDialog: async function () {
      const mintResult = await ensurePaymentMintActive(
        this.mints as any,
        this.activeMintUrl as string,
        this.selectMintUrl,
        [PaymentMethod.Onchain],
        "melt",
        this.activeUnit as string
      );
      if (!mintResult.ok) {
        notifyWarning("No mines available");
        this.showSendDialog = false;
        return;
      }
      this.payInvoiceData.show = true;
      this.payInvoiceData.invoice = null;
      this.payInvoiceData.lnurlpay = null;
      this.payInvoiceData.domain = "";
      this.payInvoiceData.lnurlauth = null;
      this.payInvoiceData.paymentMethod = PaymentMethod.Onchain;
      this.payInvoiceData.input.request = "";
      this.payInvoiceData.input.amount = undefined;
      this.payInvoiceData.input.comment = "";
      this.camera.show = false;
      this.showSendDialog = false;
    },
    showSendTokensDialog: function () {
      console.log("##### showSendTokensDialog");
      if (!this.canMakePayments) {
        notifyWarning(this.$i18n.t("SendDialog.actions.ecash.error_no_mints"));
        this.showSendDialog = false;
        return;
      }
      this.sendData.tokens = "";
      this.sendData.tokensBase64 = "";
      this.sendData.amount = null;
      this.sendData.memo = "";
      this.sendData.p2pkPubkey = "";
      this.sendData.paymentRequest = undefined;
      this.showSendDialog = false;
      this.showSendTokens = true;
      this.showLockInput = false;
    },
  },
  created: function () {},
});
</script>

<style lang="scss" scoped>
:deep(.q-dialog__backdrop) {
  backdrop-filter: blur(8px);
  background: rgba(0, 0, 0, 0.4) !important;
}

.q-dialog__inner > div {
  border-top-left-radius: 20px !important;
  border-top-right-radius: 20px !important;
  border-bottom-left-radius: 0px !important;
  border-bottom-right-radius: 0px !important;
}

.drawer-card {
  background: #1a1a1a;
}

.action-row {
  background: rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  padding: 12px 16px;
  cursor: pointer;
  transition: background 0.2s ease;

  &:active {
    background: rgba(255, 255, 255, 0.1);
  }
}

.icon-circle {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.lucide {
  width: 24px;
  height: 24px;
  color: white;
}
</style>
