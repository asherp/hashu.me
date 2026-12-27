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
        <span data-testid="lost-data-when">{{ whenText }}</span>
        {{ $t(`LostDataBanner.${captionKey}`) }}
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
        data-testid="lost-data-file"
        :label="$t('LostDataBanner.restore_file')"
        @click="go('/settings/backup')"
      />
      <q-btn
        flat
        no-caps
        color="primary"
        v-if="!hashesBack && !restoring"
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
import { useAutoRestoreStore } from "src/stores/autoRestore";

export default defineComponent({
  name: "LostDataBanner",
  computed: {
    ...mapState(useAutoRestoreStore, {
      restoring: "running",
      doneFor: "doneFor",
    }),
    hashesBack(): boolean {
      return this.lostAt > 0 && this.doneFor === this.lostAt;
    },
    /** What came back on its own, and what still needs a tap. */
    captionKey(): string {
      if (this.restoring) return "restoring";
      if (this.hashesBack)
        return this.historyRestored ? "restored_all" : "hashes_back";
      return this.historyRestored ? "restored" : "caption";
    },
    ...mapState(useStorageHealthStore, [
      "showLostWarning",
      "lostAt",
      "lostSince",
      "lostPersisted",
      "historyRestored",
    ]),
    /** When it was found and, where known, the last start with data. */
    whenText(): string {
      const fmt = (ms: number) =>
        new Date(ms).toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        });
      const when = fmt(this.lostAt);
      const text =
        this.lostSince > 0 && this.lostSince < this.lostAt
          ? this.$t("LostDataBanner.between", {
              since: fmt(this.lostSince),
              when,
            })
          : this.$t("LostDataBanner.found", { when });
      return this.lostPersisted === "0"
        ? `${text} ${this.$t("LostDataBanner.not_protected")}`
        : text;
    },
  },
  methods: {
    ...mapActions(useStorageHealthStore, ["dismissLostWarning"]),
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
