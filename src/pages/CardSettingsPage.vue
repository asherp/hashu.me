<template>
  <!-- hashu.me: one card's settings, from the "Settings" entry of its
       vertical dots. The same page for mines, pools and mints: each
       section shows only where it applies, so the cards keep only state
       and actions. ?mint=<url> | ?pool=<account id> | ?auto=<card key> -->
  <SettingsPageShell :title="title" :caption="caption">
    <div
      v-if="!found"
      class="text-grey-6 q-pa-xl text-center"
      data-testid="card-settings-missing"
    >
      {{ $t("CardSettings.missing") }}
    </div>

    <!-- A Hashu mine with epochs: what happens to its expired epochs,
         this mine's own choice -->
    <SettingsSection
      v-if="hasEpochs"
      :title="$t('CardSettings.expired.title')"
      :caption="$t('CardSettings.expired.caption')"
    >
      <q-item data-testid="epoch-expired-mode">
        <q-item-section>
          <q-item-label>{{ $t("Epochs.mode.label") }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-select
            v-model="expiredMode"
            :options="modeOptions"
            emit-value
            map-options
            dense
            borderless
            options-dense
            color="primary"
            class="epoch-mode-select"
            data-testid="epoch-expired-mode-select"
          />
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- A pool card: its workers, added and removed here; the card lists
         them to pick one for redemptions -->
    <SettingsSection
      v-if="workers"
      :title="$t('CardSettings.workers.title')"
      :caption="$t('CardSettings.workers.caption')"
    >
      <div class="q-py-sm" data-testid="card-settings-workers">
        <PoolCardWorkers
          :rows="workers.rows"
          :owner="workers.owner"
          :pool-url="workers.poolUrl"
          editable
          addable
          :kind="workers.kind"
          :payout-pool="workers.payoutPool"
          :mint-url="workers.mintUrl"
        />
      </div>
    </SettingsSection>

    <!-- A known pool's card without stats yet: what the wallet reads
         them with (Braiins: a read-only API token; others: the payout
         address). Adding it turns the card into a full one. -->
    <SettingsSection
      v-if="statsProvider"
      :title="$t('PoolAccounts.stats.title')"
    >
      <div class="q-pa-md" data-testid="card-settings-stats">
        <PoolAccountForm
          :provider="statsProvider"
          :initial-address="autoCard?.setup?.address || ''"
          :initial-worker="autoCard?.setup?.worker || ''"
          :submit-label="$t('PoolAccounts.stats.save')"
          @added="onStatsAdded"
        />
      </div>
    </SettingsSection>

    <!-- Hashpool (its pool card or its mint card): paid ehash to sats.
         The same setting as Settings > Pool's auto-convert. -->
    <SettingsSection
      v-if="isHashpool"
      :title="$t('CardSettings.hashpool.title')"
    >
      <q-item tag="label" data-testid="hashpool-autoswap">
        <q-item-section>
          <q-item-label>{{ $t("HashpoolShares.autoswap.label") }}</q-item-label>
          <q-item-label caption>{{
            $t("HashpoolShares.autoswap.caption")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="hashpoolAutoConvert"
            color="primary"
            data-testid="hashpool-autoswap-toggle"
          />
        </q-item-section>
      </q-item>
    </SettingsSection>

    <!-- Pool settings that apply to every pool card -->
    <SettingsSection v-if="isPool">
      <q-item
        clickable
        to="/settings/pool"
        data-testid="card-settings-all-pools"
      >
        <q-item-section>
          <q-item-label>{{ $t("CardSettings.all_pools.label") }}</q-item-label>
          <q-item-label caption>{{
            $t("CardSettings.all_pools.caption")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-icon name="chevron_right" color="grey-6" />
        </q-item-section>
      </q-item>
    </SettingsSection>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapWritableState } from "pinia";
import SettingsPageShell from "src/pages/settings/SettingsPageShell.vue";
import SettingsSection from "src/pages/settings/SettingsSection.vue";
import PoolCardWorkers from "src/components/PoolCardWorkers.vue";
import PoolAccountForm from "src/components/PoolAccountForm.vue";
import { type ExpiredMode, useSettingsStore } from "src/stores/settings";
import { useMintsStore } from "src/stores/mints";
import { useEpochsStore } from "src/stores/epochs";
import { usePoolAccountsStore } from "src/stores/poolAccounts";
import { isHashpoolMintInfo } from "src/js/hashpool";
import {
  type AutoPoolCard,
  type PoolAccount,
  type PoolProvider,
  accountPoolUrl,
  autoCardWho,
  poolName,
  RIGLY_POOL_HOST,
  sentToAccount,
  shortAddress,
} from "src/js/pool-accounts";
import { cardSettingsWorkers, poolSettingsRoute } from "src/js/card-settings";

export default defineComponent({
  name: "CardSettingsPage",
  components: {
    SettingsPageShell,
    SettingsSection,
    PoolCardWorkers,
    PoolAccountForm,
  },
  computed: {
    ...mapWritableState(useSettingsStore, ["hashpoolAutoConvert"]),
    /** This mine's expired epochs choice. */
    expiredMode: {
      get(): string {
        return this.mint
          ? useSettingsStore().expiredModeFor(this.mint.url)
          : "later";
      },
      set(mode: ExpiredMode) {
        if (this.mint) useSettingsStore().setExpiredMode(this.mint.url, mode);
      },
    },
    mint(): any {
      const url = String(this.$route.query.mint ?? "");
      if (!url) return undefined;
      return useMintsStore().mints.find((m) => m.url === url);
    },
    account(): PoolAccount | undefined {
      const id = String(this.$route.query.pool ?? "");
      if (!id) return undefined;
      return usePoolAccountsStore().accounts.find((a) => a.id === id);
    },
    autoCard(): AutoPoolCard | undefined {
      const key = String(this.$route.query.auto ?? "");
      if (!key) return undefined;
      return usePoolAccountsStore().autoCards.find((c) => c.key === key);
    },
    found(): boolean {
      return !!(this.mint || this.account || this.autoCard);
    },
    /** The pool an auto card's stats come from, when the wallet can read
     * them (a token or the payout address); "" when it can't. */
    statsProvider(): PoolProvider | "" {
      return this.autoCard?.provider ?? "";
    },
    isPool(): boolean {
      return !!(this.account || this.autoCard);
    },
    title(): string {
      if (this.mint) {
        return (
          this.mint.nickname ||
          this.mint.info?.name ||
          hostOf(this.mint.url) ||
          this.$t("CardSettings.title")
        );
      }
      if (this.account) return poolName(this.account.provider);
      if (this.autoCard) return this.autoCard.name;
      return this.$t("CardSettings.title");
    },
    caption(): string {
      if (this.mint) return hostOf(this.mint.url);
      if (this.account) {
        if (this.account.address) return shortAddress(this.account.address);
        const entry = usePoolAccountsStore().byId[this.account.id];
        return entry?.stats?.username || this.$t("PoolAccounts.token_account");
      }
      if (this.autoCard) {
        return autoCardWho(this.autoCard, (worker, n) =>
          this.$t("PoolAccounts.auto.workers_more", { worker, n })
        );
      }
      return "";
    },
    hasEpochs(): boolean {
      return !!this.mint && !!useEpochsStore().index(this.mint.url);
    },
    isHashpool(): boolean {
      if (this.mint) return isHashpoolMintInfo(this.mint.info);
      return !!this.autoCard?.mintUrl;
    },
    modeOptions(): { label: string; value: string }[] {
      return ["later", "ehash"].map((value) => ({
        value,
        label: this.$t(`Epochs.mode.option.${value}`),
      }));
    },
    workers() {
      if (this.account) {
        const username =
          usePoolAccountsStore().byId[this.account.id]?.stats?.username;
        return cardSettingsWorkers({
          // the rows the pool cards get, added workers included
          rows: sentToAccount(
            usePoolAccountsStore().cardRows,
            this.account,
            username
          ),
          owner: this.account.address || username || "",
          poolUrl: accountPoolUrl(this.account),
          provider: this.account.provider,
        });
      }
      if (this.autoCard) {
        return cardSettingsWorkers({
          rows: this.autoCard.sent,
          owner: this.autoCard.owner,
          poolUrl: this.autoCard.poolUrl,
          provider: this.autoCard.provider || "",
          host: this.autoCard.host,
          mintUrl: this.autoCard.mintUrl || "",
          riglyHost: RIGLY_POOL_HOST,
        });
      }
      return null;
    },
  },
  methods: {
    /** The card now reads the pool's stats: its settings are the full
     * card's. */
    onStatsAdded(a: PoolAccount) {
      void this.$router.replace(poolSettingsRoute(a.id));
    },
  },
});

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
</script>

<style scoped>
.epoch-mode-select {
  min-width: 170px;
}
</style>
