<template>
  <!-- hashu.me: a pool card the wallet added by itself, for a pool its
       redemptions sent hashes to. Same compact card as PoolAccountCard:
       the vertical dots open the pool's detailed view (PoolDetailsPage),
       where it can be set up for pool stats or hidden. It shows only this
       wallet's own records and calls no pool. Tapping it makes it the
       pool redemptions go to. -->
  <div
    class="pool-account-card q-mb-md cursor-pointer"
    :class="{ 'is-default': isDefault }"
    data-testid="auto-pool-card"
    :data-key="card.key"
    :data-default="isDefault ? 'true' : 'false'"
    @click="pickCard"
  >
    <div class="more-vert-icon row no-wrap">
      <!-- Pools the wallet can read: opens the stats setup -->
      <q-btn
        v-if="card.setup"
        flat
        round
        icon="query_stats"
        color="white"
        class="more-vert-btn"
        data-testid="auto-pool-setup"
        :aria-label="$t('PoolAccounts.auto.setup', { pool: card.name })"
        @click.stop="openDetails(true)"
      >
        <q-tooltip>{{
          $t("PoolAccounts.auto.setup", { pool: card.name })
        }}</q-tooltip>
      </q-btn>
      <q-btn
        flat
        round
        icon="more_vert"
        color="white"
        class="more-vert-btn"
        data-testid="auto-pool-menu"
        :aria-label="$t('PoolAccounts.open_details')"
        @click.stop="openDetails(false)"
      />
    </div>

    <div
      class="row items-center no-wrap q-pa-md"
      :style="{ paddingRight: card.setup ? '96px' : '48px' }"
    >
      <PoolLogo
        :provider="card.provider"
        :pool-url="card.poolUrl"
        class="q-mr-md"
        :data-testid="
          card.provider === 'rigly' ? 'auto-pool-rigly-logo' : 'auto-pool-logo'
        "
      />
      <div class="col" style="min-width: 0">
        <div class="text-weight-bold ellipsis" data-testid="auto-pool-name">
          {{ card.name }}
        </div>
        <div
          class="text-caption text-grey-6 ellipsis"
          data-testid="auto-pool-who"
        >
          {{ who }}
        </div>
      </div>
    </div>

    <div class="row q-gutter-x-sm q-gutter-y-xs q-pb-md q-pl-lg q-pr-md">
      <div
        v-if="isDefault"
        class="currency-unit-badge"
        data-testid="auto-pool-default"
      >
        <span class="currency-unit-text text-primary">
          <q-icon name="check" size="14px" class="q-mr-xs" />{{
            $t("PoolAccounts.default.badge")
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.default.tooltip") }}</q-tooltip>
      </div>
      <div
        class="currency-unit-badge redeem-badge"
        data-testid="auto-pool-sent"
      >
        <span class="currency-unit-text">
          <PickaxeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
            $t("PoolAccounts.sent")
          }}
          {{ tih(card.tih) }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.auto.sent_tooltip") }}</q-tooltip>
      </div>
    </div>
    <PoolCardWorkers :rows="card.sent" :owner="card.owner" @pick="pickWorker" />
    <PoolCardRedemptions :auto-card="card" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import {
  type AutoPoolCard,
  type PoolSent,
  autoCardWho,
  isDefaultPool,
  poolChoiceFor,
} from "src/js/pool-accounts";
import { pickDefaultPool } from "src/js/pool-default";
import PoolCardWorkers from "src/components/PoolCardWorkers.vue";
import PoolCardRedemptions from "src/components/PoolCardRedemptions.vue";
import { formatTih } from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";
import PoolLogo from "src/components/PoolLogo.vue";

export default defineComponent({
  name: "AutoPoolCard",
  components: { PickaxeIcon, PoolCardRedemptions, PoolCardWorkers, PoolLogo },
  props: {
    card: { type: Object as PropType<AutoPoolCard>, required: true },
  },
  computed: {
    ...mapState(useSettingsStore, [
      "hashuUnit",
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
    ]),
    /** Redemptions go to one of this card's workers now. */
    isDefault(): boolean {
      const s = {
        hashuPoolId: this.hashuPoolId,
        hashuPoolUrl: this.hashuPoolUrl,
        hashuWorkerName: this.hashuWorkerName,
      };
      return this.card.sent.some((r) =>
        isDefaultPool(s, r.poolUrl, r.workerName)
      );
    },
    who(): string {
      return autoCardWho(this.card, (worker, n) =>
        this.$t("PoolAccounts.auto.workers_more", { worker, n })
      );
    },
  },
  methods: {
    /** Tap on the card: the worker most hashes went to, unless one of
     * its workers is the default already. */
    pickCard() {
      if (this.isDefault || !this.card.sent.length) return;
      this.pickWorker(this.card.sent[0]);
    },
    pickWorker(w: PoolSent) {
      pickDefaultPool(
        poolChoiceFor(w.poolUrl, w.workerName),
        this.$t.bind(this),
        this.$router
      );
    },
    openDetails(setup: boolean) {
      this.$router.push({
        path: "/pooldetails",
        query: setup
          ? { auto: this.card.key, setup: "1" }
          : { auto: this.card.key },
      });
    },
    tih(n: number): string {
      return formatTih(Math.round(n), this.$i18n.locale, this.hashuUnit);
    },
  },
});
</script>

<style scoped>
.pool-account-card {
  position: relative;
  border-radius: 10px;
  border: 1px solid rgba(128, 128, 128, 0.2);
}
.redeem-badge {
  outline: 1px solid var(--q-primary);
}
.pool-account-card.is-default {
  border-color: var(--q-primary);
}
</style>
