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
      <!-- hashu.me: pulling down does what the header's refresh does.
           Never bind :disable here: toggling it remounts the whole page
           (open sheets lose their state). reloadApp skips while locked. -->
      <q-pull-to-refresh data-testid="pull-to-refresh" @refresh="pullRefresh">
        <router-view />
      </q-pull-to-refresh>
    </q-page-container>
  </q-layout>
</template>

<script lang="ts">
import { defineComponent, ref } from "vue";
import MainHeader from "components/MainHeader.vue";
import RedemptionsMenu from "components/RedemptionsMenu.vue";
import { useUiStore } from "src/stores/ui";
import { installEdgeSwipe } from "src/js/edge-swipe";

export default defineComponent({
  name: "MainLayout",
  mixins: [windowMixin],
  components: {
    MainHeader,
    RedemptionsMenu,
  },
  setup() {
    const uiStore = useUiStore();
    const pullRefresh = (done: () => void) => {
      uiStore.startReload();
      done();
    };
    return { uiStore, pullRefresh };
  },
  data() {
    return { removeEdgeSwipe: null as null | (() => void) };
  },
  mounted() {
    // hashu.me: swipe right from the left edge opens the burger menu.
    this.removeEdgeSwipe = installEdgeSwipe({
      isOpen: () => this.uiStore.showMainMenu,
      open: () => {
        this.uiStore.showMainMenu = true;
      },
    });
  },
  unmounted() {
    this.removeEdgeSwipe?.();
  },
});
</script>
