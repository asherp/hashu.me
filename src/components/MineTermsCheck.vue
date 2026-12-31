<template>
  <div v-if="termsUrl" class="mine-terms" data-testid="mine-terms">
    <q-checkbox
      :model-value="modelValue"
      dense
      size="sm"
      color="primary"
      data-testid="mine-terms-agree"
      @update:model-value="(v: boolean) => $emit('update:modelValue', v)"
    >
      I agree to the mine's
      <a :href="termsUrl" target="_blank" rel="noopener" @click.stop
        >Terms of Service</a
      >
    </q-checkbox>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { useMineTermsStore } from "src/stores/mineTerms";

/**
 * hashu.me: "I agree to the mine's Terms of Service" with the link, in the
 * terms popup. Shows nothing once agreed, or when the mine links no terms.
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
  },
});
</script>

<style scoped>
.mine-terms a {
  color: var(--q-primary);
}
</style>
