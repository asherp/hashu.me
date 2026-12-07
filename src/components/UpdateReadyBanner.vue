<template>
  <q-banner
    v-if="show"
    dense
    class="bg-primary text-white"
    data-testid="update-ready-banner"
  >
    <template #avatar>
      <q-icon name="system_update" color="white" />
    </template>
    {{ $t("AppVersion.banner") }}
    <template #action>
      <q-btn
        flat
        dense
        no-caps
        color="white"
        :label="$t('AppVersion.later')"
        data-testid="update-ready-later"
        @click="dismissed = true"
      />
      <q-btn
        unelevated
        dense
        no-caps
        color="white"
        text-color="primary"
        class="q-px-sm"
        :label="$t('AppVersion.reload')"
        data-testid="update-ready-reload"
        @click="reload"
      />
    </template>
  </q-banner>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { appUpdate, applyUpdate } from "src/js/app-version";

/** Shown at the top of the wallet once a newer build is installed. */
export default defineComponent({
  name: "UpdateReadyBanner",
  setup() {
    return { appUpdate };
  },
  data() {
    return { dismissed: false };
  },
  computed: {
    show(): boolean {
      return this.appUpdate.status === "ready" && !this.dismissed;
    },
  },
  methods: {
    reload() {
      applyUpdate();
    },
  },
});
</script>
