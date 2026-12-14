<template>
  <!-- hashu.me: a pool card. Compact: the pool, the account, what this
       wallet sent there and the pool's hashrate, and the workers this
       wallet redeemed to. Tapping the card selects it; its up arrow moves it
       up one place (the top card is the primary pool). The vertical dots
       open Settings (add/remove workers, CardSettingsPage) or the pool's
       detailed view (PoolDetailsPage), like a mine's. -->
  <div
    class="pool-account-card q-mb-md cursor-pointer"
    :class="{ 'is-selected': selected }"
    data-testid="pool-account-card"
    :data-provider="account.provider"
    :data-default="isDefault ? 'true' : 'false'"
    :data-selected="selected ? 'true' : 'false'"
    @click="$emit('select')"
  >
    <div class="more-vert-icon row no-wrap">
      <!-- The primary pool's chip sits where the other cards' up arrow
           does: it is the top of the order -->
      <div
        v-if="isDefault"
        class="currency-unit-badge self-center primary-spot default-badge"
        data-testid="pool-account-default"
      >
        <span class="currency-unit-text text-primary">
          <q-icon name="check" size="14px" class="q-mr-xs" />{{
            $t("PoolAccounts.default.badge")
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.default.tooltip") }}</q-tooltip>
      </div>
      <!-- Up arrow: moves the card up one place. The top card is where
           redemptions go, the next ones are its backups; the top card has
           no arrow -->
      <q-btn
        v-else-if="!top"
        flat
        round
        icon="arrow_upward"
        color="grey-6"
        class="more-vert-btn"
        data-testid="pool-account-up"
        :aria-label="$t('PoolAccounts.order.up')"
        @click.stop="$emit('move-up')"
      >
        <q-tooltip>{{ $t("PoolAccounts.order.up") }}</q-tooltip>
      </q-btn>
      <CardMenu
        testid="pool-account-menu"
        :label="$t('PoolAccounts.open_details')"
        :details="{ path: '/pooldetails', query: { id: account.id } }"
        :settings="settingsRoute"
      />
    </div>

    <div
      class="row items-center no-wrap q-pa-md"
      :style="{ paddingRight: isDefault ? '144px' : '96px' }"
    >
      <PoolLogo
        :provider="account.provider"
        class="q-mr-md"
        :data-testid="
          account.provider === 'rigly'
            ? 'pool-account-rigly-logo'
            : 'pool-account-logo'
        "
      />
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
      v-if="sentTih > 0 || stats || backup > 0"
      class="row q-gutter-x-sm q-gutter-y-xs q-pb-md q-pl-lg q-pr-md"
    >
      <div
        v-if="backup > 0"
        class="currency-unit-badge"
        data-testid="pool-account-backup"
      >
        <span class="currency-unit-text text-grey-5">
          <q-icon name="low_priority" size="14px" class="q-mr-xs" />{{
            $t("PoolAccounts.order.backup", { n: backup })
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.order.backup_tooltip") }}</q-tooltip>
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
      <!-- Accepted work: right-aligned bare amount, no chip border; the
           pickaxe and the tooltip say what it is -->
      <div
        v-if="sentTih > 0"
        class="currency-unit-badge accepted-amount"
        data-testid="pool-account-sent"
        :aria-label="`${$t('PoolAccounts.sent')} ${tih(sentTih)}`"
      >
        <span class="currency-unit-text">
          <PickaxeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
            tih(sentTih)
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.sent_tooltip") }}</q-tooltip>
      </div>
    </div>
    <!-- A tap selects the card and opens its workers (like a mine
         card); it doesn't change the primary pool, only the up arrow does -->
    <PoolCardWorkers
      v-if="selected"
      :rows="sentRows"
      :owner="owner"
      :pool-url="poolUrl"
      editable
      :kind="account.provider === 'rigly' ? 'rigly' : ''"
      :payout-pool="account.provider"
      :pickable="isDefault || backup > 0"
      @pick="$emit('pick-worker', $event)"
    />
    <div
      v-if="sentRows.length || poolUrl"
      class="row justify-center pool-card-expand"
      data-testid="pool-account-expand"
    >
      <q-icon
        :name="selected ? 'expand_less' : 'expand_more'"
        size="sm"
        color="grey-6"
      />
    </div>
    <PoolCardRedemptions :account-id="account.id" />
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
  accountPoolChoice,
  accountPoolUrl,
  choiceUrl,
  isDefaultPool,
  poolChoiceFor,
  poolName,
  sentToAccount,
  shortAddress,
} from "src/js/pool-accounts";
import PoolCardWorkers from "src/components/PoolCardWorkers.vue";
import CardMenu from "src/components/CardMenu.vue";
import { poolSettingsRoute } from "src/js/card-settings";
import PoolCardRedemptions from "src/components/PoolCardRedemptions.vue";
import { formatHashrate } from "src/js/hashu-redeem";
import { formatTih } from "src/js/hashu";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import PoolLogo from "src/components/PoolLogo.vue";
import { useSettingsStore } from "src/stores/settings";

export default defineComponent({
  name: "PoolAccountCard",
  emits: ["select", "pick-worker", "move-up"],
  components: {
    CardMenu,
    GaugeIcon,
    PickaxeIcon,
    PoolCardRedemptions,
    PoolCardWorkers,
    PoolLogo,
  },
  props: {
    account: { type: Object as PropType<PoolAccount>, required: true },
    /** Backup number when this card is one of the backups, else 0. */
    backup: { type: Number, default: 0 },
    /** The card the user tapped last: open, with an orange border. */
    selected: { type: Boolean, default: false },
    /** The top card (the primary pool) has no up arrow. */
    top: { type: Boolean, default: false },
    /** TiH the wallet's redemptions sent, all pools (tihSentByPool). */
    sent: { type: Array as PropType<PoolSent[]>, default: () => [] },
  },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  computed: {
    ...mapState(useSettingsStore, [
      "hashuPoolId",
      "hashuPoolUrl",
      "hashuWorkerName",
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
    /** What this wallet sent to this account, per pool and worker. */
    sentRows(): PoolSent[] {
      return sentToAccount(this.sent, this.account, this.stats?.username);
    },
    /** TiH this wallet sent to this account, as the mines counted it. */
    sentTih(): number {
      return this.sentRows.reduce((s, r) => s + r.tih, 0);
    },
    /** Its settings page (workers), from the vertical dots. */
    settingsRoute() {
      return poolSettingsRoute(this.account.id);
    },
    /** The stratum URL workers added on this card go to. */
    poolUrl(): string {
      return accountPoolUrl(this.account);
    },
    /** The account the pool pays, as the card shows it above. */
    owner(): string {
      return this.account.address || this.stats?.username || "";
    },
    /** Redemptions go to this account now (any of its workers). */
    isDefault(): boolean {
      const s = {
        hashuPoolId: this.hashuPoolId,
        hashuPoolUrl: this.hashuPoolUrl,
        hashuWorkerName: this.hashuWorkerName,
      };
      if (this.sentRows.some((r) => isDefaultPool(s, r.poolUrl, r.workerName)))
        return true;
      const c = accountPoolChoice(this.account, this.stats?.username);
      return !!c && isDefaultPool(s, choiceUrl(c), c.workerName);
    },
  },
  methods: {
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
.accepted-amount {
  margin-left: auto !important;
  background-color: transparent;
  padding-right: 0;
}
.primary-spot {
  margin-right: 4px;
}
.pool-account-card.is-selected {
  border-color: var(--q-primary);
}
.pool-card-expand {
  margin-top: -12px;
  padding-bottom: 2px;
}
</style>
