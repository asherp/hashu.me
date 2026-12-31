<template>
  <q-dialog
    v-model="store.show"
    position="bottom"
    :maximized="$q.screen.lt.sm"
    transition-show="slide-up"
    transition-hide="slide-down"
    @hide="store.reset()"
  >
    <q-card
      class="drawer-card text-white full-width-card q-pb-lg"
      data-testid="buy-hashes-dialog"
    >
      <q-card-section class="row items-center q-pb-sm">
        <q-btn flat round dense v-close-popup class="q-ml-sm" color="primary">
          <XIcon />
        </q-btn>
        <div class="col text-center">
          <span class="text-h6">{{ $t("BuyHashesDialog.title") }}</span>
        </div>
        <div style="width: 40px" />
      </q-card-section>

      <q-card-section class="q-pa-md q-gutter-y-md">
        <div class="text-grey-5 text-body2">
          {{
            $t(
              store.sendsEcash
                ? "BuyHashesDialog.intro_ecash"
                : "BuyHashesDialog.intro"
            )
          }}
        </div>

        <div class="row items-center no-wrap" data-testid="buy-from">
          <div class="text-grey-5 text-caption q-mr-sm buy-label">
            {{ $t("BuyHashesDialog.from") }}
          </div>
          <div class="col ellipsis text-weight-medium">{{ fromHost }}</div>
          <div class="text-grey-5 text-caption q-ml-sm">
            {{ formatCurrency(store.sourceSats, "sat") }}
          </div>
        </div>

        <q-select
          v-if="hashuMints.length > 1"
          v-model="store.toUrl"
          :options="hashuMints"
          emit-value
          map-options
          outlined
          rounded
          dense
          :label="$t('BuyHashesDialog.to')"
          :disable="store.stage !== 'form'"
          data-testid="buy-to"
          @update:model-value="onTargetChange"
        />
        <div v-else class="row items-center no-wrap" data-testid="buy-to">
          <div class="text-grey-5 text-caption q-mr-sm buy-label">
            {{ $t("BuyHashesDialog.to") }}
          </div>
          <div class="col ellipsis text-weight-medium">{{ toHost }}</div>
        </div>

        <q-input
          v-model.number="store.budgetSats"
          type="number"
          inputmode="numeric"
          outlined
          rounded
          dense
          :min="1"
          :max="store.sourceSats"
          :label="$t('BuyHashesDialog.spend')"
          :disable="store.stage !== 'form'"
          suffix="sat"
          data-testid="buy-spend"
        >
          <template #append>
            <q-btn
              flat
              dense
              no-caps
              :label="$t('BuyHashesDialog.max')"
              :disable="store.stage !== 'form'"
              @click="store.budgetSats = store.sourceSats"
            />
          </template>
        </q-input>

        <div
          v-if="store.stage === 'form' && estimateTih > 0"
          class="text-grey-5 text-body2"
          data-testid="buy-estimate"
        >
          {{
            $t(
              store.sendsEcash
                ? "BuyHashesDialog.estimate_ecash"
                : "BuyHashesDialog.estimate",
              {
                amount: formatCurrency(estimateTih, "tih", true),
              }
            )
          }}
        </div>

        <div
          v-if="store.stage !== 'form' && store.tih > 0"
          class="buy-summary q-pa-md"
          data-testid="buy-summary"
        >
          <div class="row justify-between">
            <span class="text-grey-5">{{ $t("BuyHashesDialog.you_get") }}</span>
            <b>{{ formatCurrency(store.tih, "tih", true) }}</b>
          </div>
          <div class="row justify-between q-mt-xs">
            <span class="text-grey-5">{{ $t("BuyHashesDialog.you_pay") }}</span>
            <b>{{
              $t(
                store.ecash
                  ? "BuyHashesDialog.exact"
                  : "BuyHashesDialog.at_most",
                { sats: store.quotedTotalSats }
              )
            }}</b>
          </div>
          <div
            class="text-grey-6 text-caption q-mt-sm"
            data-testid="buy-fee-note"
          >
            {{
              $t(
                store.ecash
                  ? "BuyHashesDialog.ecash_note"
                  : "BuyHashesDialog.fee_note"
              )
            }}
          </div>
          <div
            v-if="store.convertSats > 0"
            class="text-grey-6 text-caption q-mt-xs"
            data-testid="buy-convert-note"
          >
            {{
              $t(
                store.ecash
                  ? "BuyHashesDialog.convert_note_ecash"
                  : "BuyHashesDialog.convert_note",
                { sats: store.convertSats }
              )
            }}
          </div>
        </div>

        <div
          v-if="store.error"
          class="text-caption"
          :class="store.stage === 'done' ? 'text-grey-5' : 'text-negative'"
          data-testid="buy-error"
        >
          {{ store.error }}
        </div>
        <div
          v-if="store.stage === 'done' && !store.error"
          class="text-positive text-body2"
          data-testid="buy-done"
        >
          {{
            $t("BuyHashesDialog.done", {
              amount: formatCurrency(store.tih, "tih", true),
            })
          }}
        </div>

        <MineTermsCheck
          v-if="store.stage === 'form'"
          v-model="termsAgreed"
          :mint-url="store.toUrl"
        />
        <q-btn
          v-if="store.stage === 'form'"
          unelevated
          rounded
          color="primary"
          text-color="black"
          class="full-width"
          :loading="busy"
          :disable="
            !(store.budgetSats >= 1) ||
            store.budgetSats > store.sourceSats ||
            (termsDue && !termsAgreed)
          "
          :label="$t('BuyHashesDialog.review')"
          data-testid="buy-review"
          @click="review"
        />
        <div v-else-if="store.stage !== 'done'" class="row q-gutter-sm">
          <q-btn
            flat
            rounded
            class="col"
            :disable="store.stage === 'paying'"
            :label="$t('BuyHashesDialog.back')"
            @click="store.reset()"
          />
          <q-btn
            unelevated
            rounded
            color="primary"
            text-color="black"
            class="col"
            :loading="store.stage === 'paying'"
            :label="$t('BuyHashesDialog.buy')"
            data-testid="buy-confirm"
            @click="pay"
          />
        </div>
        <q-btn
          v-else
          unelevated
          rounded
          color="primary"
          text-color="black"
          class="full-width"
          v-close-popup
          :label="$t('BuyHashesDialog.close')"
        />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import { X as XIcon } from "lucide-vue-next";
