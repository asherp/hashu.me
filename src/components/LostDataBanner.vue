<template>
  <q-card
    v-if="showLostWarning"
    flat
    bordered
    class="q-mx-md q-pa-sm text-left lost-data-banner"
    data-testid="lost-data-banner"
  >
    <q-card-section class="q-pb-sm">
      <div class="row items-center no-wrap">
        <q-icon name="warning" color="warning" size="sm" class="q-mr-sm" />
        <div class="text-subtitle1">{{ $t("LostDataBanner.title") }}</div>
      </div>
      <div class="text-caption text-grey-5 q-mt-xs">
        {{ $t("LostDataBanner.caption", { when: when }) }}
      </div>
    </q-card-section>
    <q-card-actions align="right" class="q-pt-none">
      <q-btn
        flat
        no-caps
        color="grey-5"
        data-testid="lost-data-dismiss"
        :label="$t('LostDataBanner.dismiss')"
        @click="dismissLostWarning"
      />
      <q-btn
        flat
        no-caps
        color="primary"
        data-testid="lost-data-nostr"
        :loading="restoring"
        :label="$t('LostDataBanner.restore_nostr')"
        @click="restoreNostr"
      />
      <q-btn
        flat
        no-caps
        color="primary"
        data-testid="lost-data-seed"
        :label="$t('LostDataBanner.restore_seed')"
        @click="go('/restore')"
      />
    </q-card-actions>
  </q-card>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { mapActions, mapState } from "pinia";
import { useStorageHealthStore } from "src/stores/storageHealth";
import { restoreHistoryFromNostr } from "src/js/history-backup-ui";

export default defineComponent({
  name: "LostDataBanner",
  data: () => ({ restoring: false }),
  computed: {
    ...mapState(useStorageHealthStore, ["showLostWarning", "lostAt"]),
    when(): string {
      return new Date(this.lostAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    },
  },
  methods: {
    ...mapActions(useStorageHealthStore, ["dismissLostWarning"]),
    async restoreNostr() {
      this.restoring = true;
      try {
        const n = await restoreHistoryFromNostr((k, v) =>
          this.$t(`Settings.backup_restore.nostr_backup.${k}`, v ?? {})
        );
        if (n !== null) this.dismissLostWarning();
      } finally {
        this.restoring = false;
      }
    },
    go(path: string) {
      this.$router.push(path);
    },
  },
});
</script>

<style scoped>
.lost-data-banner {
  border-color: var(--q-warning);
}
</style>
