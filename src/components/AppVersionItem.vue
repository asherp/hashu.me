<template>
  <q-item class="settings-menu-item" data-testid="app-version">
    <q-item-section avatar :style="compact ? 'min-width: 40px' : ''">
      <div v-if="!compact" class="settings-menu-icon">
        <q-icon name="info_outline" size="20px" />
      </div>
      <q-icon v-else name="info_outline" color="grey-6" size="24px" />
    </q-item-section>
    <q-item-section>
      <q-item-label class="text-weight-medium">
        {{ $t("AppVersion.title") }}
        <a
          v-if="url"
          :href="url"
          target="_blank"
          rel="noopener"
          class="text-primary"
          data-testid="app-version-commit"
          >{{ commit }}</a
        >
        <span v-else data-testid="app-version-commit">{{
          commit || $t("AppVersion.dev")
        }}</span>
      </q-item-label>
      <q-item-label caption data-testid="app-version-built">
        <template v-if="built">{{
          $t("AppVersion.built", { time: built })
        }}</template>
        <template v-else>{{ $t("AppVersion.built_unknown") }}</template>
      </q-item-label>
      <q-item-label
        v-if="statusText"
        caption
        :class="status === 'ready' ? 'text-positive' : 'text-grey-6'"
        data-testid="app-version-status"
        >{{ statusText }}</q-item-label
      >
    </q-item-section>
    <q-item-section side>
      <q-btn
        v-if="status === 'ready'"
        unelevated
        dense
        no-caps
        color="primary"
        class="q-px-sm"
        :label="$t('AppVersion.reload')"
        data-testid="app-version-reload"
        @click="reload"
      />
      <q-btn
        v-else-if="!compact"
        flat
        dense
        no-caps
        color="primary"
        :loading="status === 'checking'"
        :label="$t('AppVersion.check')"
        data-testid="app-version-check"
        @click="check"
      />
    </q-item-section>
  </q-item>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import {
  appUpdate,
  appCommit,
  appBuildTime,
  applyUpdate,
  checkForUpdate,
  commitUrl,
  formatBuildTime,
} from "src/js/app-version";

/**
 * Which build is running (commit links to GitHub, build time) and a
 * "Check for updates" button that turns into "Reload" once the service
 * worker has installed a newer build. Settings > About and the menu.
 */
export default defineComponent({
  name: "AppVersionItem",
  props: {
    /** Menu footer: no Check button (Settings > About has it). */
    compact: { type: Boolean, default: false },
  },
  setup() {
    return { appUpdate };
  },
  computed: {
    commit(): string | null {
      return appCommit();
    },
    url(): string | null {
      return commitUrl(this.commit);
    },
    built(): string | null {
      const d = appBuildTime();
      return d ? formatBuildTime(d, this.$i18n?.locale) : null;
    },
    status(): string {
      return this.appUpdate.status;
    },
    statusText(): string {
      switch (this.status) {
        case "current":
          return this.$t("AppVersion.status.current");
        case "downloading":
          return this.$t("AppVersion.status.downloading");
        case "ready":
          return this.$t("AppVersion.status.ready");
        case "failed":
          return this.$t("AppVersion.status.failed");
        case "unavailable":
          return this.$t("AppVersion.status.unavailable");
        default:
          return "";
      }
    },
  },
  methods: {
    check() {
      return checkForUpdate();
    },
    reload() {
      applyUpdate();
    },
  },
});
</script>
