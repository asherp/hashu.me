<template>
  <!-- hashu.me: a pool card the wallet added by itself, for a pool its
       redemptions sent hashes to. Same compact card as PoolAccountCard:
       the vertical dots open the pool's detailed view (PoolDetailsPage),
       where it can be set up for pool stats or hidden. It shows only this
       wallet's own records and calls no pool. -->
  <div
    class="pool-account-card q-mb-md"
    data-testid="auto-pool-card"
    :data-key="card.key"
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
        @click="openDetails(true)"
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
        @click="openDetails(false)"
      />
    </div>

    <div
      class="row items-center no-wrap q-pa-md"
      :style="{ paddingRight: card.setup ? '96px' : '48px' }"
    >
      <q-avatar size="34px" class="pool-avatar q-mr-md" text-color="white">
        <RiglyIcon
          v-if="card.provider === 'rigly'"
          :size="20"
          data-testid="auto-pool-rigly-logo"
        />
        <PickaxeIcon v-else :size="18" />
      </q-avatar>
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

    <div class="row q-gutter-x-sm q-pb-md q-pl-lg q-pr-md">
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
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import { type AutoPoolCard, autoCardWho } from "src/js/pool-accounts";
import { formatTih } from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";
import RiglyIcon from "src/components/icons/RiglyIcon.vue";

export default defineComponent({
  name: "AutoPoolCard",
  components: { PickaxeIcon, RiglyIcon },
  props: {
    card: { type: Object as PropType<AutoPoolCard>, required: true },
  },
  computed: {
    ...mapState(useSettingsStore, ["hashuUnit"]),
    who(): string {
      return autoCardWho(this.card, (worker, n) =>
        this.$t("PoolAccounts.auto.workers_more", { worker, n })
      );
    },
  },
  methods: {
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
.pool-avatar {
  background: rgba(128, 128, 128, 0.25);
}
.redeem-badge {
  outline: 1px solid var(--q-primary);
}
</style>
