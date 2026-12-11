<template>
  <SettingsPageShell
    :title="$t('Settings.menu.pool.title')"
    :caption="$t('Settings.menu.pool.caption')"
  >
    <SettingsSection
      :title="$t('Settings.pool.title')"
      :caption="$t('Settings.pool.description')"
    >
      <div class="q-pa-md">
        <PoolSettingsForm :mint-url="activeMintUrl" />
      </div>
    </SettingsSection>
    <SettingsSection
      :title="$t('PayoutXpub.title')"
      :caption="$t('PayoutXpub.description')"
    >
      <div class="q-pa-md">
        <PayoutXpubForm />
      </div>
    </SettingsSection>
    <SettingsSection
      :title="$t('FallbackPools.title')"
      :caption="$t('FallbackPools.description')"
    >
      <div class="q-pa-md">
        <FallbackPoolsForm />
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
import PoolSettingsForm from "src/components/PoolSettingsForm.vue";
import PayoutXpubForm from "src/components/PayoutXpubForm.vue";
import FallbackPoolsForm from "src/components/FallbackPoolsForm.vue";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

export default defineComponent({
  name: "PoolSettings",
  components: {
    PoolSettingsForm,
    PayoutXpubForm,
    FallbackPoolsForm,
    SettingsPageShell,
    SettingsSection,
  },
  computed: {
    ...mapState(useMintsStore, ["activeMintUrl", "mints"]),
    ...mapWritableState(useSettingsStore, [
      "hashpoolAutoCollect",
      "hashpoolAutoConvert",
      "hashuPlainPools",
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
});
</script>
