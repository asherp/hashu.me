<template>
  <q-layout view="lHh Lpr lFf">
    <MainHeader />
    <q-drawer
      v-model="uiStore.showMainMenu"
      side="left"
      overlay
      behavior="mobile"
      bordered
      :width="300"
      :class="$q.dark.isActive ? 'bg-dark' : 'bg-white'"
    >
      <RedemptionsMenu />
    </q-drawer>
    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script lang="ts">
import { defineComponent, ref } from "vue";
import MainHeader from "components/MainHeader.vue";
import RedemptionsMenu from "components/RedemptionsMenu.vue";
import { useUiStore } from "src/stores/ui";

export default defineComponent({
  name: "MainLayout",
  mixins: [windowMixin],
  components: {
    MainHeader,
    RedemptionsMenu,
  },
  setup() {
    return { uiStore: useUiStore() };
  },
});
</script>
