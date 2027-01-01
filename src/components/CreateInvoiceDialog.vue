<template>
  <q-dialog
    v-model="showCreateInvoiceDialog"
    maximized
    backdrop-filter="blur(2px) brightness(60%)"
    transition-show="fade"
    transition-hide="fade"
    no-backdrop-dismiss
    @keydown.esc="showCreateInvoiceDialog = false"
  >
    <q-card class="q-pa-none q-pt-none qcard">
      <!-- enter invoice amount (full-screen) -->
      <div
        class="column no-wrap fit send-fullscreen"
        :class="$q.dark.isActive ? 'bg-dark' : 'bg-white'"
      >
        <!-- Header -->
        <div class="row items-center q-pa-md" style="position: relative">
          <q-btn
            v-close-popup
            flat
            round
            icon="close"
            color="grey"
            class="floating-close-btn"
          />
          <div class="col text-center fixed-title-height">
            <q-item-label
              class="dialog-header q-mt-sm"
              :class="$q.dark.isActive ? 'text-white' : 'text-black'"
            >
              {{
                isHashuOnchain
                  ? "Buy with Bitcoin on-chain"
                  : isOnchain
                  ? "Receive On-chain"
                  : isBolt12 && !showNpubCashPreview
                  ? "Receive Bolt12"
                  : isHashuBuy
                  ? $t("InvoiceDetailDialog.buy_title")
                  : $t("InvoiceDetailDialog.title")
              }}
            </q-item-label>
          </div>
          <div
            class="row items-center q-gutter-sm"
            style="position: absolute; right: 16px"
          >
            <q-btn
              v-if="!isOnchain && bolt11Supported && bolt12Supported"
              flat
              dense
              size="lg"
              color="primary"
              @click="toggleInvoiceType"
              :label="isBolt12 ? 'B12' : 'B11'"
            />
            <q-btn
              v-if="!isHashuBuy"
              no-caps
              flat
              dense
              size="lg"
              color="primary"
              @click="toggleUnit()"
              :label="activeUnitLabel"
            />
          </div>
        </div>

        <!-- Mint selection -->
        <div class="row justify-center">
          <div
            class="col-12 col-sm-11 col-md-8 q-px-lg q-mb-sm"
            style="max-width: 600px"
          >
            <ChooseMint
              :filter-payment-method="mintFilterMethod"
              filter-mint-operation="mint"
              :balance-text="hashuSupplyText"
            >
              <!-- hashu.me: the mine card's Auto mine switch, set before paying -->
              <template v-if="showAutoMineToggle" #actions>
                <q-toggle
                  :model-value="autoMineOn"
                  dense
                  size="sm"
                  color="primary"
                  :label="$t('MintSettings.auto_mine.label')"
                  left-label
                  class="text-caption no-wrap"
                  data-testid="buy-auto-mine"
                  @update:model-value="setAutoMine"
                >
                  <q-tooltip>{{
                    $t("MintSettings.auto_mine.tooltip")
                  }}</q-tooltip>
                </q-toggle>
              </template>
            </ChooseMint>
            <div
              v-if="isHashuOnchain && showAmountInput"
              class="q-mt-sm text-caption text-grey-6 text-center"
              data-testid="onchain-buy-note"
            >
              {{ onchainBuyNote }}
            </div>
            <EpochPicker
              v-if="!isOnchain && !isBolt12 && activeUnit === 'tih'"
              v-model="buyEpoch"
              :mint-url="activeMintUrl"
              class="q-mt-sm"
            />
          </div>
        </div>

        <!-- Amount display -->
        <div class="col column items-center q-px-lg amount-area">
          <transition name="receive-content" mode="out-in">
            <div
              v-if="qrPreview"
              :key="qrPreview.key"
              class="row justify-center full-width q-mt-lg q-mb-auto"
            >
              <div class="col-12" style="max-width: 400px">
                <div
                  v-if="qrPreview.kind === 'reusable' && activeMintErrored"
                  class="mint-error-warning column items-center text-center q-pa-lg"
                >
                  <q-icon name="warning" size="42px" color="warning" />
                  <div class="mint-error-title q-mt-md">Mine unreachable</div>
                  <div class="mint-error-text q-mt-sm">
                    Reconnect to the mine to receive payments.
                  </div>
                  <q-btn
                    flat
                    dense
                    no-caps
                    color="primary"
                    icon="refresh"
                    class="q-mt-md"
                    label="Reconnect mine"
                    :loading="refreshingMint"
                    @click="refreshActiveMint"
                  />
                </div>
                <template v-else>
                  <div
                    class="qr-container cursor-pointer"
                    @click="copyQrPreview"
                  >
                    <q-responsive :ratio="1" class="q-mx-none">
                      <vue-qrcode
                        :value="qrPreview.value"
                        :options="{ width: 400 }"
                        class="rounded-borders"
                        style="width: 100%"
                      >
                      </vue-qrcode>
                    </q-responsive>
                  </div>
                  <div
                    class="q-mt-sm text-center text-grey-7 qr-copy-text cursor-pointer"
                    :data-testid="
                      qrPreview.kind === 'npubcash'
                        ? 'npub-cash-lightning-address'
                        : null
                    "
                    @click="copyQrPreview"
                  >
                    <q-icon
                      :name="qrPreview.copied ? 'check' : 'content_copy'"
                      size="xs"
                      class="q-mr-xs"
                    />
                    {{ qrPreview.text }}
                  </div>
                  <OnchainDepositLimits
                    v-if="isOnchain"
                    class="q-mt-md"
                    :mint-url="activeMintUrl"
                    :unit="activeUnit"
                  />
                </template>
              </div>
            </div>
            <div
              v-else-if="isOnchain && checkingReusableOnchainQuote"
              key="checking-onchain"
              class="column items-center justify-center q-pa-xl q-my-auto"
            >
              <q-spinner size="48px" color="primary" />
              <div class="text-grey-6 q-mt-md">Checking address...</div>
            </div>
            <AmountInputComponent
              v-else-if="showAmountInput"
              key="amount-input"
              class="q-my-auto"
              v-model="invoiceData.amount"
              :hashu-buffer="hashuDisplay ? hashuBuffer : null"
              :hashu-factor="hashuDisplay ? hashuDisplay.factor : 1"
              :hashu-label="hashuDisplay ? hashuDisplay.label : ''"
              :hashu-buy="isHashuBuy"
              :hashu-epoch="isHashuBuy ? buyEpoch : null"
              @update:hashu-buffer="(v: string) => (hashuBuffer = v)"
              :enabled="
                !isOnchain || isHashuOnchain || !createInvoiceButtonBlocked
              "
              :muted="showOnchainAmountWarning"
              :show-fiat-conversion="!showOnchainAmountWarning"
              @enter="requestMintButton"
              @fiat-mode-changed="fiatKeyboardMode = $event"
            >
              <template #overlay>
                <div
                  v-if="showOnchainAmountWarning"
                  class="amount-warning-badge"
                  role="status"
                  data-testid="onchain-amount-error"
                >
                  <transition name="wobble" mode="out-in" appear>
                    <span
                      :key="'warn-text-' + String(invoiceData.amount ?? '')"
                      class="text-caption text-weight-medium text-grey-6 amount-warning-text"
                    >
                      {{ onchainAmountError }}
                    </span>
                  </transition>
                </div>
                <div
                  v-else-if="showBuyAmountWarning"
                  class="amount-warning-badge buy-limit-badge"
                  role="status"
                  data-testid="buy-amount-limit"
                >
                  <transition name="wobble" mode="out-in" appear>
                    <span
                      :key="'buy-warn-' + buyAmountError"
                      class="text-caption text-weight-medium text-warning amount-warning-text"
                    >
                      {{ buyAmountError }}
                    </span>
                  </transition>
                </div>
              </template>
            </AmountInputComponent>
          </transition>
        </div>

        <!-- Numeric keypad -->
        <!-- Numeric keypad and Secondary Actions -->
        <div class="bottom-panel column justify-end">
          <div
            v-if="showAmountInput && buySliderRange"
            class="row justify-center"
          >
            <div
              class="col-12 col-sm-11 col-md-8 q-px-lg"
              style="max-width: 600px"
            >
              <HashuAmountSlider
                :model-value="Number(invoiceData.amount) || 0"
                :min="buySliderRange.min"
                :max="buySliderRange.max"
                fit-each
                @update:model-value="setBuyAmount"
              />
            </div>
          </div>
          <div class="keypad-wrapper" v-if="showAmountInput">
            <NumericKeyboard
              :force-visible="true"
              :hide-close="true"
              :hide-enter="true"
              :hide-comma="
                (activeUnit === 'sat' || activeUnit === 'msat') &&
                !fiatKeyboardMode
              "
              :show-decimal="!!hashuDisplay"
              :model-value="String(invoiceData.amount ?? 0)"
              @update:modelValue="
                (val: string | number) => (invoiceData.amount = Number(val))
              "
              @done="requestMintButton"
            />
          </div>

          <!-- Secondary Actions Container (Add Amount) -->
          <div
            class="row justify-center"
            v-if="isBolt12 && !showAmountInput && !showNpubCashPreview"
          >
            <div
              class="col-12 col-sm-11 col-md-8 q-px-md"
              style="max-width: 600px"
            >
              <q-btn
                class="full-width"
                outline
                rounded
                color="primary"
                size="lg"
                @click="bolt12AddAmount = true"
                label="Add amount"
              />
            </div>
          </div>

          <!-- Primary action (Add amount / Create) -->
          <div class="row justify-center q-pb-lg q-pt-sm">
            <div
              class="col-12 col-sm-11 col-md-8 q-px-md"
              style="max-width: 600px"
            >
              <q-btn
                v-if="showNpubCashPreview"
                class="full-width"
                unelevated
                rounded
                color="primary"
                size="lg"
                data-testid="npub-cash-add-amount"
                :label="$t('PaymentRequestDialog.actions.add_amount.label')"
                @click="enterNpubCashAmountMode"
              />
              <q-btn
                v-else
                class="full-width"
                unelevated
                data-testid="create-payment-request"
                size="lg"
                :disable="!canCreate"
                @click="requestMintButton"
                color="primary"
                rounded
                type="submit"
                :loading="globalMutexLock || createInvoiceButtonBlocked"
              >
                {{ createButtonLabel }}
                <template v-slot:loading>
                  <q-spinner />
                </template>
              </q-btn>
            </div>
          </div>
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { mapActions, mapState, mapWritableState } from "pinia";
import { copyToClipboard } from "quasar";
import VueQrcode from "@chenfengyuan/vue-qrcode";
import ChooseMint from "src/components/ChooseMint.vue";
import NumericKeyboard from "src/components/NumericKeyboard.vue";
import AmountInputComponent from "src/components/AmountInputComponent.vue";
import OnchainDepositLimits from "src/components/OnchainDepositLimits.vue";
import EpochPicker from "src/components/EpochPicker.vue";
import HashuAmountSlider from "src/components/HashuAmountSlider.vue";
import { useMineTermsStore } from "src/stores/mineTerms";
import { useEpochsStore } from "src/stores/epochs";
import { canAutoMine, useAutoMineStore } from "src/stores/autoMine";
import { useHashuOnchainStore } from "src/stores/hashuOnchain";
import { useWalletStore } from "src/stores/wallet";
import { useUiStore } from "src/stores/ui";
import { useMintsStore } from "src/stores/mints";
import { buyableEpochs } from "src/js/hashu-epochs";
import { useSettingsStore } from "src/stores/settings";
import { usePriceStore } from "src/stores/price";
import type { InvoiceHistory } from "src/stores/wallet";
import { PaymentMethod } from "src/stores/walletTypes";
import {
  mintPaymentMethodLimits,
  mintSupportsPaymentMethod,
} from "src/js/mint-payment-methods";
import {
  onchainDepositAmountError,
  onchainDepositAmountInBaseUnits,
  onchainDepositQrValue,
} from "src/js/onchain";
import { notifyError } from "src/js/notify";
import { useNpubCashStore } from "src/stores/npubcash";
import { lightningAddressToLnurl } from "src/js/lnurl";
import {
  TIH_PER_PIH,
  UNIT_TIH,
  hashTypingBuffer,
  hashTypingUnit,
  minTihForSats,
  formatTih,
  type DisplayUnit,
} from "src/js/hashu";

