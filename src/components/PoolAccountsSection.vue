<template>
  <!-- hashu.me: under Accounts > Pools, after the Hashpool mines: the
       mining pools the user watches. Per-pool totals of what redemptions
       sent live in the burger menu (RedemptionsMenu). -->
  <!-- The cards' order is where redemptions go: the top card is the
       primary pool Redeem to pool sends to, the next ones its backups, in
       order (src/js/pool-order.ts). Drag a card by its handle to move it;
       a tap only selects a card. Auto
       cards are pools the wallet's redemptions sent hashes to that no
       card the user added covers. -->
  <div ref="list" data-testid="pool-accounts">
    <div
      v-for="c in orderedCards"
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
        @select="select(c)"
        @pick-worker="pickWorker(c, $event)"
      />
      <AutoPoolCard
        v-else-if="c.auto"
        :card="c.auto"
        :backup="backupOf(c)"
        :selected="store.selectedCard === c.key"
        @select="select(c)"
        @pick-worker="pickWorker(c, $event)"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import Sortable from "sortablejs";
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
      sortable: null as Sortable | null,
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
    const list = this.$refs.list as HTMLElement | undefined;
    if (list) {
      this.sortable = Sortable.create(list, {
        handle: ".pool-drag-handle",
        draggable: ".pool-card-slot",
        animation: 150,
        delay: 0,
        onEnd: (e) => {
          const from = e.oldIndex ?? -1;
          const to = e.newIndex ?? -1;
          if (from < 0 || to < 0 || from === to) return;
          // Put the node back where Vue had it: Vue reorders the list
          // itself from the new order.
          const el = e.item;
          el.parentElement?.removeChild(el);
          list.insertBefore(el, list.children[from] ?? null);
          this.moveTo(from, to);
        },
      });
    }
    void this.refreshAll();
    this.timer = setInterval(() => void this.refreshAll(), REFRESH_MS);
  },
  methods: {
    /** A tap selects a card (and opens it), or closes the selected one.
     * It never changes the primary pool: only dragging does. */
    select(c: ListCard) {
      this.store.selectedCard = this.store.selectedCard === c.key ? "" : c.key;
    },
    /** A worker row on the primary or a backup card: that slot uses it. */
    pickWorker(c: ListCard, w: PoolSent) {
      setCardWorker(c, w, this as any, this.store.hashpoolStratums);
    },
    /** Backup number of a card (1..), or 0 when it isn't one. */
    backupOf(c: ListCard): number {
      return Math.max(0, cardRank(c, this as any));
    },
    /** Drag result: the new order sets the main pool and backups. */
    moveTo(from: number, to: number) {
      const next = moveCard(this.orderedCards, from, to);
      this.store.cardOrder = next.map((c) => c.key);
      applyCardOrder(next, this as any);
    },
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
    this.sortable?.destroy();
  },
});
</script>
