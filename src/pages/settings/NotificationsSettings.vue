<template>
  <SettingsPageShell
    :title="$t('Settings.menu.notifications.title')"
    :caption="$t('Settings.menu.notifications.caption')"
  >
    <SettingsSection
      :title="$t('Settings.notifications.title')"
      :caption="$t('Settings.notifications.description')"
    >
      <q-item tag="label" :disable="!canEnable">
        <q-item-section>
          <q-item-label>{{
            $t("Settings.notifications.enable_toggle")
          }}</q-item-label>
          <q-item-label v-if="hint" caption class="notify-hint">{{
            hint
          }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-toggle
            :model-value="enabled"
            :disable="!canEnable"
            color="primary"
            @update:model-value="setEnabled"
          />
        </q-item-section>
      </q-item>
      <template v-if="enabled">
        <q-item tag="label" v-for="kind in kinds" :key="kind">
          <q-item-section>
            <q-item-label>{{
              $t(`Settings.notifications.${kind}.toggle`)
            }}</q-item-label>
            <q-item-label caption>{{
              $t(`Settings.notifications.${kind}.description`)
            }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-toggle
              :model-value="store[kind]"
              color="primary"
              @update:model-value="(v) => (store[kind] = v)"
            />
          </q-item-section>
        </q-item>
      </template>
    </SettingsSection>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import {
  notifyPermission,
  useWalletNotificationsStore,
  type WalletNotifyKind,
} from "src/stores/walletNotifications";
import SettingsPageShell from "./SettingsPageShell.vue";
import SettingsSection from "./SettingsSection.vue";

/** iPhone or iPad Safari, where only a Home Screen app can notify. */
function isIos(): boolean {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && (navigator as any).maxTouchPoints > 1)
  );
}

export default defineComponent({
  name: "NotificationsSettings",
  mixins: [windowMixin],
  components: {
    SettingsPageShell,
    SettingsSection,
  },
  data() {
    return {
      store: useWalletNotificationsStore(),
      kinds: ["received", "redemption"] as WalletNotifyKind[],
    };
  },
  computed: {
    enabled(): boolean {
      return this.store.enabled && this.store.permission === "granted";
    },
    canEnable(): boolean {
      const p = this.store.permission;
      return p === "granted" || p === "default";
    },
    hint(): string {
      const p = this.store.permission;
      if (p === "denied") return this.$t("Settings.notifications.blocked");
      if (p === "unsupported") {
        return isIos()
          ? this.$t("Settings.notifications.ios_install")
          : this.$t("Settings.notifications.unsupported");
      }
      return "";
    },
  },
  mounted() {
    // Permission can change in browser settings while the app is away.
    this.store.permission = notifyPermission();
  },
  methods: {
    setEnabled(on: boolean) {
      return this.store.setEnabled(on);
    },
  },
});
</script>
