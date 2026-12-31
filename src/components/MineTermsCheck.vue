<template>
  <div v-if="termsUrl" class="mine-terms text-caption" data-testid="mine-terms">
    <div class="text-grey-6">Sold by {{ seller }}</div>
    <q-checkbox
      :model-value="modelValue"
      dense
      size="sm"
      color="primary"
      data-testid="mine-terms-agree"
      @update:model-value="(v: boolean) => $emit('update:modelValue', v)"
    >
      I agree to the
      <a :href="termsUrl" target="_blank" rel="noopener" @click.stop
        >Terms of Service</a
      >
    </q-checkbox>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { usePriceStore } from "src/stores/price";
import { useMineTermsStore } from "src/stores/mineTerms";

/**
 * hashu.me: the seller's terms box on a first purchase from a mine. Shows
 * nothing once agreed, or when the mine links no terms.
 */
export default defineComponent({
  name: "MineTermsCheck",
  props: {
    mintUrl: { type: String, default: "" },
    modelValue: { type: Boolean, default: false },
  },
  emits: ["update:modelValue"],
  computed: {
    termsUrl(): string | null {
      return this.mintUrl ? useMineTermsStore().termsDue(this.mintUrl) : null;
    },
    seller(): string {
      return usePriceStore().hashuSeller[this.mintUrl]?.name || "";
    },
  },
});
</script>

<style scoped>
.mine-terms a {
  color: var(--q-primary);
}
</style>
