<template>
  <!-- hashu.me: under Accounts > Pools, after the Hashpool mines: the
       mining pools the user watches. Per-pool totals of what redemptions
       sent live in the burger menu (RedemptionsMenu). -->
  <div data-testid="pool-accounts">
    <div v-for="a in accounts" :key="a.id" class="q-px-md">
      <PoolAccountCard :account="a" :sent="sentRows" />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import PoolAccountCard from "src/components/PoolAccountCard.vue";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useWalletStore } from "src/stores/wallet";
import { redemptionEntries } from "src/js/hashu-redeem";
import { type PoolSent, tihSentByPool } from "src/js/pool-accounts";

/** How often the cards ask their pools again while the tab is open. */
const REFRESH_MS = 60_000;

export default defineComponent({
  name: "PoolAccountsSection",
  components: { PoolAccountCard },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  data() {
    return { timer: null as ReturnType<typeof setInterval> | null };
  },
  computed: {
    ...mapState(useWalletStore, ["invoiceHistory"]),
    accounts() {
      return this.store.accounts;
    },
    sentRows(): PoolSent[] {
      return tihSentByPool(
        redemptionEntries((this.invoiceHistory as any[]) ?? [])
      );
    },
  },
  watch: {
    "store.accounts": {
      handler() {
        void this.store.refreshAll();
      },
      deep: true,
    },
  },
  mounted() {
    void this.store.refreshAll();
    this.timer = setInterval(() => void this.store.refreshAll(), REFRESH_MS);
  },
  beforeUnmount() {
    if (this.timer) clearInterval(this.timer);
  },
});
</script>
