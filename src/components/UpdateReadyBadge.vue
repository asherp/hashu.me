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
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { appUpdate, applyUpdate } from "src/js/app-version";

/**
 * Header badge, the size of the reload countdown, once a newer build is
 * installed. Tapping it loads the new build.
 */
export default defineComponent({
  name: "UpdateReadyBadge",
  setup() {
    return { appUpdate };
  },
  computed: {
    show(): boolean {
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
