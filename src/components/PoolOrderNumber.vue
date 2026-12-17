<template>
  <!-- hashu.me: a pool card's place in the order, a small circled number
       by its up arrow. 1 is where redemptions go, the next ones are its
       backups; cards past the last backup get a grey number. -->
  <div
    class="pool-order-number self-center"
    :class="used ? 'text-primary' : 'text-grey-6'"
    data-testid="pool-order-number"
    :data-used="used ? 'true' : 'false'"
  >
    {{ n }}
    <q-tooltip>{{ tooltip }}</q-tooltip>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { MAX_FALLBACK_POOLS } from "src/js/hashu-redeem";

export default defineComponent({
  name: "PoolOrderNumber",
  props: {
    /** 1-based place in the pool card order. */
    n: { type: Number, required: true },
  },
  computed: {
    /** Redemptions use the primary pool and up to MAX_FALLBACK_POOLS backups. */
    used(): boolean {
      return this.n <= 1 + MAX_FALLBACK_POOLS;
    },
    tooltip(): string {
      if (this.n === 1) return this.$t("PoolAccounts.default.tooltip");
      if (this.used) return this.$t("PoolAccounts.order.backup_tooltip");
      return this.$t("PoolAccounts.order.unused", { n: MAX_FALLBACK_POOLS });
    },
  },
});
</script>

<style scoped>
.pool-order-number {
  width: 22px;
  height: 22px;
  margin: 0 4px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
  line-height: 19px;
  text-align: center;
  flex: none;
}
</style>
