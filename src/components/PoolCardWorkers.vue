<template>
  <!-- hashu.me: the workers on a pool card, from this wallet's own
       redemption records: each worker name it redeemed to and the TiH
       sent there. Grouped by the account the pool pays; the account line
       is left out when it is the card's own account (shown above).
       On the primary card or a backup, tapping a worker makes that slot
       use it; the check marks the worker each slot uses. -->
  <div
    v-if="groups.length"
    class="q-pb-sm q-px-md"
    data-testid="pool-card-workers"
  >
    <div v-for="g in groups" :key="g.account" class="q-mb-xs">
      <div
        v-if="g.account !== owner"
        class="row items-center text-caption text-grey-6 q-px-sm"
        data-testid="pool-card-account"
      >
        <div class="col ellipsis">{{ short(g.account) }}</div>
        <div>{{ tih(g.tih) }}</div>
      </div>
      <div
        v-for="w in g.workers"
        :key="w.workerName"
        class="worker-row row items-center no-wrap q-px-sm"
        :class="{ 'is-default': isDefault(w), 'cursor-pointer': pickable }"
        :role="pickable ? 'button' : undefined"
        :aria-pressed="isDefault(w)"
        :aria-label="
          $t('PoolAccounts.default.pick_worker', { worker: w.workerName })
        "
        data-testid="pool-card-worker"
        :data-worker="w.workerName"
        @click.stop="pickable && $emit('pick', w)"
      >
        <q-icon
          :name="isDefault(w) ? 'check_circle' : 'radio_button_unchecked'"
          :color="isDefault(w) ? 'primary' : 'grey-7'"
          size="16px"
          class="q-mr-sm"
        />
        <div
          class="col ellipsis"
          :class="w.label ? '' : 'text-grey-5'"
          data-testid="pool-card-worker-label"
        >
          {{ w.label || short(g.account) }}
        </div>
        <q-icon
          v-if="w.active"
          name="sync"
          size="14px"
          color="grey-6"
          class="q-mr-xs"
          data-testid="pool-card-worker-active"
        >
          <q-tooltip>{{ $t("PoolAccounts.default.active") }}</q-tooltip>
        </q-icon>
        <div class="text-grey-5" data-testid="pool-card-worker-tih">
          {{ tih(w.tih) }}
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import {
  type CardAccount,
  type CardWorker,
  type PoolSent,
  cardAccounts,
  shortAddress,
} from "src/js/pool-accounts";
import { formatTih } from "src/js/hashu";
import { isSlotWorker } from "src/js/pool-order";
import { useSettingsStore } from "src/stores/settings";

export default defineComponent({
  name: "PoolCardWorkers",
  props: {
    /** The rows of tihSentByPool on this card. */
    rows: { type: Array as PropType<PoolSent[]>, default: () => [] },
    /** The card's own account, already shown on the card. */
    owner: { type: String, default: "" },
    /** The card is the primary pool or a backup: rows pick its worker. */
    pickable: { type: Boolean, default: false },
  },
  emits: ["pick"],
  computed: {
    ...mapState(useSettingsStore, [
      "hashuUnit",
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
      "hashuWorkerPassword",
      "hashuFallbackPools",
    ]),
    groups(): CardAccount[] {
      return cardAccounts(this.rows);
    },
  },
  methods: {
    /** The primary pool or a backup uses this worker. */
    isDefault(w: CardWorker): boolean {
      return isSlotWorker(w, this as any);
    },
    short(a: string): string {
      return shortAddress(a);
    },
    tih(n: number): string {
      return formatTih(Math.round(n), this.$i18n.locale, this.hashuUnit);
    },
  },
});
</script>

<style scoped>
.worker-row {
  min-height: 32px;
  border-radius: 6px;
}
.worker-row:hover {
  background: rgba(128, 128, 128, 0.12);
}
</style>
