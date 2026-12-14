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
          >{{ label }}</a
        >
        <span v-else data-testid="app-version-commit">{{
          label || $t("AppVersion.dev")
        }}</span>
      </q-item-label>
      <q-item-label caption data-testid="app-version-built">
        <template v-if="built && version && commit">{{
          $t("AppVersion.built_commit", { commit, time: built })
        }}</template>
        <template v-else-if="built">{{
          $t("AppVersion.built", { time: built })
        }}</template>
        <template v-else>{{ $t("AppVersion.built_unknown") }}</template>
      </q-item-label>
      <q-item-label
        v-if="ready"
        caption
        class="text-positive"
        data-testid="app-version-status"
        >{{ $t("AppVersion.ready") }}</q-item-label
      >
    </q-item-section>
    <q-item-section v-if="ready" side>
      <q-btn
        flat
        dense
        no-caps
        color="positive"
        :label="$t('AppVersion.reload')"
        data-testid="app-version-reload"
        @click="reload"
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
  appVersion,
  applyUpdate,
  commitUrl,
  formatBuildTime,
} from "src/js/app-version";

/**
 * Which build is running: calendar version linking to its commit on
 * GitHub, then the short commit and build time. The service
 * worker looks for new builds in the background; only once one is installed
 * does the row offer Reload. Settings > About and the menu.
 */
export default defineComponent({
  name: "AppVersionItem",
  props: {
    /** Menu footer: plain icon instead of the settings icon tile. */
    compact: { type: Boolean, default: false },
  },
  setup() {
    return { appUpdate };
  },
  computed: {
    commit(): string | null {
      return appCommit();
    },
    version(): string | null {
      return appVersion();
    },
    /** Calendar version (links to its commit); the commit without one. */
    label(): string | null {
      return this.version || this.commit;
    },
    url(): string | null {
      return commitUrl(this.commit);
    },
    built(): string | null {
      const d = appBuildTime();
      return d ? formatBuildTime(d, this.$i18n?.locale) : null;
    },
    ready(): boolean {
      return this.appUpdate.status === "ready";
    },
  },
  methods: {
    reload() {
      applyUpdate();
    },
  },
});
</script>
