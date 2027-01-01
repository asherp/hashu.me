<template>
  <div
    class="fullscreen text-center q-pa-md flex flex-center checkout-page"
    data-testid="checkout-page"
  >
    <div class="checkout-box">
      <img src="/clean.png" alt="Hashu logo" class="checkout-logo" />
      <template v-if="link">
        <div class="text-h5 q-mt-md">{{ $t("CheckoutPage.title") }}</div>
        <div class="text-subtitle1 text-grey-5" data-testid="checkout-host">
          {{ host }}
        </div>
        <div
          v-if="amountText"
          class="text-h4 q-mt-lg"
          data-testid="checkout-amount"
        >
          {{ amountText }}
        </div>
        <q-btn
          rounded
          unelevated
          color="primary"
          class="q-mt-lg full-width"
          data-testid="checkout-continue"
          :loading="busy"
          :label="$t('CheckoutPage.continue')"
          @click="start"
        />
        <p v-if="isNew" class="text-caption text-grey-5 q-mt-md">
          {{ $t("CheckoutPage.terms_before") }}
          <router-link to="/terms" class="text-primary">{{
            $t("CheckoutPage.terms_link")
          }}</router-link>
        </p>
      </template>
      <template v-else>
        <div class="text-h6 q-mt-md" data-testid="checkout-bad-link">
          {{ $t("CheckoutPage.bad_link") }}
        </div>
        <q-btn
          flat
          rounded
          color="primary"
          class="q-mt-md"
          to="/"
          :label="$t('CheckoutPage.open_wallet')"
        />
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { useWelcomeStore } from "src/stores/welcome";
import { useWalletStore } from "src/stores/wallet";
import { useMintsStore } from "src/stores/mints";
import { useSettingsStore } from "src/stores/settings";
import { formatTih, UNIT_TIH } from "src/js/hashu";
import { checkoutHost, parseCheckoutLink } from "src/js/checkout-link";
import { notifyError } from "src/js/notify";

/**
 * hashu.me: checkout for buyers a mine's website sends here. A new
 * buyer skips onboarding: the wallet is made on Continue, and its seed
 * backup and pool wait until "Finish setup". The buy screen then opens
 * at the mine with the amount, where its terms are asked as usual.
 */
export default defineComponent({
  name: "CheckoutPage",
  setup() {
    // The wallet and mines stores use i18n, which must be set up here.
    return { walletStore: useWalletStore(), mintsStore: useMintsStore() };
  },
  data() {
    return { busy: false };
  },
  computed: {
    link() {
      return parseCheckoutLink((this.$route?.query ?? {}) as any);
    },
    host(): string {
      return this.link ? checkoutHost(this.link.mintUrl) : "";
    },
    amountText(): string {
      const n = this.link?.amount;
      if (!n) return "";
      return formatTih(n, undefined, useSettingsStore().hashuUnitFit(n));
    },
    isNew(): boolean {
      const w = useWelcomeStore();
      return !w.termsAccepted || w.showWelcome;
    },
  },
  methods: {
    async start() {
      const link = this.link;
      if (!link || this.busy) return;
      this.busy = true;
      try {
        if (this.isNew) {
          useWelcomeStore().startFromCheckout();
          this.walletStore.initializeMnemonic();
        }
        const mints = this.mintsStore;
        const mint = await mints.addMint({ url: link.mintUrl });
        await mints.activateMintUrl(mint.url, false, true, UNIT_TIH);
        await this.$router.replace({
          path: "/",
          query: { buy: link.amount ? String(link.amount) : "" },
        });
      } catch (e: any) {
        notifyError(e?.message ?? String(e), this.$t("CheckoutPage.failed"));
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>

<style scoped>
.checkout-box {
  width: 100%;
  max-width: 360px;
}
.checkout-logo {
  width: 72px;
  height: 72px;
}
</style>
