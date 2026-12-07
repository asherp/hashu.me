<template>
  <!-- hashu.me: under Accounts > Pools, after the Hashpool mines: the
       mining pools the user watches. Per-pool totals of what redemptions
       sent live in the burger menu (RedemptionsMenu). -->
  <div data-testid="pool-accounts">
    <div v-for="a in accounts" :key="a.id" class="q-px-md">
      <PoolAccountCard :account="a" :sent="sentRows" />
    </div>
    <!-- Pools the wallet's redemptions sent hashes to that no card above
         covers: added by the wallet itself, from its own records -->
    <div v-for="c in autoCards" :key="c.key" class="q-px-md">
      <AutoPoolCard :card="c" />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import PoolAccountCard from "src/components/PoolAccountCard.vue";
import AutoPoolCard from "src/components/AutoPoolCard.vue";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useWalletStore } from "src/stores/wallet";
import { redemptionEntries } from "src/js/hashu-redeem";
import {
  type AutoPoolCard as AutoCard,
  type PoolSent,
  type PoolAccount,
  autoPoolCards,
  sentSince,
  sentToAccount,
  tihSentByPool,
} from "src/js/pool-accounts";

/** How often the cards ask their pools again while the tab is open. */
const REFRESH_MS = 60_000;

export default defineComponent({
  name: "PoolAccountsSection",
  components: { AutoPoolCard, PoolAccountCard },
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
    autoCards(): AutoCard[] {
      return autoPoolCards(
        this.sentRows,
        this.store.accounts,
        this.store.hiddenAuto
      );
    },
  },
  watch: {
    "store.accounts": {
      handler() {
        void this.refreshAll();
      },
      deep: true,
    },
  },
  mounted() {
    void this.refreshAll();
    this.timer = setInterval(() => void this.refreshAll(), REFRESH_MS);
  },
  methods: {
    /** Each card's stats, with OCEAN's earnings since this wallet's first
     * redemption there (for the realized hash price). */
    refreshAll() {
      return this.store.refreshAll(false, (a: PoolAccount) =>
        sentSince(sentToAccount(this.sentRows, a))
      );
    },
  },
  beforeUnmount() {
    if (this.timer) clearInterval(this.timer);
  },
});
</script>
