<template>
  <!-- hashu.me: a pool card. Shows what a mining pool reports for the
       user's address or account, with the redemption worker first, so
       redeemed hashrate can be watched arriving at the pool. -->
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
        :aria-label="$t('PoolAccounts.menu')"
      >
        <q-menu auto-close>
          <q-list dense style="min-width: 200px">
            <q-item
              clickable
              tag="a"
              :href="dashboardUrl"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="pool-account-open"
            >
              <q-item-section>{{ $t("PoolAccounts.open") }}</q-item-section>
            </q-item>
            <q-item
              clickable
              data-testid="pool-account-refresh"
              @click="store.refresh(account.id, true)"
            >
              <q-item-section>{{ $t("PoolAccounts.refresh") }}</q-item-section>
            </q-item>
            <q-item
              clickable
              class="text-negative"
              data-testid="pool-account-remove"
              @click="store.remove(account.id)"
            >
              <q-item-section>{{ $t("PoolAccounts.remove") }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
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

    <div class="q-pb-md q-pl-lg q-pr-md">
      <div
        v-if="entry.error && !stats"
        class="text-caption q-mb-xs"
        :class="entry.error === 'blocked' ? 'text-grey-5' : 'text-negative'"
        data-testid="pool-account-error"
      >
        {{ $t(`PoolAccounts.errors.${entry.error}`) }}
        <a
          v-if="entry.error === 'blocked'"
          :href="dashboardUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="text-primary"
          data-testid="pool-account-error-open"
          >{{ $t("PoolAccounts.open_pool", { pool: name }) }}</a
        >
      </div>
      <div
        v-else-if="stats?.empty"
        class="text-caption text-grey-6 q-mb-xs"
        data-testid="pool-account-empty"
      >
        {{ $t("PoolAccounts.no_activity") }}
      </div>
      <div class="row q-gutter-x-sm">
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
          v-if="stats?.counted"
          class="currency-unit-badge"
          data-testid="pool-account-counted"
        >
          <span class="currency-unit-text">
            {{ $t("PoolAccounts.counted") }} {{ tih(stats.counted.tih) }}
          </span>
          <q-tooltip>{{ countedTooltip }}</q-tooltip>
        </div>
      </div>
      <div v-if="stats" class="row q-gutter-x-sm">
        <div
          v-if="redeemRate !== null"
          class="currency-unit-badge redeem-badge"
          data-testid="pool-account-worker-rate"
        >
          <span class="currency-unit-text">
            <PickaxeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
              account.worker
            }}
            {{ rate(redeemRate) }}
          </span>
          <q-tooltip>{{
            $t("PoolAccounts.worker_tooltip", { worker: account.worker })
          }}</q-tooltip>
        </div>
        <div class="currency-unit-badge" data-testid="pool-account-rate">
          <span class="currency-unit-text">
            <GaugeIcon :size="14" class="q-mr-xs hashrate-icon" />{{
              rate(stats.hashrate)
            }}
          </span>
          <q-tooltip>{{ $t("PoolAccounts.rate_tooltip") }}</q-tooltip>
        </div>
        <div
          v-if="listsWorkers"
          class="currency-unit-badge"
          data-testid="pool-account-workers"
        >
          <span class="currency-unit-text">
            {{ $t("PoolAccounts.workers", { n: stats.workers.length }) }}
          </span>
        </div>
        <div
          v-if="stats.earnedSats !== undefined"
          class="currency-unit-badge"
          data-testid="pool-account-earned"
        >
          <span class="currency-unit-text">
            <BitcoinIcon :size="14" class="q-mr-xs hashrate-icon" />{{
              sats(stats.earnedSats)
            }}
          </span>
          <q-tooltip>{{
            $t(`PoolAccounts.earned_tooltip.${account.provider}`)
          }}</q-tooltip>
        </div>
        <div
          v-if="stats.balanceSats !== undefined"
          class="currency-unit-badge"
          data-testid="pool-account-balance"
        >
          <span class="currency-unit-text">
            {{ $t("PoolAccounts.balance") }} {{ sats(stats.balanceSats) }}
          </span>
        </div>
        <div
          v-if="stats.bestDifficulty"
          class="currency-unit-badge"
          data-testid="pool-account-best"
        >
          <span class="currency-unit-text">
            {{ $t("PoolAccounts.best") }} {{ difficulty(stats.bestDifficulty) }}
          </span>
          <q-tooltip>{{ $t("PoolAccounts.best_tooltip") }}</q-tooltip>
        </div>
        <template v-if="stats.party">
          <div class="currency-unit-badge" data-testid="pool-account-party">
            <span class="currency-unit-text">
              {{
                $t("PoolAccounts.party", {
                  rate: rate(stats.party.hashrate),
                  n: stats.party.miners,
                })
              }}
            </span>
            <q-tooltip>{{ $t("PoolAccounts.party_tooltip") }}</q-tooltip>
          </div>
          <div
            v-if="stats.party.sharePct > 0"
            class="currency-unit-badge"
            data-testid="pool-account-party-share"
          >
            <span class="currency-unit-text">
              <BitcoinIcon :size="14" class="q-mr-xs hashrate-icon" />{{
                $t("PoolAccounts.party_share", {
                  pct: pct(stats.party.sharePct),
                  sats: sats(stats.party.rewardSats),
                })
              }}
            </span>
            <q-tooltip>{{ $t("PoolAccounts.party_share_tooltip") }}</q-tooltip>
          </div>
        </template>
        <div
          v-if="stats.lastShare"
          class="currency-unit-badge"
          data-testid="pool-account-last-share"
        >
          <span class="currency-unit-text">
            <TimerIcon :size="14" class="q-mr-xs hashrate-icon" />{{
              $t("PoolAccounts.last_share", { ago: ago(stats.lastShare) })
            }}
          </span>
        </div>
      </div>
      <div
        v-if="stats && listsWorkers && stats.workers.length"
        class="q-mt-sm"
        data-testid="pool-account-worker-list"
      >
        <div
          v-for="w in shownWorkers"
          :key="w.name"
          class="row justify-between text-caption worker-row"
          :class="{ 'text-primary text-weight-bold': isRedeemWorker(w.name) }"
        >
          <span class="ellipsis">{{ w.name || "—" }}</span>
          <span>{{ rate(w.hashrate) }}</span>
        </div>
        <div
          v-if="stats.workers.length > shownWorkers.length"
          class="text-caption text-grey-6"
        >
          {{
            $t("PoolAccounts.more_workers", {
              n: stats.workers.length - shownWorkers.length,
            })
          }}
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import {
  Bitcoin as BitcoinIcon,
  Gauge as GaugeIcon,
  Pickaxe as PickaxeIcon,
  Timer as TimerIcon,
} from "lucide-vue-next";
import {
  type PoolAccount,
  type PoolSent,
  type PoolStats,
  hasWorkerLabel,
  poolDashboardUrl,
  sentToAccount,
  poolName,
  shortAddress,
  workerHashrate,
} from "src/js/pool-accounts";
import { formatDuration, formatHashrate } from "src/js/hashu-redeem";
import { formatSats } from "src/js/money";
import { formatTih } from "src/js/hashu";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import RiglyIcon from "src/components/icons/RiglyIcon.vue";
import { useSettingsStore } from "src/stores/settings";
import { useUiStore } from "src/stores/ui";

