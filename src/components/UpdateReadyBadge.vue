<template>
  <q-badge
    v-if="show"
    color="positive"
    text-color="white"
    class="q-mr-sm cursor-pointer"
    data-testid="update-ready-badge"
    @click="reload"
  >
    {{ $t("AppVersion.badge") }}
    <q-icon name="refresh" size="1.1em" class="q-ml-xs" />
  </q-badge>
  <q-badge
    v-else-if="showWhatsNew"
    color="positive"
    text-color="white"
    class="q-mr-sm cursor-pointer"
    data-testid="whats-new-badge"
    @click="openWhatsNew"
  >
    {{ $t("AppVersion.whats_new") }}
  </q-badge>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { appUpdate, applyUpdate, whatsNew } from "src/js/app-version";

/**
 * Header badge, the size of the reload countdown, once a newer build is
 * installed. Tapping it loads the new build. After an update, the same spot
 * offers What's new until the user opens it.
 */
export default defineComponent({
  name: "UpdateReadyBadge",
  setup() {
    return { appUpdate, whatsNew };
  },
  computed: {
    show(): boolean {
      return this.appUpdate.status === "ready";
    },
    showWhatsNew(): boolean {
      return !!this.whatsNew.since;
    },
  },
  methods: {
    reload() {
      applyUpdate();
    },
    openWhatsNew() {
      this.$router.push("/settings/whats-new");
    },
  },
});
</script>
