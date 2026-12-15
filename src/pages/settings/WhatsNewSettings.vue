<template>
  <SettingsPageShell :title="$t('AppVersion.whats_new')">
    <q-list v-if="entries.length" class="settings-menu-group">
      <q-item
        v-for="e in entries"
        :key="e.c"
        class="settings-menu-item"
        :clickable="!!url(e)"
        :tag="url(e) ? 'a' : 'div'"
        :href="url(e) || undefined"
        target="_blank"
        rel="noopener"
        data-testid="whats-new-entry"
      >
        <q-item-section>
          <q-item-label class="text-weight-medium">{{ e.t }}</q-item-label>
          <q-item-label caption>{{ e.v }}</q-item-label>
        </q-item-section>
        <q-item-section v-if="isNew(e)" side>
          <q-badge
            color="positive"
            text-color="white"
            :label="$t('AppVersion.new')"
            data-testid="whats-new-new"
          />
        </q-item-section>
      </q-item>
    </q-list>
    <div v-else class="text-grey-6 q-px-xs" data-testid="whats-new-none">
      {{ $t("AppVersion.none") }}
    </div>
  </SettingsPageShell>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import SettingsPageShell from "./SettingsPageShell.vue";
import {
  appChangelog,
  entryUrl,
  isNewSince,
  markWhatsNewSeen,
  whatsNew,
  type ChangelogEntry,
} from "src/js/app-version";

/**
 * Settings > About > What's new: the merges in this build, newest first,
 * each with its version. Merges since the version the wallet ran before
 * the last update are marked New. Opening the page clears the header badge.
 */
export default defineComponent({
  name: "WhatsNewSettings",
  components: { SettingsPageShell },
  data() {
    // Read before clearing, so New stays on this visit.
    return { since: whatsNew.since as string | null };
  },
  computed: {
    entries(): ChangelogEntry[] {
      return appChangelog();
    },
  },
  mounted() {
    markWhatsNewSeen();
  },
  methods: {
    isNew(e: ChangelogEntry) {
      return isNewSince(e, this.since);
    },
    url(e: ChangelogEntry) {
      return entryUrl(e);
    },
  },
});
</script>
