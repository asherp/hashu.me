<template>
  <SettingsPageShell :title="$t('AppVersion.whats_new')">
    <q-list v-if="entries.length" class="settings-menu-group">
      <q-item
        v-for="e in entries"
        :key="e.c"
        class="settings-menu-item"
        data-testid="whats-new-entry"
      >
        <q-item-section>
          <q-item-label class="text-weight-medium">{{ e.t }}</q-item-label>
          <ul
            v-if="e.d && e.d.length"
            class="whats-new-details q-my-xs"
            data-testid="whats-new-details"
          >
            <li v-for="(line, i) in e.d" :key="i">{{ line }}</li>
          </ul>
          <q-item-label caption>
            {{ e.v }}
            <template v-if="url(e)">
              ·
              <a
                :href="url(e) || undefined"
                target="_blank"
                rel="noopener"
                class="text-primary"
                data-testid="whats-new-link"
                >{{ e.pr ? `#${e.pr}` : e.c }}</a
              >
            </template>
          </q-item-label>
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
 * each with its version, detail bullets and a link to its PR. Merges since the version the wallet ran before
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

<style scoped>
.whats-new-details {
  padding-left: 1.2em;
  color: rgba(255, 255, 255, 0.75);
  font-size: 0.9em;
}
</style>
