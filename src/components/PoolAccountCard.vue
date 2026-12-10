<template>
  <!-- hashu.me: a pool card. Compact: the pool, the account, what this
       wallet sent there and the pool's hashrate, and the workers this
       wallet redeemed to. Tapping the card selects it; dragging it to the
       top makes it the primary pool. The vertical dots open the pool's detailed view
       (PoolDetailsPage), like a mine's. -->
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
      <!-- Drag to reorder: the top card is where redemptions go, the
           next ones are its backups -->
      <q-btn
        flat
        round
        icon="drag_indicator"
        color="grey-6"
        class="more-vert-btn pool-drag-handle"
        data-testid="pool-account-drag"
        :aria-label="$t('PoolAccounts.order.drag')"
        @click.stop
      >
        <q-tooltip>{{ $t("PoolAccounts.order.drag") }}</q-tooltip>
      </q-btn>
      <q-btn
        flat
        round
        icon="more_vert"
        color="white"
        class="more-vert-btn"
        data-testid="pool-account-menu"
        :aria-label="$t('PoolAccounts.open_details')"
        @click.stop="openDetails"
      />
    </div>

    <div class="row items-center no-wrap q-pa-md" style="padding-right: 96px">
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
      v-if="sentTih > 0 || stats || isDefault || backup > 0"
      class="row q-gutter-x-sm q-gutter-y-xs q-pb-md q-pl-lg q-pr-md"
    >
      <div
        v-if="isDefault"
        class="currency-unit-badge default-badge"
        data-testid="pool-account-default"
      >
        <span class="currency-unit-text text-primary">
          <q-icon name="check" size="14px" class="q-mr-xs" />{{
            $t("PoolAccounts.default.badge")
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.default.tooltip") }}</q-tooltip>
      </div>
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
        v-if="realized"
        class="currency-unit-badge"
        data-testid="pool-account-realized"
      >
        <span class="currency-unit-text">
          <BitcoinIcon :size="14" class="q-mr-xs hashrate-icon" />{{ realized }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.realized_tooltip") }}</q-tooltip>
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
    <!-- A tap selects the card and opens its workers (like a mine
         card); it doesn't change the primary pool, only dragging does -->
    <PoolCardWorkers
      v-if="selected"
      :rows="sentRows"
      :owner="owner"
      :pool-url="poolUrl"
      editable
      addable
      :kind="account.provider === 'rigly' ? 'rigly' : ''"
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
import {
  Bitcoin as BitcoinIcon,
  Gauge as GaugeIcon,
  Pickaxe as PickaxeIcon,
} from "lucide-vue-next";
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
  realizedMsatPerPih,
  sentToAccount,
  shortAddress,
} from "src/js/pool-accounts";
import PoolCardWorkers from "src/components/PoolCardWorkers.vue";
import PoolCardRedemptions from "src/components/PoolCardRedemptions.vue";
import { formatHashrate } from "src/js/hashu-redeem";
import { formatHashprice, formatTih } from "src/js/hashu";
import { usePriceStore } from "src/stores/price";
import { useUiStore } from "src/stores/ui";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import PoolLogo from "src/components/PoolLogo.vue";
import { useSettingsStore } from "src/stores/settings";

export default defineComponent({
  name: "PoolAccountCard",
  emits: ["select", "pick-worker"],
  components: {
    BitcoinIcon,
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
    /** Realized hash price (OCEAN): sats credited since the first
     * redemption here per hash sent, in the wallet's hash unit; "" when
     * nothing was credited or sent yet. */
    realized(): string {
      const since = this.stats?.sinceSent;
      if (!since || useUiStore().hideBalance) return "";
      const msat = realizedMsatPerPih(since.earnedSats, this.sentTih);
      if (msat === null) return "";
      return formatHashprice(
        msat,
        this.hashuUnit,
        this.$i18n.locale,
        usePriceStore().money()
      );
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
.redeem-badge {
  outline: 1px solid var(--q-primary);
}
.pool-account-card.is-selected {
  border-color: var(--q-primary);
}
.pool-card-expand {
  margin-top: -12px;
  padding-bottom: 2px;
}
/* the handle drags on touch screens instead of scrolling the page */
.pool-drag-handle {
  touch-action: none;
  cursor: grab;
}
</style>
