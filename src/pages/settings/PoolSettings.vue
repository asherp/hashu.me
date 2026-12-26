<template>
  <SettingsPageShell
    :title="$t('Settings.menu.pool.title')"
    :caption="$t('Settings.menu.pool.caption')"
  >
    <!-- hashu.me: the primary pool and its backups are the pool cards
         (top card first, up arrows to reorder, a worker picked on each);
         the Redeem sheet can still change them for one redemption -->
    <SettingsSection>
      <q-item clickable data-testid="pool-settings-cards" @click="openPools">
        <q-item-section>
          <q-item-label>{{ $t("Settings.pool.cards.label") }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.pool.cards.caption")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-icon name="chevron_right" color="grey-6" />
        </q-item-section>
      </q-item>
    </SettingsSection>
    <SettingsSection
      :title="$t('PayoutXpub.title')"
      :caption="$t('PayoutXpub.description')"
    >
      <div class="q-pa-md">
        <PayoutXpubForm />
      </div>
    </SettingsSection>
    <!-- hashu.me: what the pool test does about plain stratum links -->
    <SettingsSection
      :title="$t('Settings.plain_pools.title')"
      :caption="$t('Settings.plain_pools.description')"
    >
      <div class="q-pa-md">
        <q-btn-toggle
          v-model="hashuPlainPools"
          :options="plainPoolOptions"
          no-caps
          rounded
          unelevated
          spread
          toggle-color="primary"
          toggle-text-color="black"
          data-testid="plain-pools"
        />
        <div
          class="text-caption text-grey-6 q-mt-sm"
          data-testid="plain-pools-help"
        >
          {{ $t(`Settings.plain_pools.help.${hashuPlainPools}`) }}
        </div>
      </div>
    </SettingsSection>
    <!-- hashu.me: each share landing on a redemption's bar plays a note
         (src/js/share-audio.ts); the speaker by the share timeline is the
         same switch -->
    <SettingsSection :title="$t('Settings.share_sounds.title')">
      <q-item tag="label">
        <q-item-section>
          <q-item-label>{{ $t("Settings.share_sounds.toggle") }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="shareSounds"
            color="primary"
            data-testid="share-sounds"
          />
        </q-item-section>
      </q-item>
      <q-item tag="label" :disable="!shareSounds">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.share_sounds.background")
          }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.share_sounds.background_caption")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="shareSoundsBackground"
            :disable="!shareSounds"
            color="primary"
            data-testid="share-sounds-background"
          />
        </q-item-section>
      </q-item>
    </SettingsSection>
    <!-- hashu.me: shown once the wallet has a Hashpool mine -->
    <SettingsSection
      v-if="hasHashpoolMine"
      :title="$t('Settings.hashpool.title')"
      :caption="$t('Settings.hashpool.description')"
    >
      <q-item tag="label">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.hashpool.auto_collect.toggle")
          }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.hashpool.auto_collect.description")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="hashpoolAutoCollect"
            color="primary"
            data-testid="hashpool-auto-collect"
          />
        </q-item-section>
      </q-item>
      <q-item tag="label">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.hashpool.auto_convert.toggle")
          }}</q-item-label>
          <q-item-label caption>{{
            $t("Settings.hashpool.auto_convert.description")
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            v-model="hashpoolAutoConvert"
            color="primary"
            data-testid="hashpool-auto-convert"
          />
        </q-item-section>
      </q-item>
    </SettingsSection>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapState, mapWritableState } from "pinia";
import { useSettingsStore } from "src/stores/settings";
import { isHashpoolMintInfo } from "src/js/hashpool";
import { useMintsStore } from "src/stores/mints";
import { PLAIN_POOL_POLICIES } from "src/js/hashu-redeem";
import PayoutXpubForm from "src/components/PayoutXpubForm.vue";
import { useUiStore } from "src/stores/ui";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

export default defineComponent({
  name: "PoolSettings",
  components: {
    PayoutXpubForm,
    SettingsPageShell,
    SettingsSection,
  },
  computed: {
    ...mapState(useMintsStore, ["mints"]),
    ...mapWritableState(useSettingsStore, [
      "hashpoolAutoCollect",
      "hashpoolAutoConvert",
      "hashuPlainPools",
      "shareSounds",
      "shareSoundsBackground",
    ]),
    plainPoolOptions() {
      return PLAIN_POOL_POLICIES.map((value) => ({
        value,
        label: this.$t(`Settings.plain_pools.options.${value}`),
      }));
    },
    hasHashpoolMine(): boolean {
      return (this.mints as any[]).some((m) => isHashpoolMintInfo(m.info));
    },
  },
  methods: {
    /** The wallet's Pools tab, where the pool cards set the primary pool
     * and its backups. */
    openPools() {
      useUiStore().setTab("pools");
      this.$router.push("/");
    },
  },
});
</script>
