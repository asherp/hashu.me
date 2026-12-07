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
        :sent="sentRows"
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
import { mapState, mapWritableState } from "pinia";
import Sortable from "sortablejs";
import PoolAccountCard from "src/components/PoolAccountCard.vue";
import AutoPoolCard from "src/components/AutoPoolCard.vue";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useWalletStore } from "src/stores/wallet";
import { useSettingsStore } from "src/stores/settings";
import {
  type OrderCard,
  applyCardOrder,
  cardRank,
  moveCard,
  setCardWorker,
  sortCards,
} from "src/js/pool-order";
import { redemptionEntries } from "src/js/hashu-redeem";
import {
  type AutoPoolCard as AutoCard,
  type PoolSent,
  type PoolAccount,
  accountPoolChoice,
  autoPoolCards,
  poolChoiceFor,
  sentSince,
  sentToAccount,
  tihSentByPool,
} from "src/js/pool-accounts";

/** A card in the list: one the user added, or one the wallet added. */
type ListCard = OrderCard & { account?: PoolAccount; auto?: AutoCard };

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
    ...mapState(useWalletStore, ["invoiceHistory"]),
    ...mapWritableState(useSettingsStore, [
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
      "hashuWorkerPassword",
      "hashuFallbackPools",
    ]),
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
    cards(): ListCard[] {
      const accounts: ListCard[] = this.store.accounts.map((a) => {
        const username = this.store.byId[a.id]?.stats?.username;
        const sent = sentToAccount(this.sentRows, a, username);
        const top = sent[0];
        return {
          key: `account:${a.id}`,
          account: a,
          workers: sent,
          choice: top
            ? poolChoiceFor(top.poolUrl, top.workerName)
            : accountPoolChoice(a, username),
        };
      });
      const autos: ListCard[] = this.autoCards.map((c) => ({
        key: `auto:${c.key}`,
        auto: c,
        workers: c.sent,
        choice: c.sent.length
          ? poolChoiceFor(c.sent[0].poolUrl, c.sent[0].workerName)
          : null,
      }));
      return [...accounts, ...autos];
    },
    orderedCards(): ListCard[] {
      return sortCards(this.cards, this as any, this.store.cardOrder);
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
      setCardWorker(c, w, this as any);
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
