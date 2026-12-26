<template>
  <!-- hashu.me: under Accounts > Pools, after the Hashpool mines: the
       mining pools the user watches. Per-pool totals of what redemptions
       sent live on the Accounting page (burger menu). -->
  <!-- The cards' order is where redemptions go: the top card is the
       primary pool Redeem to pool sends to, the next ones its backups, in
       order (src/js/pool-order.ts). A card's up arrow moves it up one
       place (the top card has none); a tap only selects a card. Auto
       cards are pools the wallet's redemptions sent hashes to that no
       card the user added covers. -->
  <div data-testid="pool-accounts">
    <div
      v-for="(c, i) in orderedCards"
      :key="c.key"
      class="q-px-md pool-card-slot"
      :data-card-key="c.key"
      data-testid="pool-card-slot"
    >
      <PoolAccountCard
        v-if="c.account"
        :account="c.account"
        :sent="store.cardRows"
        :backup="backupOf(c)"
        :selected="store.selectedCard === c.key"
        :position="i + 1"
        :top="i === 0"
        @select="select(c)"
        @move-up="moveUp(i)"
        @pick-worker="pickWorker(c, $event)"
      />
      <AutoPoolCard
        v-else-if="c.auto"
        :card="c.auto"
        :backup="backupOf(c)"
        :selected="store.selectedCard === c.key"
        :position="i + 1"
        :top="i === 0"
        @select="select(c)"
        @move-up="moveUp(i)"
        @pick-worker="pickWorker(c, $event)"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import PoolAccountCard from "src/components/PoolAccountCard.vue";
import AutoPoolCard from "src/components/AutoPoolCard.vue";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useSettingsStore } from "src/stores/settings";
import {
  applyCardOrder,
  cardRank,
  moveCard,
  setCardWorker,
} from "src/js/pool-order";
import {
  type PoolSent,
  type PoolAccount,
  sentSince,
  sentToAccount,
} from "src/js/pool-accounts";
import type { PoolListCard as ListCard } from "src/stores/poolAccounts";

/** How often the cards ask their pools again while the tab is open. */
const REFRESH_MS = 60_000;

export default defineComponent({
  name: "PoolAccountsSection",
  components: { AutoPoolCard, PoolAccountCard },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  data() {
    return {
      timer: null as ReturnType<typeof setInterval> | null,
    };
  },
  computed: {
    ...mapWritableState(useSettingsStore, [
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
      "hashuWorkerPassword",
      "hashuFallbackPools",
    ]),
    sentRows(): PoolSent[] {
      return this.store.sentRows;
    },
    orderedCards(): ListCard[] {
      return this.store.orderedCards;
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
    /** A tap selects a card (and opens it), or closes the selected one.
     * It never changes the primary pool: only the up arrow does. */
    select(c: ListCard) {
      this.store.selectedCard = this.store.selectedCard === c.key ? "" : c.key;
    },
    /** A worker row on the primary or a backup card: that slot uses it. */
    pickWorker(c: ListCard, w: PoolSent) {
      setCardWorker(
        c,
        w,
        this as any,
        this.store.hashpoolStratums,
        this.store.addedWorkers,
      );
    },
    /** Backup number of a card (1..), or 0 when it isn't one. */
    backupOf(c: ListCard): number {
      return Math.max(0, cardRank(c, this as any));
    },
    /** Up arrow: the card at `i` swaps places with the one above it. */
    moveUp(i: number) {
      if (i > 0) this.moveTo(i, i - 1);
    },
    /** A new order sets the main pool and backups. */
    moveTo(from: number, to: number) {
      const next = moveCard(this.orderedCards, from, to);
      this.store.cardOrder = next.map((c) => c.key);
      applyCardOrder(next, this as any, this.store.addedWorkers);
    },
    /** Each card's stats, with OCEAN's earnings since this wallet's first
     * redemption there (for the realized hash price). */
    refreshAll() {
      return this.store.refreshAll(false, (a: PoolAccount) =>
        sentSince(sentToAccount(this.sentRows, a)),
      );
    },
  },
  beforeUnmount() {
    if (this.timer) clearInterval(this.timer);
  },
});
</script>
