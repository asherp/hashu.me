<template>
  <!-- hashu.me: the watch-only key pool payout addresses come from. -->
  <div class="payout-xpub-form q-gutter-y-md" data-testid="payout-xpub-form">
    <q-input
      v-model="draft"
      outlined
      rounded
      autogrow
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      input-class="payout-xpub-input"
      hide-bottom-space
      :label="$t('PayoutXpub.input.label')"
      :hint="$t('PayoutXpub.input.hint')"
      :error="!!draftError"
      :error-message="
        draftError ? $t(`PayoutXpub.errors.${draftError}`) : undefined
      "
      data-testid="payout-xpub-input"
    >
      <template v-if="xpub" #append>
        <q-btn
          flat
          round
          dense
          icon="close"
          :aria-label="$t('PayoutXpub.clear')"
          data-testid="payout-xpub-clear"
          @click="clear"
        />
      </template>
    </q-input>
    <q-select
      v-if="parsed && !parsed.impliedType"
      v-model="addressType"
      :options="typeOptions"
      emit-value
      map-options
      outlined
      rounded
      :label="$t('PayoutXpub.type.label')"
      data-testid="payout-xpub-type"
    />
    <div
      v-if="parsed?.network === 'testnet'"
      class="text-warning text-caption"
      data-testid="payout-xpub-testnet"
    >
      {{ $t("PayoutXpub.testnet") }}
    </div>
    <div class="text-grey-5 text-caption" data-testid="payout-xpub-note">
      {{ $t("PayoutXpub.separate_account") }}
      <template v-if="parsed">
        {{ $t("PayoutXpub.path", { path: "…/0/i" }) }}
      </template>
    </div>
    <div v-if="parsed" data-testid="payout-xpub-given">
      <div class="text-subtitle2 q-mb-xs">{{ $t("PayoutXpub.given") }}</div>
      <div
        v-if="!addresses.length"
        class="text-grey-6 text-caption"
        data-testid="payout-xpub-none"
      >
        {{ $t("PayoutXpub.none") }}
      </div>
      <q-list v-else dense>
        <q-item
          v-for="a in addresses"
          :key="a.index"
          class="q-px-none"
          clickable
          data-testid="payout-xpub-row"
          @click="copyText(a.address)"
        >
          <q-item-section>
            <q-item-label>{{ poolLabel(a.pool) }}</q-item-label>
            <q-item-label caption class="payout-xpub-address">
              {{ a.address }}
            </q-item-label>
          </q-item-section>
          <q-item-section side class="text-grey-6">
            {{ $t("PayoutXpub.index", { n: a.index }) }}
          </q-item-section>
        </q-item>
      </q-list>
      <div
        v-if="addresses.length > gapLimit"
        class="text-warning text-caption q-mt-xs"
        data-testid="payout-xpub-gap"
      >
        {{ $t("PayoutXpub.gap", { n: gapLimit }) }}
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { usePayoutXpubStore } from "src/stores/payoutXpub";
import {
  ADDRESS_TYPES,
  GAP_LIMIT,
  parseXpub,
  type XpubError,
} from "src/js/payout-xpub";
import { poolPreset } from "src/js/hashu-redeem";

declare const windowMixin: any;

export default defineComponent({
  name: "PayoutXpubForm",
  mixins: [windowMixin],
  data() {
    return { draft: "", gapLimit: GAP_LIMIT };
  },
  computed: {
    ...mapWritableState(usePayoutXpubStore, ["xpub", "addressType"]),
    ...mapState(usePayoutXpubStore, ["parsed", "addresses"]),
    /** Why the typed key won't do; nothing while the field is empty. */
    draftError(): XpubError | "" {
      const p = parseXpub(this.draft);
      return typeof p === "string" && p !== "empty" ? p : "";
    },
    typeOptions(): { label: string; value: string }[] {
      return ADDRESS_TYPES.map((t) => ({
        label: this.$t(`PayoutXpub.type.${t}`),
        value: t,
      }));
    },
  },
  watch: {
    xpub: {
      immediate: true,
      handler(v: string) {
        if (v !== this.draft.trim()) this.draft = v;
      },
    },
    // A good key saves as soon as it's pasted; a bad one never does.
    draft(v: string) {
      if (!v.trim()) return;
      if (!this.draftError) usePayoutXpubStore().setXpub(v);
    },
  },
  methods: {
    clear() {
      usePayoutXpubStore().setXpub("");
      this.draft = "";
    },
    poolLabel(pool: string): string {
      return poolPreset(pool)?.name ?? pool;
    },
  },
});
</script>

<style scoped>
.payout-xpub-address {
  font-family: monospace;
  word-break: break-all;
}
:deep(.payout-xpub-input) {
  font-family: monospace;
  word-break: break-all;
}
</style>
