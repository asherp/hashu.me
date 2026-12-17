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
          v-if="version"
          href="/settings/whats-new"
          class="text-primary"
          data-testid="app-version-commit"
          @click.prevent="openWhatsNew"
          >{{ version }}</a
        >
        <a
          v-else-if="url"
          :href="url"
          target="_blank"
          rel="noopener"
          class="text-primary"
          data-testid="app-version-commit"
          >{{ commit }}</a
        >
        <span v-else data-testid="app-version-commit">{{
          $t("AppVersion.dev")
        }}</span>
      </q-item-label>
      <q-item-label caption data-testid="app-version-built">
        <template v-if="version && commit"
          ><a
            v-if="url"
            :href="url"
            target="_blank"
            rel="noopener"
            class="text-grey-6"
            data-testid="app-version-github"
            >{{ commit }}</a
          ><template v-else>{{ commit }}</template> ·
        </template>
        <template v-if="builtAt">{{
          age ? $t("AppVersion.built", { age }) : $t("AppVersion.built_now")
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
  buildAge,
} from "src/js/app-version";
import { useUiStore } from "src/stores/ui";

/**
 * Which build is running: calendar version (opens What's new), then the
 * short commit (links GitHub) and how long ago it was built. The service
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
  data() {
    return { now: Date.now(), timer: 0 as any };
  },
  mounted() {
    // Keep the age current while the menu or About stays open.
    this.timer = setInterval(() => (this.now = Date.now()), 60_000);
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  computed: {
    commit(): string | null {
      return appCommit();
    },
    version(): string | null {
      return appVersion();
    },
    url(): string | null {
      return commitUrl(this.commit);
    },
    builtAt(): Date | null {
      return appBuildTime();
    },
    /** "3 h": the calendar version already says the day. */
    age(): string | null {
      return this.builtAt ? buildAge(this.builtAt, this.now) : null;
    },
    ready(): boolean {
      return this.appUpdate.status === "ready";
    },
  },
  methods: {
    /** The version opens What's new (closing the menu); the commit links GitHub. */
    openWhatsNew() {
      useUiStore().showMainMenu = false;
      this.$router.push("/settings/whats-new");
    },
    reload() {
      applyUpdate();
    },
  },
});
</script>
