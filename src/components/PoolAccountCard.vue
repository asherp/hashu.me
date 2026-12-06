<template>
  <!-- hashu.me: a pool card. Compact: the pool, the account, what this
       wallet sent there and the pool's hashrate. The vertical dots open
       the pool's detailed view (PoolDetailsPage), like a mine's. -->
  <div
    class="pool-account-card q-mb-md"
    data-testid="pool-account-card"
    :data-provider="account.provider"
  >
    <div class="more-vert-icon">
      <q-btn
        flat
        round
        icon="more_vert"
        color="white"
        class="more-vert-btn"
        data-testid="pool-account-menu"
        :aria-label="$t('PoolAccounts.open_details')"
        @click="openDetails"
      />
    </div>

    <div class="row items-center no-wrap q-pa-md" style="padding-right: 48px">
      <q-avatar size="34px" class="pool-avatar q-mr-md" text-color="white">
        <RiglyIcon
          v-if="account.provider === 'rigly'"
          :size="20"
          data-testid="pool-account-rigly-logo"
        />
        <PickaxeIcon v-else :size="18" />
      </q-avatar>
      <div class="col" style="min-width: 0">
        <div class="text-weight-bold ellipsis" data-testid="pool-account-name">
          {{ name }}
        </div>
        <div
          class="text-caption text-grey-6 ellipsis"
          data-testid="pool-account-who"
        >
          {{ who }}
        </div>
      </div>
      <q-spinner
        v-if="entry.loading"
        size="1.1rem"
        color="grey-6"
        data-testid="pool-account-loading"
      />
    </div>

    <div
      v-if="sentTih > 0 || stats"
      class="row q-gutter-x-sm q-pb-md q-pl-lg q-pr-md"
    >
      <div
        v-if="sentTih > 0"
        class="currency-unit-badge redeem-badge"
        data-testid="pool-account-sent"
      >
        <span class="currency-unit-text">
          <PickaxeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
            $t("PoolAccounts.sent")
          }}
          {{ tih(sentTih) }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.sent_tooltip") }}</q-tooltip>
      </div>
      <div
        v-if="stats && !stats.empty"
        class="currency-unit-badge"
        data-testid="pool-account-rate"
      >
        <span class="currency-unit-text">
          <GaugeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
            rate(stats.hashrate)
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.rate_tooltip") }}</q-tooltip>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import { Gauge as GaugeIcon, Pickaxe as PickaxeIcon } from "lucide-vue-next";
import {
  type PoolAccount,
  type PoolSent,
  type PoolStats,
  poolName,
  sentToAccount,
  shortAddress,
} from "src/js/pool-accounts";
import { formatHashrate } from "src/js/hashu-redeem";
import { formatTih } from "src/js/hashu";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import RiglyIcon from "src/components/icons/RiglyIcon.vue";
import { useSettingsStore } from "src/stores/settings";

export default defineComponent({
  name: "PoolAccountCard",
  components: { GaugeIcon, PickaxeIcon, RiglyIcon },
  props: {
    account: { type: Object as PropType<PoolAccount>, required: true },
    /** TiH the wallet's redemptions sent, all pools (tihSentByPool). */
    sent: { type: Array as PropType<PoolSent[]>, default: () => [] },
  },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  computed: {
    ...mapState(useSettingsStore, [
      "hashuUnit",
      "hashuRateUnit",
      "hashuAutoScaleSpeed",
    ]),
    entry(): { stats?: PoolStats; loading?: boolean; error?: string } {
      return this.store.byId[this.account.id] ?? {};
    },
    stats(): PoolStats | undefined {
      return this.entry.stats;
    },
    name(): string {
      return poolName(this.account.provider);
    },
    who(): string {
      if (this.account.address) return shortAddress(this.account.address);
      return this.stats?.username || this.$t("PoolAccounts.token_account");
    },
    /** TiH this wallet sent to this account, as the mines counted it. */
    sentTih(): number {
      return sentToAccount(
        this.sent,
        this.account,
        this.stats?.username
      ).reduce((s, r) => s + r.tih, 0);
    },
  },
  methods: {
    openDetails() {
      this.$router.push({
        path: "/pooldetails",
        query: { id: this.account.id },
      });
    },
    rate(hs: number): string {
      return formatHashrate(
        hs,
        this.hashuRateUnit,
        this.$i18n.locale,
        this.hashuAutoScaleSpeed
      );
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
