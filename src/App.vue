<template>
  <router-view v-slot="{ Component }">
    <transition name="layout-fade" mode="out-in">
      <component :is="Component" />
    </transition>
  </router-view>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { useHashpoolStore } from "src/stores/hashpool";
import { setEhashShareScale } from "src/js/hashu";

export default defineComponent({
  name: "App",
  created() {
    // hashu.me: ehash's size in TiH follows today's Hashpool day, read
    // from the mine's epoch list (kept between visits), never assumed.
    this.$watch(() => useHashpoolStore().ehashShareScale, setEhashShareScale, {
      immediate: true,
    });
  },
  mounted() {
    const splash = document.getElementById("app-splash");
    if (!splash) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        splash.classList.add("app-splash-fade");
        window.setTimeout(() => splash.remove(), 500);
      });
    });
  },
});
</script>

<style>
.layout-fade-enter-active,
.layout-fade-leave-active {
  transition: opacity 0.15s ease;
}

.layout-fade-enter-from,
.layout-fade-leave-to {
  opacity: 0;
}
</style>
