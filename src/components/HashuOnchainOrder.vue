<template>
  <!-- hashu.me: an on-chain order for TiH vouchers (Hashu mint, NUT-04
       method `onchain`). The QR above it is the order's BIP-21 request. -->
  <div class="hashu-onchain-order q-mt-md" :class="textClass">
    <div class="detail-item q-mb-md">
      <div class="detail-label">
        <BitcoinIcon :size="20" :color="iconColor" class="detail-icon" />
        <div class="detail-name">Pay</div>
      </div>
      <div
        class="detail-value cursor-pointer"
        data-testid="onchain-order-sats"
        @click="copy(btcAmount, 'amount')"
      >
        {{ satsDisplay }}
        <q-icon
          :name="copied === 'amount' ? 'check' : 'content_copy'"
          size="xs"
          class="q-ml-xs"
        />
      </div>
    </div>

    <div v-if="btcAmount" class="detail-item q-mb-md">
      <div class="detail-label">
        <span class="detail-icon detail-icon-spacer" />
        <div class="detail-name">In BTC</div>
      </div>
      <div class="detail-value">{{ btcAmount }} BTC</div>
    </div>

    <div class="detail-item q-mb-md">
      <div class="detail-label">
        <HashuLogoIcon
          :size="20"
          :style="{ color: iconColor }"
          class="detail-icon"
        />
        <div class="detail-name">Quantity</div>
      </div>
      <div class="detail-value">{{ quantityDisplay }}</div>
    </div>

    <div class="detail-item q-mb-md">
      <div class="detail-label">
        <InfoIcon :size="20" :color="iconColor" class="detail-icon" />
        <div class="detail-name">Status</div>
      </div>
      <div
        class="detail-value"
        :class="{ 'text-positive': isDone }"
        data-testid="onchain-order-status"
      >
        {{ statusDisplay }}
      </div>
    </div>

    <div class="detail-item q-mb-md">
      <div class="detail-label">
        <GlobeIcon :size="20" :color="iconColor" class="detail-icon" />
        <div class="detail-name">Network</div>
      </div>
      <div class="detail-value">{{ networkDisplay }}</div>
    </div>

    <div v-if="mintDisplay" class="detail-item q-mb-md">
      <div class="detail-label">
        <BuildingIcon :size="20" :color="iconColor" class="detail-icon" />
        <div class="detail-name">Mine</div>
      </div>
      <div class="detail-value">{{ mintDisplay }}</div>
    </div>

    <div
      v-if="!isDone"
      class="onchain-note text-caption text-grey-6 q-mt-sm"
      data-testid="onchain-order-note"
    >
      <p v-if="expired" class="q-mb-sm text-warning">
        This address stopped taking new payments at {{ expiryDisplay }}. Don't
        send to it again. A payment sent before then still counts once it
        confirms.
      </p>
      <p v-else class="q-mb-sm">
        Send at least {{ satsDisplay }} from any Bitcoin wallet before
        {{ expiryDisplay }}. Paying less waits for the rest.
      </p>
      <p class="q-mb-none">
        The mine issues your vouchers after {{ confirmationsText }}. You can
        close the app: it checks this order again when you come back.
      </p>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { copyToClipboard } from "quasar";
import {
  Bitcoin as BitcoinIcon,
  Info as InfoIcon,
  Globe as GlobeIcon,
  Building2 as BuildingIcon,
} from "lucide-vue-next";
import HashuLogoIcon from "src/components/icons/HashuLogoIcon.vue";
import { networkLabel, bip21Address } from "src/stores/hashuOnchain";
import { bitcoinUriAmount } from "src/js/onchain";
import type { InvoiceHistory } from "src/stores/wallet";

declare const windowMixin: any;

