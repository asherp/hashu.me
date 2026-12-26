<template>
  <q-header class="bg-transparent">
    <q-toolbar>
      <q-btn
        flat
        dense
        round
        icon="menu"
        color="primary"
        aria-label="Menu"
        data-testid="menu-button"
        @click="uiStore.showMainMenu = !uiStore.showMainMenu"
        :disable="uiStore.globalMutexLock"
      />
      <q-toolbar-title></q-toolbar-title>
      <transition
        appear
        enter-active-class="animated wobble"
        leave-active-class="animated fadeOut"
      >
        <q-badge
          v-if="g.offline"
          color="red"
          text-color="black"
          class="q-mr-sm"
        >
          <span>{{ $t("MainHeader.offline.warning.text") }}</span>
        </q-badge>
      </transition>
      <q-badge
        v-if="isStaging()"
        color="yellow"
        text-color="black"
        class="q-mr-sm"
      >
        <span>{{ $t("MainHeader.staging.warning.text") }}</span>
      </q-badge>
      <q-badge
        v-if="isDev"
        color="orange"
        text-color="black"
        class="q-mr-sm"
        data-test="dev-badge"
      >
        <span>{{ $t("MainHeader.dev.text") }}</span>
      </q-badge>
      <!-- <q-badge color="yellow" text-color="black" class="q-mr-sm">
        <span v-if="!isStaging()">Beta</span>
        <span v-else>Staging – don't use with real funds!</span>
      </q-badge> -->
      <transition-group appear enter-active-class="animated pulse">
        <q-badge
          v-if="countdown > 0"
          color="positive"
          text-color="white"
          class="q-mr-sm"
          data-testid="reload-countdown"
          @click="reload"
        >
          {{ $t("MainHeader.reload.warning.text", { countdown }) }}
          <q-spinner
            v-if="countdown > 0"
            size="0.8em"
            :thickness="10"
            class="q-ml-sm"
            color="white"
          />
        </q-badge>
      </transition-group>
      <UpdateReadyBadge v-if="countdown === 0" />
      <q-btn
        flat
        dense
        round
        size="0.8em"
        :icon="countdown > 0 ? 'close' : 'refresh'"
        :color="countdown > 0 ? 'positive' : 'primary'"
        aria-label="Refresh"
        data-testid="refresh-button"
        @click="reload"
        :disable="uiStore.globalMutexLock && countdown === 0"
      >
      </q-btn>
      <!-- hashu.me: Settings is in the burger menu; no gear here. -->
    </q-toolbar>
  </q-header>
</template>

<script lang="ts">
import { computed, defineComponent } from "vue";
import { useUiStore } from "src/stores/ui";
import UpdateReadyBadge from "components/UpdateReadyBadge.vue";
import { isDevHost } from "src/js/hashu";

export default defineComponent({
  name: "MainHeader",
  mixins: [windowMixin],
  components: { UpdateReadyBadge },
  setup() {
    const uiStore = useUiStore();
    const countdown = computed(() => uiStore.reloadCountdown);

    const isStaging = () => {
      return location.host.includes("staging");
    };

    // dev.hashu.io serves the dev branch (see isDevHost).
    const isDev = isDevHost(location.hostname);

    // The refresh button and pull to refresh share one countdown.
    const reload = () => uiStore.reloadApp();

    return {
      isStaging,
      isDev,
      reload,
      countdown,
      uiStore,
    };
  },
});
</script>
<style scoped>
.q-header {
  /* hashu.me: stick to the top so the burger menu stays in reach when
     scrolled; it used to scroll away with the page. Background inherits
     the page's so cards don't show through. */
  position: sticky;
  top: env(safe-area-inset-top, 0px);
  z-index: 2000;
  overflow-x: hidden;
  background: inherit !important;
}

.q-toolbar {
  flex-wrap: nowrap;
  min-height: 50px; /* Ensure consistent height */
}

.q-toolbar-title {
  flex: 0 1 auto; /* Allow title to shrink */
}

/* Make badges container handle overflow properly */
.q-toolbar > .q-badge {
  flex-shrink: 0;
}
</style>