import { useBuyHashesStore } from "src/stores/buyHashes";
import { useMineTermsStore } from "src/stores/mineTerms";
import MineTermsCheck from "src/components/MineTermsCheck.vue";
import { useMintsStore } from "src/stores/mints";
import { usePriceStore } from "src/stores/price";
import { getShortUrl } from "src/js/wallet-helpers";
import { sellsTihOverLightning, tihForBudget } from "src/js/buy-hashes";

export default defineComponent({
  name: "BuyHashesDialog",
  mixins: [windowMixin],
  components: { XIcon, MineTermsCheck },
  data() {
    return { busy: false, termsAgreed: false };
  },
  computed: {
    ...mapState(useMintsStore, ["mints"]),
    store() {
      return useBuyHashesStore();
    },
    hashuMints(): { label: string; value: string }[] {
      return (this.mints as any[])
        .filter((m) => sellsTihOverLightning(m))
        .map((m) => ({ label: getShortUrl(m.url), value: m.url }));
    },
    fromHost(): string {
      return getShortUrl(this.store.fromUrl);
    },
    toHost(): string {
      return getShortUrl(this.store.toUrl);
    },
    /** Terms link to agree to on a first buy at this mine, else null. */
    termsDue(): string | null {
      return this.store.toUrl
        ? useMineTermsStore().termsDue(this.store.toUrl)
        : null;
    },
    /** Before quoting: TiH the budget buys, ignoring the Lightning fee. */
    estimateTih(): number {
      return tihForBudget(this.store.budgetSats, this.store.msatPerPih);
    },
  },
  methods: {
    onTargetChange(url: string) {
      this.termsAgreed = false;
      usePriceStore().fetchHashuPrice(url);
    },
    /** Pay the quote; the terms ticked for this mine count from here on. */
    pay() {
      if (this.termsAgreed) useMineTermsStore().agree(this.store.toUrl);
      return this.store.pay();
    },
    async review() {
      this.busy = true;
      try {
        await this.store.quote();
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>

<style scoped>
.buy-label {
  min-width: 3rem;
}
.buy-summary {
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 12px;
}
</style>
