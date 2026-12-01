<template>
  <!-- hashu.me: under Accounts > Pools, after the Hashpool mines: the
       mining pools the user watches, and the TiH their redemptions sent
       to every pool. -->
  <div data-testid="pool-accounts">
    <div v-for="a in accounts" :key="a.id" class="q-px-md">
      <PoolAccountCard :account="a" :sent="sentRows" />
    </div>
    <div
      v-if="sentRows.length"
      class="q-px-md q-pb-md"
      data-testid="pool-sent-summary"
    >
      <div class="text-subtitle2 q-mb-xs">
        {{ $t("PoolAccounts.sent_title") }}
      </div>
      <div class="text-caption text-grey-6 q-mb-sm">
        {{ $t("PoolAccounts.sent_caption") }}
      </div>
      <div
        v-for="r in sentRows"
        :key="r.host + '|' + r.workerName"
        class="row no-wrap items-center sent-row"
        data-testid="pool-sent-row"
      >
        <div class="col" style="min-width: 0">
          <div class="ellipsis text-weight-medium">{{ r.host }}</div>
          <div class="ellipsis text-caption text-grey-6">
            {{ shortWorker(r.workerName) }} ·
            {{ $t("PoolAccounts.redemptions", { n: r.redemptions }) }}
            <span v-if="r.active"> · {{ $t("PoolAccounts.in_progress") }}</span>
          </div>
        </div>
        <div class="text-weight-bold q-pl-md" style="white-space: nowrap">
          {{ tih(r.tih) }}
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState } from "pinia";
import PoolAccountCard from "src/components/PoolAccountCard.vue";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useWalletStore } from "src/stores/wallet";
import { useSettingsStore } from "src/stores/settings";
import { redemptionEntries } from "src/js/hashu-redeem";
import {
  type PoolSent,
  shortAddress,
  splitWorkerName,
  tihSentByPool,
} from "src/js/pool-accounts";
import { formatTih } from "src/js/hashu";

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
    ...mapState(useSettingsStore, ["hashuUnit"]),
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
  methods: {
    tih(n: number): string {
      return formatTih(Math.round(n), this.$i18n.locale, this.hashuUnit);
    },
    shortWorker(w: string): string {
      const { address, label } = splitWorkerName(w);
      const a = shortAddress(address);
      return label ? `${a}.${label}` : a;
    },
  },
});
</script>

<style scoped>
.sent-row {
  padding: 6px 0;
  border-bottom: 1px solid rgba(128, 128, 128, 0.15);
}
</style>