export default defineComponent({
  name: "HashuOnchainOrder",
  mixins: [windowMixin],
  components: {
    BitcoinIcon,
    InfoIcon,
    GlobeIcon,
    BuildingIcon,
    HashuLogoIcon,
  },
  props: {
    invoice: {
      type: Object as PropType<InvoiceHistory>,
      required: true,
    },
  },
  data() {
    return {
      copied: "" as string,
      copyTimer: null as ReturnType<typeof setTimeout> | null,
      now: Date.now(),
      clock: null as ReturnType<typeof setInterval> | null,
    };
  },
  computed: {
    quote(): Record<string, any> {
      return (this.invoice.mintQuote as any) || {};
    },
    iconColor(): string {
      return this.$q.dark.isActive ? "#9E9E9E" : "#616161";
    },
    textClass(): string {
      return this.$q.dark.isActive ? "text-white" : "text-dark";
    },
    sats(): number {
      return Number(this.quote.amount_sats) || 0;
    },
    satsDisplay(): string {
      return `${new Intl.NumberFormat(navigator.language).format(
        this.sats
      )} sats`;
    },
    btcAmount(): string {
      if (this.quote.amount_btc) return String(this.quote.amount_btc);
      return this.sats ? bitcoinUriAmount(this.sats) : "";
    },
    quantityDisplay(): string {
      return (this as any).formatCurrency(
        this.invoice.amount,
        this.invoice.unit
      );
    },
    isDone(): boolean {
      return this.invoice.status === "paid";
    },
    state(): string {
      return String(this.quote.state || "UNPAID").toUpperCase();
    },
    expired(): boolean {
      const exp = Number(this.quote.expiry) || 0;
      return exp > 0 && exp * 1000 < this.now;
    },
    expiryDisplay(): string {
      const exp = Number(this.quote.expiry) || 0;
      if (!exp) return "the order expires";
      return new Date(exp * 1000).toLocaleTimeString(navigator.language, {
        hour: "2-digit",
        minute: "2-digit",
      });
    },
    statusDisplay(): string {
      if (this.isDone) return "Vouchers received";
      if (this.state === "PAID") return "Paid, issuing vouchers";
      if (this.state === "ISSUED") return "Issued";
      return this.expired ? "Expired, unpaid" : "Waiting for payment";
    },
    confirmations(): number {
      return Math.max(1, Number(this.quote.confirmations) || 1);
    },
    confirmationsText(): string {
      return this.confirmations === 1
        ? "1 confirmation"
        : `${this.confirmations} confirmations`;
    },
    networkDisplay(): string {
      return networkLabel(this.quote.network || this.invoice.network);
    },
    address(): string {
      return this.quote.address || bip21Address(this.invoice.request);
    },
    mintDisplay(): string {
      try {
        return new URL(this.invoice.mint).host;
      } catch {
        return this.invoice.mint || "";
      }
    },
  },
  mounted() {
    this.clock = setInterval(() => (this.now = Date.now()), 15_000);
  },
  beforeUnmount() {
    if (this.clock) clearInterval(this.clock);
    if (this.copyTimer) clearTimeout(this.copyTimer);
  },
  methods: {
    async copy(text: string, what: string) {
      if (!text) return;
      try {
        await copyToClipboard(text);
        this.copied = what;
        if (this.copyTimer) clearTimeout(this.copyTimer);
        this.copyTimer = setTimeout(() => (this.copied = ""), 3000);
      } catch (error) {
        console.error("Failed to copy:", error);
      }
    },
  },
});
</script>

<style scoped>
.hashu-onchain-order {
  width: 100%;
}
.detail-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}
.detail-label {
  display: flex;
  align-items: center;
}
.detail-icon {
  margin-right: 10px;
}
.detail-icon-spacer {
  display: inline-block;
  width: 20px;
}
.detail-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--q-color-grey-6);
}
.detail-value {
  font-size: 16px;
  font-weight: 600;
  color: inherit;
  text-align: right;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.onchain-note {
  font-size: 13px;
  line-height: 1.45;
}
</style>