/** Workers listed under the chips before "and N more". */
const MAX_WORKERS = 5;

export default defineComponent({
  name: "PoolAccountCard",
  components: { BitcoinIcon, GaugeIcon, PickaxeIcon, RiglyIcon, TimerIcon },
  props: {
    account: { type: Object as PropType<PoolAccount>, required: true },
    /** TiH the wallet's redemptions sent, all pools (tihSentByPool). */
    sent: { type: Array as PropType<PoolSent[]>, default: () => [] },
  },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  computed: {
    ...mapState(useSettingsStore, ["hashuUnit", "moneyUnit"]),
    ...mapState(useUiStore, ["hideBalance"]),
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
    dashboardUrl(): string {
      return poolDashboardUrl(this.account);
    },
    /** TiH this wallet sent to this account, as the mines counted it. */
    sentTih(): number {
      return sentToAccount(
        this.sent,
        this.account,
        this.stats?.username
      ).reduce((s, r) => s + r.tih, 0);
    },
    /** What the pool's count covers, e.g. "worker hashu, TIDES window". */
    countedTooltip(): string {
      const c = this.stats?.counted;
      if (!c) return "";
      return this.$t(`PoolAccounts.counted_tooltip.${c.window}`, {
        who:
          c.scope === "worker"
            ? this.$t("PoolAccounts.counted_worker", {
                worker: this.account.worker,
              })
            : this.$t("PoolAccounts.counted_account"),
        n: c.days ?? 0,
      });
    },
    /** Block Party's one worker is the address itself: no list. */
    listsWorkers(): boolean {
      return hasWorkerLabel(this.account.provider);
    },
    redeemRate(): number | null {
      return workerHashrate(this.stats, this.account.worker);
    },
    /** The redemption worker first, then the busiest. */
    shownWorkers(): PoolStats["workers"] {
      const list = [...(this.stats?.workers ?? [])];
      list.sort(
        (a, b) =>
          Number(this.isRedeemWorker(b.name)) -
          Number(this.isRedeemWorker(a.name))
      );
      return list.slice(0, MAX_WORKERS);
    },
  },
  methods: {
    isRedeemWorker(name: string): boolean {
      const w = this.account.worker;
      return !!w && name.toLowerCase() === w.toLowerCase();
    },
    rate(hs: number): string {
      return formatHashrate(hs, this.hashuUnit, this.$i18n.locale);
    },
    tih(n: number): string {
      return formatTih(Math.round(n), this.$i18n.locale, this.hashuUnit);
    },
    sats(n: number): string {
      return this.hideBalance
        ? "****"
        : formatSats(n, this.moneyUnit, this.$i18n.locale);
    },
    difficulty(d: number): string {
      return new Intl.NumberFormat(this.$i18n.locale, {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(d);
    },
    pct(p: number): string {
      return (
        new Intl.NumberFormat(this.$i18n.locale, {
          maximumFractionDigits: p < 1 ? 2 : 1,
        }).format(p) + "%"
      );
    },
    ago(ts: number): string {
      return formatDuration(Math.max(0, Date.now() / 1000 - ts));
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
.worker-row {
  max-width: 360px;
  gap: 12px;
}
</style>
