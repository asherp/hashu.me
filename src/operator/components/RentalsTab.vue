<template>
  <div>
    <div class="op-section-title">MiningRigRentals</div>
    <MrrCard :mint="mint" :snap="snap" @changed="$emit('changed')" />
    <AutoRentCard :mint="mint" @status="status = $event" />
    <PriceSurfaceCard :status="status" />

    <NiceHashCard :mint="mint" />
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import AutoRentCard from "./AutoRentCard.vue";
import PriceSurfaceCard from "./PriceSurfaceCard.vue";
import MrrCard from "./MrrCard.vue";
import NiceHashCard from "./NiceHashCard.vue";
import type { OperatorMint } from "../api";
import type { ArStatus } from "../autorent";
import type { MintSnapshot } from "../store";

export default defineComponent({
  name: "RentalsTab",
  components: { AutoRentCard, MrrCard, NiceHashCard, PriceSurfaceCard },
  emits: ["changed"],
  data() {
    return { status: null as ArStatus | null };
  },
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
});
</script>
