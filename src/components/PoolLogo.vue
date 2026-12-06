<template>
  <!-- hashu.me: a pool's logo in a round avatar: the bundled logo of a
       known pool, Rigly's mark for Rigly Block Party, else a pickaxe. -->
  <q-avatar
    :size="`${size}px`"
    class="pool-logo"
    :class="{ 'pool-logo--plain': !src }"
    text-color="white"
    :data-logo="src ? 'image' : rigly ? 'rigly' : 'none'"
  >
    <img v-if="src" :src="src" alt="" />
    <RiglyIcon v-else-if="rigly" :size="Math.round(size * 0.6)" />
    <PickaxeIcon v-else :size="Math.round(size * 0.53)" />
  </q-avatar>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import { Pickaxe as PickaxeIcon } from "lucide-vue-next";
import RiglyIcon from "src/components/icons/RiglyIcon.vue";
import { poolLogo, providerLogo } from "src/js/pool-logos";
import type { PoolProvider } from "src/js/pool-accounts";

export default defineComponent({
  name: "PoolLogo",
  components: { PickaxeIcon, RiglyIcon },
  props: {
    /** Stratum URL (or host) of the pool. */
    poolUrl: { type: String, default: "" },
    /** A pool card's provider, when there is one. */
    provider: {
      type: String as PropType<PoolProvider | null>,
      default: null,
    },
    size: { type: Number, default: 34 },
  },
  computed: {
    rigly(): boolean {
      return this.provider === "rigly";
    },
    src(): string | null {
      if (this.rigly) return null;
      return providerLogo(this.provider) ?? poolLogo(this.poolUrl);
    },
  },
});
</script>

<style scoped>
.pool-logo--plain {
  background: rgba(128, 128, 128, 0.25);
}
.pool-logo img {
  object-fit: contain;
}
</style>
