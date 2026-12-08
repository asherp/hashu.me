<template>
  <!-- One line from the pool test; tap to read the full detail. -->
  <div class="pool-check-notice text-body2" :class="colorClass">
    <div
      class="row no-wrap items-center"
      :class="{ 'cursor-pointer': expandable }"
      :role="expandable ? 'button' : undefined"
      :tabindex="expandable ? 0 : undefined"
      :aria-expanded="expandable ? String(open) : undefined"
      data-testid="pool-check-summary"
      @click="toggle"
      @keydown.enter.prevent="toggle"
      @keydown.space.prevent="toggle"
    >
      <q-icon :name="icon" size="18px" class="q-mr-xs" />
      <div class="col ellipsis">{{ summary }}</div>
      <q-icon
        v-if="expandable"
        :name="open ? 'expand_less' : 'expand_more'"
        size="18px"
        class="q-ml-xs"
      />
    </div>
    <div
      v-if="expandable && open"
      class="pool-check-detail q-mt-xs"
      data-testid="pool-check-detail"
    >
      {{ detail }}
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";

export default defineComponent({
  name: "PoolCheckNotice",
  props: {
    summary: { type: String, required: true },
    detail: { type: String, default: "" },
    icon: { type: String, default: "" },
    colorClass: { type: String, default: "" },
  },
  data() {
    return { open: false };
  },
  computed: {
    expandable(): boolean {
      return !!this.detail && this.detail !== this.summary;
    },
  },
  watch: {
    // A new test result starts folded again.
    detail() {
      this.open = false;
    },
  },
  methods: {
    toggle() {
      if (this.expandable) this.open = !this.open;
    },
  },
});
</script>

<style scoped>
.pool-check-detail {
  padding-left: 22px;
}
</style>
