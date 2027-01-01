<template>
  <q-header class="bg-dark">
    <q-toolbar>
      <q-btn
        flat
        dense
        round
        icon="arrow_back_ios_new"
        @click="goBack"
        color="primary"
        aria-label="Back"
      />
      <q-space />
      <UpdateReadyBadge />
    </q-toolbar>
  </q-header>
</template>
<script lang="ts">
import { defineComponent } from "vue";
import { useRoute, useRouter } from "vue-router";
import UpdateReadyBadge from "components/UpdateReadyBadge.vue";

export default defineComponent({
  name: "FullscreenHeader",
  mixins: [windowMixin],
  components: { UpdateReadyBadge },
  setup() {
    const router = useRouter();
    const route = useRoute();

    const goBack = () => {
      const parentPath = route.path.replace(/\/[^/]+\/?$/, "") || "/";
      const back = window.history.state?.back;
      // Back into one of this page's own subpages (e.g. Settings after
      // Units) would loop, so go up instead.
      const backIsChild =
        typeof back === "string" &&
        back.split(/[?#]/)[0].startsWith(route.path.replace(/\/$/, "") + "/");
      if (back && !backIsChild) {
        router.back();
        return;
      }
      // No previous in-app entry: go up to the parent, replacing this
      // entry so the parent's back does not return here.
      router.replace(parentPath);
    };

    return {
      goBack,
    };
  },
});
</script>
