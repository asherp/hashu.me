<template>
  <!-- hashu.me: a pool card's open redemptions (to its pool and account),
       with their share bars. A tap opens the Redeem to pool sheet and
       doesn't pick the card. -->
  <div
    v-if="entries.length"
    class="q-px-sm q-pb-sm"
    data-testid="pool-card-redemptions"
    @click.stop
  >
    <ActiveRedemptions :entries="entries" dense omit="pool" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import ActiveRedemptions from "src/components/ActiveRedemptions.vue";
import { useWalletStore } from "src/stores/wallet";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { type AutoPoolCard, poolCardForRedemption } from "src/js/pool-accounts";
import { redemptionEntries, type RedemptionEntry } from "src/js/hashu-redeem";

export default defineComponent({
  name: "PoolCardRedemptions",
  components: { ActiveRedemptions },
  props: {
    /** A card the user added, by its account id. */
    accountId: { type: String, default: "" },
    /** Or a card the wallet added by itself. */
    autoCard: { type: Object as PropType<AutoPoolCard | null>, default: null },
  },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  computed: {
    ...mapState(useWalletStore, ["invoiceHistory"]),
    /** Open redemptions this card shows (each shows on one card). */
    entries(): RedemptionEntry[] {
      const accounts = this.store.accounts;
      const names: Record<string, string | undefined> = {};
      for (const a of accounts) {
        names[a.id] = this.store.byId[a.id]?.stats?.username;
      }
      const auto = this.autoCard ? [this.autoCard] : [];
      return redemptionEntries((this.invoiceHistory as any[]) ?? []).filter(
        (e) => {
          if (!e.active) return false;
          const q = poolCardForRedemption(e, accounts, auto, names);
          if (!q) return false;
          return "id" in q
            ? q.id === this.accountId
            : !!this.autoCard && q.auto === this.autoCard.key;
        }
      );
    },
  },
});
</script>
