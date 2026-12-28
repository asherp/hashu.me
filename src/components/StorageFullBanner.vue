<template>
  <q-card
    v-if="show"
    flat
    bordered
    class="q-mx-md q-pa-sm text-left storage-full-banner"
    data-testid="storage-full-banner"
  >
    <q-card-section class="q-pb-sm">
      <div class="row items-center no-wrap">
        <q-icon
          name="sd_card_alert"
          color="negative"
          size="sm"
          class="q-mr-sm"
        />
        <div class="text-subtitle1">{{ $t("StorageFullBanner.title") }}</div>
      </div>
      <div class="text-caption text-grey-5 q-mt-xs">
        {{ $t("StorageFullBanner.caption") }}
      </div>
    </q-card-section>
    <q-card-actions align="right" class="q-pt-none">
      <q-btn
        flat
        no-caps
        color="grey-5"
        data-testid="storage-full-dismiss"
        :label="$t('StorageFullBanner.dismiss')"
        @click="dismiss"
      />
    </q-card-actions>
  </q-card>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { storageFull } from "src/js/storage-full";

export default defineComponent({
  name: "StorageFullBanner",
  computed: {
    show(): boolean {
      return storageFull.at > 0 && storageFull.seen !== storageFull.at;
    },
  },
  methods: {
    dismiss() {
      storageFull.seen = storageFull.at;
    },
  },
});
</script>

<style scoped>
.storage-full-banner {
  border-color: var(--q-negative);
}
</style>
