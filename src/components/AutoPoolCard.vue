<template>
  <!-- hashu.me: a pool card the wallet added by itself, for a pool its
       redemptions sent hashes to. It shows only this wallet's own records
       and calls no pool until the user sets the card up for pool stats. -->
  <div
    class="pool-account-card auto-pool-card q-mb-md"
    data-testid="auto-pool-card"
    :data-key="card.key"
  >
    <div class="more-vert-icon row no-wrap">
      <!-- Pools the wallet can read: opens the stats setup form -->
      <q-btn
        v-if="card.setup"
        flat
        round
        icon="query_stats"
        :color="configuring ? 'primary' : 'white'"
        class="more-vert-btn"
        data-testid="auto-pool-setup"
        :aria-label="$t('PoolAccounts.auto.setup', { pool: card.name })"
        @click="configuring = !configuring"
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
        :aria-label="$t('PoolAccounts.menu')"
      >
        <q-menu auto-close>
          <q-list dense style="min-width: 200px">
            <q-item
              v-if="dashboardUrl"
              clickable
              tag="a"
              :href="dashboardUrl"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="auto-pool-open"
            >
              <q-item-section>{{ $t("PoolAccounts.open") }}</q-item-section>
            </q-item>
            <q-item
              clickable
              data-testid="auto-pool-hide"
              @click="store.hideAuto(card.key)"
            >
              <q-item-section>{{
                $t("PoolAccounts.auto.hide")
              }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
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

    <div class="q-pb-md q-pl-lg q-pr-md">
      <div class="row q-gutter-x-sm">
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
        <div class="currency-unit-badge" data-testid="auto-pool-redemptions">
          <span class="currency-unit-text">
            {{ $t("PoolAccounts.auto.redemptions", { n: card.redemptions }) }}
          </span>
        </div>
        <div
          v-if="card.active"
          class="currency-unit-badge"
          data-testid="auto-pool-active"
        >
          <span class="currency-unit-text">
            {{ $t("PoolAccounts.auto.active") }}
          </span>
        </div>
      </div>
      <template v-if="card.setup">
        <div v-if="configuring" class="q-mt-sm" data-testid="auto-pool-form">
          <PoolAccountForm
            :provider="card.setup.provider"
            :initial-address="card.setup.address"
            :initial-worker="card.setup.worker"
            @added="configuring = false"
          />
          <div class="row justify-end">
            <q-btn
              flat
              no-caps
              class="text-grey-6"
              data-testid="auto-pool-cancel"
              @click="configuring = false"
            >
              {{ $t("global.actions.cancel.label") }}
            </q-btn>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { mapState } from "pinia";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import {
  type AutoPoolCard,
  poolDashboardUrl,
  shortAddress,
} from "src/js/pool-accounts";
import { formatTih } from "src/js/hashu";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { useSettingsStore } from "src/stores/settings";
import PoolAccountForm from "src/components/PoolAccountForm.vue";
import RiglyIcon from "src/components/icons/RiglyIcon.vue";

export default defineComponent({
  name: "AutoPoolCard",
  components: { PickaxeIcon, PoolAccountForm, RiglyIcon },
  props: {
    card: { type: Object as PropType<AutoPoolCard>, required: true },
  },
  setup() {
    return { store: usePoolAccountsStore() };
  },
  data() {
    return { configuring: false };
  },
  computed: {
    ...mapState(useSettingsStore, ["hashuUnit"]),
    /** The payout address or account, else the worker, else the host. */
    who(): string {
      const w = this.card.owner || this.card.workers[0] || this.card.host;
      const more = this.card.workers.length - 1;
      const base = this.card.owner
        ? shortAddress(this.card.owner)
        : shortAddress(w);
      return !this.card.owner && more > 0
        ? this.$t("PoolAccounts.auto.workers_more", { worker: base, n: more })
        : base;
    },
    /** The pool's page for this address, for pools read by address. */
    dashboardUrl(): string {
      return this.card.setup
        ? poolDashboardUrl({ id: "", ...this.card.setup })
        : "";
    },
  },
  methods: {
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
.auto-pool-card {
  border-style: dashed;
}
.pool-avatar {
  background: rgba(128, 128, 128, 0.25);
}
.redeem-badge {
  outline: 1px solid var(--q-primary);
}
</style>