/** "1 PiH (1,024 TiH)" for whole PiH, else "500 TiH". */
function formatBuyLimit(tih: number): string {
  const nf = new Intl.NumberFormat(navigator.language);
  if (tih >= TIH_PER_PIH && tih % TIH_PER_PIH === 0) {
    return `${nf.format(tih / TIH_PER_PIH)} PiH (${nf.format(tih)} TiH)`;
  }
  return `${nf.format(tih)} TiH`;
}

declare const windowMixin: any;

export default defineComponent({
  name: "CreateInvoiceDialog",
  mixins: [windowMixin],
  components: {
    ChooseMint,
    NumericKeyboard,
    AmountInputComponent,
    OnchainDepositLimits,
    EpochPicker,
    HashuAmountSlider,
    VueQrcode,
  },
  props: {},
  data: function () {
    return {
      createInvoiceButtonBlocked: false,
      fiatKeyboardMode: false as boolean,
      bolt12AddAmount: false as boolean,
      onchainAddAmount: false,
      npubCashAddAmount: false as boolean,
      npubCashAddressCopied: false,
      npubCashCopyTimeout: null as ReturnType<typeof setTimeout> | null,
      copyButtonCopied: false,
      copyButtonTimeout: null as any,
      refreshingMint: false,
      checkingReusableOnchainQuote: false,
      checkedReusableOnchainQuote: null as InvoiceHistory | null,
      /** Future epoch to buy (Hashu mints with epochs); null = now. */
      buyEpoch: null as number | null,
      /** Amount as typed in the display unit on a Hashu buy (e.g. "12.5"). */
      hashuBuffer: "" as string,
      /** Unit the buy amount is typed in, fitted to the last amount the
       * slider set; null = fit the purchase minimum (auto scale only). */
      buyFitUnit: null as DisplayUnit | null,
    };
  },
  computed: {
    ...mapWritableState(useUiStore, [
      "showNumericKeyboard",
      "showInvoiceDetails",
    ]),
    ...mapWritableState(useUiStore, ["globalMutexLock"]),
    ...mapWritableState(useUiStore, ["showCreateInvoiceDialog"]),
    ...mapWritableState(useWalletStore, ["invoiceData"]),
    ...mapWritableState(useMintsStore, [
      "activeUnit",
      "activeUnitLabel",
      "activeUnitCurrencyMultiplyer",
      "activeMintUrl",
      "mints",
    ]),
    ...mapState(useSettingsStore, [
      "bitcoinPriceCurrency",
      "useNumericKeyboard",
      "moneyUnit",
    ]),
    ...mapState(usePriceStore, ["bitcoinPrice", "currentCurrencyPrice"]),
    ...mapState(useNpubCashStore, {
      npubCashEnabled: "enabled",
      npubCashAddress: "address",
      npubCashMintUrl: "mintUrl",
      showAddressOnReceive: "showAddressOnReceive",
    }),
    isBolt12(): boolean {
      return this.invoiceData.type === PaymentMethod.Bolt12;
    },
    isOnchain(): boolean {
      return this.invoiceData.type === PaymentMethod.Onchain;
    },
    /**
     * hashu.me: on-chain on a Hashu (TiH) mint buys vouchers for a fixed
     * amount (NUT-04 `onchain` with an amount), unlike Cashu.me's
     * amountless NUT-26 deposit address.
     */
    isHashuOnchain(): boolean {
      return this.isOnchain && this.activeUnit === UNIT_TIH;
    },
    /** The mint's on-chain rail from /checkout/api/info, if it said. */
    hashuOnchainInfo(): {
      network: string;
      confirmations: number;
      minSats: number;
    } | null {
      if (!this.isHashuOnchain) return null;
      return usePriceStore().hashuOnchain[this.activeMintUrl] || null;
    },
    /** Smallest on-chain order in TiH: the mint's minimum in sats at its
     * price. 0 when either is unknown (the mint still checks). */
    onchainMinTih(): number {
      const info = this.hashuOnchainInfo;
      if (!info) return 0;
      return minTihForSats(
        info.minSats,
        usePriceStore().msatPerPihForMint(this.activeMintUrl)
      );
    },
    onchainBuyNote(): string {
      const info = this.hashuOnchainInfo;
      const k = info?.confirmations || 1;
      const conf = k === 1 ? "1 confirmation" : `${k} confirmations`;
      const nf = new Intl.NumberFormat(navigator.language);
      const min = info?.minSats
        ? `Orders start at ${nf.format(info.minSats)} sats. `
        : "";
      return `${min}Pay from any Bitcoin wallet. Your vouchers arrive after ${conf}.`;
    },
    showAmountInput(): boolean {
      if (this.showNpubCashPreview) return false;
      if (this.isHashuOnchain) return true;
      if (this.isOnchain)
        return (
          this.onchainAddAmount ||
          (!this.checkingReusableOnchainQuote && !this.reusableOnchainQuote)
        );
      if (!this.isBolt12) return true;
      return this.bolt12AddAmount;
    },
    mintFilterMethod(): PaymentMethod | PaymentMethod[] {
      return this.isOnchain
        ? PaymentMethod.Onchain
        : [PaymentMethod.Bolt11, PaymentMethod.Bolt12];
    },
    bolt11Supported(): boolean {
      const mintStore = useMintsStore();
      const mint = mintStore.mints.find(
        (m) => m.url === mintStore.activeMintUrl
      );
      if (!mint) return false;
      return mintSupportsPaymentMethod(
        mint,
        PaymentMethod.Bolt11,
        "mint",
        mintStore.activeUnit
      );
    },
    bolt12Supported(): boolean {
      const mintStore = useMintsStore();
      const mint = mintStore.mints.find(
        (m) => m.url === mintStore.activeMintUrl
      );
      if (!mint) return false;
      return mintSupportsPaymentMethod(
        mint,
        PaymentMethod.Bolt12,
        "mint",
        mintStore.activeUnit
      );
    },
    onchainSupported(): boolean {
      const mintStore = useMintsStore();
      const mint = mintStore.mints.find(
        (m) => m.url === mintStore.activeMintUrl
      );
      if (!mint) return false;
      return mintSupportsPaymentMethod(
        mint,
        PaymentMethod.Onchain,
        "mint",
        mintStore.activeUnit
      );
    },
    activeMint(): any {
      return this.mints.find((mint: any) => mint.url === this.activeMintUrl);
    },
    activeMintErrored(): boolean {
      return Boolean(this.activeMint?.errored);
    },
    hasConfiguredNpubCashAddress(): boolean {
      return Boolean(
        this.npubCashEnabled &&
          this.npubCashAddress &&
          this.npubCashMintUrl &&
          this.mints.some((mint: any) => mint.url === this.npubCashMintUrl)
      );
    },
    showNpubCashPreview(): boolean {
      return Boolean(
        this.showCreateInvoiceDialog &&
          !this.isOnchain &&
          !this.isBolt12 &&
          this.activeUnit === "sat" &&
          !this.npubCashAddAmount &&
          this.hasConfiguredNpubCashAddress &&
          this.showAddressOnReceive &&
          this.activeMintUrl === this.npubCashMintUrl
      );
    },
    npubCashLnurl(): string {
      return lightningAddressToLnurl(this.npubCashAddress || "");
    },
    qrPreview(): {
      key: string;
      kind: string;
      value: string;
      text: string;
      copied: boolean;
    } | null {
      if (this.showNpubCashPreview) {
        return {
          key: "npub-cash-address",
          kind: "npubcash",
          value: this.npubCashLnurl,
          text: this.npubCashAddress,
          copied: this.npubCashAddressCopied,
        };
      }
      if (!this.checkingReusableOnchainQuote && this.showReusableQuote) {
        return {
          key: "reusable-quote",
          kind: "reusable",
          value: this.reusableQrValue,
          text: this.reusableReceiveQuote?.request || "",
          copied: this.copyButtonCopied,
        };
      }
      return null;
    },
    onchainAmountError(): string {
      if (!this.isOnchain || this.isHashuOnchain) return "";
      return onchainDepositAmountError(
        onchainDepositAmountInBaseUnits(
          Number(this.invoiceData.amount),
          this.activeUnitCurrencyMultiplyer
        ),
        this.activeUnit,
        mintPaymentMethodLimits(
          this.activeMint,
          PaymentMethod.Onchain,
          "mint",
          this.activeUnit
        ),
        this.moneyUnit
      );
    },
    /** hashu.me: Auto mine at this mine, shown while choosing an amount. */
    showAutoMineToggle(): boolean {
      if (!this.isHashuBuy || !this.showAmountInput) return false;
      const mint = this.mints.find((m: any) => m.url === this.activeMintUrl);
      return !!mint && canAutoMine(mint);
    },
    autoMineOn(): boolean {
      return useAutoMineStore().isOn(this.activeMintUrl);
    },
    /** hashu.me: Lightning on a Hashu (TiH) mint buys vouchers. */
    isHashuBuy(): boolean {
      return (
        (!this.isOnchain || this.isHashuOnchain) &&
        !this.isBolt12 &&
        this.activeUnit === UNIT_TIH
      );
    },
    /**
     * hashu.me: on a Hashu buy the line under the mint shows what the mint
     * has for sale (its stock, or the chosen future epoch's free TiH), not
     * the wallet's balance there. Empty when the mint publishes no stock.
     */
    hashuSupplyText(): string {
      if (!this.isHashuBuy) return "";
      const stock = usePriceStore().hashuStock[this.activeMintUrl];
      let left: number | null | undefined = stock?.availableTih;
      if (this.buyEpoch != null) {
        const row = useEpochsStore()
          .index(this.activeMintUrl)
          ?.epochs.find((e: any) => e.epoch === this.buyEpoch);
        left = row?.free_tih;
      }
      if (left == null || !Number.isFinite(Number(left))) return "";
      if (Number(left) <= 0) return "Sold out";
      const tih = Math.floor(Number(left));
      return `${formatTih(
        tih,
        navigator.language,
        useSettingsStore().hashuUnitFit(tih)
      )} for sale`;
    },
    /**
     * Purchase limits in TiH: the mint's NUT-04 bolt11 min/max, else the
     * Hashu floor of 1 PiH (the mint refuses smaller quotes).
     */
    buyLimits(): { min: number; max: number | null } {
      const limits = mintPaymentMethodLimits(
        this.activeMint,
        this.isHashuOnchain ? PaymentMethod.Onchain : PaymentMethod.Bolt11,
        "mint",
        this.activeUnit
      );
      const min =
        limits?.minAmount != null ? Number(limits.minAmount) : TIH_PER_PIH;
      return {
        // On-chain also has the mint's minimum in sats (fees).
        min: Math.max(min, this.isHashuOnchain ? this.onchainMinTih : 0),
        max: limits?.maxAmount != null ? Number(limits.maxAmount) : null,
      };
    },
    /**
     * Range of the buy slider in TiH: the purchase minimum up to the most
     * the mint can sell now (its stock, or the chosen future epoch's free
     * TiH) and the per-order maximum. Null hides the slider: no known upper
     * bound, sold out, or nothing between the two ends.
     */
    buySliderRange(): { min: number; max: number } | null {
      if (!this.isHashuBuy) return null;
      const stock = usePriceStore().hashuStock[this.activeMintUrl];
      const min = Math.max(this.buyLimits.min, stock?.minBuyTih || 0, 1);
      let left: number | null | undefined = stock?.availableTih;
      if (this.buyEpoch != null) {
        const row = useEpochsStore()
          .index(this.activeMintUrl)
          ?.epochs.find((e: any) => e.epoch === this.buyEpoch);
        left = row?.free_tih;
      }
      const caps = [this.buyLimits.max, stock?.maxTih, left].filter(
        (c): c is number => c != null && Number.isFinite(Number(c))
      );
      if (!caps.length) return null;
      const max = Math.floor(Math.min(...caps.map(Number)));
      return max > min ? { min, max } : null;
    },
    /**
     * hashu.me: on a Hashu buy the amount is shown and typed in the
     * display unit setting (PiH, THd, ...); null when that is TiH.
     */
    hashuDisplay(): { factor: number; label: string } | null {
      if (!this.isHashuBuy) return null;
      const settings = useSettingsStore();
      if (!settings.hashuAutoScaleUnit)
        return hashTypingUnit(settings.hashuUnit);
      // Auto scale fits the amount being bought, not the wallet balance.
      // The unit changes only when the slider moves, never mid-typing.
      return hashTypingUnit(
        this.buyFitUnit ??
          settings.hashuUnitFit(this.buySliderRange?.min ?? this.buyLimits.min)
      );
    },
    buyAmountError(): string {
      if (!this.isHashuBuy) return "";
      const amount = Number(this.invoiceData.amount) || 0;
      const { min, max } = this.buyLimits;
      if (amount < min)
        return this.isHashuOnchain && min === this.onchainMinTih
          ? `On-chain minimum is ${formatBuyLimit(min)}`
          : `Minimum purchase is ${formatBuyLimit(min)}`;
      if (max != null && amount > max)
        return `Maximum purchase is ${formatBuyLimit(max)}`;
      return "";
    },
    showBuyAmountWarning(): boolean {
      // Stay quiet until an amount is entered; the disabled button covers zero.
      return Number(this.invoiceData.amount) > 0 && !!this.buyAmountError;
    },
    showOnchainAmountWarning(): boolean {
      // Stay quiet until an amount is entered; the disabled button covers zero.
      return (
        this.isOnchain &&
        Number(this.invoiceData.amount) > 0 &&
        !!this.onchainAmountError
      );
    },
    /**
     * hashu.me: terms link the user must agree to before this first buy at
     * the mine; null once agreed or when the mine links no terms.
     */
    termsDue(): string | null {
      if (!this.isHashuBuy || !this.showAmountInput) return null;
      return useMineTermsStore().termsDue(this.activeMintUrl);
    },
    /** hashu.me: a checkout link's invoice, as soon as it can be made. */
    checkoutCreateNow(): boolean {
      return (
        useUiStore().checkoutAutoCreate &&
        this.showCreateInvoiceDialog &&
        this.canCreate
      );
    },
    canCreate(): boolean {
      if (this.activeMintErrored) return false;
      if (this.isHashuOnchain)
        return (
          this.onchainSupported &&
          !this.createInvoiceButtonBlocked &&
          !this.globalMutexLock &&
          !this.buyAmountError &&
          Number(this.invoiceData.amount) > 0
        );
      if (this.isOnchain)
        return (
          this.onchainSupported &&
          !this.createInvoiceButtonBlocked &&
          !this.globalMutexLock &&
          (this.showReusableQuote || !this.onchainAmountError)
        );
      // Bolt12 supports amountless offers; Bolt11 requires a positive amount.
      if (this.isBolt12) return true;
      if (this.buyAmountError) return false;
      return (
        this.invoiceData.amount != null && Number(this.invoiceData.amount) > 0
      );
    },
    createButtonLabel(): string {
      if (this.isBolt12) {
        return this.showReusableQuote ? "New Offer" : "Create Offer";
      }
      if (this.isHashuOnchain) return "Get address";
      if (this.isOnchain) {
        return this.showReusableQuote ? "Create New Address" : "Create Address";
      }
      return this.$t("InvoiceDetailDialog.actions.create.label") as string;
    },
    /**
     * Find a reusable Bolt12 offer from invoice history.
     * Reusable means: amountless (amount=0), not expired, matches current mint and unit.
     */
    reusableBolt12Offer(): InvoiceHistory | null {
      const walletStore = useWalletStore();
      const mintStore = useMintsStore();
      const now = Date.now();

      // Find offers that are:
      // 1. Type is bolt12
      // 2. Amount is 0 (amountless offer)
      // 3. Not expired (expiry is 0 or in the future)
      // 4. Matches current active mint and unit
      const reusableOffers = walletStore.invoiceHistory.filter(
        (invoice: InvoiceHistory) => {
          if (invoice.type !== PaymentMethod.Bolt12) return false;
          // Must be amountless
          const quote = invoice.mintQuote as any;
          if (quote?.amount && quote.amount > 0) return false;
          // Check expiry: 0 means no expiry, otherwise check if in the future
          if (quote?.expiry && quote.expiry > 0) {
            const expiryTime = quote.expiry * 1000; // expiry is in seconds
            if (expiryTime < now) return false;
          }
          // Must match current mint and unit
          if (invoice.mint !== mintStore.activeMintUrl) return false;
          if (invoice.unit !== mintStore.activeUnit) return false;
          if (!invoice.request) return false;
          return true;
        }
      );

      // Return the most recent one (last in array, as they're pushed chronologically)
      if (reusableOffers.length > 0) {
        return reusableOffers[reusableOffers.length - 1];
      }
      return null;
    },
    reusableOnchainQuote(): InvoiceHistory | null {
      return this.checkedReusableOnchainQuote;
    },
    reusableReceiveQuote(): InvoiceHistory | null {
      return this.isOnchain
        ? this.reusableOnchainQuote
        : this.reusableBolt12Offer;
    },
    reusableQrValue(): string {
      const request = this.reusableReceiveQuote?.request || "";
      if (this.isOnchain)
        return onchainDepositQrValue(
          request,
          this.reusableReceiveQuote?.requestedAmount,
          this.reusableReceiveQuote?.unit || this.activeUnit
        );
      return `lightning:${request.toUpperCase()}`;
    },
    showReusableQuote(): boolean {
      return (
        (this.isBolt12 || this.isOnchain) &&
        !this.showAmountInput &&
        this.reusableReceiveQuote !== null
      );
    },
  },
  watch: {
    /** hashu.me: a mine whose terms are due (picked here, or its terms
     * just loaded): ask before anything is bought there. */
    termsDue(url: string | null) {
      if (url && this.showCreateInvoiceDialog)
        useMineTermsStore().ask(this.activeMintUrl);
    },
    checkoutCreateNow(now: boolean) {
      if (!now) return;
      useUiStore().checkoutAutoCreate = false;
      this.requestMintButton();
    },
    showCreateInvoiceDialog: function (val) {
      if (!val) useUiStore().checkoutAutoCreate = false;
      if (val) {
        // hashu.me: a future epoch picked on the mine's card is bought.
        this.buyEpoch = this.pickedEpoch();
        this.buyFitUnit = null;
        this.onchainAddAmount = false;
        this.npubCashAddAmount = false;
        this.npubCashAddressCopied = false;
        this.$nextTick(() => {
          this.showNumericKeyboard = !this.showNpubCashPreview;
        });
        this.refreshReusableOnchainQuote();
        this.refreshHashuStock();
      } else {
        this.checkedReusableOnchainQuote = null;
      }
    },
    activeMintUrl: {
      handler: function (newMintUrl, oldMintUrl) {
        this.buyFitUnit = null;
        if (
          this.showCreateInvoiceDialog &&
          !this.npubCashAddAmount &&
          oldMintUrl === this.npubCashMintUrl &&
          newMintUrl !== this.npubCashMintUrl
        ) {
          this.enterNpubCashAmountMode();
        }
        this.syncInvoiceTypeWithActiveMint();
        if (this.showCreateInvoiceDialog) this.refreshHashuStock();
      },
      immediate: true,
    },
    "invoiceData.amount": function (amount) {
      this.syncHashuBuffer(amount);
    },
    hashuDisplay: function () {
      this.hashuBuffer = "";
      this.syncHashuBuffer(this.invoiceData.amount);
    },
    activeUnit: function () {
      this.syncInvoiceTypeWithActiveMint();
      this.refreshReusableOnchainQuote();
    },
  },
  methods: {
    /** Same switch as the mine card; turning it on needs a Primary pool. */
    async setAutoMine(on: boolean) {
      await useAutoMineStore().setOn(this.activeMintUrl, on);
    },
    /** The future epoch picked on the active mine's card, if it's on sale. */
    pickedEpoch(): number | null {
      const url = useMintsStore().activeMintUrl;
      const row = useEpochsStore().selectedRow(url);
      const index = useEpochsStore().index(url);
      if (!row || row.epoch === null || !index) return null;
      return buyableEpochs(index).some((e) => e.epoch === row.epoch)
        ? row.epoch
        : null;
    },
    /**
     * Keep the display-unit buffer on the TiH amount when something else
     * set it (slider, reset): unless what was typed already rounds to it.
     */
    /** Slider amount: with auto scale the typing unit follows it. */
    setBuyAmount(tih: number) {
      this.buyFitUnit = useSettingsStore().hashuUnitFit(tih);
      this.invoiceData.amount = tih;
    },
    syncHashuBuffer(amount: unknown) {
      const d = this.hashuDisplay;
      if (!d) return;
      this.hashuBuffer = hashTypingBuffer(amount, this.hashuBuffer, d.factor);
    },
    /** hashu.me: fresh stock for the buy slider (Hashu mints only). */
    refreshHashuStock() {
      if (this.activeUnit !== UNIT_TIH || !this.activeMintUrl) return;
      usePriceStore().fetchHashuInfo(this.activeMintUrl);
    },
    ...mapActions(useWalletStore, [
      "requestMintBolt11",
      "mintOnPaid",
      "activeWallet",
      "requestMintBolt12",
      "mintOnPaidBolt12",
      "requestMintOnchain",
      "mintOnPaidOnchain",
    ]),
    ...mapActions(useMintsStore, ["activateMintUrl", "toggleUnit"]),
    enterNpubCashAmountMode() {
      this.npubCashAddAmount = true;
      this.invoiceData.amount = "";
      this.$nextTick(() => {
        this.showNumericKeyboard = true;
      });
    },
    copyQrPreview() {
      if (!this.qrPreview) return;
      if (this.qrPreview.kind === "npubcash") {
        this.copyNpubCashAddress();
      } else {
        this.onCopyReusableOffer();
      }
    },
    async copyNpubCashAddress() {
      if (!this.npubCashAddress) return;
      try {
        await copyToClipboard(this.npubCashAddress);
        this.npubCashAddressCopied = true;
        if (this.npubCashCopyTimeout) {
          clearTimeout(this.npubCashCopyTimeout);
        }
        this.npubCashCopyTimeout = setTimeout(() => {
          this.npubCashAddressCopied = false;
        }, 3000);
      } catch (error) {
        console.error("Failed to copy lightning address:", error);
      }
    },
    toggleInvoiceType() {
      if (this.isBolt12) {
        this.invoiceData.type = PaymentMethod.Bolt11;
      } else {
        this.invoiceData.type = PaymentMethod.Bolt12;
        this.bolt12AddAmount = false;
        this.invoiceData.amount = 0;
      }
    },
    syncInvoiceTypeWithActiveMint() {
      if (this.invoiceData.type === PaymentMethod.Onchain) {
        if (!this.onchainSupported && this.bolt11Supported) {
          this.invoiceData.type = PaymentMethod.Bolt11;
        } else if (!this.onchainSupported && this.bolt12Supported) {
          this.invoiceData.type = PaymentMethod.Bolt12;
        }
        this.refreshReusableOnchainQuote();
        return;
      }
      if (this.bolt11Supported && !this.bolt12Supported) {
        this.invoiceData.type = PaymentMethod.Bolt11;
      } else if (!this.bolt11Supported && this.bolt12Supported) {
        this.invoiceData.type = PaymentMethod.Bolt12;
      }
    },
    requestMintButton: async function () {
      if (!this.canCreate) {
        return;
      }
      // hashu.me: first buy at a mine: agree to its terms, then go on.
      if (this.termsDue) {
        useMineTermsStore().ask(this.activeMintUrl, () =>
          this.requestMintButton()
        );
        return;
      }
      if (this.isHashuOnchain) {
        await this.requestHashuOnchain();
        return;
      }
      if (this.isOnchain && this.showReusableQuote) {
        this.onchainAddAmount = true;
        this.invoiceData.amount = "";
        this.$nextTick(() => {
          this.showNumericKeyboard = true;
        });
        return;
      }
      try {
        this.showNumericKeyboard = false;
        const amount = this.isOnchain
          ? onchainDepositAmountInBaseUnits(
              Number(this.invoiceData.amount),
              this.activeUnitCurrencyMultiplyer
            )
          : Math.floor(
              (this.invoiceData.amount || 0) * this.activeUnitCurrencyMultiplyer
            );
        this.createInvoiceButtonBlocked = true;

        // Get wallet instance
        const wallet = await this.activeWallet(true);

        if (this.isOnchain) {
          // Validate again against the refreshed mint before creating an address.
          const mint = this.mints.find(
            (entry) => entry.url === wallet.mint.mintUrl
          );
          if (
            !mint ||
            !mintSupportsPaymentMethod(
              mint,
              PaymentMethod.Onchain,
              "mint",
              wallet.unit
            )
          ) {
            notifyError(
              "This mine does not support on-chain deposits in this unit."
            );
            return;
          }
          const error = onchainDepositAmountError(
            amount,
            wallet.unit,
            mintPaymentMethodLimits(
              mint,
              PaymentMethod.Onchain,
              "mint",
              wallet.unit
            ),
            this.moneyUnit
          );
          if (error) {
            notifyError(error);
            return;
          }
          const mintQuote = await this.requestMintOnchain(wallet, amount);

          this.showCreateInvoiceDialog = false;
          this.showInvoiceDetails = true;
          await this.mintOnPaidOnchain(mintQuote.quote);
        } else if (this.isBolt12) {
          // BOLT12 Flow
          const mintQuote = await this.requestMintBolt12(amount, wallet);

          this.showCreateInvoiceDialog = false;
          this.showInvoiceDetails = true;

          // Start listening for payment
          await this.mintOnPaidBolt12(mintQuote.quote);
        } else {
          // BOLT11 Flow
          const mintQuote = await this.requestMintBolt11(
            amount,
            wallet,
            this.buyEpoch ?? undefined
          );

          this.showCreateInvoiceDialog = false;
          this.showInvoiceDetails = true;
          await this.mintOnPaid(mintQuote.quote);
        }
      } catch (e) {
        console.log("#### requestMintButton", e);
      } finally {
        this.createInvoiceButtonBlocked = false;
      }
    },
    /** hashu.me: open an on-chain order for TiH at a Hashu mint. */
    async requestHashuOnchain() {
      try {
        this.showNumericKeyboard = false;
        this.createInvoiceButtonBlocked = true;
        const amount = Math.floor(Number(this.invoiceData.amount) || 0);
        const wallet = await this.activeWallet(true);
        await useHashuOnchainStore().requestQuote(
          useWalletStore(),
          wallet,
          amount
        );
        this.showCreateInvoiceDialog = false;
        this.showInvoiceDetails = true;
      } catch (e) {
        console.log("#### requestHashuOnchain", e);
      } finally {
        this.createInvoiceButtonBlocked = false;
      }
    },
    async onCopyReusableOffer() {
      if (this.activeMintErrored) {
        return;
      }
      const offer = this.reusableReceiveQuote;
      const request = offer?.request;
      if (request) {
        try {
          await copyToClipboard(request);
          this.copyButtonCopied = true;
          if (this.copyButtonTimeout) {
            clearTimeout(this.copyButtonTimeout);
          }
          this.copyButtonTimeout = setTimeout(() => {
            this.copyButtonCopied = false;
          }, 3000);
        } catch (error) {
          console.error("Failed to copy to clipboard:", error);
        }
      }
    },
    async refreshActiveMint() {
      if (!this.activeMintUrl || this.refreshingMint) {
        return;
      }
      this.refreshingMint = true;
      try {
        await this.activateMintUrl(this.activeMintUrl, false, true);
        this.refreshReusableOnchainQuote();
      } catch (error) {
        console.error("Could not refresh mint", error);
      } finally {
        this.refreshingMint = false;
      }
    },
    findReusableOnchainQuotes(): InvoiceHistory[] {
      const walletStore = useWalletStore();
      const mintStore = useMintsStore();
      const now = Date.now();
      return walletStore.invoiceHistory
        .filter((invoice: InvoiceHistory) => {
          if (invoice.type !== PaymentMethod.Onchain) return false;
          if (invoice.amount < 0) return false;
          // A paid address must never be offered again, to avoid address reuse.
          if (invoice.status !== "pending") return false;
          const quote = invoice.mintQuote as any;
          if (quote?.expiry && quote.expiry > 0 && quote.expiry * 1000 < now) {
            return false;
          }
          if (invoice.mint !== mintStore.activeMintUrl) return false;
          if (invoice.unit !== mintStore.activeUnit) return false;
          if (!invoice.request) return false;
          return true;
        })
        .reverse();
    },
    refreshReusableOnchainQuote() {
      if (!this.showCreateInvoiceDialog || !this.isOnchain) return;
      if (this.isHashuOnchain) {
        // Every Hashu order gets its own address and amount: none to reuse.
        this.checkedReusableOnchainQuote = null;
        return;
      }
      this.checkingReusableOnchainQuote = false;
      this.checkedReusableOnchainQuote =
        this.findReusableOnchainQuotes()[0] || null;
    },
  },
  beforeUnmount() {
    if (this.copyButtonTimeout) {
      clearTimeout(this.copyButtonTimeout);
    }
    if (this.npubCashCopyTimeout) {
      clearTimeout(this.npubCashCopyTimeout);
    }
  },
});
</script>
<style scoped>
.send-fullscreen {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.floating-close-btn {
  position: absolute;
  left: 16px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 1;
}
.fixed-title-height {
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.amount-area {
  flex: 1;
  min-height: 0;
}
.qr-container {
  position: relative;
  border-radius: 8px;
  overflow: hidden;
}
.qr-copy-text {
  overflow-wrap: anywhere;
  word-break: break-all;
  -webkit-hyphens: none;
  -moz-hyphens: none;
  hyphens: none;
  font-size: 0.9em;
  font-family: monospace;
}
.receive-content-enter-active,
.receive-content-leave-active {
  transition: opacity 180ms ease;
}
.receive-content-enter-from {
  opacity: 0;
}
.receive-content-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .receive-content-enter-active,
  .receive-content-leave-active {
    transition: none;
  }
}
.amount-container {
  position: relative;
  display: inline-block;
  max-width: 90vw;
  overflow: hidden;
}
.amount-display {
  font-size: clamp(56px, 11vw, 80px);
  line-height: 1.1;
  overflow-wrap: break-word;
  word-break: break-all;
  max-width: 100%;
}
.fiat-display {
  font-size: 14px;
}
.mint-error-warning {
  border: 1px solid rgba(255, 193, 7, 0.28);
  border-radius: 12px;
  background: rgba(255, 193, 7, 0.08);
  color: inherit;
  min-height: 260px;
  justify-content: center;
}
.mint-error-title {
  font-size: 18px;
  font-weight: 600;
}
.mint-error-text {
  opacity: 0.68;
  font-size: 14px;
  line-height: 1.45;
  max-width: 300px;
}
.amount-warning-badge {
  position: absolute;
  top: calc(100% - 20px);
  left: 0;
  right: 0;
  z-index: 2;
  pointer-events: none;
  text-align: center;
}
.buy-limit-badge {
  top: calc(100% + 12px);
}
.amount-warning-text {
  display: inline-block;
  font-size: 16px;
}
.wobble-enter-active {
  animation: wobble-keyframes 600ms ease-out;
  transform-origin: center;
  will-change: transform;
}
.wobble-leave-active {
  animation: none !important;
}
@keyframes wobble-keyframes {
  0% {
    transform: translateX(0) rotate(0deg);
  }
  15% {
    transform: translateX(-8px) rotate(-3deg);
  }
  30% {
    transform: translateX(8px) rotate(3deg);
  }
  45% {
    transform: translateX(-6px) rotate(-2deg);
  }
  60% {
    transform: translateX(6px) rotate(2deg);
  }
  75% {
    transform: translateX(-3px) rotate(-1deg);
  }
  100% {
    transform: translateX(0) rotate(0deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .wobble-enter-active {
    animation: none;
  }
}
.bottom-panel {
  margin-top: auto;
  background: var(--q-color-grey-1);
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.keypad-wrapper {
  width: 100%;
  display: flex;
  justify-content: center;
}
</style>
