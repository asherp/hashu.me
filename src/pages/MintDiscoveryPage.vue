<template>
  <div class="bg-dark text-white q-pa-md flex flex-center">
    <div class="page-content q-px-md">
      <div class="section-header q-mb-md">
        <div class="divider-line"></div>
        <div class="divider-text">
          {{
            $t(
              kind
                ? `MintSettings.discover_kind.${kind}.title`
                : "MintSettings.discover.title"
            )
          }}
        </div>
        <div class="divider-line"></div>
      </div>
      <MintDiscovery
        :autoDiscover="true"
        :allowCreateReview="false"
        :kind="kind"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import MintDiscovery from "src/components/MintDiscovery.vue";
import { isAccountKind } from "src/js/account-kind";

export default defineComponent({
  name: "MintDiscoveryPage",
  components: { MintDiscovery },
  computed: {
    /** hashu.me: ?kind=mines|pools|mints from an Accounts section. */
    kind(): string {
      const k = this.$route.query.kind;
      return isAccountKind(k) ? k : "";
    },
  },
});
</script>

<style scoped>
.page-content {
  width: 100%;
  max-width: 800px;
  margin: 0 auto;
}

.section-header {
  display: flex;
  align-items: center;
  width: 100%;
}

.divider-line {
  flex: 1;
  height: 1px;
  background-color: #48484a;
}

.divider-text {
  padding: 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: #ffffff;
  text-transform: uppercase;
}
</style>
