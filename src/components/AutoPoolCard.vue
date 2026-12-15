<template>
  <!-- hashu.me: a pool card the wallet added by itself, for a pool its
       redemptions sent hashes to. Same compact card as PoolAccountCard:
       the vertical dots open the pool's detailed view (PoolDetailsPage),
       where it can be set up for pool stats or hidden. It shows only this
       wallet's own records and calls no pool. Tapping it selects it. -->
  <div
    class="pool-account-card q-mb-md cursor-pointer"
    :class="{ 'is-selected': selected }"
    data-testid="auto-pool-card"
    :data-key="card.key"
    :data-default="isDefault ? 'true' : 'false'"
    :data-selected="selected ? 'true' : 'false'"
    @click="$emit('select')"
  >
    <div class="more-vert-icon row no-wrap">
      <!-- The primary pool's chip sits where the other cards' up arrow
           does: it is the top of the order -->
      <div
        v-if="isDefault"
        class="currency-unit-badge self-center primary-spot"
        data-testid="auto-pool-default"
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
        data-testid="auto-pool-up"
        :aria-label="$t('PoolAccounts.order.up')"
        @click.stop="$emit('move-up')"
      >
        <q-tooltip>{{ $t("PoolAccounts.order.up") }}</q-tooltip>
      </q-btn>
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
        @click.stop="openSetup"
      >
        <q-tooltip>{{
          $t("PoolAccounts.auto.setup", { pool: card.name })
        }}</q-tooltip>
      </q-btn>
      <CardMenu
        testid="auto-pool-menu"
        :label="$t('PoolAccounts.open_details')"
        :details="{ path: '/pooldetails', query: { auto: card.key } }"
        :settings="settingsRoute"
      />
    </div>

    <div
      class="row items-center no-wrap q-pa-md"
      :style="{
        paddingRight: `${(card.setup ? 48 : 0) + (isDefault ? 144 : 96)}px`,
      }"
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
        v-if="backup > 0"
        class="currency-unit-badge"
        data-testid="auto-pool-backup"
      >
        <span class="currency-unit-text text-grey-5">
          <q-icon name="low_priority" size="14px" class="q-mr-xs" />{{
            $t("PoolAccounts.order.backup", { n: backup })
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.order.backup_tooltip") }}</q-tooltip>
      </div>
      <!-- Hashpool: ehash earned here, not converted to sats yet -->
      <div
        v-if="pendingText"
        class="currency-unit-badge"
        data-testid="auto-pool-pending"
      >
        <span class="currency-unit-text">
          <HourglassIcon :size="14" class="q-mr-xs hashrate-icon" />{{
            $t("PoolAccounts.pending")
          }}
          {{ pendingText }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.pending_tooltip") }}</q-tooltip>
      </div>
      <!-- Accepted work: right-aligned bare amount, no chip border; the
           pickaxe and the tooltip say what it is -->
      <div
        v-if="card.tih > 0 || !card.mintUrl"
        class="currency-unit-badge accepted-amount"
        data-testid="auto-pool-sent"
        :aria-label="`${$t('PoolAccounts.sent')} ${tih(card.tih)}`"
      >
        <span class="currency-unit-text">
          <PickaxeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
            tih(card.tih)
          }}
        </span>
        <q-tooltip>{{ $t("PoolAccounts.auto.sent_tooltip") }}</q-tooltip>
      </div>
    </div>
    <!-- A tap selects the card and opens its workers (like a mine
         card); it doesn't change the primary pool, only the up arrow does -->
    <PoolCardWorkers
      v-if="selected"
      :rows="card.sent"
      :owner="card.owner"
      :pool-url="card.poolUrl"
      editable
      :kind="kind"
      :payout-pool="card.provider || ''"
      :mint-url="card.mintUrl || ''"
      :pickable="isDefault || backup > 0"
      @pick="$emit('pick-worker', $event)"
    />
    <!-- Hashpool: the ehash per day, paid days convertible to sats -->
    <HashpoolEpochShares
      v-if="selected && card.mintUrl"
      :mint-url="card.mintUrl"
      :pool-name="card.name"
      class="q-px-sm q-pb-sm"
      @click.stop
    />
    <div
      v-if="card.sent.length || card.mintUrl || card.poolUrl"
      class="row justify-center pool-card-expand"
      data-testid="auto-pool-expand"
    >
      <q-icon
        :name="selected ? 'expand_less' : 'expand_more'"
        size="sm"
        color="grey-6"
      />
    </div>
    <PoolCardRedemptions :auto-card="card" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import {
  Hourglass as HourglassIcon,
  Pickaxe as PickaxeIcon,
} from "lucide-vue-next";
import HashpoolEpochShares from "src/components/HashpoolEpochShares.vue";
import { formatShareTotal, useHashpoolStore } from "src/stores/hashpool";
import { useUiStore } from "src/stores/ui";
import {
  type AutoPoolCard,
  type PoolSent,
  autoCardWho,
  RIGLY_POOL_HOST,
  isDefaultPool,
  poolChoiceFor,
} from "src/js/pool-accounts";
import PoolCardWorkers from "src/components/PoolCardWorkers.vue";
import CardMenu from "src/components/CardMenu.vue";
import { autoPoolSettingsRoute } from "src/js/card-settings";
import PoolCardRedemptions from "src/components/PoolCardRedemptions.vue";
import { formatTih } from "src/js/hashu";
import { useSettingsStore } from "src/stores/settings";
import PoolLogo from "src/components/PoolLogo.vue";

export default defineComponent({
  name: "AutoPoolCard",
  emits: ["select", "pick-worker", "move-up"],
  components: {
    CardMenu,
    HashpoolEpochShares,
    HourglassIcon,
    PickaxeIcon,
    PoolCardRedemptions,
    PoolCardWorkers,
    PoolLogo,
  },
  props: {
    card: { type: Object as PropType<AutoPoolCard>, required: true },
    /** Backup number when this card is one of the backups, else 0. */
    backup: { type: Number, default: 0 },
    /** The card the user tapped last: open, with an orange border. */
    selected: { type: Boolean, default: false },
    /** The top card (the primary pool) has no up arrow. */
    top: { type: Boolean, default: false },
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
    /** What a worker is here: a mining key at Hashpool, a payout
     * address at Rigly Block Party, else a name. */
    kind(): string {
      if (this.card.mintUrl) return "hashpool";
      if (this.card.provider === "rigly" || this.card.host === RIGLY_POOL_HOST)
        return "rigly";
      return "";
    },
    /** Its settings page (workers, Hashpool's auto-convert). */
    settingsRoute() {
      return autoPoolSettingsRoute(this.card.key);
    },
    /** Hashpool: unconverted ehash held for work here; "" when none. */
    pendingText(): string {
      if (!this.card.mintUrl) return "";
      const rows = useHashpoolStore().pendingShares(this.card.mintUrl);
      if (!rows.length) return "";
      if (useUiStore().hideBalance) return "****";
      return formatShareTotal(rows, this.$i18n.locale);
    },
    who(): string {
      return autoCardWho(this.card, (worker, n) =>
        this.$t("PoolAccounts.auto.workers_more", { worker, n })
      );
    },
  },
  methods: {
    openSetup() {
      this.$router.push({
        path: "/pooldetails",
        query: { auto: this.card.key, setup: "1" },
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
